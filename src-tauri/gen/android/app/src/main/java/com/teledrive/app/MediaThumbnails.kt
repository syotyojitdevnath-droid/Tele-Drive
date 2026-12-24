package com.teledrive.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.util.Size
import java.io.ByteArrayOutputStream
import java.io.IOException
import kotlin.math.max
import kotlin.math.min

/** Chooses the video frame for a preview. The page uses the same rules for files it reads itself. */
object FrameChoice {
  private const val DARK_LUMA = 10

  /** Moments to try, in milliseconds. Many videos fade in from black, so the first second is a last resort. */
  fun times(durationMs: Long): List<Long> {
    if (durationMs <= 500L) return listOf(0L)
    val latest = max(0L, durationMs - 250L)
    fun at(fraction: Double, least: Long, most: Long) =
      min(latest, min(most, max(least, (durationMs * fraction).toLong())))
    return listOf(at(0.15, 1_000, 8_000), at(0.4, 1_500, 20_000), at(0.7, 2_000, 40_000), at(0.05, 500, 4_000)).distinct()
  }

  /** True for frames that would look like a black rectangle. Pixels are packed ARGB values. */
  fun isDark(pixels: IntArray): Boolean {
    if (pixels.isEmpty()) return true
    var total = 0L
    for (pixel in pixels) {
      val red = pixel shr 16 and 0xff
      val green = pixel shr 8 and 0xff
      val blue = pixel and 0xff
      total += (red * 299 + green * 587 + blue * 114) / 1000
    }
    return total / pixels.size < DARK_LUMA
  }
}

/** Makes the small JPEG that is sent along with an upload, without loading the whole file. */
object MediaThumbnails {
  /** Telegram accepts previews up to 320 pixels and 200 KB. */
  private const val EDGE = 320
  private const val MAX_BYTES = 190 * 1024

  fun create(context: Context, uri: Uri, mime: String): ByteArray? = try {
    val picture = when {
      mime.startsWith("video/") -> videoFrame(context, uri)
      mime.startsWith("image/") -> picture(context, uri)
      else -> null
    }
    picture?.let { encode(it) }
  } catch (_: IOException) {
    null
  } catch (_: RuntimeException) {
    // Damaged or unsupported media. The upload goes on without a preview.
    null
  } catch (_: OutOfMemoryError) {
    null
  }

  private fun videoFrame(context: Context, uri: Uri): Bitmap? {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, uri)
      val duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
      var darkFrame: Bitmap? = null
      for (time in FrameChoice.times(duration)) {
        val frame = frameAt(retriever, time * 1_000L) ?: continue
        if (!isDark(frame)) return frame
        darkFrame = darkFrame ?: frame
      }
      return darkFrame
    } finally {
      try {
        retriever.release()
      } catch (_: IOException) {
        // Nothing left to clean up.
      }
    }
  }

  private fun frameAt(retriever: MediaMetadataRetriever, timeUs: Long): Bitmap? {
    val option = MediaMetadataRetriever.OPTION_CLOSEST_SYNC
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      retriever.getScaledFrameAtTime(timeUs, option, EDGE, EDGE)
    } else {
      retriever.getFrameAtTime(timeUs, option)
    }
  }

  private fun isDark(frame: Bitmap): Boolean {
    val small = Bitmap.createScaledBitmap(frame, 16, 16, true)
    val pixels = IntArray(16 * 16)
    small.getPixels(pixels, 0, 16, 0, 0, 16, 16)
    return FrameChoice.isDark(pixels)
  }

  private fun picture(context: Context, uri: Uri): Bitmap? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      try {
        return context.contentResolver.loadThumbnail(uri, Size(EDGE, EDGE), null)
      } catch (_: IOException) {
        // This provider makes no thumbnails, so the picture itself is read below.
      }
    }
    val resolver = context.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    val longest = max(bounds.outWidth, bounds.outHeight)
    if (longest <= 0) return null
    val options = BitmapFactory.Options().apply {
      inSampleSize = 1
      while (longest / (inSampleSize * 2) >= EDGE) inSampleSize *= 2
    }
    val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) } ?: return null
    val degrees = resolver.openInputStream(uri)?.use { rotation(ExifInterface(it)) } ?: 0
    if (degrees == 0) return decoded
    val turn = Matrix().apply { postRotate(degrees.toFloat()) }
    return Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, turn, true)
  }

  private fun rotation(exif: ExifInterface): Int =
    when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90
      ExifInterface.ORIENTATION_ROTATE_180 -> 180
      ExifInterface.ORIENTATION_ROTATE_270 -> 270
      else -> 0
    }

  private fun encode(source: Bitmap): ByteArray? {
    val longest = max(source.width, source.height)
    val scaled = if (longest <= EDGE) source else {
      val width = max(1, source.width * EDGE / longest)
      val height = max(1, source.height * EDGE / longest)
      Bitmap.createScaledBitmap(source, width, height, true)
    }
    for (quality in intArrayOf(82, 65, 45)) {
      val out = ByteArrayOutputStream()
      if (!scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)) return null
      if (out.size() <= MAX_BYTES) return out.toByteArray()
    }
    return null
  }
}
