package org.srca.field

/** Confirms stored field reports survive supported Room schema upgrades. */
import android.content.Context
import androidx.room.Room
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteOpenHelper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import net.sqlcipher.database.SupportFactory
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.srca.field.data.local.AppDatabase

/** Existing phones must keep their queued entries and photos when the schema changes. */
@RunWith(AndroidJUnit4::class)
class MigrationTest {

    private val context: Context
        get() = InstrumentationRegistry.getInstrumentation().targetContext

    private val dbName = "migration-2-3-test.db"
    private val passphrase = "migration-test-passphrase".toByteArray()

    @Before
    fun clean() {
        context.deleteDatabase(dbName)
    }

    @After
    fun remove() {
        context.deleteDatabase(dbName)
    }

    @Test
    fun version2PhotosSurviveAsJpegUntilReplaced() {
        createVersion2Database()

        val db = Room.databaseBuilder(context, AppDatabase::class.java, dbName)
            .openHelperFactory(SupportFactory(passphrase.copyOf()))
            .addMigrations(AppDatabase.MIGRATION_1_2, AppDatabase.MIGRATION_2_3)
            .build()
        try {
            val entry = runBlocking { db.dao().entry(ENTRY_UUID) }
            assertEquals("Queued before the update", entry?.note)

            val photos = runBlocking { db.dao().unsentPhotos(ENTRY_UUID) }
            assertEquals(1, photos.size)
            assertArrayEquals(byteArrayOf(1, 2, 3), photos[0].bytes)
            // Null means "the old app made this", so SyncEngine uploads it as JPEG.
            assertNull(photos[0].mimeType)
        } finally {
            db.close()
        }
    }

    private fun createVersion2Database() {
        val configuration = SupportSQLiteOpenHelper.Configuration.builder(context)
            .name(dbName)
            .callback(object : SupportSQLiteOpenHelper.Callback(2) {
                override fun onCreate(db: SupportSQLiteDatabase) {
                    db.execSQL(
                        "CREATE TABLE IF NOT EXISTS `projects` (`id` INTEGER NOT NULL, " +
                            "`name` TEXT NOT NULL, `pillar` TEXT NOT NULL, `province` TEXT NOT NULL, " +
                            "PRIMARY KEY(`id`))",
                    )
                    db.execSQL(
                        "CREATE TABLE IF NOT EXISTS `entries` (`clientUuid` TEXT NOT NULL, " +
                            "`projectId` INTEGER NOT NULL, `projectName` TEXT NOT NULL, " +
                            "`entryType` TEXT NOT NULL, `entryDate` TEXT NOT NULL, `latitude` REAL, " +
                            "`longitude` REAL, `note` TEXT NOT NULL, `peopleServed` INTEGER, " +
                            "`employees` INTEGER, `hoursWorked` REAL, `monthlyRevenue` REAL, " +
                            "`consentPersonName` TEXT, `consentIsMinor` INTEGER NOT NULL, " +
                            "`consentGuardianName` TEXT, `status` TEXT NOT NULL, `error` TEXT, " +
                            "`serverEntryId` INTEGER, `serverVersion` INTEGER, `consentId` INTEGER, " +
                            "`photoCount` INTEGER NOT NULL, `createdAt` INTEGER NOT NULL, " +
                            "`syncedAt` INTEGER, PRIMARY KEY(`clientUuid`))",
                    )
                    db.execSQL(
                        "CREATE TABLE IF NOT EXISTS `photos` (`clientUuid` TEXT NOT NULL, " +
                            "`entryUuid` TEXT NOT NULL, `bytes` BLOB NOT NULL, `caption` TEXT, " +
                            "`sent` INTEGER NOT NULL, `createdAt` INTEGER NOT NULL, " +
                            "PRIMARY KEY(`clientUuid`), FOREIGN KEY(`entryUuid`) " +
                            "REFERENCES `entries`(`clientUuid`) ON UPDATE NO ACTION ON DELETE CASCADE )",
                    )
                    db.execSQL("CREATE INDEX IF NOT EXISTS `index_photos_entryUuid` ON `photos` (`entryUuid`)")
                }

                override fun onUpgrade(db: SupportSQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
            })
            .build()

        // SupportFactory clears the byte array it is given, so each opener gets its own copy.
        SupportFactory(passphrase.copyOf()).create(configuration).use { helper ->
            helper.writableDatabase.use { db ->
                db.execSQL(
                    "INSERT INTO entries (clientUuid, projectId, projectName, entryType, entryDate, " +
                        "note, consentIsMinor, status, photoCount, createdAt) " +
                        "VALUES (?, 1, 'Test project', 'visit', '2026-12-02', ?, 0, 'saved', 1, 0)",
                    arrayOf(ENTRY_UUID, "Queued before the update"),
                )
                db.execSQL(
                    "INSERT INTO photos (clientUuid, entryUuid, bytes, caption, sent, createdAt) " +
                        "VALUES (?, ?, ?, NULL, 0, 0)",
                    arrayOf(PHOTO_UUID, ENTRY_UUID, byteArrayOf(1, 2, 3)),
                )
            }
        }
    }

    private companion object {
        const val ENTRY_UUID = "0faf1b52-0f5f-4d8e-9c75-6f4f4f7a1a11"
        const val PHOTO_UUID = "0faf1b52-0f5f-4d8e-9c75-6f4f4f7a1a12"
    }
}
