package com.teledrive.app

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import app.tauri.PermissionState
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.util.concurrent.Executors

@InvokeArg
class EventChannelArgs {
  lateinit var channel: Channel
}

@InvokeArg
class LanguageArgs {
  var language = "en"
}

@InvokeArg
class UploadsArgs {
  var title = ""
  var text = ""
  var percent: Int? = null
  var waiting = false
  var pending = 0
  var route = TransferNotifications.ROUTE_TRANSFERS
}

@InvokeArg
class FinishArgs {
  var pending = 0
  var title: String? = null
  var text: String? = null
  var route = TransferNotifications.ROUTE_TRANSFERS
}

@InvokeArg
class WatchingArgs {
  var enabled = false
  var title = ""
  var text = ""
}

@InvokeArg
class UriArgs {
  var uri = ""
}

@InvokeArg
class OpenFileArgs {
  var path = ""
  var mime = ""
}

@InvokeArg
class ListFolderArgs {
  var uri = ""
  var watch = false
}

@InvokeArg
class ThumbnailArgs {
  var uri = ""
  var mime = ""
}

@InvokeArg
class FolderArg {
  var id = ""
  var uri = ""
  var signature = ""
}

@InvokeArg
class FoldersArgs {
  var folders: List<FolderArg> = emptyList()
}

@InvokeArg
class WorkDoneArgs {
  var id = 0
  var reschedule = false
}

@InvokeArg
class CreateDownloadArgs {
  var tree = ""
  var name = ""
  var mime = ""
}

@InvokeArg
class BackgroundLockArgs {
  var enabled = true
}

private const val NOTIFICATIONS = "notifications"

/** The commands the page can call. Commands arrive on the main thread, so slow work moves to `io`. */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = NOTIFICATIONS)])
class NativeBridgePlugin(private val activity: Activity) : Plugin(activity) {
  private val context = activity.applicationContext
  private val io = Executors.newFixedThreadPool(2)
  private val watcher = FolderWatcher(context.contentResolver) { tree ->
    activity.runOnUiThread { TransferRuntime.emit("folder-changed") { put("uri", tree) } }
  }

  @Command
  fun setEventChannel(invoke: Invoke) {
    TransferRuntime.setEventChannel(invoke.parseArgs(EventChannelArgs::class.java).channel)
    invoke.resolve()
  }

  @Command
  fun appState(invoke: Invoke) {
    invoke.resolve(JSObject().apply {
      put("foreground", TransferRuntime.isForeground)
      put("route", TransferRuntime.takeRoute())
      put("sdk", Build.VERSION.SDK_INT)
    })
  }

  @Command
  fun configure(invoke: Invoke) {
    TransferStore.setLanguage(context, invoke.parseArgs(LanguageArgs::class.java).language)
    TransferNotifications.ensureChannels(context)
    invoke.resolve()
  }

  // Uploads

  @Command
  fun reportUploads(invoke: Invoke) {
    val args = invoke.parseArgs(UploadsArgs::class.java)
    val status = TransferStatus(args.title, args.text, args.percent?.coerceIn(0, 100), args.waiting, args.route)
    invoke.resolve(serviceResult(TransferRuntime.reportUploads(context, status, args.pending)))
  }

  @Command
  fun finishUploads(invoke: Invoke) {
    val args = invoke.parseArgs(FinishArgs::class.java)
    TransferRuntime.finishUploads(context, args.pending)
    val title = args.title
    if (title != null && !TransferRuntime.isForeground) {
      TransferNotifications.showResult(context, title, args.text.orEmpty(), args.route)
    }
    invoke.resolve()
  }

  @Command
  fun setWatching(invoke: Invoke) {
    val args = invoke.parseArgs(WatchingArgs::class.java)
    val status = if (!args.enabled) null else {
      TransferStatus(args.title, args.text, null, waiting = true, route = TransferNotifications.ROUTE_FOLDER_SYNC)
    }
    invoke.resolve(serviceResult(TransferRuntime.setWatching(context, status)))
  }

  @Command
  fun backgroundWorkDone(invoke: Invoke) {
    val args = invoke.parseArgs(WorkDoneArgs::class.java)
    PageWork.finish(args.id, args.reschedule)
    invoke.resolve()
  }

  private fun serviceResult(refusal: String?) = JSObject().apply {
    put("running", refusal == null)
    put("reason", refusal)
  }

  // Notification permission

  @Command
  fun notificationStatus(invoke: Invoke) = invoke.resolve(notificationState())

