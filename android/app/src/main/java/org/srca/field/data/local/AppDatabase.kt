package org.srca.field.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import net.sqlcipher.database.SupportFactory

@Database(
    entities = [ProjectEntity::class, EntryEntity::class, PhotoEntity::class],
    version = 2,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun dao(): FieldDao

    companion object {
        @Volatile
        private var instance: AppDatabase? = null

        // Existing phones keep their saved entries when the edit feature adds the version column.
        private val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE entries ADD COLUMN serverVersion INTEGER")
            }
        }

        fun get(context: Context, passphrase: ByteArray): AppDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(context.applicationContext, AppDatabase::class.java, "srca-field.db")
                    // Room writes through SQLCipher, so the whole file (entries and photos) is encrypted.
                    .openHelperFactory(SupportFactory(passphrase))
                    .addMigrations(MIGRATION_1_2)
                    .build()
                    .also { instance = it }
            }
    }
}
