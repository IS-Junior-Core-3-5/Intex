package org.srca.field

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.srca.field.data.PhotoPayload
import java.util.Base64

/** The field photo endpoint accepts a `data:` URL for JPEG, WebP and PNG. */
class PhotoPayloadTest {

    @Test
    fun `webp bytes round-trip through the photo data url`() {
        // 1x1 lossy WebP, the format the phone now uploads.
        val bytes = Base64.getDecoder().decode(
            "UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoEAAQAAkA4JaACdLoAA5gA/vDEC/8lP67vKLtc/xbSOhUaAAA=",
        )

        val uri = PhotoPayload.dataUri("image/webp", bytes)

        assertTrue(uri.startsWith("data:image/webp;base64,"))
        assertArrayEquals(bytes, Base64.getDecoder().decode(uri.substringAfter(',')))
    }
}
