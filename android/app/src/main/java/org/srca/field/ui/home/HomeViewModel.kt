package org.srca.field.ui.home

/** Loads the signed-in landing state and exposes pending offline report counts. */
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.srca.field.AppContainer
import org.srca.field.data.SessionUser
import org.srca.field.data.SyncReport
import org.srca.field.data.SyncWorker
import org.srca.field.data.local.EntryEntity
import org.srca.field.data.local.SyncStatus
import org.srca.field.data.remote.ApiResult

class HomeViewModel(private val container: AppContainer) : ViewModel() {

    data class State(
        val user: SessionUser? = null,
        val entries: List<EntryEntity> = emptyList(),
        val online: Boolean = false,
        val syncing: Boolean = false,
        val waiting: Int = 0,
        val projectCount: Int = 0,
        val message: String? = null,
        val signedOut: Boolean = false,
    )

    private val _state = MutableStateFlow(
        State(
            user = container.sessionStore.user(),
            online = container.network.online.value,
        ),
    )
    val state: StateFlow<State> = _state.asStateFlow()

    private var refreshing = false

    init {
        viewModelScope.launch {
            container.repository.entries().collect { entries ->
                _state.update {
                    it.copy(
                        entries = entries,
                        waiting = entries.count { entry -> entry.status != SyncStatus.SENT },
                    )
                }
            }
        }
        viewModelScope.launch {
            container.network.online.collect { online ->
                _state.update { it.copy(online = online) }
                if (online) refresh()
            }
        }
        viewModelScope.launch {
            _state.update { it.copy(projectCount = container.repository.cachedProjectCount()) }
        }
        refresh()
    }

    fun refresh() {
        if (refreshing) return
        refreshing = true
        viewModelScope.launch {
            try {
                _state.update { it.copy(syncing = true) }
                if (container.network.online.value) {
                    when (container.repository.refreshProjects()) {
                        is ApiResult.Ok -> Unit
                        is ApiResult.Failure -> Unit
                    }
                    val report = container.syncEngine.sync()
                    applyReport(report)
                }
                _state.update {
                    it.copy(
                        projectCount = container.repository.cachedProjectCount(),
                        syncing = false,
                    )
                }
            } finally {
                refreshing = false
                _state.update { it.copy(syncing = false) }
            }
        }
    }

    fun sendNow() {
        // One foreground attempt so the list updates immediately, plus a queued job in case
        // the user closes the app before the connection returns.
        SyncWorker.syncNow(container.appContext)
        refresh()
    }

    fun signOut(onDone: () -> Unit) {
        viewModelScope.launch {
            runCatching { container.api.logout() }
            // Unsent entries stay in the encrypted database; signing back in sends them.
            container.sessionStore.clearSession()
            onDone()
        }
    }

    private fun applyReport(report: SyncReport) {
        _state.update {
            it.copy(
                signedOut = report.signedOut,
                message = report.message ?: when {
                    report.sent > 0 && report.waiting == 0 -> "All entries sent to the office."
                    report.failed > 0 -> "${report.failed} still waiting. Tap Send now to retry."
                    else -> null
                },
            )
        }
    }
}
