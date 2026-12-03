package org.srca.field

/** Hosts the Compose navigation and applies system-bar behavior for the field app. */
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import org.srca.field.data.EntryType
import org.srca.field.ui.entry.EntryWizardScreen
import org.srca.field.ui.home.HomeScreen
import org.srca.field.ui.login.LoginScreen
import org.srca.field.ui.theme.SrcaTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val container = (application as FieldApp).container
        setContent {
            SrcaTheme {
                FieldNav(container)
            }
        }
    }
}

private object Routes {
    const val LOGIN = "login"
    const val HOME = "home"
    const val ENTRY = "entry/{type}?uuid={uuid}"
}

@Composable
private fun FieldNav(container: AppContainer) {
    val nav = rememberNavController()
    val start = if (container.sessionStore.user() != null) Routes.HOME else Routes.LOGIN

    NavHost(navController = nav, startDestination = start) {
        composable(Routes.LOGIN) {
            LoginScreen(
                container = container,
                onSignedIn = {
                    nav.navigate(Routes.HOME) {
                        popUpTo(Routes.LOGIN) { inclusive = true }
                    }
                },
            )
        }
        composable(Routes.HOME) {
            HomeScreen(
                container = container,
                onRecord = { type -> nav.navigate("entry/${type.name}") },
                onEdit = { entry ->
                    val type = runCatching { EntryType.fromCode(entry.entryType) }
                        .getOrDefault(EntryType.VISIT)
                    nav.navigate("entry/${type.name}?uuid=${entry.clientUuid}")
                },
                onSignedOut = {
                    nav.navigate(Routes.LOGIN) {
                        popUpTo(0) { inclusive = true }
                    }
                },
            )
        }
        composable(
            route = Routes.ENTRY,
            arguments = listOf(
                navArgument("type") { type = NavType.StringType },
                navArgument("uuid") {
                    type = NavType.StringType
                    nullable = true
                    defaultValue = null
                },
            ),
        ) { backStackEntry ->
            val type = backStackEntry.arguments?.getString("type")
                ?.let { runCatching { EntryType.valueOf(it) }.getOrNull() }
                ?: EntryType.VISIT
            EntryWizardScreen(
                container = container,
                type = type,
                entryUuid = backStackEntry.arguments?.getString("uuid"),
                onDone = { nav.popBackStack() },
            )
        }
    }
}
