package org.srca.field

/** Constructs and shares database, API, and repository dependencies across the app. */
import android.content.Context
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit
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
            // Field links are slow and photo uploads are the long part. The defaults (10 s
            // read/write) abort a healthy upload on a weak signal, so allow more time while
            // still giving up on a dead connection.
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .callTimeout(120, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build(),
        store = sessionStore,
    )

    val database = AppDatabase.get(appContext, DatabaseKey.get(appContext))
    val repository = EntryRepository(database, api, sessionStore)
    val syncEngine = SyncEngine(database, api)
    val network = NetworkMonitor(appContext)
    val location = LocationProvider(appContext)
}