  @Command
  fun requestNotifications(invoke: Invoke) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || TransferNotifications.areAllowed(context)) {
      invoke.resolve(notificationState())
      return
    }
    requestPermissionForAlias(NOTIFICATIONS, invoke, "notificationsAnswered")
  }

  @PermissionCallback
  private fun notificationsAnswered(invoke: Invoke) = invoke.resolve(notificationState())

  private fun notificationState() = JSObject().apply {
    val allowed = TransferNotifications.areAllowed(context)
    // Once refused for good, Android shows no question any more and only the settings page helps.
    val canAsk = !allowed && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      getPermissionState(NOTIFICATIONS) != PermissionState.DENIED
    put("allowed", allowed)
    put("canAsk", canAsk)
  }

  @Command
  fun openAppSettings(invoke: Invoke) {
    activity.startActivity(
      Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
    )
    invoke.resolve()
  }

  /**
   * Shows a downloaded file in another app, for example a video player. Other apps cannot read
   * TeleDrive's folders, so they get temporary read access to this one file. Only the folders in
   * `file_paths.xml` can be shared.
   */
  @Command
  fun openFile(invoke: Invoke) {
    val args = invoke.parseArgs(OpenFileArgs::class.java)
    try {
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", File(args.path))
      val view = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, args.mime.ifEmpty { "*/*" })
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      activity.startActivity(view)
      invoke.resolve()
    } catch (_: ActivityNotFoundException) {
      invoke.reject("no-app")
    } catch (_: IllegalArgumentException) {
      invoke.reject("not-shared")
    }
  }

  // Choosing files and folders. Only read access is kept, so TeleDrive cannot change them.

  @Command
  fun pickFiles(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
      .addCategory(Intent.CATEGORY_OPENABLE)
      .setType("*/*")
      .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    startActivityForResult(invoke, intent, "filesPicked")
  }

  @ActivityCallback
  private fun filesPicked(invoke: Invoke, result: ActivityResult) {
    val data = result.data
    val uris = LinkedHashSet<Uri>()
    if (result.resultCode == Activity.RESULT_OK && data != null) {
      data.clipData?.let { clip -> for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { uris.add(it) } }
      data.data?.let { uris.add(it) }
    }
    io.execute {
      val files = JSArray()
      for (uri in uris) describeFile(uri, persisted = keepAccess(uri))?.let { files.put(it) }
      invoke.resolve(JSObject().apply { put("files", files) })
    }
  }

  @Command
  fun pickFolder(invoke: Invoke) {
    val previous = invoke.parseArgs(UriArgs::class.java).uri
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
      .addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION or
          Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
          Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
      )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, startFolder(previous))
    }
    startActivityForResult(invoke, intent, "folderPicked")
  }

  /** Opens the picker at the folder to reconnect, or at the camera folder for a new one. */
  private fun startFolder(previous: String): Uri {
    if (previous.isNotEmpty()) {
      val tree = Uri.parse(previous)
      return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    }
    return DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:DCIM")
  }

  @ActivityCallback
  private fun folderPicked(invoke: Invoke, result: ActivityResult) {
    val tree = result.data?.data
    if (result.resultCode != Activity.RESULT_OK || tree == null) {
      invoke.resolve(JSObject().apply { put("uri", null as String?) })
      return
    }
    val kept = keepAccess(tree)
    invoke.resolve(JSObject().apply {
      put("uri", if (kept) tree.toString() else null)
      put("name", TreeRules.displayPath(DocumentsContract.getTreeDocumentId(tree)))
    })
  }

  @Command
  fun releaseUri(invoke: Invoke) {
    val uri = Uri.parse(invoke.parseArgs(UriArgs::class.java).uri)
    val resolver = context.contentResolver
    val both = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    try {
      resolver.releasePersistableUriPermission(uri, both)
    } catch (_: SecurityException) {
      try {
        resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      } catch (_: SecurityException) {
        // It was not kept, so there is nothing to release.
      }
    }
    invoke.resolve()
  }

  private fun keepAccess(uri: Uri): Boolean {
    val resolver = context.contentResolver
    val both = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    return try {
      resolver.takePersistableUriPermission(uri, both)
      true
    } catch (_: SecurityException) {
      try {
        resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        true
      } catch (_: SecurityException) {
        false
      }
    }
  }

  private fun describeFile(uri: Uri, persisted: Boolean): JSObject? {
    val cursor = try {
      context.contentResolver.query(uri, null, null, null, null)
    } catch (_: RuntimeException) {
      null
    } ?: return null
    return cursor.use {
      if (!it.moveToFirst()) return@use null
      val name = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
      val size = it.getColumnIndex(OpenableColumns.SIZE)
      val modified = it.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
      JSObject().apply {
        put("uri", uri.toString())
        put("name", if (name >= 0) it.getString(name) else uri.lastPathSegment)
        put("size", if (size >= 0 && !it.isNull(size)) it.getLong(size) else 0L)
        put("modified", if (modified >= 0 && !it.isNull(modified)) it.getLong(modified) else 0L)
        put("mime", context.contentResolver.getType(uri).orEmpty())
        put("persisted", persisted)
      }
    }
  }

  // Folder Sync

  @Command
  fun listFolder(invoke: Invoke) {
    val args = invoke.parseArgs(ListFolderArgs::class.java)
    io.execute {
      val answer = JSObject()
      try {
        val listing = FolderTree.list(context.contentResolver, Uri.parse(args.uri))
        answer.put("status", "ok")
        answer.put("complete", listing.isComplete)
        answer.put("skipped", listing.skipped)
        answer.put("signature", listing.signature)
        val files = JSArray()
        for (file in listing.files) {
          files.put(JSArray().put(file.path).put(file.uri.toString()).put(file.size).put(file.modified))
        }
        answer.put("files", files)
        if (args.watch) watch(args.uri, listing.directories)
      } catch (e: FolderUnavailableException) {
        answer.put("status", if (e.reason == FolderUnavailableException.Reason.PERMISSION) "permission" else "missing")
      }
      invoke.resolve(answer)
    }
  }

  private fun watch(tree: String, directories: List<TreeDirectory>) {
    watcher.watch(tree, directories) { complete ->
      activity.runOnUiThread {
        TransferRuntime.emit("folder-watch") {
          put("uri", tree)
          put("complete", complete)
        }
      }
    }
  }

  /** The folders to check when the page is not running. An empty list turns the checks off. */
  @Command
  fun setFolderChecks(invoke: Invoke) {
    val folders = invoke.parseArgs(FoldersArgs::class.java).folders
    TransferStore.setFolders(context, folders.map { CheckedFolder(it.id, it.uri, it.signature) })
    BackgroundJobs.updateFolderChecks(context)
    watcher.keepOnly(folders.map { it.uri }.toSet())
    invoke.resolve()
  }

  @Command
  fun thumbnail(invoke: Invoke) {
    val args = invoke.parseArgs(ThumbnailArgs::class.java)
    io.execute {
      val jpeg = MediaThumbnails.create(context, Uri.parse(args.uri), args.mime)
      invoke.resolve(JSObject().apply {
        put("jpeg", jpeg?.let { Base64.encodeToString(it, Base64.NO_WRAP) })
      })
    }
  }

  /** Creates a download file in a folder the user already granted. Never replaces an existing name. */
  @Command
  fun createMappedDownload(invoke: Invoke) {
    val args = invoke.parseArgs(CreateDownloadArgs::class.java)
    io.execute {
      try {
        val uri = createUniqueDocument(Uri.parse(args.tree), args.name, args.mime.ifBlank { "application/octet-stream" })
        invoke.resolve(JSObject().apply { put("uri", uri.toString()) })
      } catch (e: Exception) {
        invoke.reject(e.message ?: "create-failed")
      }
    }
  }

  /** Stores the recents privacy preference. Transfers are not paused. */
  @Command
  fun setBackgroundLock(invoke: Invoke) {
    val enabled = invoke.parseArgs(BackgroundLockArgs::class.java).enabled
    context.getSharedPreferences("teledrive", Context.MODE_PRIVATE)
      .edit()
      .putBoolean("background_lock", enabled)
      .apply()
    invoke.resolve()
  }

  private fun createUniqueDocument(tree: Uri, requested: String, mime: String): Uri {
    val parentId = DocumentsContract.getTreeDocumentId(tree)
    val parent = DocumentsContract.buildDocumentUriUsingTree(tree, parentId)
    val safe = requested.replace(Regex("[\\\\/]"), "_").trim().ifEmpty { "download" }
    val existing = try {
      childNames(tree, parentId)
    } catch (_: Exception) {
      null
    }
    val name = if (existing == null) stampedName(safe) else uniqueName(existing, safe)
    return DocumentsContract.createDocument(context.contentResolver, parent, mime, name)
      ?: throw IllegalStateException("create-failed")
  }

  private fun childNames(tree: Uri, parentId: String): Set<String> {
    val names = HashSet<String>()
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId)
    val cursor: Cursor = context.contentResolver.query(
      children,
      arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
      null,
      null,
      null,
    ) ?: return names
    cursor.use {
      val index = it.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
      while (it.moveToNext()) {
        if (index >= 0) names.add(it.getString(index) ?: "")
      }
    }
    return names
  }

  private fun uniqueName(existing: Set<String>, name: String): String {
    if (name !in existing) return name
    val dot = name.lastIndexOf('.')
    val base = if (dot > 0) name.substring(0, dot) else name
    val ext = if (dot > 0) name.substring(dot) else ""
    var n = 2
    while ("$base ($n)$ext" in existing) n += 1
    return "$base ($n)$ext"
  }

  private fun stampedName(name: String): String {
    val dot = name.lastIndexOf('.')
    val base = if (dot > 0) name.substring(0, dot) else name
    val ext = if (dot > 0) name.substring(dot) else ""
    return "$base-${System.currentTimeMillis()}$ext"
  }
}
