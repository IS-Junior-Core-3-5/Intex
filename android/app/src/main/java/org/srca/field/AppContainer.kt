package org.srca.field

import android.content.Context
import okhttp3.OkHttpClient
import org.srca.field.data.EntryRepository
import org.srca.field.data.PersistentCookieJar
import org.srca.field.data.SessionStore
import org.srca.field.data.SyncEngine
import org.srca.field.data.local.AppDatabase
import org.srca.field.data.local.DatabaseKey
import org.srca.field.data.remote.FieldApi
import org.srca.field.util.LocationProvider
import org.srca.field.util.NetworkMonitor

/**
 * Hand-rolled dependency container. One instance lives on the Application, so the Room
 * database, cookie jar and network monitor are shared by every screen and the sync worker.
 */
class AppContainer(val appContext: Context) {

    val sessionStore = SessionStore(appContext)

    val api = FieldApi(
        client = OkHttpClient.Builder()
            .cookieJar(PersistentCookieJar(sessionStore))
            .build(),
        store = sessionStore,
    )

    val database = AppDatabase.get(appContext, DatabaseKey.get(appContext))
    val repository = EntryRepository(database, api)
    val syncEngine = SyncEngine(database, api)
    val network = NetworkMonitor(appContext)
    val location = LocationProvider(appContext)
}
