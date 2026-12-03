package org.srca.field.ui.home

/** Main field-app screen with entry creation, sync status, and queued reports. */
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.TrendingUp
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import org.srca.field.AppContainer
import org.srca.field.data.EntryType
import org.srca.field.data.local.EntryEntity
import org.srca.field.data.local.SyncStatus
import org.srca.field.ui.theme.Blue
import org.srca.field.ui.theme.BlueLight
import org.srca.field.ui.theme.Gold
import org.srca.field.ui.theme.Gray
import org.srca.field.ui.theme.Ink
import org.srca.field.ui.theme.Ink2
import org.srca.field.ui.theme.Line
import org.srca.field.ui.theme.Ok
import org.srca.field.ui.theme.OkBg
import org.srca.field.ui.theme.Paper
import org.srca.field.ui.theme.Warn
import org.srca.field.ui.theme.WarnBg
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
fun HomeScreen(
    container: AppContainer,
    onRecord: (EntryType) -> Unit,
    onEdit: (EntryEntity) -> Unit,
    onSignedOut: () -> Unit,
) {
    val vm: HomeViewModel = viewModel(
        factory = viewModelFactory { initializer { HomeViewModel(container) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    var confirmSignOut by remember { mutableStateOf(false) }

    LaunchedEffect(state.signedOut) {
        if (state.signedOut) onSignedOut()
    }

    Scaffold(containerColor = Paper) { inner ->
        Column(Modifier.fillMaxSize().padding(inner)) {
            Header(
                name = state.user?.fullName ?: "Staff member",
                onSignOut = { confirmSignOut = true },
            )

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 32.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                item {
                    ConnectionBar(
                        online = state.online,
                        syncing = state.syncing,
                        waiting = state.waiting,
                        onSync = vm::sendNow,
                    )
                }

                if (state.message != null) {
                    item { Banner(state.message!!, BlueLight, Ink) }
                }

                if (state.user?.canRecord != false) {
                    item {
                        SectionHeading("Record something", "Choose what happened in the field.")
                    }
                    item {
                        Row(
                            Modifier.padding(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Tile(
                                title = "Project visit",
                                subtitle = "Notes, GPS, photos",
                                icon = Icons.Default.Place,
                                modifier = Modifier.weight(1f),
                                onClick = { onRecord(EntryType.VISIT) },
                            )
                            Tile(
                                title = "People served",
                                subtitle = "Count of people",
                                icon = Icons.Default.People,
                                modifier = Modifier.weight(1f),
                                onClick = { onRecord(EntryType.PEOPLE) },
                            )
                        }
                    }
                    item {
                        Row(
                            Modifier.padding(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Tile(
                                title = "Business numbers",
                                subtitle = "Staff, hours, revenue",
                                icon = Icons.AutoMirrored.Filled.TrendingUp,
                                modifier = Modifier.weight(1f),
                                onClick = { onRecord(EntryType.BUSINESS) },
                            )
                            Tile(
                                title = "Story",
                                subtitle = "Needs consent",
                                icon = Icons.Default.Edit,
                                modifier = Modifier.weight(1f),
                                onClick = { onRecord(EntryType.STORY) },
                            )
                        }
                    }
                } else {
                    item {
                        Banner(
                            "This account cannot record entries. Ask an admin to review your staff access.",
                            Gray,
                            Ink2,
                        )
                    }
                }

                if (state.projectCount == 0) {
                    item {
                        Banner(
                            "No projects are loaded yet. Connect to the internet and tap the sync button once.",
                            Gray,
                            Ink2,
                        )
                    }
                }

                val canEdit = state.user?.canRecord != false
                item {
                    SectionHeading(
                        "Waiting to send (${state.waiting})",
                        when {
                            state.waiting == 0 -> "Nothing waiting. Saved entries appear here until the office receives them."
                            canEdit -> "Use Edit this entry to fix a mistake before it sends."
                            else -> null
                        },
                    )
                }

                val waiting = state.entries.filter { it.status != SyncStatus.SENT }
                if (waiting.isEmpty()) {
                    item { EmptyLine("Nothing waiting.") }
                } else {
                    items(waiting, key = { it.clientUuid }) { entry ->
                        EntryRow(entry, editable = canEdit, onEdit = { onEdit(entry) })
                    }
                    item {
                        TextButton(onClick = vm::sendNow, modifier = Modifier.padding(horizontal = 8.dp)) {
                            Text("Send now", color = Blue, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                item {
                    SectionHeading(
                        "Sent to the office",
                        if (state.entries.any { it.status == SyncStatus.SENT }) {
                            "Received entries are read-only for now."
                        } else {
                            null
                        },
                    )
                }
                val sent = state.entries.filter { it.status == SyncStatus.SENT }
                if (sent.isEmpty()) {
                    item { EmptyLine("Nothing sent yet.") }
                } else {
                    items(sent, key = { it.clientUuid }) { entry ->
                        EntryRow(entry, editable = false, onEdit = {})
                    }
                }
            }
        }
    }

    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text("Sign out?") },
            text = {
                Text(
                    if (state.waiting > 0) {
                        "${state.waiting} ${if (state.waiting == 1) "entry is" else "entries are"} still on this phone. " +
                            "They stay encrypted and send after you sign in again."
                    } else {
                        "Your saved entries stay encrypted on this phone."
                    },
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmSignOut = false
                    vm.signOut(onSignedOut)
                }) { Text("Sign out", color = Warn) }
            },
            dismissButton = {
                TextButton(onClick = { confirmSignOut = false }) { Text("Stay signed in", color = Blue) }
            },
        )
    }
}

@Composable
private fun Header(name: String, onSignOut: () -> Unit) {
    Box(Modifier.fillMaxWidth().background(Blue)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 18.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "SOLOMON RISE & CARE",
                        color = Paper,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = 1.4.sp,
                    )
                    Text("Field app", color = Paper, style = MaterialTheme.typography.titleLarge)
                }
                TextButton(onClick = onSignOut) {
                    Text("Sign out", color = Paper, fontWeight = FontWeight.SemiBold)
                }
            }
            Text(name, color = BlueLight, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun ConnectionBar(online: Boolean, syncing: Boolean, waiting: Int, onSync: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(Paper)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .background(if (online) OkBg else WarnBg)
                .padding(horizontal = 10.dp, vertical = 4.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(8.dp)
                        .background(if (online) Ok else Warn),
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    when {
                        !online && waiting > 0 -> "Offline, $waiting saved"
                        !online -> "Offline"
                        waiting > 0 -> "Online, $waiting waiting"
                        else -> "Online, all sent"
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = Ink,
                )
            }
        }
        Spacer(Modifier.weight(1f))
        if (syncing) {
            CircularProgressIndicator(strokeWidth = 2.dp, color = Blue, modifier = Modifier.size(20.dp))
        } else {
            IconButton(onClick = onSync) {
                Icon(Icons.Default.Sync, contentDescription = "Send now", tint = Blue)
            }
        }
    }
}

@Composable
private fun SectionHeading(title: String, subtitle: String?) {
    Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 4.dp)) {
        Text(title, style = MaterialTheme.typography.titleLarge, color = Ink)
        if (subtitle != null) {
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = Ink2)
        }
    }
}

