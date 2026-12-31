package com.vanguard.portfoliowidget.domain

import java.util.Locale
import kotlin.math.abs

object Formatters {
    private val MONTHS_SHORT = listOf("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")

    private fun groupThousands(intPart: String): String =
        intPart.replace(Regex("\\B(?=(\\d{3})+(?!\\d))"), ".")

    fun formatPercentES(value: Double, decimals: Int = 2, withSign: Boolean = true): String {
        val rounded = String.format(Locale.US, "%.${decimals}f", abs(value)).replace(".", ",")
        val sign = when {
            !withSign -> if (value < -0.0005) "-" else ""
            value > 0.0005 -> "+"
            value < -0.0005 -> "-"
            else -> ""
        }
        return "$sign$rounded%"
    }

    fun formatWeightES(ratio: Double, decimals: Int = 1): String {
        val pct = ratio * 100.0
        val rounded = String.format(Locale.US, "%.${decimals}f", pct).replace(".", ",")
        return "$rounded%"
    }

    fun formatEurES(value: Double, decimals: Int = 2, withSign: Boolean = false): String {
        val formatted = String.format(Locale.US, "%.${decimals}f", abs(value))
        val parts = formatted.split(".")
        val intGrouped = groupThousands(parts[0])
        val numberStr = if (decimals > 0 && parts.size > 1) "$intGrouped,${parts[1]}" else intGrouped
        val sign = when {
            withSign && value > 0.005 -> "+"
            value < -0.005 -> "-"
            else -> ""
        }
        return "$sign$numberStr €"
    }

    fun formatShortDateES(iso: String): String {
        val d = iso.take(10)
        val parts = d.split("-")
        if (parts.size != 3) return iso
        val day = parts[2].toIntOrNull() ?: return iso
        val monthIdx = (parts[1].toIntOrNull() ?: 1) - 1
        val month = MONTHS_SHORT.getOrElse(monthIdx) { "" }
        return "$day $month"
    }

    fun formatFullDateES(iso: String): String {
        val d = iso.take(10)
        val parts = d.split("-")
        if (parts.size != 3) return iso
        val year = parts[0]
        val day = parts[2].toIntOrNull() ?: return iso
        val monthIdx = (parts[1].toIntOrNull() ?: 1) - 1
        val month = MONTHS_SHORT.getOrElse(monthIdx) { "" }
        return "$day $month $year"
    }
}
