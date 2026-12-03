package org.srca.field

/** Application entry point that installs the shared dependency container. */
import android.app.Application
import org.srca.field.data.SyncWorker

class FieldApp : Application() {

    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        // SQLCipher ships native libraries; load them before Room opens the encrypted file.
        System.loadLibrary("sqlcipher")
        container = AppContainer(this)
        SyncWorker.schedulePeriodic(this)
    }
}
