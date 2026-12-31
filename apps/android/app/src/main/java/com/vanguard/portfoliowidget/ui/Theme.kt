package com.vanguard.portfoliowidget.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.sp

object OledColors {
    val Black = Color(0xFF000000)
    val Surface = Color(0xFF141416)
    val SurfaceHigh = Color(0xFF1E1E22)
    val Hairline = Color(0x1FFFFFFF)
    val Green = Color(0xFF30D158)
    val GreenSolid = Color(0xFF1F9D42)
    val GreenBg = Color(0x2630D158)
    val Red = Color(0xFFFF453A)
    val RedSolid = Color(0xFFD93025)
    val RedBg = Color(0x26FF453A)
    val TextPrimary = Color(0xFFFFFFFF)
    val TextSecondary = Color(0xFF98989D)
    val TextTertiary = Color(0xFF636366)
}

private val OledScheme = darkColorScheme(
    primary = OledColors.Green,
    onPrimary = OledColors.Black,
    background = OledColors.Black,
    onBackground = OledColors.TextPrimary,
    surface = OledColors.Surface,
    onSurface = OledColors.TextPrimary,
    surfaceVariant = OledColors.SurfaceHigh,
    onSurfaceVariant = OledColors.TextSecondary,
    error = OledColors.Red,
)

fun tabularStyle(base: TextStyle): TextStyle = base.copy(fontFeatureSettings = "tnum")

@Composable
fun VanguardOledTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = OledScheme,
        content = content,
    )
}
