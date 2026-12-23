package com.teledrive.app

import android.content.ContentResolver
import android.database.ContentObserver
import android.database.Cursor
import android.net.Uri
import android.os.Handler
import android.os.HandlerThread
import android.provider.DocumentsContract.Document

/**
 * Notices new and changed files in paired folders while the app's process runs.
 *
 * Android's storage provider reports changes for a folder as long as a listing of it is open, so one
 * listing per folder is kept open. Providers that report nothing, very large trees and times when the
 * process is not running are covered by the regular checks.
 */
class FolderWatcher(private val resolver: ContentResolver, private val onChanged: (String) -> Unit) {
  private val thread = HandlerThread("teledrive-folders").apply { start() }
  private val handler = Handler(thread.looper)
  private val watches = HashMap<String, List<Cursor>>()
  private val announcements = HashMap<String, Runnable>()

  /**
   * Watches the folders of one tree and stops watching its previous ones. Calls `done` with true when
   * every folder of the tree is covered.
   */
  fun watch(tree: String, directories: List<TreeDirectory>, done: (Boolean) -> Unit) {
    handler.post {
      close(tree)
      val chosen = directories.sortedByDescending { it.modified }.take(MAX_FOLDERS)
      val open = chosen.mapNotNull { open(it.uri, tree) }
      watches[tree] = open
      done(open.size == directories.size)
    }
  }

  /** Stops watching every tree that is not in `trees`. */
  fun keepOnly(trees: Set<String>) {
    handler.post { (watches.keys - trees).forEach { close(it) } }
  }

  private fun open(directory: Uri, tree: String): Cursor? {
    val cursor = try {
      resolver.query(directory, arrayOf(Document.COLUMN_DOCUMENT_ID), null, null, null)
    } catch (_: RuntimeException) {
      null
    } ?: return null
    return try {
      cursor.registerContentObserver(object : ContentObserver(handler) {
        override fun onChange(selfChange: Boolean) = announce(tree)
      })
      cursor
    } catch (_: RuntimeException) {
      cursor.close()
      null
    }
  }

  /** Copying one file causes many signals, so they are collected for a moment. */
  private fun announce(tree: String) {
    announcements.remove(tree)?.let { handler.removeCallbacks(it) }
    val announcement = Runnable {
      announcements.remove(tree)
      if (watches.containsKey(tree)) onChanged(tree)
    }
    announcements[tree] = announcement
    handler.postDelayed(announcement, QUIET_MS)
  }

  private fun close(tree: String) {
    announcements.remove(tree)?.let { handler.removeCallbacks(it) }
    watches.remove(tree)?.forEach { it.close() }
  }

  private companion object {
    /** Each watched folder keeps a listing open in another process, so the number is limited. */
    const val MAX_FOLDERS = 64
    const val QUIET_MS = 1_500L
  }
}
