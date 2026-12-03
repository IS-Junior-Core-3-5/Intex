package org.srca.field.ui.entry

/** Owns report form state and validates entries before saving them locally. */
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.srca.field.AppContainer
import org.srca.field.data.EntryDraft
import org.srca.field.data.EntryType
import org.srca.field.data.SyncWorker
import org.srca.field.data.local.ProjectEntity
import org.srca.field.ui.entry.EntryViewModel.Step.NOTE
import org.srca.field.ui.entry.EntryViewModel.Step.NUMBERS
import org.srca.field.ui.entry.EntryViewModel.Step.PHOTOS
import org.srca.field.ui.entry.EntryViewModel.Step.WHERE
import org.srca.field.util.EncodedPhoto
import org.srca.field.util.ImageUtils
import java.time.LocalDate
import java.util.UUID

class EntryViewModel(
    private val container: AppContainer,
    private val type: EntryType,
    private val entryUuid: String? = null,
) : ViewModel() {

    enum class Step { WHERE, NUMBERS, PHOTOS, NOTE }

    data class DraftPhoto(val id: String, val bytes: ByteArray, val mimeType: String)

    data class State(
        val step: Int = 0,
        val projectId: Int? = null,
        val projectName: String = "",
        val date: LocalDate = LocalDate.now(),
        val latitude: Double? = null,
        val longitude: Double? = null,
        val locating: Boolean = false,
        val note: String = "",
        val peopleServed: String = "0",
        val employees: String = "",
        val hoursWorked: String = "",
        val monthlyRevenue: String = "",
        val photos: List<DraftPhoto> = emptyList(),
        val consentName: String = "",
        val consentMinor: Boolean = false,
        val guardianName: String = "",
        val existingPhotoCount: Int = 0,
        val editing: Boolean = false,
        val loading: Boolean = false,
        val error: String? = null,
        val saving: Boolean = false,
        val saved: Boolean = false,
    )

    val steps: List<Step> = buildList {
        add(WHERE)
        if (type == EntryType.PEOPLE || type == EntryType.BUSINESS) add(NUMBERS)
        add(PHOTOS)
        add(NOTE)
    }

    private val _state = MutableStateFlow(
        State(editing = entryUuid != null, loading = entryUuid != null),
    )
    val state: StateFlow<State> = _state.asStateFlow()

    val projects: StateFlow<List<ProjectEntity>> = container.repository.projects()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val entryType: EntryType get() = type
    val isEditing: Boolean get() = entryUuid != null

    init {
        if (entryUuid != null) {
            viewModelScope.launch {
                val entry = container.repository.entry(entryUuid)
                if (entry == null) {
                    _state.update {
                        it.copy(loading = false, error = "This entry is no longer on this phone.")
                    }
                } else {
                    _state.value = State(
                        projectId = entry.projectId,
                        projectName = entry.projectName,
                        date = runCatching { LocalDate.parse(entry.entryDate) }.getOrDefault(LocalDate.now()),
                        latitude = entry.latitude,
                        longitude = entry.longitude,
                        note = entry.note,
                        peopleServed = entry.peopleServed?.toString() ?: "0",
                        employees = entry.employees?.toString().orEmpty(),
                        hoursWorked = entry.hoursWorked?.toString().orEmpty(),
                        monthlyRevenue = entry.monthlyRevenue?.toString().orEmpty(),
                        consentName = entry.consentPersonName.orEmpty(),
                        consentMinor = entry.consentIsMinor,
                        guardianName = entry.consentGuardianName.orEmpty(),
                        existingPhotoCount = entry.photoCount,
                        editing = true,
                    )
                }
            }
        }
        if (container.network.online.value) {
            viewModelScope.launch { container.repository.refreshProjects() }
        }
    }

    fun hasLocationPermission(): Boolean = container.location.hasPermission()

    fun refreshProjects(force: Boolean = false) {
        viewModelScope.launch { container.repository.refreshProjects(force) }
    }

    fun captureLocation() {
        if (!container.location.hasPermission()) return
        viewModelScope.launch {
            _state.update { it.copy(locating = true) }
            val fix = container.location.current()
            _state.update {
                it.copy(
                    locating = false,
                    latitude = fix?.first ?: it.latitude,
                    longitude = fix?.second ?: it.longitude,
                )
            }
        }
    }

    fun setProject(project: ProjectEntity) = _state.update {
        it.copy(projectId = project.id, projectName = project.name, error = null)
    }

    fun setDate(date: LocalDate) = _state.update { it.copy(date = date, error = null) }
    fun setNote(value: String) = _state.update { it.copy(note = value, error = null) }
    fun setPeopleServed(value: String) = _state.update { it.copy(peopleServed = value, error = null) }
    fun setEmployees(value: String) = _state.update { it.copy(employees = value, error = null) }
    fun setHours(value: String) = _state.update { it.copy(hoursWorked = value, error = null) }
    fun setRevenue(value: String) = _state.update { it.copy(monthlyRevenue = value, error = null) }
    fun setConsentName(value: String) = _state.update { it.copy(consentName = value, error = null) }
    fun setConsentMinor(value: Boolean) = _state.update { it.copy(consentMinor = value, error = null) }
    fun setGuardianName(value: String) = _state.update { it.copy(guardianName = value, error = null) }

    fun addPhoto(uri: Uri) {
        viewModelScope.launch {
            val encoded = withContext(Dispatchers.IO) { ImageUtils.encodeForUpload(container.appContext, uri) }
            if (encoded == null) {
                _state.update { it.copy(error = "That photo could not be read. Try another one.") }
            } else {
                _state.update {
                    it.copy(
                        photos = it.photos + DraftPhoto(
                            id = UUID.randomUUID().toString(),
                            bytes = encoded.bytes,
                            mimeType = encoded.mimeType,
                        ),
                        error = null,
                    )
                }
            }
        }
    }

    fun removePhoto(id: String) = _state.update { s ->
        s.copy(photos = s.photos.filterNot { it.id == id })
    }

    /** Returns false when the caller should close the screen instead. */
    fun back(): Boolean {
        val current = _state.value
        if (current.step == 0) return false
        _state.update { it.copy(step = it.step - 1, error = null) }
        return true
    }

    fun next() {
        val current = _state.value
        val problem = validate(current)
        if (problem != null) {
            _state.update { it.copy(error = problem) }
            return
        }
        if (current.step < steps.lastIndex) {
            _state.update { it.copy(step = it.step + 1, error = null) }
        } else {
            save(current)
        }
    }

    private fun validate(s: State): String? {
        return when (steps[s.step]) {
            WHERE -> {
                if (s.projectId == null) "Choose a project."
                else if (s.date.isAfter(LocalDate.now())) "Choose today or an earlier date."
                else null
            }

            NUMBERS -> {
                if (type == EntryType.PEOPLE) {
                    val people = s.peopleServed.trim().toIntOrNull()
                    when {
                        s.peopleServed.isBlank() || people == null -> "Enter a whole number for people served."
                        people < 0 -> "People served cannot be negative."
                        else -> null
                    }
                } else {
                    val employees = optionalInt(s.employees)
                    val hours = optionalDouble(s.hoursWorked)
                    val revenue = optionalDouble(s.monthlyRevenue)
                    when {
                        employees is Invalid -> "People employed must be a whole number, or left blank."
                        hours is Invalid -> "Hours worked must be a number, or left blank."
                        revenue is Invalid -> "Revenue must be a number, or left blank."
                        (employees as? Valid)?.value?.let { it > 2_147_483_647 } == true -> "That staff count is too large."
                        (hours as? Valid)?.value?.let { it > 999_999.9 } == true -> "That hours figure is too large."
                        (revenue as? Valid)?.value?.let { it > 9_999_999_999.99 } == true -> "That revenue figure is too large."
                        (employees as? Valid)?.value?.let { it < 0 } == true -> "People employed cannot be negative."
                        (hours as? Valid)?.value?.let { it < 0 } == true -> "Hours worked cannot be negative."
                        (revenue as? Valid)?.value?.let { it < 0 } == true -> "Revenue cannot be negative."
                        else -> null
                    }
                }
            }

            PHOTOS -> {
                when {
                    type == EntryType.STORY && s.consentName.isBlank() ->
                        "A story needs the name of the person who agreed to share it."
                    s.consentMinor && s.consentName.isBlank() ->
                        "Enter the name of the person who agreed."
                    s.consentMinor && s.guardianName.isBlank() ->
                        "Enter the parent or guardian's name."
                    else -> null
                }
            }

            NOTE -> {
                if (type == EntryType.STORY && s.note.trim().length < 20) {
                    "Write at least a couple of sentences for the story."
                } else {
                    null
                }
            }
        }
    }

    private fun save(s: State) {
        viewModelScope.launch {
            _state.update { it.copy(saving = true, error = null) }
            val employees = (optionalInt(s.employees) as? Valid)?.value?.toInt()
            val hours = (optionalDouble(s.hoursWorked) as? Valid)?.value
            val revenue = (optionalDouble(s.monthlyRevenue) as? Valid)?.value
            val people = if (type == EntryType.PEOPLE) s.peopleServed.trim().toIntOrNull() ?: 0 else null

            val draft = EntryDraft(
                projectId = s.projectId ?: 0,
                projectName = s.projectName,
                entryType = type,
                entryDate = s.date,
                latitude = s.latitude,
                longitude = s.longitude,
                note = s.note,
                peopleServed = people,
                employees = employees,
                hoursWorked = hours,
                monthlyRevenue = revenue,
                consentPersonName = s.consentName.takeIf { it.isNotBlank() },
                consentIsMinor = s.consentMinor,
                consentGuardianName = s.guardianName.takeIf { it.isNotBlank() },
            )
            val photos = s.photos.map { EncodedPhoto(it.bytes, it.mimeType) }
            if (entryUuid != null) {
                if (!container.repository.update(entryUuid, draft, photos)) {
                    _state.update { it.copy(saving = false, error = "This entry is no longer on this phone.") }
                    return@launch
                }
            } else {
                container.repository.enqueue(draft, photos)
            }
            _state.update { it.copy(saving = false, saved = true) }
            SyncWorker.syncNow(container.appContext)
        }
    }

    private sealed interface NumberCheck
    private data class Valid(val value: Double?) : NumberCheck
    private data object Invalid : NumberCheck

    private fun optionalInt(raw: String): NumberCheck = when {
        raw.isBlank() -> Valid(null)
        raw.trim().toDoubleOrNull() == null -> Invalid
        else -> raw.trim().toIntOrNull()?.let { Valid(it.toDouble()) } ?: Invalid
    }

    private fun optionalDouble(raw: String): NumberCheck = when {
        raw.isBlank() -> Valid(null)
        else -> raw.trim().toDoubleOrNull()?.let { Valid(it) } ?: Invalid
    }
}
