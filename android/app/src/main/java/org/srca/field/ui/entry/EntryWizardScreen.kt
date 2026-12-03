package org.srca.field.ui.entry

/** Multi-step field report form, including optional photo capture and review. */
import android.Manifest
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.Place
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import org.srca.field.AppContainer
import org.srca.field.data.EntryType
import org.srca.field.data.local.ProjectEntity
import org.srca.field.ui.entry.EntryViewModel.Step
import org.srca.field.ui.theme.Blue
import org.srca.field.ui.theme.BlueLight
import org.srca.field.ui.theme.Gray
import org.srca.field.ui.theme.Ink
import org.srca.field.ui.theme.Ink2
import org.srca.field.ui.theme.Line
import org.srca.field.ui.theme.Paper
import org.srca.field.ui.theme.Warn
import org.srca.field.ui.theme.WarnBg
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.UUID

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EntryWizardScreen(
    container: AppContainer,
    type: EntryType,
    entryUuid: String? = null,
    onDone: () -> Unit,
) {
    val vm: EntryViewModel = viewModel(
        key = entryUuid ?: "new-${type.name}",
        factory = viewModelFactory { initializer { EntryViewModel(container, type, entryUuid) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val projects by vm.projects.collectAsStateWithLifecycle()
    val context = LocalContext.current

    // Saving is fire-and-forget: the entry is already encrypted on the phone, so return to the
    // list instead of stopping the user with a confirmation dialog.
    LaunchedEffect(state.saved) {
        if (state.saved) onDone()
    }

    val locationPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) vm.captureLocation()
    }
    LaunchedEffect(Unit) {
        // An existing entry keeps the location it was recorded at; only new entries start a fix.
        if (vm.isEditing) return@LaunchedEffect
        if (vm.hasLocationPermission()) vm.captureLocation()
        else locationPermission.launch(Manifest.permission.ACCESS_FINE_LOCATION)
    }

    var pendingFile by remember { mutableStateOf<File?>(null) }
    val takePicture = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        val file = pendingFile
        if (saved && file != null) {
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            vm.addPhoto(uri)
        }
        pendingFile = null
    }
    val pickPicture = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) vm.addPhoto(uri)
    }

    fun capture() {
        val dir = File(context.cacheDir, "captures").apply { mkdirs() }
        val file = File(dir, "photo_${UUID.randomUUID()}.jpg")
        pendingFile = file
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        takePicture.launch(uri)
    }

    Scaffold(containerColor = Paper) { inner ->
        if (state.loading) {
            Box(Modifier.fillMaxSize().padding(inner), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Blue)
            }
            return@Scaffold
        }
        Column(Modifier.fillMaxSize().padding(inner)) {
            WizardHeader(
                title = if (vm.isEditing) "Edit ${typeTitle(type)}" else typeTitle(type),
                step = state.step + 1,
                total = vm.steps.size,
                onBack = { if (!vm.back()) onDone() },
            )
            Column(
                Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
            ) {
                StepBar(state.step, vm.steps.size)
                Spacer(Modifier.height(16.dp))
                if (state.error != null) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .background(WarnBg)
                            .padding(12.dp),
                    ) {
                        Text(state.error!!, color = Warn, style = MaterialTheme.typography.bodyMedium)
                    }
                    Spacer(Modifier.height(12.dp))
                }

                when (vm.steps[state.step]) {
                    Step.WHERE -> WhereStep(state, projects, vm)
                    Step.NUMBERS -> NumbersStep(state, type, vm)
                    Step.PHOTOS -> PhotosStep(
                        state = state,
                        type = type,
                        vm = vm,
                        onCapture = ::capture,
                        onPick = { pickPicture.launch("image/*") },
                    )
                    Step.NOTE -> NoteStep(state, type, vm)
                }
            }
            Footer(
                isFirst = state.step == 0,
                isLast = state.step == vm.steps.lastIndex,
                isEditing = vm.isEditing,
                saving = state.saving,
                onBack = { if (!vm.back()) onDone() },
                onNext = vm::next,
            )
        }
    }

}

