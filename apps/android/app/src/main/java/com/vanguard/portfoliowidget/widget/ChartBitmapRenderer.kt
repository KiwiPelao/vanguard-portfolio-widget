package com.vanguard.portfoliowidget.widget

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import com.vanguard.portfoliowidget.domain.FundSparklinePoint
import com.vanguard.portfoliowidget.domain.PortfolioChartPoint

object ChartBitmapRenderer {

    private const val COLOR_GREEN = 0xFF30D158.toInt()
    private const val COLOR_RED = 0xFFFF453A.toInt()

    fun renderHeroChart(
        points: List<PortfolioChartPoint>,
        isPositive: Boolean,
        widthPx: Int = 640,
        heightPx: Int = 200,
    ): Bitmap {
        val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        if (points.size < 2) return bitmap

        val values = points.map { it.returnPct }
        val minVal = minOf(values.minOrNull() ?: 0.0, 0.0)
        val maxVal = maxOf(values.maxOrNull() ?: 0.0, 0.0)
        val span = (maxVal - minVal).takeIf { it > 0.0001 } ?: 1.0
        val padTop = 18f
        val padBottom = 16f
        val padRight = 14f
        val usableW = (widthPx - padRight).toFloat()
        val usableH = (heightPx - padTop - padBottom).toFloat()

        fun xAt(i: Int): Float = (i.toFloat() / (points.size - 1).coerceAtLeast(1)) * usableW
        fun yAt(v: Double): Float = padTop + ((maxVal - v) / span).toFloat() * usableH

        val accent = if (isPositive) COLOR_GREEN else COLOR_RED
        val accentRgb = Color.rgb(Color.red(accent), Color.green(accent), Color.blue(accent))

        // Dashed 0% baseline
        val zeroY = yAt(0.0)
        val dashPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = 0x33FFFFFF
            strokeWidth = 2f
            style = Paint.Style.STROKE
            pathEffect = DashPathEffect(floatArrayOf(8f, 8f), 0f)
        }
        canvas.drawLine(0f, zeroY, usableW, zeroY, dashPaint)

        // Smooth line path
        val linePath = Path()
        val coords = points.mapIndexed { i, p -> xAt(i) to yAt(p.returnPct) }
        linePath.moveTo(coords.first().first, coords.first().second)
        for (i in 1 until coords.size) {
            val prev = coords[i - 1]
            val curr = coords[i]
            val midX = (prev.first + curr.first) / 2f
            linePath.cubicTo(midX, prev.second, midX, curr.second, curr.first, curr.second)
        }

        // Gradient fill under line
        val fillPath = Path(linePath).apply {
            lineTo(coords.last().first, heightPx.toFloat())
            lineTo(coords.first().first, heightPx.toFloat())
            close()
        }
        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            shader = LinearGradient(
                0f,
                padTop,
                0f,
                heightPx.toFloat(),
                Color.argb(72, Color.red(accentRgb), Color.green(accentRgb), Color.blue(accentRgb)),
                Color.argb(0, Color.red(accentRgb), Color.green(accentRgb), Color.blue(accentRgb)),
                Shader.TileMode.CLAMP,
            )
        }
        canvas.drawPath(fillPath, fillPaint)

        val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accent
            strokeWidth = 4.5f
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        canvas.drawPath(linePath, linePaint)

        // Endpoint dot
        val lastPt = coords.last()
        val dotHalo = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(80, Color.red(accentRgb), Color.green(accentRgb), Color.blue(accentRgb))
        }
        val dotCore = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }
        canvas.drawCircle(lastPt.first, lastPt.second, 10f, dotHalo)
        canvas.drawCircle(lastPt.first, lastPt.second, 5f, dotCore)

        return bitmap
    }

    fun renderSparkline(
        points: List<FundSparklinePoint>,
        isPositive: Boolean,
        widthPx: Int = 128,
        heightPx: Int = 48,
    ): Bitmap {
        val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        if (points.size < 2) return bitmap

        val values = points.map { it.returnPct }
        val minVal = minOf(values.minOrNull() ?: 0.0, 0.0)
        val maxVal = maxOf(values.maxOrNull() ?: 0.0, 0.0)
        val span = (maxVal - minVal).takeIf { it > 0.0001 } ?: 1.0
        val pad = 5f
        val usableW = (widthPx - pad * 2)
        val usableH = (heightPx - pad * 2)

        val zeroY = pad + ((maxVal - 0.0) / span).toFloat() * usableH
        val basePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = 0x26FFFFFF
            strokeWidth = 1.4f
            pathEffect = DashPathEffect(floatArrayOf(4f, 4f), 0f)
        }
        canvas.drawLine(pad, zeroY, pad + usableW, zeroY, basePaint)

        val path = Path()
        points.forEachIndexed { idx, pt ->
            val x = pad + (idx.toFloat() / (points.size - 1).coerceAtLeast(1)) * usableW
            val y = pad + ((maxVal - pt.returnPct) / span).toFloat() * usableH
            if (idx == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = if (isPositive) COLOR_GREEN else COLOR_RED
            strokeWidth = 3f
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        canvas.drawPath(path, paint)
        return bitmap
    }
}
