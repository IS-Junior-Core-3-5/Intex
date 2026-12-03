package org.srca.field.data.local

/** Room database definition and versioned schema migrations for field data. */
import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import net.sqlcipher.database.SupportFactory

@Database(
    entities = [ProjectEntity::class, EntryEntity::class, PhotoEntity::class],
    version = 3,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun dao(): FieldDao

    companion object {
        @Volatile
        private var instance: AppDatabase? = null

        // Existing phones keep their saved entries when the edit feature adds the version column.
        internal val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE entries ADD COLUMN serverVersion INTEGER")
            }
        }

        // WebP uploads need the MIME type next to the bytes. Existing queued photos keep null
        // and are uploaded as JPEG, which is what the previous app produced.
        internal val MIGRATION_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE photos ADD COLUMN mimeType TEXT")
            }
        }

        fun get(context: Context, passphrase: ByteArray): AppDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(context.applicationContext, AppDatabase::class.java, "srca-field.db")
                    // Room writes through SQLCipher, so the whole file (entries and photos) is encrypted.
                    .openHelperFactory(SupportFactory(passphrase))
                    .addMigrations(MIGRATION_1_2, MIGRATION_2_3)
                    .build()
                    .also { instance = it }
            }
    }
}
