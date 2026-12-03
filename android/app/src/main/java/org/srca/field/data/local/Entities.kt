package org.srca.field.data.local

/** Room table models for cached projects and reports waiting to sync. */
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

object SyncStatus {
    const val SAVED = "saved"       // on the phone, not confirmed by the office
    const val SENDING = "sending"
    const val SENT = "sent"         // entry and every photo confirmed by the office
    const val ERROR = "error"
}

@Entity(tableName = "projects")
data class ProjectEntity(
    @PrimaryKey val id: Int,
    val name: String,
    val pillar: String,
    val province: String,
)

@Entity(tableName = "entries")
data class EntryEntity(
    @PrimaryKey val clientUuid: String,
    val projectId: Int,
    val projectName: String,
    val entryType: String,
    val entryDate: String,
    val latitude: Double?,
    val longitude: Double?,
    val note: String,
    val peopleServed: Int?,
    val employees: Int?,
    val hoursWorked: Double?,
    val monthlyRevenue: Double?,
    val consentPersonName: String?,
    val consentIsMinor: Boolean,
    val consentGuardianName: String?,
    val status: String,
    val error: String?,
    val serverEntryId: Long?,
    // Version last confirmed by the office. Edits send this as base_version so a phone
    // edit cannot overwrite a change made on the web site.
    val serverVersion: Int? = null,
    val consentId: Long?,
    val photoCount: Int,
    val createdAt: Long,
    val syncedAt: Long?,
)

@Entity(
    tableName = "photos",
    foreignKeys = [
        ForeignKey(
            entity = EntryEntity::class,
            parentColumns = ["clientUuid"],
            childColumns = ["entryUuid"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
    indices = [Index("entryUuid")],
)
data class PhotoEntity(
    @PrimaryKey val clientUuid: String,
    val entryUuid: String,
    val bytes: ByteArray,
    // Null on photos queued before WebP support; SyncEngine uploads those as JPEG.
    val mimeType: String? = null,
    val caption: String?,
    val sent: Boolean,
    val createdAt: Long,
)
