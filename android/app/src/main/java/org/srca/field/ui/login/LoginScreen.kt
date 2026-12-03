package org.srca.field.ui.login

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import org.srca.field.AppContainer
import org.srca.field.ui.theme.Blue
import org.srca.field.ui.theme.BlueLight
import org.srca.field.ui.theme.Ink
import org.srca.field.ui.theme.Ink2
import org.srca.field.ui.theme.Paper
import org.srca.field.ui.theme.Warn
import org.srca.field.ui.theme.WarnBg

@Composable
fun LoginScreen(container: AppContainer, onSignedIn: () -> Unit) {
    val vm: LoginViewModel = viewModel(
        factory = viewModelFactory { initializer { LoginViewModel(container) } },
    )
    val state by vm.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var passwordVisible by rememberSaveable { mutableStateOf(false) }
    var linkError by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(state.signedIn) {
        if (state.signedIn) onSignedIn()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Paper)
            .verticalScroll(rememberScrollState()),
    ) {
        // Header block mirrors the website's blue brand header.
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Blue)
                .padding(horizontal = 24.dp, vertical = 32.dp),
        ) {
            Text(
                text = "SOLOMON RISE & CARE",
                color = Paper,
                fontSize = 12.sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = 1.5.sp,
            )
            Spacer(Modifier.height(8.dp))
            Text("Field app", style = MaterialTheme.typography.displaySmall, color = Paper)
            Spacer(Modifier.height(8.dp))
            Text(
                "Record projects and stories with no signal. Entries stay encrypted on this phone until the office receives them.",
                style = MaterialTheme.typography.bodyMedium,
                color = BlueLight,
            )
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp, vertical = 28.dp),
        ) {
            if (state.codeSentTo == null) {
                OutlinedTextField(
                    value = state.email,
                    onValueChange = vm::setEmail,
                    label = { Text("Email") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.extraSmall,
                    colors = fieldColors(),
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = state.password,
                    onValueChange = vm::setPassword,
                    label = { Text("Password") },
                    singleLine = true,
                    visualTransformation = if (passwordVisible) {
                        VisualTransformation.None
                    } else {
                        PasswordVisualTransformation()
                    },
                    trailingIcon = {
                        IconButton(onClick = { passwordVisible = !passwordVisible }) {
                            Icon(
                                imageVector = if (passwordVisible) {
                                    Icons.Filled.VisibilityOff
                                } else {
                                    Icons.Filled.Visibility
                                },
                                contentDescription = if (passwordVisible) "Hide password" else "Show password",
                                tint = Ink2,
                            )
                        }
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.extraSmall,
                    colors = fieldColors(),
                )

                Spacer(Modifier.height(8.dp))
                TextButton(onClick = vm::toggleServerField) {
                    Text(
                        if (state.showServerField) "Hide server address" else "Change server address",
                        color = Blue,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                if (state.showServerField) {
                    OutlinedTextField(
                        value = state.serverUrl,
                        onValueChange = vm::setServerUrl,
                        label = { Text("Server address") },
                        supportingText = { Text("Use the site address, e.g. https://solomonrise.3-05.is404.net") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                        modifier = Modifier.fillMaxWidth(),
                        shape = MaterialTheme.shapes.extraSmall,
                        colors = fieldColors(),
                    )
                }
            } else {
                Text(
                    "We sent a 6-digit code to your ${state.codeSentTo}. It expires in 10 minutes.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Ink,
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = state.code,
                    onValueChange = vm::setCode,
                    label = { Text("6-digit code") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.extraSmall,
                    colors = fieldColors(),
                )
                Spacer(Modifier.height(8.dp))
                TextButton(onClick = vm::startOver) {
                    Text("Start over (new code)", color = Blue, fontWeight = FontWeight.SemiBold)
                }
            }

            if (state.error != null) {
                Spacer(Modifier.height(12.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(WarnBg)
                        .padding(12.dp),
                ) {
                    Row(verticalAlignment = Alignment.Top) {
                        Icon(Icons.Default.Lock, contentDescription = null, tint = Warn, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(state.error!!, color = Warn, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }

            Spacer(Modifier.height(24.dp))
            Button(
                onClick = vm::signIn,
                enabled = !state.loading,
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = MaterialTheme.shapes.extraSmall,
                colors = ButtonDefaults.buttonColors(containerColor = Blue, contentColor = Paper),
            ) {
                if (state.loading) {
                    CircularProgressIndicator(color = Paper, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                } else {
                    Text(if (state.codeSentTo == null) "Continue" else "Sign in", style = MaterialTheme.typography.labelLarge)
                }
            }

            if (state.codeSentTo == null) {
                TextButton(
                    onClick = {
                        linkError = openSitePage(context, vm.webUrl("/admin/forgot-password"))
                    },
                    modifier = Modifier.fillMaxWidth(),
                    contentPadding = PaddingValues(0.dp),
                ) {
                    Text("Forgot your password?", color = Blue, fontWeight = FontWeight.SemiBold)
                }
            }
            if (linkError != null) {
                Spacer(Modifier.height(4.dp))
                Text(linkError!!, color = Warn, style = MaterialTheme.typography.bodyMedium)
            }

            Spacer(Modifier.height(20.dp))
            HorizontalDivider(color = Color(0x3D01407F), thickness = 1.dp)
            Spacer(Modifier.height(16.dp))
            Text(
                "Staff only.",
                style = MaterialTheme.typography.bodyMedium,
                color = Ink2,
            )
            Spacer(Modifier.height(4.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "New to SR&C?",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Ink2,
                )
                TextButton(
                    onClick = { linkError = openSitePage(context, vm.webUrl("/admin/register")) },
                    contentPadding = PaddingValues(horizontal = 6.dp),
                ) {
                    Text("Request an account", color = Blue, fontWeight = FontWeight.SemiBold)
                }
            }
            Text(
                "An admin approves every request.",
                style = MaterialTheme.typography.bodyMedium,
                color = Ink2,
            )
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Lock, contentDescription = null, tint = Ink2, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    "Local records are encrypted.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Ink2,
                )
            }
        }
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = Blue,
    unfocusedBorderColor = Color(0x3D01407F),
    focusedLabelColor = Blue,
    cursorColor = Blue,
)

/** Opens a staff-site page in the phone's browser; returns a message when it cannot. */
private fun openSitePage(context: Context, url: String?): String? {
    if (url == null) return "Enter the site address first, then try again."
    return try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        null
    } catch (_: ActivityNotFoundException) {
        "No web browser is installed on this phone."
    }
}
