package org.srca.field

/** Exercises repository and sync behavior against a local HTTP test server. */
import android.content.Context
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import net.sqlcipher.database.SupportFactory
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.srca.field.data.EntryDraft
import org.srca.field.data.EntryRepository
import org.srca.field.data.EntryType
import org.srca.field.data.PersistentCookieJar
import org.srca.field.data.SessionStore
import org.srca.field.data.SessionUser
import org.srca.field.data.SyncEngine
import org.srca.field.data.local.AppDatabase
import org.srca.field.data.remote.FieldApi
import org.srca.field.util.EncodedPhoto
import java.time.LocalDate
import java.util.Base64

/**
 * Exercises the real repository + sync engine against a local mock server. This is the
 * contract that decides how much data leaves the phone on a weak link.
 */
@RunWith(AndroidJUnit4::class)
class SyncDataUseTest {

    private lateinit var context: Context
    private lateinit var db: AppDatabase
    private lateinit var server: MockWebServer
    private lateinit var store: SessionStore
    private lateinit var repository: EntryRepository
    private lateinit var syncEngine: SyncEngine

    @Before
    fun setUp() {
        context = InstrumentationRegistry.getInstrumentation().targetContext
        context.deleteDatabase(DB_NAME)

        server = MockWebServer().apply { start() }
        store = SessionStore(context)
        // A new port also clears any cached project timestamp from an earlier test.
        store.serverUrl = server.url("/").toString()
        store.saveUser(SessionUser(1, "Field Staff", "field@srca.org", "editor"))

        val passphrase = "sync-data-use-test".toByteArray()
        db = Room.databaseBuilder(context, AppDatabase::class.java, DB_NAME)
            .openHelperFactory(SupportFactory(passphrase))
            .addMigrations(AppDatabase.MIGRATION_1_2, AppDatabase.MIGRATION_2_3)
            .build()

        val api = FieldApi(
            client = OkHttpClient.Builder().cookieJar(PersistentCookieJar(store)).build(),
            store = store,
        )
        repository = EntryRepository(db, api, store)
        syncEngine = SyncEngine(db, api)
    }

    @After
    fun tearDown() {
        db.close()
        server.shutdown()
        context.deleteDatabase(DB_NAME)
        store.clearSession()
    }

    @Test
    fun entryAndPhotoUseOneSmallRequestEach() {
        val webp = Base64.getDecoder().decode(
            "UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoEAAQAAkA4JaACdLoAA5gA/vDEC/8lP67vKLtc/xbSOhUaAAA=",
        )
        runBlocking {
            repository.enqueue(draft(), listOf(EncodedPhoto(webp, "image/webp")))
        }

        server.enqueue(json("""{"entry_id":7,"status":"created","version":1}"""))
        server.enqueue(json("""{"status":"saved"}"""))

        val report = runBlocking { syncEngine.sync() }
        assertEquals(1, report.sent)
        assertEquals(0, report.failed)
        assertEquals(0, report.waiting)

        val entryRequest = server.takeRequest()
        assertEquals("/api/field/entries", entryRequest.path)
        val entryBody = entryRequest.body.readUtf8()
        assertFalse("null defaults should be omitted", entryBody.contains("\"base_version\""))
        assertTrue("an entry stays well under 1 KB", entryBody.toByteArray().size < 1024)

        val photoRequest = server.takeRequest()
        assertEquals("/api/field/photos", photoRequest.path)
        val photoBody = photoRequest.body.readUtf8()
        assertTrue(photoBody.contains("\"data\":\"data:image/webp;base64,"))

        assertEquals(2, server.requestCount)
        assertEquals(0, runBlocking { repository.cachedProjectCount() })
    }

    @Test
    fun projectListIsDownloadedOncePerCacheWindowUnlessForced() {
        server.enqueue(json("""[{"id":1,"name":"Water","pillar":"Health","province":"Guadalcanal"}]"""))
        server.enqueue(
            json(
                """[{"id":2,"name":"School","pillar":"Education","province":"Malaita"},
                    {"id":3,"name":"Clinic","pillar":"Health","province":"Malaita"}]""",
            ),
        )

        val cached = runBlocking {
            repository.refreshProjects()
            repository.refreshProjects()
            assertEquals(1, server.requestCount)

            repository.refreshProjects(force = true)
            repository.projects().first().map { it.id }
        }

        assertEquals(2, server.requestCount)
        // A refresh replaces the list, so a retired project does not linger in the picker.
        assertEquals(setOf(2, 3), cached.toSet())
    }

    private fun draft() = EntryDraft(
        projectId = 1,
        projectName = "Water",
        entryType = EntryType.VISIT,
        entryDate = LocalDate.of(2026, 12, 2),
        latitude = -9.43,
        longitude = 159.95,
        note = "Water point working",
    )

    private fun json(body: String) = MockResponse()
        .setResponseCode(200)
        .setHeader("Content-Type", "application/json")
        .setBody(body)

    private companion object {
        const val DB_NAME = "sync-data-use-test.db"
    }
}
