package org.srca.field.data

import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl

/**
 * OkHttp cookie jar that persists session cookies in [SessionStore].
 * The server keeps the real session; this only holds the opaque session id.
 */
class PersistentCookieJar(private val store: SessionStore) : CookieJar {

    private val lock = Any()
    private val cookies: MutableList<Cookie> = store.cookies().mapNotNull { it.toCookie() }.toMutableList()

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        synchronized(lock) {
            for (cookie in cookies) {
                this.cookies.removeAll {
                    it.name == cookie.name && it.domain == cookie.domain && it.path == cookie.path
                }
                if (cookie.expiresAt > System.currentTimeMillis()) this.cookies.add(cookie)
            }
            persist()
        }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        synchronized(lock) {
            val now = System.currentTimeMillis()
            if (this.cookies.removeAll { it.expiresAt <= now }) persist()
            return this.cookies.filter { it.matches(url) }
        }
    }

    private fun persist() = store.saveCookies(cookies.map { it.toStored() })

    private fun Cookie.toStored() = StoredCookie(
        name = name,
        value = value,
        domain = domain,
        path = path,
        expiresAt = expiresAt,
        secure = secure,
        httpOnly = httpOnly,
        hostOnly = hostOnly,
    )

    private fun StoredCookie.toCookie(): Cookie? = runCatching {
        Cookie.Builder()
            .name(name)
            .value(value)
            .path(path)
            .expiresAt(expiresAt)
            .apply {
                if (secure) secure()
                if (httpOnly) httpOnly()
                if (hostOnly) hostOnlyDomain(domain) else domain(domain)
            }
            .build()
    }.getOrNull()
}
