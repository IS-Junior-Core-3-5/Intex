package org.srca.field.util

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import androidx.exifinterface.media.ExifInterface
import java.io.ByteArrayOutputStream

/** Bytes plus the MIME type the server should store. */
data class EncodedPhoto(val bytes: ByteArray, val mimeType: String)

/**
 * Shrinks a camera photo on the phone before it enters the outbox. Longest side 1280 px,
 * WebP quality 65, which is roughly a third smaller than the JPEG 70 the web app uses.
 * The server accepts `image/webp`; JPEG remains the fallback if a device cannot encode WebP.
 */
object ImageUtils {

    private const val WEBP_MIME = "image/webp"
    private const val JPEG_MIME = "image/jpeg"

    fun encodeForUpload(
        context: Context,
        uri: Uri,
        maxSide: Int = 1280,
        quality: Int = 65,
    ): EncodedPhoto? {
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sample = 1
        while (bounds.outWidth / sample > maxSide * 2 || bounds.outHeight / sample > maxSide * 2) {
            sample *= 2
        }

        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
            ?: return null

        val orientation = resolver.openInputStream(uri)?.use {
            ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        } ?: ExifInterface.ORIENTATION_NORMAL

        val rotated = rotate(decoded, orientation)
        if (rotated !== decoded) decoded.recycle()

        val scale = minOf(1f, maxSide.toFloat() / maxOf(rotated.width, rotated.height))
        val scaled = if (scale < 1f) {
            Bitmap.createScaledBitmap(
                rotated,
                (rotated.width * scale).toInt().coerceAtLeast(1),
                (rotated.height * scale).toInt().coerceAtLeast(1),
                true,
            ).also { if (it !== rotated) rotated.recycle() }
        } else {
            rotated
        }

        return try {
            val webp = compress(scaled, webpFormat(), quality)
            when {
                webp != null -> EncodedPhoto(webp, WEBP_MIME)
                else -> compress(scaled, Bitmap.CompressFormat.JPEG, 70)
                    ?.let { EncodedPhoto(it, JPEG_MIME) }
            }
        } finally {
            scaled.recycle()
        }
    }

    private fun webpFormat(): Bitmap.CompressFormat =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            @Suppress("DEPRECATION")
            Bitmap.CompressFormat.WEBP
        }

    private fun compress(bitmap: Bitmap, format: Bitmap.CompressFormat, quality: Int): ByteArray? =
        ByteArrayOutputStream().use { out ->
            if (!bitmap.compress(format, quality, out)) return null
            out.toByteArray().takeIf { it.isNotEmpty() }
        }

    private fun rotate(bitmap: Bitmap, orientation: Int): Bitmap {
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
            else -> return bitmap
        }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    }
}
