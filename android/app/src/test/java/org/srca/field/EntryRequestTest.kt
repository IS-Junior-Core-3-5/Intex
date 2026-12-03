package org.srca.field

/** Verifies local report fields serialize into the expected API request shape. */
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.srca.field.data.remote.ConsentDto
import org.srca.field.data.remote.EntryRequest
import org.srca.field.data.remote.MetricsDto

/**
 * The Android app and the Express field API agree on this JSON. If a field is renamed here,
 * change routes/field-api.js in the same commit.
 */
@OptIn(ExperimentalSerializationApi::class)
class EntryRequestTest {

    private val json = Json { encodeDefaults = true; explicitNulls = false }

    @Test
    fun `visit payload matches the field API`() {
        val request = EntryRequest(
            client_uuid = "5365e6aa-8dff-46b4-982b-acad3fffcb12",
            project_id = 7,
            entry_type = "visit",
            entry_date = "2026-12-01",
            latitude = -9.43123,
            longitude = 159.955,
            note = "Water point working",
            metrics = MetricsDto(),
        )

        val body = json.encodeToString(request)

        assertTrue(body.contains("\"client_uuid\":\"5365e6aa-8dff-46b4-982b-acad3fffcb12\""))
        assertTrue(body.contains("\"project_id\":7"))
        assertTrue(body.contains("\"entry_type\":\"visit\""))
        assertTrue(body.contains("\"entry_date\":\"2026-12-01\""))
        assertTrue(body.contains("\"latitude\":-9.43123"))
        // Null fields are omitted; the server treats a missing consent as "no consent record".
        assertFalse(body.contains("\"consent\""))
        assertFalse(body.contains("\"base_version\""))
    }

    @Test
    fun `story payload carries guardian consent for a minor`() {
        val request = EntryRequest(
            client_uuid = "5365e6aa-8dff-46b4-982b-acad3fffcb12",
            project_id = 2,
            entry_type = "story",
            entry_date = "2026-12-01",
            note = "A story long enough to pass the phone-side check.",
            consent = ConsentDto(person_name = "Ana", is_minor = true, guardian_name = "Ruth"),
        )

        val body = json.encodeToString(request)

        assertTrue(body.contains("\"entry_type\":\"story\""))
        assertEquals(true, body.contains("\"is_minor\":true"))
        assertTrue(body.contains("\"guardian_name\":\"Ruth\""))
    }

    @Test
    fun `business metrics use the server column names`() {
        val body = json.encodeToString(
            MetricsDto(employees = 4, hours_worked = 128.5, monthly_revenue = 2400.0),
        )
        assertTrue(body.contains("\"employees\":4"))
        assertTrue(body.contains("\"hours_worked\":128.5"))
        assertTrue(body.contains("\"monthly_revenue\":2400.0"))
        assertFalse(body.contains("people_served"))
    }
}