@Composable
private fun Tile(
    title: String,
    subtitle: String,
    icon: ImageVector,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    // Matches the website's field-app tile: solid blue, gold icon, dark bottom edge.
    Card(
        onClick = onClick,
        modifier = modifier.height(128.dp),
        colors = CardDefaults.cardColors(containerColor = Blue),
        shape = MaterialTheme.shapes.extraSmall,
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    ) {
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.weight(1f).fillMaxWidth().padding(12.dp)) {
                Column(
                    Modifier.fillMaxWidth().padding(end = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(icon, contentDescription = null, tint = Gold, modifier = Modifier.size(22.dp))
                    Column {
                        Text(title, style = MaterialTheme.typography.titleMedium, color = Paper)
                        Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = BlueLight)
                    }
                }
                Text(
                    "→",
                    color = Gold,
                    fontSize = 22.sp,
                    modifier = Modifier.align(Alignment.CenterEnd),
                )
            }
            Box(Modifier.fillMaxWidth().height(4.dp).background(Ink))
        }
    }
}

@Composable
private fun Banner(text: String, background: Color, content: Color) {
    Box(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .background(background)
            .padding(12.dp),
    ) {
        Text(text, style = MaterialTheme.typography.bodyMedium, color = content)
    }
}

@Composable
private fun EmptyLine(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium,
        color = Ink2,
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
    )
}

@Composable
private fun EntryRow(entry: EntryEntity, editable: Boolean, onEdit: () -> Unit) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .then(if (editable) Modifier.clickable(onClick = onEdit) else Modifier),
        colors = CardDefaults.cardColors(containerColor = Paper),
        border = BorderStroke(1.dp, Line),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp),
    ) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    entry.projectName,
                    style = MaterialTheme.typography.titleMedium,
                    color = Ink,
                    modifier = Modifier.weight(1f),
                )
                StatusChip(entry.status)
            }
            Spacer(Modifier.height(2.dp))
            Text(
                buildString {
                    append(typeLabel(entry.entryType))
                    append(", ")
                    append(prettyDate(entry.entryDate))
                    if (entry.photoCount > 0) {
                        append(", ")
                        append(entry.photoCount)
                        append(if (entry.photoCount == 1) " photo" else " photos")
                    }
                },
                style = MaterialTheme.typography.bodyMedium,
                color = Ink2,
            )
            if (entry.error != null) {
                Text(entry.error, style = MaterialTheme.typography.bodyMedium, color = Warn)
            }
            if (editable) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(
                        onClick = onEdit,
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    ) {
                        Icon(
                            Icons.Default.Edit,
                            contentDescription = null,
                            tint = Blue,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(Modifier.width(4.dp))
                        Text("Edit this entry", color = Blue, style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
        }
    }
}

@Composable
private fun StatusChip(status: String) {
    val (label, color) = when (status) {
        SyncStatus.SENT -> "Received by office" to Ok
        SyncStatus.SENDING -> "Sending" to Blue
        SyncStatus.ERROR -> "Needs a fix" to Warn
        else -> "Saved on phone" to Ink2
    }
    Box(
        Modifier
            .background(
                when (status) {
                    SyncStatus.SENT -> OkBg
                    SyncStatus.ERROR -> WarnBg
                    SyncStatus.SENDING -> BlueLight
                    else -> Gray
                },
            )
            .padding(horizontal = 8.dp, vertical = 3.dp),
    ) {
        Text(label, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = color)
    }
}

private fun typeLabel(code: String): String = when (code) {
    EntryType.VISIT.code -> "Project visit"
    EntryType.PEOPLE.code -> "People served"
    EntryType.BUSINESS.code -> "Business numbers"
    EntryType.STORY.code -> "Story"
    else -> code
}

private fun prettyDate(iso: String): String = runCatching {
    LocalDate.parse(iso).format(DateTimeFormatter.ofPattern("d MMM yyyy", Locale.US))
}.getOrDefault(iso)
