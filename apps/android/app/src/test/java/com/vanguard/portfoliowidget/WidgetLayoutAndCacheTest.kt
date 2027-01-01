package com.vanguard.portfoliowidget

import com.vanguard.portfoliowidget.widget.WidgetLayoutTier
import com.vanguard.portfoliowidget.widget.WidgetRenderCache
import com.vanguard.portfoliowidget.widget.resolveWidgetLayoutTier
import com.vanguard.portfoliowidget.widget.resolveWidgetRanges
import com.vanguard.portfoliowidget.widget.shouldShowSparklines
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetLayoutAndCacheTest {

    @Test
    fun resolvesAllSixAdaptiveLayoutTiers() {
        // 2x1
        assertEquals(WidgetLayoutTier.MINI_NARROW, resolveWidgetLayoutTier(140f, 70f))
        // 4x1
        assertEquals(WidgetLayoutTier.MINI_WIDE, resolveWidgetLayoutTier(320f, 75f))
        // 2x2
        assertEquals(WidgetLayoutTier.COMPACT_SQUARE, resolveWidgetLayoutTier(150f, 150f))
        // 2x3 / 2x4
        assertEquals(WidgetLayoutTier.NARROW_LIST, resolveWidgetLayoutTier(150f, 260f))
        // 4x2
        assertEquals(WidgetLayoutTier.COMPACT_WIDE, resolveWidgetLayoutTier(320f, 150f))
        // 3x3 & 4x4
        assertEquals(WidgetLayoutTier.FULL_LIST, resolveWidgetLayoutTier(230f, 240f))
        assertEquals(WidgetLayoutTier.FULL_LIST, resolveWidgetLayoutTier(320f, 310f))
    }

    @Test
    fun hidesSparklinesOnNarrowThreeColumnLists() {
        assertFalse(shouldShowSparklines(180f))
        assertFalse(shouldShowSparklines(240f))
        assertTrue(shouldShowSparklines(255f))
        assertTrue(shouldShowSparklines(320f))
    }

    @Test
    fun resolvesWidgetTimeRangesByWidthDp() {
        assertEquals(listOf("1S", "1M", "3M"), resolveWidgetRanges(150f))
        assertEquals(listOf("1S", "1M", "3M"), resolveWidgetRanges(214f))
        assertEquals(listOf("1S", "1M", "3M", "1A"), resolveWidgetRanges(215f))
        assertEquals(listOf("1S", "1M", "3M", "1A"), resolveWidgetRanges(289f))
        assertEquals(listOf("1S", "1M", "3M", "1A", "3A"), resolveWidgetRanges(290f))
        assertEquals(listOf("1S", "1M", "3M", "1A", "3A"), resolveWidgetRanges(360f))
    }

    @Test
    fun snapshotCacheKeyExcludesModeButTracksDataRevPortfolioAndRange() {
        val base = WidgetRenderCache.buildSnapshotKey(appWidgetId = 7, dataRev = 10L, portfolioId = "pf-a", range = "YTD")
        assertEquals(
            base,
            WidgetRenderCache.buildSnapshotKey(appWidgetId = 7, dataRev = 10L, portfolioId = "pf-a", range = "YTD"),
        )
        assertNotEquals(
            base,
            WidgetRenderCache.buildSnapshotKey(appWidgetId = 7, dataRev = 11L, portfolioId = "pf-a", range = "YTD"),
        )
        assertNotEquals(
            base,
            WidgetRenderCache.buildSnapshotKey(appWidgetId = 7, dataRev = 10L, portfolioId = "pf-b", range = "YTD"),
        )
        assertNotEquals(
            base,
            WidgetRenderCache.buildSnapshotKey(appWidgetId = 7, dataRev = 10L, portfolioId = "pf-a", range = "1A"),
        )
    }
}
