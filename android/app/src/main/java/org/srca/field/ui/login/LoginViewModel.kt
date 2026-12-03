package org.srca.field.ui.login

/** Holds sign-in form state and coordinates authentication with the repository. */
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.srca.field.AppContainer
import org.srca.field.data.SyncWorker
import org.srca.field.data.remote.ApiResult

class LoginViewModel(private val container: AppContainer) : ViewModel() {

    data class State(
        val serverUrl: String = "",
        val email: String = "",
        val password: String = "",
        val showServerField: Boolean = false,
        val loading: Boolean = false,
        val error: String? = null,
        val signedIn: Boolean = false,
        /** Set once the password is accepted and a code was sent; the screen then asks for the code. */
        val codeSentTo: String? = null,
        val code: String = "",
    )

    private val _state = MutableStateFlow(State(serverUrl = container.sessionStore.serverUrl))
    val state: StateFlow<State> = _state.asStateFlow()

    fun setServerUrl(value: String) = _state.update { it.copy(serverUrl = value, error = null) }
    fun setEmail(value: String) = _state.update { it.copy(email = value, error = null) }
    fun setPassword(value: String) = _state.update { it.copy(password = value, error = null) }
    fun toggleServerField() = _state.update { it.copy(showServerField = !it.showServerField) }
    fun setCode(value: String) = _state.update { it.copy(code = value.filter(Char::isDigit).take(6), error = null) }
    fun startOver() = _state.update { it.copy(codeSentTo = null, code = "", password = "", error = null) }

    /**
     * Absolute URL for a page that only exists on the staff website (password reset, account
     * request). Uses the address currently in the form, so it also works against a test server.
     */
    fun webUrl(path: String): String? = normalizeServerUrl(_state.value.serverUrl)?.let { base ->
        base + if (path.startsWith("/")) path else "/$path"
    }

    fun signIn() {
        val current = _state.value
        if (current.loading) return
        if (current.codeSentTo != null) return verifyCode(current)

        val server = normalizeServerUrl(current.serverUrl)
        if (server == null) {
            _state.update { it.copy(error = "Enter the site address, for example https://solomonrise.3-05.is404.net") }
            return
        }
        if (!current.email.contains('@')) {
            _state.update { it.copy(error = "Enter the email address you use for the staff site.") }
            return
        }
        if (current.password.isEmpty()) {
            _state.update { it.copy(error = "Enter your password.") }
            return
        }

        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            container.sessionStore.serverUrl = server
            when (val result = container.api.login(server, current.email.trim(), current.password)) {
                is ApiResult.Ok -> _state.update { it.copy(loading = false, codeSentTo = result.value, code = "") }
                is ApiResult.Failure -> _state.update {
                    it.copy(loading = false, error = messageFor(result))
                }
            }
        }
    }

    private fun verifyCode(current: State) {
        if (current.code.length != 6) {
            _state.update { it.copy(error = "Enter the 6-digit code we sent you.") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            when (val result = container.api.verifyCode(container.sessionStore.serverUrl, current.code)) {
                is ApiResult.Ok -> {
                    container.sessionStore.saveUser(result.value)
                    _state.update { it.copy(loading = false, signedIn = true) }
                    SyncWorker.syncNow(container.appContext)
                }
                is ApiResult.Failure -> _state.update {
                    val expired = result.error == "code_request_expired"
                    it.copy(
                        loading = false,
                        error = codeMessageFor(result),
                        codeSentTo = if (expired) null else it.codeSentTo,
                    )
                }
            }
        }
    }

    private fun codeMessageFor(result: ApiResult.Failure): String = when (result.error) {
        "code_wrong" -> "That code isn't right. Check the latest message and try again."
        "code_expired", "code_locked" -> "That code no longer works. Tap Start over to get a new one."
        "code_request_expired" -> "That took too long. Sign in again to get a new code."
        else -> messageFor(result)
    }

    private fun messageFor(result: ApiResult.Failure): String = when {
        result.code == 401 -> "That email and password don't match. Check both and try again."
        result.error == "account_pending" -> "Your account is waiting for an admin to approve it."
        result.error == "account_inactive" -> "This account is not active. Ask an SR&C admin for access."
        result.error == "code_not_sent" -> "We couldn't send your sign-in code. Try again in a few minutes."
        result.code == 429 -> "Too many attempts. Wait 15 minutes and try again."
        result.code == 0 -> "Could not reach the server. Check the address and your connection."
        result.code >= 500 -> "The server had a problem (${result.code}). Try again shortly."
        else -> "Sign-in failed (${result.code}). Try again."
    }

    private fun normalizeServerUrl(raw: String): String? {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return null
        val withScheme = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) trimmed else "https://$trimmed"
        val uri = runCatching { Uri.parse(withScheme) }.getOrNull() ?: return null
        if (uri.scheme != "http" && uri.scheme != "https") return null
        if (uri.host.isNullOrBlank()) return null
        return withScheme
    }
}
