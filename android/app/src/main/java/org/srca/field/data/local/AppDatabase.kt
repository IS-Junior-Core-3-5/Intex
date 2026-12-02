package org.srca.field.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import net.sqlcipher.database.SupportFactory

@Database(
    entities = [ProjectEntity::class, EntryEntity::class, PhotoEntity::class],
    version = 1,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun dao(): FieldDao

    companion object {
        @Volatile
        private var instance: AppDatabase? = null

        fun get(context: Context, passphrase: ByteArray): AppDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(context.applicationContext, AppDatabase::class.java, "srca-field.db")
                    // Room writes through SQLCipher, so the whole file (entries and photos) is encrypted.
                    .openHelperFactory(SupportFactory(passphrase))
                    .fallbackToDestructiveMigration()
                    .build()
                    .also { instance = it }
            }
    }
}