@Composable
private fun WizardHeader(title: String, step: Int, total: Int, onBack: () -> Unit) {
    Column(Modifier.fillMaxWidth().background(Blue)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Paper)
            }
            Column(Modifier.weight(1f)) {
                Text(title, color = Paper, style = MaterialTheme.typography.titleLarge)
                Text("Step $step of $total", color = BlueLight, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

@Composable
private fun StepBar(current: Int, total: Int) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        repeat(total) { index ->
            Box(
                Modifier
                    .weight(1f)
                    .height(4.dp)
                    .background(if (index <= current) Blue else Line),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun WhereStep(
    state: EntryViewModel.State,
    projects: List<ProjectEntity>,
    vm: EntryViewModel,
) {
    var expanded by remember { mutableStateOf(false) }
    var showDatePicker by remember { mutableStateOf(false) }
    val selected = projects.firstOrNull { it.id == state.projectId }

    Text("Which project is this for?", style = MaterialTheme.typography.titleLarge, color = Ink)
    Spacer(Modifier.height(12.dp))

    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = selected?.let { "${it.name} (${it.province})" }.orEmpty(),
            onValueChange = { },
            readOnly = true,
            label = { Text("Project or business") },
            placeholder = { Text("Choose a project") },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier.fillMaxWidth().menuAnchor(),
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            projects.forEach { project ->
                DropdownMenuItem(
                    text = { Text("${project.name} (${project.province})") },
                    onClick = {
                        vm.setProject(project)
                        expanded = false
                    },
                )
            }
        }
    }

    if (projects.isEmpty()) {
        Spacer(Modifier.height(8.dp))
        Text(
            "No projects are loaded. Connect to the internet, then load them.",
            style = MaterialTheme.typography.bodyMedium,
            color = Warn,
        )
    } else if (selected == null) {
        Spacer(Modifier.height(4.dp))
        Text("Search by province, then pick the project.", style = MaterialTheme.typography.bodyMedium, color = Ink2)
    }
    // The list is cached for 12 hours, so let staff fetch the current one on demand.
    TextButton(onClick = { vm.refreshProjects(force = true) }) {
        Text(if (projects.isEmpty()) "Load projects" else "Refresh project list", color = Blue)
    }

    Spacer(Modifier.height(16.dp))
    OutlinedButton(
        onClick = { showDatePicker = true },
        modifier = Modifier.fillMaxWidth().height(56.dp),
        border = BorderStroke(1.dp, Line),
        shape = MaterialTheme.shapes.extraSmall,
    ) {
        Icon(Icons.Default.CalendarMonth, contentDescription = null, tint = Blue, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(8.dp))
        Text("Date", color = Ink2)
        Spacer(Modifier.weight(1f))
        Text(
            state.date.format(DateTimeFormatter.ofPattern("d MMM yyyy", Locale.US)),
            color = Ink,
            fontWeight = FontWeight.Bold,
        )
    }

    Spacer(Modifier.height(16.dp))
    LocationNote(state, vm)

    if (showDatePicker) {
        val picker = rememberDatePickerState(
            initialSelectedDateMillis = state.date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
        )
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(onClick = {
                    picker.selectedDateMillis?.let { millis ->
                        vm.setDate(Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate())
                    }
                    showDatePicker = false
                }) { Text("Use this date", color = Blue) }
            },
            dismissButton = {
                TextButton(onClick = { showDatePicker = false }) { Text("Cancel", color = Ink2) }
            },
        ) {
            DatePicker(state = picker)
        }
    }
}

@Composable
private fun LocationNote(state: EntryViewModel.State, vm: EntryViewModel) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Default.Place, contentDescription = null, tint = if (state.latitude != null) Blue else Line, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(
            when {
                state.latitude != null && state.longitude != null ->
                    "Location saved: ${String.format(Locale.US, "%.5f", state.latitude)}, ${String.format(Locale.US, "%.5f", state.longitude)}"
                state.locating -> "Getting your location…"
                else -> "Location not saved. You can carry on."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = Ink2,
        )
        if (!state.locating && state.latitude == null) {
            TextButton(onClick = vm::captureLocation) { Text("Try again", color = Blue) }
        }
    }
}

