package org.srca.field.data

/** Coordinates local report persistence, project caching, and sync scheduling. */
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.srca.field.data.local.AppDatabase
import org.srca.field.data.local.EntryEntity
import org.srca.field.data.local.PhotoEntity
import org.srca.field.data.local.ProjectEntity
import org.srca.field.data.local.SyncStatus
import org.srca.field.data.remote.ApiResult
import org.srca.field.data.remote.FieldApi
import org.srca.field.util.EncodedPhoto
import java.time.LocalDate
import java.util.UUID

enum class EntryType(val code: String) {
    VISIT("visit"),
    PEOPLE("people served"),
    BUSINESS("business metrics"),
    STORY("story");

    companion object {
        fun fromCode(code: String): EntryType = entries.first { it.code == code }
    }
}

data class EntryDraft(
    val projectId: Int,
    val projectName: String,
    val entryType: EntryType,
    val entryDate: LocalDate,
    val latitude: Double?,
    val longitude: Double?,
    val note: String,
    val peopleServed: Int? = null,
    val employees: Int? = null,
    val hoursWorked: Double? = null,
    val monthlyRevenue: Double? = null,
    val consentPersonName: String? = null,
    val consentIsMinor: Boolean = false,
    val consentGuardianName: String? = null,
)

class EntryRepository(
    private val db: AppDatabase,
    private val api: FieldApi,
    private val sessionStore: SessionStore,
) {
    private val dao = db.dao()
    private val projectRefresh = Mutex()

    fun entries(): Flow<List<EntryEntity>> = dao.observeEntries()
    fun projects(): Flow<List<ProjectEntity>> = dao.observeProjects()

    suspend fun entry(uuid: String): EntryEntity? = dao.entry(uuid)

    suspend fun cachedProjectCount(): Int = dao.projectCount()

    /**
     * Projects change rarely, so the phone keeps the cached list for 12 hours instead of
     * downloading it on every screen open or reconnect. An empty cache always fetches, and
     * the picker's refresh button passes [force] to fetch on demand.
     */
    suspend fun refreshProjects(force: Boolean = false): ApiResult<Unit> = projectRefresh.withLock {
        val now = System.currentTimeMillis()
        if (!force && dao.projectCount() > 0 && now - sessionStore.projectsFetchedAt < PROJECT_CACHE_MS) {
            return@withLock ApiResult.Ok(Unit)
        }
        when (val result = api.projects()) {
            is ApiResult.Ok -> {
                // Replace, not merge: a project retired by an admin must leave the picker.
                dao.replaceProjects(result.value.map { ProjectEntity(it.id, it.name, it.pillar, it.province) })
                sessionStore.projectsFetchedAt = now
                ApiResult.Ok(Unit)
            }
            is ApiResult.Failure -> result
        }
    }

    /**
     * Writes the entry and its photos to the encrypted database first. Only after both are
     * committed does the caller show "saved", so a force-quit cannot lose the record.
     */
    suspend fun enqueue(draft: EntryDraft, photos: List<EncodedPhoto>): String {
        val uuid = UUID.randomUUID().toString()
        val now = System.currentTimeMillis()
        dao.upsertEntry(
            EntryEntity(
                clientUuid = uuid,
                projectId = draft.projectId,
                projectName = draft.projectName,
                entryType = draft.entryType.code,
                entryDate = draft.entryDate.toString(),
                latitude = draft.latitude,
                longitude = draft.longitude,
                note = draft.note.trim(),
                peopleServed = draft.peopleServed,
                employees = draft.employees,
                hoursWorked = draft.hoursWorked,
                monthlyRevenue = draft.monthlyRevenue,
                consentPersonName = draft.consentPersonName?.trim()?.takeIf { it.isNotEmpty() },
                consentIsMinor = draft.consentIsMinor,
                consentGuardianName = draft.consentGuardianName?.trim()?.takeIf { it.isNotEmpty() },
                status = SyncStatus.SAVED,
                error = null,
                serverEntryId = null,
                consentId = null,
                photoCount = photos.size,
                createdAt = now,
                syncedAt = null,
            ),
        )
        if (photos.isNotEmpty()) {
            dao.upsertPhotos(
                photos.mapIndexed { index, photo ->
                    PhotoEntity(
                        clientUuid = UUID.randomUUID().toString(),
                        entryUuid = uuid,
                        bytes = photo.bytes,
                        mimeType = photo.mimeType,
                        caption = null,
                        sent = false,
                        createdAt = now + index,
                    )
                },
            )
        }
        return uuid
    }

    /**
     * Applies an edit to an entry already on the phone. Sent entries go back to SAVED so the
     * next sync sends the new version; photos already accepted by the office stay attached and
     * only newly added photos are queued.
     */
    suspend fun update(uuid: String, draft: EntryDraft, photos: List<EncodedPhoto>): Boolean {
        val existing = dao.entry(uuid) ?: return false
        val now = System.currentTimeMillis()
        val consentName = draft.consentPersonName?.trim()?.takeIf { it.isNotEmpty() }
        val guardianName = draft.consentGuardianName?.trim()?.takeIf { it.isNotEmpty() }
        val consentChanged = existing.consentPersonName != consentName ||
            existing.consentIsMinor != draft.consentIsMinor ||
            existing.consentGuardianName != guardianName

        // UPDATE (not REPLACE) so the entry's existing photo rows are not cascade-deleted.
        dao.updateEntry(
            existing.copy(
                projectId = draft.projectId,
                projectName = draft.projectName,
                entryType = draft.entryType.code,
                entryDate = draft.entryDate.toString(),
                latitude = draft.latitude,
                longitude = draft.longitude,
                note = draft.note.trim(),
                peopleServed = draft.peopleServed,
                employees = draft.employees,
                hoursWorked = draft.hoursWorked,
                monthlyRevenue = draft.monthlyRevenue,
                consentPersonName = consentName,
                consentIsMinor = draft.consentIsMinor,
                consentGuardianName = guardianName,
                status = SyncStatus.SAVED,
                error = null,
                // A changed person needs a fresh consent record; unchanged details reuse the old one.
                consentId = if (consentChanged) null else existing.consentId,
                photoCount = existing.photoCount + photos.size,
                syncedAt = null,
            ),
        )
        if (photos.isNotEmpty()) {
            dao.upsertPhotos(
                photos.mapIndexed { index, photo ->
                    PhotoEntity(
                        clientUuid = UUID.randomUUID().toString(),
                        entryUuid = uuid,
                        bytes = photo.bytes,
                        mimeType = photo.mimeType,
                        caption = null,
                        sent = false,
                        createdAt = now + index,
                    )
                },
            )
        }
        dao.refreshPhotoCount(uuid)
        return true
    }

    private companion object {
        const val PROJECT_CACHE_MS = 12 * 60 * 60 * 1000L
    }
}
