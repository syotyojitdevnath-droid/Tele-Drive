package com.teledrive.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TreeRulesTest {
  @Test
  fun `joins folder and file names`() {
    assertEquals("a.jpg", TreeRules.join("", "a.jpg"))
    assertEquals("Trip/Day 1/a.jpg", TreeRules.join("Trip/Day 1", "a.jpg"))
    assertEquals("ছবি/ঢাকা.jpg", TreeRules.join("ছবি", "ঢাকা.jpg"))
  }

  @Test
  fun `refuses names that could leave the folder`() {
    for (name in listOf("", " ", ".", "..", "a/b", "a\\b", "a\u0000b", "line\nbreak")) {
      assertNull("accepted <$name>", TreeRules.join("x", name))
    }
  }

  @Test
  fun `skips files that are still being written or were deleted`() {
    for (name in listOf(".pending-1766000000-VID.mp4", ".trashed-1766000000-IMG.jpg", "movie.mp4.part", "setup.crdownload", "a.TMP", "~", "notes~", "Thumbs.db", ".nomedia")) {
      assertTrue(name, TreeRules.isIgnoredFile(name))
    }
    for (name in listOf("IMG_0001.jpg", "part.pdf", "download.zip", "trashed.txt", "report.docx", ".hidden.txt")) {
      assertFalse(name, TreeRules.isIgnoredFile(name))
    }
  }

  @Test
  fun `skips cache folders only`() {
    assertTrue(TreeRules.isIgnoredDirectory(".thumbnails"))
    assertTrue(TreeRules.isIgnoredDirectory(".trashed-1766000000-Old"))
    assertFalse(TreeRules.isIgnoredDirectory("Camera"))
    assertFalse(TreeRules.isIgnoredDirectory("thumbnails"))
  }

  @Test
  fun `shows the readable part of a tree id`() {
    assertEquals("DCIM/Camera", TreeRules.displayPath("primary:DCIM/Camera"))
    assertEquals("Backup", TreeRules.displayPath("1A2B-3C4D:Backup"))
    assertEquals("primary:", TreeRules.displayPath("primary:"))
    assertEquals("opaque-id", TreeRules.displayPath("opaque-id"))
  }

  private fun signature(vararg files: Triple<String, Long, Long>) =
    TreeSignature().apply { files.forEach { (path, size, modified) -> add(path, size, modified) } }.toString()

  @Test
  fun `signature ignores order`() {
    val a = Triple("a.jpg", 10L, 100L)
    val b = Triple("sub/b.jpg", 20L, 200L)
    assertEquals(signature(a, b), signature(b, a))
  }

  @Test
  fun `signature changes with every kind of change`() {
    val a = Triple("a.jpg", 10L, 100L)
    val base = signature(a, Triple("b.jpg", 20L, 200L))
    val changed = listOf(
      signature(a),
      signature(a, Triple("b.jpg", 20L, 200L), Triple("c.jpg", 1L, 1L)),
      signature(a, Triple("renamed.jpg", 20L, 200L)),
      signature(a, Triple("b.jpg", 21L, 200L)),
      signature(a, Triple("b.jpg", 20L, 201L)),
      signature(a, a)
    )
    changed.forEach { assertNotEquals(base, it) }
    assertEquals(changed.size, changed.toSet().size)
  }

  @Test
  fun `signature tells many similar files apart`() {
    val seen = HashSet<String>()
    for (i in 0 until 5_000) seen.add(signature(Triple("IMG_$i.jpg", 1_000L + i, 1_766_000_000_000L + i)))
    assertEquals(5_000, seen.size)
  }
}
