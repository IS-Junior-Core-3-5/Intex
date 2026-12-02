package org.srca.field.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface FieldDao {

    // ----- projects (cached so the picker works with no signal) -----
    @Query("SELECT * FROM projects ORDER BY province, name")
    fun observeProjects(): Flow<List<ProjectEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertProjects(projects: List<ProjectEntity>)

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

    @Query("UPDATE entries SET status = :status, error = :error WHERE clientUuid = :uuid")
    suspend fun setStatus(uuid: String, status: String, error: String?)

    @Query(
        "UPDATE entries SET serverEntryId = :serverId, consentId = :consentId, status = :status, error = NULL " +
            "WHERE clientUuid = :uuid",
    )
    suspend fun markEntryAccepted(uuid: String, serverId: Long?, consentId: Long?, status: String)

    @Query("UPDATE entries SET status = :status, error = :error, syncedAt = :syncedAt WHERE clientUuid = :uuid")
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
