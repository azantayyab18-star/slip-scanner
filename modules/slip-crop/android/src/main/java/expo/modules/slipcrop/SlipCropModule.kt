package expo.modules.slipcrop

import android.graphics.*
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.math.*

class SlipCropModule : Module() {
  private val cache get() = requireNotNull(appContext.reactContext).cacheDir

  // Decode at preview or OCR resolution and apply EXIF before measuring corners.
  private fun decode(uri: String, limit: Int): Bitmap {
    val file = File(requireNotNull(Uri.parse(uri).path)).canonicalFile
    require(file.startsWith(cache.canonicalFile))
    if (Build.VERSION.SDK_INT >= 28) {
      return ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { decoder, info, _ ->
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val size = info.size
        val scale = min(1.0, limit.toDouble() / max(size.width, size.height))
        decoder.setTargetSize(max(1, (size.width * scale).roundToInt()), max(1, (size.height * scale).roundToInt()))
      }
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    options.inJustDecodeBounds = false
    while (max(options.outWidth, options.outHeight) > limit * options.inSampleSize.coerceAtLeast(1)) {
      options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
    }
    val bitmap = requireNotNull(BitmapFactory.decodeFile(file.path, options))
    val rotation = when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
      6 -> 90f
      8 -> 270f
      3 -> 180f
      else -> return bitmap
    }
    val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { setRotate(rotation) }, true)
    bitmap.recycle()
    return upright
  }

  override fun definition() = ModuleDefinition {
    Name("SlipCrop")

    AsyncFunction("thumbnail") { uri: String ->
      val source = decode(uri, 512)
      val thumb = Bitmap.createScaledBitmap(source, 256, 256, true)
      val pixels = IntArray(256 * 256)
      thumb.getPixels(pixels, 0, 256, 0, 0, 256, 256)
      if (thumb !== source) thumb.recycle()
      source.recycle()
      ByteArray(pixels.size) { i ->
        val c = pixels[i]
        ((Color.red(c) * 3 + Color.green(c) * 6 + Color.blue(c)) / 10).toByte()
      }
    }

    AsyncFunction("rectify") { uri: String, coordinates: List<Double> ->
      require(coordinates.size == 8 || coordinates.size == 16)
      val source = decode(uri, 3072)
      try {
        val quads = coordinates.chunked(8).map { q ->
          FloatArray(8) { i -> q[i].toFloat() * (if (i % 2 == 0) source.width else source.height) }
        }
        fun distance(q: FloatArray, a: Int, b: Int) = hypot(q[a] - q[b], q[a+1] - q[b+1])
        val widths = quads.map { max(distance(it, 0, 2), distance(it, 6, 4)).roundToInt() }
        val heights = quads.map { max(distance(it, 0, 6), distance(it, 2, 4)).roundToInt() }
        val gutter = 32
        val width = widths.sum() + gutter * (quads.size - 1)
        val height = heights.maxOrNull()!!
        require(width in 1..4096 && height in 1..4096)
        val output = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        try {
          val canvas = Canvas(output)
          canvas.drawColor(Color.WHITE)
          var left = 0f
          for ((i, q) in quads.withIndex()) {
            val right = left + widths[i]
            val bottom = heights[i].toFloat()
            val target = floatArrayOf(left, 0f, right, 0f, right, bottom, left, bottom)
            val mapping = Matrix()
            require(mapping.setPolyToPoly(q, 0, target, 0, 4))
            canvas.save()
            canvas.clipRect(left, 0f, right, bottom)
            canvas.drawBitmap(source, mapping, Paint(Paint.FILTER_BITMAP_FLAG))
            canvas.restore()
            left = right + gutter
          }
          val result = File.createTempFile("slip-", ".jpg", cache)
          result.outputStream().use { check(output.compress(Bitmap.CompressFormat.JPEG, 94, it)) }
          Uri.fromFile(result).toString()
        } finally { output.recycle() }
      } finally { source.recycle() }
    }
  }
}
