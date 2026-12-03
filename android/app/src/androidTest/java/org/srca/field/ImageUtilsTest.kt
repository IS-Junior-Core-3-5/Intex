package org.srca.field

/** Checks device image conversion, sizing, and supported upload formats. */
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.srca.field.util.ImageUtils
import java.io.File
import java.io.FileOutputStream

/** Runs on a device because Bitmap/WebP encoding is not available on the JVM. */
@RunWith(AndroidJUnit4::class)
class ImageUtilsTest {

    @Test
    fun photoIsDownscaledAndEncodedAsWebp() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val bitmap = Bitmap.createBitmap(1600, 1200, Bitmap.Config.ARGB_8888)
        Canvas(bitmap).drawColor(Color.rgb(30, 80, 160))
        val source = File(context.cacheDir, "image-utils-test.jpg")
        FileOutputStream(source).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 95, it) }
        bitmap.recycle()

        val encoded = ImageUtils.encodeForUpload(context, Uri.fromFile(source))
        source.delete()

        assertNotNull(encoded)
        assertEquals("image/webp", encoded!!.mimeType)
        assertEquals("RIFF", String(encoded.bytes, 0, 4, Charsets.US_ASCII))
        assertEquals("WEBP", String(encoded.bytes, 8, 4, Charsets.US_ASCII))

        val decoded = BitmapFactory.decodeByteArray(encoded.bytes, 0, encoded.bytes.size)
        assertTrue(decoded.width <= 1280 && decoded.height <= 1280)
        decoded.recycle()
    }
}