@Composable
private fun NumbersStep(state: EntryViewModel.State, type: EntryType, vm: EntryViewModel) {
    if (type == EntryType.PEOPLE) {
        Text("How many people were served?", style = MaterialTheme.typography.titleLarge, color = Ink)
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(
                onClick = {
                    val n = (state.peopleServed.toIntOrNull() ?: 0) - 1
                    vm.setPeopleServed(n.coerceAtLeast(0).toString())
                },
                shape = MaterialTheme.shapes.extraSmall,
                modifier = Modifier.size(56.dp),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp),
            ) { Text("−", fontSize = 24.sp) }
            OutlinedTextField(
                value = state.peopleServed,
                onValueChange = { value -> vm.setPeopleServed(value.filter { it.isDigit() }) },
                singleLine = true,
                textStyle = MaterialTheme.typography.headlineMedium.copy(textAlign = TextAlign.Center),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
            )
            OutlinedButton(
                onClick = {
                    val n = (state.peopleServed.toIntOrNull() ?: 0) + 1
                    vm.setPeopleServed(n.toString())
                },
                shape = MaterialTheme.shapes.extraSmall,
                modifier = Modifier.size(56.dp),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp),
            ) { Text("+", fontSize = 24.sp) }
        }
        Spacer(Modifier.height(8.dp))
        Text(
            "Count everyone who was helped, including children.",
            style = MaterialTheme.typography.bodyMedium,
            color = Ink2,
        )
    } else {
        Text("Business numbers", style = MaterialTheme.typography.titleLarge, color = Ink)
        Spacer(Modifier.height(12.dp))
        NumberField(
            value = state.employees,
            onValueChange = vm::setEmployees,
            label = "People employed",
            hint = "Right now",
            whole = true,
        )
        NumberField(
            value = state.hoursWorked,
            onValueChange = vm::setHours,
            label = "Hours worked",
            hint = "This month, all staff",
        )
        NumberField(
            value = state.monthlyRevenue,
            onValueChange = vm::setRevenue,
            label = "Revenue this month",
            hint = "In Solomon dollars (SBD)",
        )
        Text(
            "Leave a box empty if you do not have that number.",
            style = MaterialTheme.typography.bodyMedium,
            color = Ink2,
        )
    }
}

@Composable
private fun NumberField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    hint: String,
    whole: Boolean = false,
) {
    OutlinedTextField(
        value = value,
        onValueChange = { raw ->
            onValueChange(raw.filter { it.isDigit() || (!whole && it == '.') })
        },
        label = { Text(label) },
        supportingText = { Text(hint) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = if (whole) KeyboardType.Number else KeyboardType.Decimal),
        modifier = Modifier.fillMaxWidth(),
    )
    Spacer(Modifier.height(8.dp))
}

