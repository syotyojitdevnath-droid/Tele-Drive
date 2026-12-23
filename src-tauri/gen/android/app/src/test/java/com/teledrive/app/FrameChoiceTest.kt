package com.teledrive.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FrameChoiceTest {
  @Test
  fun `starts inside the video, not at its first frame`() {
    val times = FrameChoice.times(60_000)
    assertEquals(listOf(8_000L, 20_000L, 40_000L, 3_000L), times)
  }

  @Test
  fun `stays inside short videos`() {
    for (duration in listOf(501L, 900L, 1_200L, 3_000L)) {
      for (time in FrameChoice.times(duration)) assertTrue("$time in $duration", time in 0..duration - 250)
    }
    assertEquals(listOf(0L), FrameChoice.times(0))
    assertEquals(listOf(0L), FrameChoice.times(400))
  }

  @Test
  fun `recognises black frames`() {
    val black = IntArray(256) { 0xFF050505.toInt() }
    val night = IntArray(256) { 0xFF202020.toInt() }
    assertTrue(FrameChoice.isDark(black))
    assertFalse(FrameChoice.isDark(night))
    assertTrue(FrameChoice.isDark(IntArray(0)))
  }
}
