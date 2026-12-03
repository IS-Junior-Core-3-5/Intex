package org.srca.field.data.remote

/** Retrofit service definitions matching the field API routes on the server. */
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.srca.field.data.SessionStore
import org.srca.field.data.SessionUser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

sealed interface ApiResult<out T> {
    data class Ok<T>(val value: T) : ApiResult<T>
    data class Failure(val code: Int, val error: String?) : ApiResult<Nothing>
}

@Serializable
data class LoginRequest(val email: String, val password: String)

@Serializable
data class UserDto(
    val user_id: Int,
    val full_name: String,
    val email: String,
    val role: String,
) {
    fun toSessionUser() = SessionUser(user_id, full_name, email, role)
}

@Serializable
data class LoginResponse(val user: UserDto)

/** Step 1 of sign-in: a correct password makes the server send a 6-digit code (HTTP 202). */
@Serializable
data class LoginStepResponse(val mfa_required: Boolean = false, val sent_to: String? = null)

@Serializable
data class VerifyRequest(val code: String)

@Serializable
data class ProjectDto(
    val id: Int,
    val name: String,
    val pillar: String = "",
    val province: String = "",
)

@Serializable
data class MetricsDto(
    val people_served: Int? = null,
    val employees: Int? = null,
    val hours_worked: Double? = null,
    val monthly_revenue: Double? = null,
)

@Serializable
data class ConsentDto(
    val person_name: String,
    val is_minor: Boolean = false,
    val guardian_name: String? = null,
)

@Serializable
data class EntryRequest(
    val client_uuid: String,
    val project_id: Int,
    val entry_type: String,
    val entry_date: String,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val note: String = "",
    val metrics: MetricsDto = MetricsDto(),
    val consent: ConsentDto? = null,
    // Reuses the existing consent record when an edit leaves the person's details unchanged.
    val consent_id: Long? = null,
    // Null means "this is a new local record". The field API treats a null base_version
    // as an idempotent retry, which is exactly what an offline outbox needs.
    val base_version: Int? = null,
)

@Serializable
data class EntryResponse(
    val entry_id: Long? = null,
    val status: String? = null,
    val consent_id: Long? = null,
    val version: Int? = null,
    val error: String? = null,
)

@Serializable
data class EntryVersionResponse(
    val entry_id: Long? = null,
    val version: Int? = null,
)

@Serializable
data class PhotoRequest(
    val client_uuid: String,
    val entry_uuid: String,
    val data: String,
    val caption: String? = null,
    val consent_id: Long? = null,
)

/** Thin JSON client for the existing /api/field endpoints. */
@OptIn(ExperimentalSerializationApi::class)
class FieldApi(
    private val client: OkHttpClient,
    private val store: SessionStore,
    private val json: Json = Json { ignoreUnknownKeys = true; encodeDefaults = true; explicitNulls = false },
) {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    /** Checks the password. On success the server sends a code; returns where it went (e.g. "phone ending 2345"). */
    suspend fun login(serverUrl: String, email: String, password: String): ApiResult<String> {
        val body = json.encodeToString(LoginRequest(email, password)).toRequestBody(jsonMedia)
        val request = Request.Builder().url(url(serverUrl, "/api/field/login")).post(body).build()
        return call(request) { json.decodeFromString<LoginStepResponse>(it).sent_to ?: "email" }
    }

    /** Step 2: sends the code. The session cookie from login() ties it to this phone. */
    suspend fun verifyCode(serverUrl: String, code: String): ApiResult<SessionUser> {
        val body = json.encodeToString(VerifyRequest(code)).toRequestBody(jsonMedia)
        val request = Request.Builder().url(url(serverUrl, "/api/field/verify")).post(body).build()
        return call(request) { json.decodeFromString<LoginResponse>(it).user.toSessionUser() }
    }

    suspend fun me(): ApiResult<SessionUser> {
        val request = Request.Builder().url(url(store.serverUrl, "/api/field/me")).get().build()
        return call(request) { json.decodeFromString<LoginResponse>(it).user.toSessionUser() }
    }

    suspend fun logout(): ApiResult<Unit> {
        val request = Request.Builder().url(url(store.serverUrl, "/api/field/logout")).post(EMPTY).build()
        return call(request) { Unit }
    }

    suspend fun projects(): ApiResult<List<ProjectDto>> {
        val request = Request.Builder().url(url(store.serverUrl, "/api/field/projects")).get().build()
        return call(request) { json.decodeFromString<List<ProjectDto>>(it) }
    }

    suspend fun postEntry(entry: EntryRequest): ApiResult<EntryResponse> {
        val body = json.encodeToString(entry).toRequestBody(jsonMedia)
        val request = Request.Builder().url(url(store.serverUrl, "/api/field/entries")).post(body).build()
        return call(request) { json.decodeFromString<EntryResponse>(it) }
    }

    suspend fun entryVersion(clientUuid: String): ApiResult<EntryVersionResponse> {
        val request = Request.Builder().url(url(store.serverUrl, "/api/field/entries/$clientUuid")).get().build()
        return call(request) { json.decodeFromString<EntryVersionResponse>(it) }
    }

    suspend fun postPhoto(photo: PhotoRequest): ApiResult<Unit> {
        val body = json.encodeToString(photo).toRequestBody(jsonMedia)
        val request = Request.Builder().url(url(store.serverUrl, "/api/field/photos")).post(body).build()
        return call(request) { Unit }
    }

    private suspend fun <T> call(request: Request, parse: (String) -> T): ApiResult<T> =
        withContext(Dispatchers.IO) {
            try {
                client.newCall(request).execute().use { response ->
                    val text = response.body?.string().orEmpty()
                    if (response.isSuccessful) {
                        ApiResult.Ok(parse(text))
                    } else {
                        ApiResult.Failure(response.code, errorOf(text))
                    }
                }
            } catch (e: Exception) {
                ApiResult.Failure(0, e.message)
            }
        }

    private fun errorOf(body: String): String? = runCatching {
        json.parseToJsonElement(body).jsonObject["error"]?.jsonPrimitive?.content
    }.getOrNull()

    private fun url(base: String, path: String) = base.trimEnd('/') + path

    private companion object {
        val EMPTY = ByteArray(0).toRequestBody(null)
    }
}
