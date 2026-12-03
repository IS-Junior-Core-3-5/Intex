package org.srca.field.data

import java.util.Base64

/** Builds the `data:` URL the field photo endpoint already accepts. */
object PhotoPayload {

    fun dataUri(mimeType: String, bytes: ByteArray): String =
        "data:$mimeType;base64," + Base64.getEncoder().encodeToString(bytes)
}
