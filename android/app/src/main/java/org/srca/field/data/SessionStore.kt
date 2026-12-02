package org.srca.field.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.srca.field.BuildConfig

/** Staff member signed in on this phone. Cached so the app opens offline. */
@Serializable
data class SessionUser(
    val userId: Int,
    val fullName: String,
    val email: String,
    val role: String,
) {
    val canRecord: Boolean get() = role == "admin" || role == "editor"
}

@Serializable
data class StoredCookie(
    val name: String,
    val value: String,
    val domain: String,
    val path: String,
    val expiresAt: Long,
    val secure: Boolean,
    val httpOnly: Boolean,
    val hostOnly: Boolean,
)

/**
 * Small encrypted key/value store for the server cookie, the cached user and the Room
 * passphrase. Backed by a Keystore master key, so a stolen phone cannot read it.
 */
class SessionStore(context: Context) {

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private val prefs: SharedPreferences = run {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "srca_session",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    var serverUrl: String
        get() = prefs.getString(KEY_SERVER, BuildConfig.DEFAULT_SERVER_URL) ?: BuildConfig.DEFAULT_SERVER_URL
        set(value) = prefs.edit().putString(KEY_SERVER, value).apply()

    fun user(): SessionUser? = prefs.getString(KEY_USER, null)?.let {
        runCatching { json.decodeFromString<SessionUser>(it) }.getOrNull()
    }

    fun saveUser(user: SessionUser?) {
        prefs.edit().apply {
            if (user == null) remove(KEY_USER) else putString(KEY_USER, json.encodeToString(user))
        }.apply()
    }

    fun cookies(): List<StoredCookie> = prefs.getString(KEY_COOKIES, null)?.let {
        runCatching { json.decodeFromString<List<StoredCookie>>(it) }.getOrNull()
    } ?: emptyList()

    fun saveCookies(cookies: List<StoredCookie>) {
        prefs.edit().putString(KEY_COOKIES, json.encodeToString(cookies)).apply()
    }

    /** Keeps the server address so the next sign-in is one tap. */
    fun clearSession() {
        prefs.edit().remove(KEY_USER).remove(KEY_COOKIES).apply()
    }

    private companion object {
        const val KEY_SERVER = "server_url"
        const val KEY_USER = "user"
        const val KEY_COOKIES = "cookies"
    }
}
