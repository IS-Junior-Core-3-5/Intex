package org.srca.field.data.local

/** Room queries for locally cached projects and queued field reports. */
import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface FieldDao {

    // ----- projects (cached so the picker works with no signal) -----
    @Query("SELECT * FROM projects ORDER BY province, name")
    fun observeProjects(): Flow<List<ProjectEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertProjects(projects: List<ProjectEntity>)

    @Query("DELETE FROM projects")
    suspend fun clearProjects()

    // Replace in one transaction so a crash cannot leave the picker empty.
    @Transaction
    suspend fun replaceProjects(projects: List<ProjectEntity>) {
        clearProjects()
        upsertProjects(projects)
    }

    @Query("SELECT COUNT(*) FROM projects")
    suspend fun projectCount(): Int

    // ----- entries -----
    @Query("SELECT * FROM entries ORDER BY createdAt DESC")
    fun observeEntries(): Flow<List<EntryEntity>>

    @Query("SELECT * FROM entries WHERE status != '${SyncStatus.SENT}' ORDER BY createdAt ASC")
    suspend fun pendingEntries(): List<EntryEntity>

    @Query("SELECT COUNT(*) FROM entries WHERE status != '${SyncStatus.SENT}'")
    suspend fun pendingCount(): Int

    @Query("SELECT * FROM entries WHERE clientUuid = :uuid")
    suspend fun entry(uuid: String): EntryEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertEntry(entry: EntryEntity)

    // UPDATE rather than REPLACE: replacing the row would cascade-delete its photos.
    @Update
    suspend fun updateEntry(entry: EntryEntity)

    @Query("UPDATE entries SET status = :status, error = :error WHERE clientUuid = :uuid")
    suspend fun setStatus(uuid: String, status: String, error: String?)

    // Only touch an entry that is still mid-sync. If the user edited it while this request was
    // in flight, the newer SAVED row wins and the next sync sends the edit.
    @Query(
        "UPDATE entries SET serverEntryId = :serverId, consentId = :consentId, error = NULL, " +
            "serverVersion = COALESCE(:version, serverVersion) WHERE clientUuid = :uuid AND status = '${SyncStatus.SENDING}'",
    )
    suspend fun markEntryAccepted(uuid: String, serverId: Long?, consentId: Long?, version: Int?)

    @Query("UPDATE entries SET serverVersion = :version WHERE clientUuid = :uuid")
    suspend fun setServerVersion(uuid: String, version: Int)

    @Query(
        "UPDATE entries SET status = :status, error = :error, syncedAt = :syncedAt " +
            "WHERE clientUuid = :uuid AND status = '${SyncStatus.SENDING}'",
    )
    suspend fun finishEntry(uuid: String, status: String, error: String?, syncedAt: Long?)

    @Query("UPDATE entries SET photoCount = (SELECT COUNT(*) FROM photos WHERE entryUuid = :uuid) WHERE clientUuid = :uuid")
    suspend fun refreshPhotoCount(uuid: String)

    // ----- photos (bytes live in the encrypted database) -----
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPhotos(photos: List<PhotoEntity>)

    @Query("SELECT * FROM photos WHERE entryUuid = :uuid AND sent = 0 ORDER BY createdAt")
    suspend fun unsentPhotos(uuid: String): List<PhotoEntity>

    @Query("UPDATE photos SET sent = 1, bytes = :empty WHERE clientUuid = :uuid")
    suspend fun markPhotoSent(uuid: String, empty: ByteArray)
}