@Composable
private fun PhotosStep(
    state: EntryViewModel.State,
    type: EntryType,
    vm: EntryViewModel,
    onCapture: () -> Unit,
    onPick: () -> Unit,
) {
    Text("Add photos", style = MaterialTheme.typography.titleLarge, color = Ink)
    Spacer(Modifier.height(4.dp))
    Text(
        "Optional. Photos are made smaller on this phone so they use less data.",
        style = MaterialTheme.typography.bodyMedium,
        color = Ink2,
    )
    if (state.existingPhotoCount > 0) {
        Spacer(Modifier.height(8.dp))
        Text(
            "${state.existingPhotoCount} ${if (state.existingPhotoCount == 1) "photo is" else "photos are"} " +
                "already saved with this entry. They stay attached; add more below if needed.",
            style = MaterialTheme.typography.bodyMedium,
            color = Ink2,
        )
    }
    Spacer(Modifier.height(12.dp))

    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(
            onClick = onCapture,
            modifier = Modifier.weight(1f),
            border = BorderStroke(1.dp, Line),
            shape = MaterialTheme.shapes.extraSmall,
        ) {
            Icon(Icons.Default.PhotoCamera, contentDescription = null, tint = Blue, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(6.dp))
            Text("Take photo", color = Ink)
        }
        OutlinedButton(
            onClick = onPick,
            modifier = Modifier.weight(1f),
            border = BorderStroke(1.dp, Line),
            shape = MaterialTheme.shapes.extraSmall,
        ) {
            Icon(Icons.Default.PhotoLibrary, contentDescription = null, tint = Blue, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(6.dp))
            Text("Choose photo", color = Ink)
        }
    }

    if (state.photos.isNotEmpty()) {
        Spacer(Modifier.height(12.dp))
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.photos.forEach { photo ->
                Box(Modifier.size(96.dp)) {
                    val bitmap = remember(photo.id) {
                        BitmapFactory.decodeByteArray(photo.bytes, 0, photo.bytes.size)?.asImageBitmap()
                    }
                    if (bitmap != null) {
                        Image(
                            bitmap = bitmap,
                            contentDescription = "Photo",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize().border(1.dp, Line),
                        )
                    }
                    IconButton(
                        onClick = { vm.removePhoto(photo.id) },
                        modifier = Modifier.align(Alignment.TopEnd).size(28.dp).background(Paper),
                    ) {
                        Icon(Icons.Default.Close, contentDescription = "Remove photo", tint = Warn, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
    }

    if (state.photos.isNotEmpty() || type == EntryType.STORY) {
        Spacer(Modifier.height(20.dp))
        HorizontalDivider(color = Line)
        Spacer(Modifier.height(16.dp))
        Text(
            if (type == EntryType.STORY) "Consent for this story" else "Consent for these photos",
            style = MaterialTheme.typography.titleMedium,
            color = Ink,
        )
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = state.consentName,
            onValueChange = vm::setConsentName,
            label = { Text("Name of the person who agreed") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(4.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = state.consentMinor, onCheckedChange = vm::setConsentMinor)
            Text(
                "A child is shown, so a parent or guardian agreed",
                style = MaterialTheme.typography.bodyMedium,
                color = Ink,
            )
        }
        if (state.consentMinor) {
            OutlinedTextField(
                value = state.guardianName,
                onValueChange = vm::setGuardianName,
                label = { Text("Parent or guardian's name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        Spacer(Modifier.height(8.dp))
        Text(
            "Without a name here, photos are kept for the office but never shown publicly.",
            style = MaterialTheme.typography.bodyMedium,
            color = Ink2,
        )
    }
}

@Composable
private fun NoteStep(state: EntryViewModel.State, type: EntryType, vm: EntryViewModel) {
    val isStory = type == EntryType.STORY
    Text(
        if (isStory) "Write the story" else "Anything else to note?",
        style = MaterialTheme.typography.titleLarge,
        color = Ink,
    )
    Spacer(Modifier.height(12.dp))
    OutlinedTextField(
        value = state.note,
        onValueChange = vm::setNote,
        label = { Text(if (isStory) "Story" else "Short note (optional)") },
        minLines = 6,
        modifier = Modifier.fillMaxWidth(),
    )
    Spacer(Modifier.height(12.dp))
    Box(
        Modifier
            .fillMaxWidth()
            .background(BlueLight)
            .padding(12.dp),
    ) {
        Text(
            if (state.editing) {
                "Your changes are saved on this phone and send to the office the next time you have signal. " +
                    "The office will review the updated entry again."
            } else {
                "Your entry is saved on this phone and sends to the office the next time you have signal. " +
                    "You can close the app safely."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = Ink,
        )
    }
}

@Composable
private fun Footer(
    isFirst: Boolean,
    isLast: Boolean,
    isEditing: Boolean,
    saving: Boolean,
    onBack: () -> Unit,
    onNext: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(Paper)
            .padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        OutlinedButton(
            onClick = onBack,
            modifier = Modifier.weight(1f).height(52.dp),
            border = BorderStroke(1.dp, Line),
            shape = MaterialTheme.shapes.extraSmall,
        ) { Text(if (isFirst) "Cancel" else "Back", color = Ink) }
        Button(
            onClick = onNext,
            enabled = !saving,
            modifier = Modifier.weight(1f).height(52.dp),
            shape = MaterialTheme.shapes.extraSmall,
            colors = ButtonDefaults.buttonColors(containerColor = Blue, contentColor = Paper),
        ) {
            if (saving) {
                CircularProgressIndicator(color = Paper, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
            } else {
                Text(
                    when {
                        !isLast -> "Next"
                        isEditing -> "Save changes"
                        else -> "Save entry"
                    },
                )
            }
        }
    }
}

private fun typeTitle(type: EntryType): String = when (type) {
    EntryType.VISIT -> "Project visit"
    EntryType.PEOPLE -> "People served"
    EntryType.BUSINESS -> "Business numbers"
    EntryType.STORY -> "Story"
}
