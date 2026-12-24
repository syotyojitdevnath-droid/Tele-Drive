package com.teledrive.app

/** Rules for reading a phone folder that need no Android classes, so they can be tested on any computer. */
object TreeRules {
  private val IGNORED_DIRECTORIES = setOf(".git", "node_modules", ".thumbnails", ".trash", ".Trash")
  private val IGNORED_FILES = setOf(".ds_store", "thumbs.db", "desktop.ini", "ehthumbs.db", ".directory", ".nomedia")
  /** Names Android and browsers use for files that are still being written or were moved to the bin. */
  private val TEMPORARY_PREFIXES = listOf(".pending-", ".trashed-", "._")
  private val TEMPORARY_SUFFIXES = listOf(".tmp", ".bak", ".part", ".partial", ".crdownload", ".download", ".opdownload", "~")

  fun isIgnoredDirectory(name: String): Boolean = name in IGNORED_DIRECTORIES || name.startsWith(".trashed-")

  fun isIgnoredFile(name: String): Boolean {
    val lower = name.lowercase()
    return lower in IGNORED_FILES ||
      TEMPORARY_PREFIXES.any { lower.startsWith(it) } ||
      TEMPORARY_SUFFIXES.any { lower.endsWith(it) }
  }

  /** Joins a folder path and a name. Returns null for names that could point outside the folder. */
  fun join(parent: String, name: String): String? {
    if (name.isBlank() || name == "." || name == ".." || name.contains('/') || name.contains('\\')) return null
    if (name.any { it < ' ' || it == '\u007f' }) return null
    return if (parent.isEmpty()) name else "$parent/$name"
  }

  /** "primary:DCIM/Camera" becomes "DCIM/Camera". Other ids are shown as they are. */
  fun displayPath(treeDocumentId: String): String {
    val path = treeDocumentId.substringAfter(':', missingDelimiterValue = "")
    return path.ifEmpty { treeDocumentId }
  }
}

/**
 * A short fingerprint of a folder's files. It does not depend on the order they are listed in, and it
 * changes when a file is added, removed, renamed, resized or saved again.
 */
class TreeSignature {
  private var count = 0L
  private var sum = 0L
  private var mix = 0L

  fun add(path: String, size: Long, modified: Long) {
    var hash = FNV_OFFSET
    for (byte in path.toByteArray(Charsets.UTF_8)) hash = (hash xor (byte.toLong() and 0xff)) * FNV_PRIME
    hash = (hash xor size) * FNV_PRIME
    hash = (hash xor modified) * FNV_PRIME
    hash = hash xor (hash ushr 32)
    count++
    sum += hash
    mix = mix xor (hash * FNV_PRIME)
  }

  override fun toString(): String = "$count-${java.lang.Long.toHexString(sum)}-${java.lang.Long.toHexString(mix)}"

  private companion object {
    const val FNV_OFFSET = -3750763034362895579L
    const val FNV_PRIME = 1099511628211L
  }
}
