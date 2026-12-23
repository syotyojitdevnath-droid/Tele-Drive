package com.teledrive.app

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document

/** Why a chosen folder cannot be read. */
class FolderUnavailableException(val reason: Reason, cause: Throwable? = null) : Exception(reason.name, cause) {
  enum class Reason { PERMISSION, MISSING }
}

class TreeFile(val path: String, val uri: Uri, val size: Long, val modified: Long)

class TreeDirectory(val uri: Uri, val modified: Long)

class TreeListing(
  val files: List<TreeFile>,
  val directories: List<TreeDirectory>,
  val signature: String,
  /** False when a subfolder could not be read or the limit was reached. Nothing may be concluded from gaps. */
  val isComplete: Boolean,
  val unreadable: Int,
  /** Files without content, which Telegram cannot store, and online-only documents. */
  val skipped: Int
)

/** Lists a folder the user picked with Android's folder picker. Read only: it never changes a file. */
object FolderTree {
  private const val MAX_FILES = 100_000
  private val COLUMNS = arrayOf(
    Document.COLUMN_DOCUMENT_ID,
    Document.COLUMN_DISPLAY_NAME,
    Document.COLUMN_MIME_TYPE,
    Document.COLUMN_SIZE,
    Document.COLUMN_LAST_MODIFIED,
    Document.COLUMN_FLAGS
  )

  private class Pending(val documentId: String, val path: String, val modified: Long)

  fun hasPermission(resolver: ContentResolver, tree: Uri): Boolean =
    resolver.persistedUriPermissions.any { it.isReadPermission && it.uri == tree }

  fun list(resolver: ContentResolver, tree: Uri, isCancelled: () -> Boolean = { false }): TreeListing {
    if (!hasPermission(resolver, tree)) throw FolderUnavailableException(FolderUnavailableException.Reason.PERMISSION)
    val files = ArrayList<TreeFile>()
    val directories = ArrayList<TreeDirectory>()
    val signature = TreeSignature()
    val queue = ArrayDeque<Pending>()
    queue.add(Pending(DocumentsContract.getTreeDocumentId(tree), "", 0L))
    var unreadable = 0
    var skipped = 0
    var limited = false

    while (queue.isNotEmpty() && !limited) {
      if (isCancelled()) return TreeListing(files, directories, "", false, unreadable, skipped)
      val directory = queue.removeFirst()
      val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, directory.documentId)
      val cursor = open(resolver, children, isRoot = directory.path.isEmpty())
      if (cursor == null) {
        unreadable++
        continue
      }
      directories.add(TreeDirectory(children, directory.modified))
      cursor.use {
        while (it.moveToNext()) {
          val id = it.getString(0) ?: continue
          val name = it.getString(1) ?: continue
          val path = TreeRules.join(directory.path, name) ?: continue
          val modified = if (it.isNull(4)) 0L else it.getLong(4)
          if (it.getString(2) == Document.MIME_TYPE_DIR) {
            if (!TreeRules.isIgnoredDirectory(name)) queue.add(Pending(id, path, modified))
            continue
          }
          // A virtual document, such as an online-only text document, has no bytes to upload.
          val isVirtual = !it.isNull(5) && it.getInt(5) and Document.FLAG_VIRTUAL_DOCUMENT != 0
          val size = if (it.isNull(3)) 0L else it.getLong(3)
          if (TreeRules.isIgnoredFile(name)) continue
          if (isVirtual || size <= 0L) {
            skipped++
            continue
          }
          if (files.size >= MAX_FILES) {
            limited = true
            break
          }
          files.add(TreeFile(path, DocumentsContract.buildDocumentUriUsingTree(tree, id), size, modified))
          signature.add(path, size, modified)
        }
      }
    }
    return TreeListing(files, directories, signature.toString(), unreadable == 0 && !limited, unreadable, skipped)
  }

  /** Opens one folder. Problems with the chosen folder itself are reported; a bad subfolder is skipped. */
  private fun open(resolver: ContentResolver, children: Uri, isRoot: Boolean): Cursor? {
    try {
      val cursor = resolver.query(children, COLUMNS, null, null, null)
      if (cursor != null || !isRoot) return cursor
    } catch (e: SecurityException) {
      if (isRoot) throw FolderUnavailableException(FolderUnavailableException.Reason.PERMISSION, e)
      return null
    } catch (e: RuntimeException) {
      // Providers report a missing folder with different runtime exceptions.
      if (isRoot) throw FolderUnavailableException(FolderUnavailableException.Reason.MISSING, e)
      return null
    }
    throw FolderUnavailableException(FolderUnavailableException.Reason.MISSING)
  }
}
