package com.vanguard.portfoliowidget.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import com.vanguard.portfoliowidget.domain.PortfolioAnalytics
import com.vanguard.portfoliowidget.domain.RangePointInput

data class ChartPointDatum(
    val date: String,
    val returnPct: Double,
    val indexValue: Double? = null,
    val eurValue: Double? = null,
    val navValue: Double? = null,
)

sealed class ScrubState {
    data class Point(val datum: ChartPointDatum) : ScrubState()
    data class Range(
        val start: ChartPointDatum,
        val end: ChartPointDatum,
        val returnPct: Double,
        val eurDelta: Double?,
        val isPositive: Boolean,
    ) : ScrubState()
}

@Composable
fun InteractiveAreaChart(
    points: List<ChartPointDatum>,
    isPositive: Boolean,
    onScrubChange: (ScrubState?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var startIdx by remember(points) { mutableStateOf<Int?>(null) }
    var endIdx by remember(points) { mutableStateOf<Int?>(null) }

    val accent = if (isPositive) OledColors.Green else OledColors.Red

    Canvas(
        modifier = modifier
            .fillMaxWidth()
            .height(176.dp)
            .pointerInput(points) {
                if (points.size < 2) return@pointerInput
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val idx0 = ((down.position.x / size.width.toFloat()) * (points.size - 1))
                        .toInt()
                        .coerceIn(0, points.lastIndex)
                    startIdx = idx0
                    endIdx = idx0
                    onScrubChange(ScrubState.Point(points[idx0]))

                    do {
                        val event = awaitPointerEvent()
                        val change = event.changes.firstOrNull() ?: break
                        val idxNow = ((change.position.x / size.width.toFloat()) * (points.size - 1))
                            .toInt()
                            .coerceIn(0, points.lastIndex)
                        endIdx = idxNow
                        val a = minOf(idx0, idxNow)
                        val b = maxOf(idx0, idxNow)
                        if (b > a) {
                            val d = PortfolioAnalytics.computeRangeDelta(
                                RangePointInput(points[a].returnPct, points[a].indexValue, points[a].eurValue, points[a].navValue),
                                RangePointInput(points[b].returnPct, points[b].indexValue, points[b].eurValue, points[b].navValue),
                            )
                            onScrubChange(ScrubState.Range(points[a], points[b], d.returnPct, d.eurDelta, d.isPositive))
                        } else {
                            onScrubChange(ScrubState.Point(points[idxNow]))
                        }
                        change.consume()
                    } while (event.changes.any { it.pressed })

                    startIdx = null
                    endIdx = null
                    onScrubChange(null)
                }
            },
    ) {
        if (points.size < 2) return@Canvas
        val vals = points.map { it.returnPct }
        val minVal = minOf(vals.minOrNull() ?: 0.0, 0.0)
        val maxVal = maxOf(vals.maxOrNull() ?: 0.0, 0.0)
        val span = (maxVal - minVal).takeIf { it > 0.0001 } ?: 1.0
        val padTop = 14.dp.toPx()
        val padBottom = 10.dp.toPx()
        val w = size.width
        val h = size.height - padTop - padBottom

        fun xAt(i: Int) = (i.toFloat() / (points.size - 1)) * w
        fun yAt(v: Double) = padTop + ((maxVal - v) / span).toFloat() * h

        val s = startIdx
        val e = endIdx
        if (s != null && e != null && s != e) {
            val leftX = xAt(minOf(s, e))
            val rightX = xAt(maxOf(s, e))
            drawRect(
                color = accent.copy(alpha = 0.14f),
                topLeft = Offset(leftX, 0f),
                size = Size(rightX - leftX, size.height),
            )
        }

        // Dashed 0% baseline
        val zeroY = yAt(0.0)
        drawLine(
            color = Color(0x33FFFFFF),
            start = Offset(0f, zeroY),
            end = Offset(w, zeroY),
            strokeWidth = 1.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 10f)),
        )

        val linePath = Path()
        val coords = points.mapIndexed { i, p -> Offset(xAt(i), yAt(p.returnPct)) }
        linePath.moveTo(coords.first().x, coords.first().y)
        for (i in 1 until coords.size) {
            val prev = coords[i - 1]
            val curr = coords[i]
            val midX = (prev.x + curr.x) / 2f
            linePath.cubicTo(midX, prev.y, midX, curr.y, curr.x, curr.y)
        }

        val fillPath = Path().apply {
            addPath(linePath)
            lineTo(coords.last().x, size.height)
            lineTo(coords.first().x, size.height)
            close()
        }
        drawPath(
            path = fillPath,
            brush = Brush.verticalGradient(
                colors = listOf(accent.copy(alpha = 0.28f), accent.copy(alpha = 0f)),
                startY = padTop,
                endY = size.height,
            ),
        )
        drawPath(
            path = linePath,
            color = accent,
            style = Stroke(width = 2.4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
        )

        if (s != null && e != null) {
            listOf(s, e).distinct().forEach { idx ->
                val pt = coords[idx]
                drawLine(
                    color = accent.copy(alpha = 0.55f),
                    start = Offset(pt.x, 0f),
                    end = Offset(pt.x, size.height),
                    strokeWidth = 1.dp.toPx(),
                )
                drawCircle(color = accent, radius = 5.dp.toPx(), center = pt)
                drawCircle(color = Color.Black, radius = 2.dp.toPx(), center = pt)
            }
        } else {
            val last = coords.last()
            drawCircle(color = accent.copy(alpha = 0.30f), radius = 7.dp.toPx(), center = last)
            drawCircle(color = accent, radius = 3.5.dp.toPx(), center = last)
        }
    }
}
