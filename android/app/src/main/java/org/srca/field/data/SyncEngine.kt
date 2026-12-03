package org.srca.field.data

/** Uploads queued reports and photos, recording each result for safe retry behavior. */
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.srca.field.data.local.AppDatabase
import org.srca.field.data.local.EntryEntity
import org.srca.field.data.local.SyncStatus
import org.srca.field.data.remote.ApiResult
import org.srca.field.data.remote.ConsentDto
import org.srca.field.data.remote.EntryRequest
import org.srca.field.data.remote.FieldApi
import org.srca.field.data.remote.MetricsDto
import org.srca.field.data.remote.PhotoRequest

data class SyncReport(
    val sent: Int,
    val failed: Int,
    val waiting: Int,
    val signedOut: Boolean,
    val message: String?,
)

/**
 * Pushes the outbox in order, then each entry's photos. The same client UUID is re-sent on
 * retry, so a dropped connection never duplicates a record. Nothing leaves the encrypted
 * database until the server answers 2xx.
 */
class SyncEngine(
    private val db: AppDatabase,
    private val api: FieldApi,
) {
    private val dao = db.dao()

    // Foreground refresh, the manual job and the periodic job can all fire together. One run
    // at a time keeps a slow link from uploading the same photo twice.
    private val syncMutex = Mutex()

    suspend fun sync(): SyncReport = syncMutex.withLock {
        withContext(Dispatchers.IO) { syncLocked() }
    }

    private suspend fun syncLocked(): SyncReport {
        var sent = 0
        var failed = 0
        val pending = dao.pendingEntries()
        if (pending.isEmpty()) return SyncReport(0, 0, 0, false, null)

        for (entry in pending) {
            dao.setStatus(entry.clientUuid, SyncStatus.SENDING, null)

            // A phone that synced before version tracking has no stored version. Fetch it
            // before editing so the server can detect a simultaneous office change.
            var baseVersion = entry.serverVersion
            if (entry.serverEntryId != null && baseVersion == null) {
                when (val resolved = resolveBaseVersion(entry)) {
                    is ApiResult.Ok -> {
                        baseVersion = resolved.value
                        dao.setServerVersion(entry.clientUuid, resolved.value)
                    }
                    is ApiResult.Failure -> {
                        if (resolved.code == 401) {
                            dao.setStatus(entry.clientUuid, SyncStatus.SAVED, null)
                            return SyncReport(
                                sent = sent,
                                failed = failed,
                                waiting = dao.pendingCount(),
                                signedOut = true,
                                message = "Sign in again to send",
                            )
                        }
                        dao.setStatus(entry.clientUuid, SyncStatus.SAVED, friendlyError(resolved))
                        failed++
                        continue
                    }
                }
            }

            when (val result = api.postEntry(entry.toRequest(baseVersion))) {
                is ApiResult.Failure -> {
                    if (result.code == 401) {
                        dao.setStatus(entry.clientUuid, SyncStatus.SAVED, null)
                        return SyncReport(
                            sent = sent,
                            failed = failed,
                            waiting = dao.pendingCount(),
                            signedOut = true,
                            message = "Sign in again to send",
                        )
                    }
                    if (result.code == 403) {
                        dao.finishEntry(entry.clientUuid, SyncStatus.ERROR, "This account cannot record entries.", null)
                    } else {
                        dao.setStatus(entry.clientUuid, SyncStatus.SAVED, friendlyError(result))
                    }
                    failed++
                }

                is ApiResult.Ok -> {
                    val consentId = result.value.consent_id ?: entry.consentId
                    dao.markEntryAccepted(entry.clientUuid, result.value.entry_id, consentId, result.value.version)

                    var photosOk = true
                    var photoError: String? = null
                    for (photo in dao.unsentPhotos(entry.clientUuid)) {
                        val request = PhotoRequest(
                            client_uuid = photo.clientUuid,
                            entry_uuid = entry.clientUuid,
                            data = PhotoPayload.dataUri(
                                photo.mimeType ?: "image/jpeg",
                                photo.bytes,
                            ),
                            consent_id = consentId,
                        )
                        when (val photoResult = api.postPhoto(request)) {
                            is ApiResult.Ok -> {
                                // Clear the bytes only after the office confirms the photo.
                                dao.markPhotoSent(photo.clientUuid, ByteArray(0))
                            }
                            is ApiResult.Failure -> {
                                photosOk = false
                                photoError = friendlyError(photoResult)
                                break
                            }
                        }
                    }

                    if (photosOk) {
                        dao.finishEntry(entry.clientUuid, SyncStatus.SENT, null, System.currentTimeMillis())
                    } else {
                        // Keep the entry queued so the next sync retries only the photos.
                        dao.finishEntry(entry.clientUuid, SyncStatus.SAVED, photoError ?: "Photos waiting to send", null)
                        failed++
                    }
                    sent++
                }
            }
        }

        return SyncReport(
            sent = sent,
            failed = failed,
            waiting = dao.pendingCount(),
            signedOut = false,
            message = null,
        )
    }

    /**
     * Finds the version the office currently holds. The dedicated route is one request. A
     * server deployed before that route answers with its HTML 404 page; there, re-uploading
     * the entry with no base_version is an idempotent retry that changes nothing and returns
     * the stored version, so it works as a version probe.
     */
    private suspend fun resolveBaseVersion(entry: EntryEntity): ApiResult<Int> {
        return when (val result = api.entryVersion(entry.clientUuid)) {
            is ApiResult.Ok -> result.value.version?.let { ApiResult.Ok(it) }
                ?: ApiResult.Failure(0, "missing_version")
            is ApiResult.Failure -> {
                if (result.code == 404 && result.error == null) {
                    when (val probe = api.postEntry(entry.toRequest(null))) {
                        is ApiResult.Ok -> probe.value.version?.let { ApiResult.Ok(it) }
                            ?: ApiResult.Failure(0, "missing_version")
                        is ApiResult.Failure -> probe
                    }
                } else {
                    result
                }
            }
        }
    }

    private fun EntryEntity.toRequest(baseVersion: Int?) = EntryRequest(
        client_uuid = clientUuid,
        project_id = projectId,
        entry_type = entryType,
        entry_date = entryDate,
        latitude = latitude,
        longitude = longitude,
        note = note,
        metrics = MetricsDto(
            people_served = peopleServed,
            employees = employees,
            hours_worked = hoursWorked,
            monthly_revenue = monthlyRevenue,
        ),
        consent = consentPersonName?.let {
            ConsentDto(
                person_name = it,
                is_minor = consentIsMinor,
                guardian_name = if (consentIsMinor) consentGuardianName else null,
            )
        },
        consent_id = consentId,
        base_version = baseVersion,
    )

    private fun friendlyError(result: ApiResult.Failure): String = when (result.error) {
        "invalid_entry" -> "The office could not read this entry."
        "invalid_project" -> "That project is no longer active."
        "not_found" -> "The office no longer has this entry."
        "forbidden" -> "This account cannot edit that entry."
        "metric_out_of_range" -> "One of the numbers is too large."
        "image_too_large" -> "A photo is too large. Remove it and take another."
        "entry_not_synced_yet" -> "The entry did not reach the office first. It will retry."
        "unsupported_account_role" -> "This account is no longer available. Ask an admin for staff access."
        "too_many_attempts" -> "Too many attempts. Wait 15 minutes."
        null -> if (result.code == 0) "No connection. It will retry." else "Server error (${result.code})."
        else -> "Server error (${result.code}): ${result.error}"
    }
}
