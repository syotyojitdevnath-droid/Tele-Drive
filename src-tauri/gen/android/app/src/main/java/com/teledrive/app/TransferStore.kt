package com.teledrive.app

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** A paired phone folder, as the background check needs it. No account or Telegram data is stored. */
data class CheckedFolder(val id: String, val uri: String, val signature: String)

/** Small facts that must survive the process, so a job can act when the page is gone. */
object TransferStore {
  private const val FILE = "teledrive_transfers"
  private const val PENDING = "pendingUploads"
  private const val LANGUAGE = "language"
  private const val FOLDERS = "folders"
  private const val NOTIFIED = "notifiedSignatures"

  private fun prefs(context: Context): SharedPreferences =
    context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  fun pendingUploads(context: Context): Int = prefs(context).getInt(PENDING, 0)

  fun setPendingUploads(context: Context, count: Int) {
    if (pendingUploads(context) == count) return
    // Written at once: the process can end without another chance to save.
    prefs(context).edit().putInt(PENDING, count).commit()
  }

  fun language(context: Context): String? = prefs(context).getString(LANGUAGE, null)

  fun setLanguage(context: Context, language: String) {
    prefs(context).edit().putString(LANGUAGE, language).apply()
  }

  fun folders(context: Context): List<CheckedFolder> = decodeFolders(prefs(context).getString(FOLDERS, null))

  fun setFolders(context: Context, folders: List<CheckedFolder>) {
    prefs(context).edit().putString(FOLDERS, encodeFolders(folders)).remove(NOTIFIED).apply()
  }

  /** The folder contents the user was already told about, so one change gives one notification. */
  fun notifiedSignature(context: Context): String? = prefs(context).getString(NOTIFIED, null)

  fun setNotifiedSignature(context: Context, signature: String) {
    prefs(context).edit().putString(NOTIFIED, signature).apply()
  }

  private fun encodeFolders(folders: List<CheckedFolder>): String {
    val out = JSONArray()
    for (folder in folders) {
      out.put(JSONObject().put("id", folder.id).put("uri", folder.uri).put("signature", folder.signature))
    }
    return out.toString()
  }

  private fun decodeFolders(json: String?): List<CheckedFolder> {
    if (json.isNullOrEmpty()) return emptyList()
    return try {
      val items = JSONArray(json)
      (0 until items.length()).mapNotNull { index ->
        val item = items.optJSONObject(index) ?: return@mapNotNull null
        val uri = item.optString("uri")
        if (uri.isEmpty()) null else CheckedFolder(item.optString("id"), uri, item.optString("signature"))
      }
    } catch (_: JSONException) {
      emptyList()
    }
  }
}
