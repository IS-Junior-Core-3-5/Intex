package org.srca.field.ui.theme

/** Central Material theme, typography, and color definitions for the field app. */
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.srca.field.R

// Tokens mirrored from public/css/site.css: ocean blue, ink, light blue, and hibiscus gold.
// Archivo is the same self-hosted font used by the website.
val Ink = Color(0xFF12344A)
val Ink2 = Color(0xFF12344A)
val Paper = Color(0xFFFFFFFF)
val Gray = Color(0xFFDDF2FB) // site blue-lt, used for soft surfaces
val Line = Color(0x3D01407F) // rgb(1 64 127 / 24%)
val Blue = Color(0xFF01407F)
val BlueDark = Color(0xFF12344A)
val BlueLight = Color(0xFFDDF2FB)
val Gold = Color(0xFFF8B70B)
val Warn = Color(0xFFA23B12)
val WarnBg = Color(0xFFFBEDE7)
val Ok = Color(0xFF1E6B45)
val OkBg = Color(0xFFE7F2EC)

val Archivo = FontFamily(
    Font(R.font.archivo_regular, FontWeight.Normal),
    Font(R.font.archivo_semibold, FontWeight.SemiBold),
    Font(R.font.archivo_extrabold, FontWeight.ExtraBold),
)

private val Colors = lightColorScheme(
    primary = Blue,
    onPrimary = Paper,
    primaryContainer = BlueLight,
    onPrimaryContainer = BlueDark,
    secondary = Ink,
    onSecondary = Paper,
    tertiary = Gold,
    onTertiary = Ink,
    background = Paper,
    onBackground = Ink,
    surface = Paper,
    onSurface = Ink,
    surfaceVariant = BlueLight,
    onSurfaceVariant = Ink,
    outline = Line,
    error = Warn,
    onError = Paper,
)

private val AppTypography = Typography(
    displaySmall = TextStyle(
        fontFamily = Archivo,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 36.sp,
        lineHeight = 40.sp,
        letterSpacing = (-0.5).sp,
    ),
    headlineMedium = TextStyle(
        fontFamily = Archivo,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 26.sp,
        lineHeight = 30.sp,
        letterSpacing = (-0.2).sp,
    ),
    titleLarge = TextStyle(
        fontFamily = Archivo,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 20.sp,
        lineHeight = 26.sp,
    ),
    titleMedium = TextStyle(
        fontFamily = Archivo,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 17.sp,
        lineHeight = 22.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = Archivo,
        fontWeight = FontWeight.Normal,
        fontSize = 17.sp,
        lineHeight = 26.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = Archivo,
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 22.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = Archivo,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        lineHeight = 20.sp,
    ),
)

private val ZeroCorners = Shapes(
    extraSmall = RoundedCornerShape(0.dp),
    small = RoundedCornerShape(0.dp),
    medium = RoundedCornerShape(0.dp),
    large = RoundedCornerShape(0.dp),
    extraLarge = RoundedCornerShape(0.dp),
)

@Composable
fun SrcaTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = Colors,
        typography = AppTypography,
        shapes = ZeroCorners,
        content = content,
    )
}
