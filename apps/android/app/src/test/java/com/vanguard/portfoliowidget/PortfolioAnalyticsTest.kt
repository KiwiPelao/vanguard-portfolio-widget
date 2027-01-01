package com.vanguard.portfoliowidget.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PortfolioAnalyticsTest {

    private fun seriesOf(vararg entries: Pair<String, List<Pair<String, Double>>>): Map<String, FundNavSeries> =
        entries.associate { (key, pts) ->
            key to FundNavSeries(
                isin = key,
                source = "test",
                points = pts.map { (d, v) -> NavPoint(d, v) },
            )
        }

    @Test
    fun migratesLegacyV1JsonLosslessly() {
        val v1 = """
            {
              "schemaVersion": 1,
              "updatedAt": "2026-12-31T14:51:00Z",
              "portfolioName": "Mi Cartera Familiar",
              "currency": "EUR",
              "display": {
                "defaultMode": "eur",
                "defaultRange": "1A",
                "backgroundOpacity": 0.9,
                "windowMode": "desktop_pinned",
                "lockedPosition": false
              },
              "contributions": { "totalContributedEur": 25000.0 },
              "funds": [
                { "isin": "IE00BFPM9V94", "targetWeight": 1.0, "shares": 40.5 }
              ]
            }
        """.trimIndent()
        val res = parseOrMigrateConfigJson(v1)
        assertTrue(res.migratedFromV1)
        assertEquals(2, res.config.schemaVersion)
        assertEquals("normal", res.config.display.windowMode)
        assertEquals("Mi Cartera Familiar", res.config.portfolios[0].name)
        assertEquals(25000.0, res.config.portfolios[0].contributions.totalContributedEur, 0.01)
        assertEquals(40.5, res.config.portfolios[0].funds[0].shares, 0.0001)
    }

    @Test
    fun alignsLocfAndAnchorsYtdOnPriorYearEnd() {
        val map = seriesOf(
            "A" to listOf("2025-12-29" to 100.0, "2025-12-30" to 102.0, "2026-01-05" to 104.0),
            "B" to listOf("2025-12-29" to 200.0, "2026-01-02" to 206.0, "2026-01-05" to 210.0),
        )
        val aligned = PortfolioAnalytics.alignSeriesLOCF(map, listOf("A", "B"))
        assertEquals(listOf("2025-12-29", "2025-12-30", "2026-01-02", "2026-01-05"), aligned.dates)
        assertEquals(listOf(100.0, 102.0, 102.0, 104.0), aligned.navsByKey["A"])
        assertEquals(listOf(200.0, 200.0, 206.0, 210.0), aligned.navsByKey["B"])

        val ytdIdx = PortfolioAnalytics.resolveRangeStartIndex(aligned.dates, "YTD")
        assertEquals("2025-12-30", aligned.dates[ytdIdx])
    }

    @Test
    fun consolidatesMultiplePortfoliosAndHidesInactiveFunds() {
        val cfg = createDefaultConfigV2()
        val pf1 = cfg.portfolios[0].copy(
            contributions = ContributionsConfig(10000.0),
            funds = cfg.portfolios[0].funds.mapIndexed { i, f ->
                if (i == 0) f.copy(targetWeight = 1.0, shares = 10.0) else f.copy(targetWeight = 0.0, shares = 0.0)
            },
        )
        val pf2 = PortfolioEntry(
            id = "pf-etf",
            name = "ETFs",
            contributions = ContributionsConfig(10000.0),
            funds = listOf(
                AssetHoldingConfig(id = "VWCE.DE", symbol = "VWCE.DE", name = "VWCE", shortName = "VWCE", category = "ETF", currency = "USD", targetWeight = 1.0, shares = 20.0),
            ),
        )
        val multi = cfg.copy(portfolios = listOf(pf1, pf2), activePortfolioId = ALL_PORTFOLIOS_ID)
        val eff = PortfolioAnalytics.resolveEffectivePortfolio(multi, ALL_PORTFOLIOS_ID)
        assertTrue(eff.isConsolidated)
        assertEquals(20000.0, eff.entry.contributions.totalContributedEur, 0.01)

        val navs = seriesOf(
            "IE00BFPM9V94" to listOf("2025-12-30" to 100.0, "2026-12-29" to 110.0),
            "VWCE.DE" to listOf("2025-12-30" to 100.0, "2026-12-29" to 120.0),
        )
        val analytics = PortfolioAnalytics.computeForEntry(navs, eff.entry, "YTD")
        assertEquals(2, analytics.funds.size)
        assertEquals(4, analytics.hiddenCount)
        assertEquals(1100.0 + 2400.0, analytics.totalValueEur ?: 0.0, 0.01)
    }

    @Test
    fun distributesSharesAndComputesRangeDeltaAndEsFormatting() {
        val cfg = createDefaultConfigV2()
        val navs = mapOf(
            "IE00BFPM9V94" to 500.0,
            "IE00BFPM9L96" to 250.0,
            "IE00BFPM9J74" to 200.0,
            "IE00BFRTDD83" to 400.0,
            "IE00BFPM9P35" to 320.0,
        )
        val dist = PortfolioAnalytics.distributeSharesByWeights(25000.0, cfg.portfolios[0].funds, navs)
        assertEquals(11000.0, dist[0].shares * 500.0, 0.1)
        assertEquals(2000.0, dist[4].shares * 320.0, 0.1)

        val delta = PortfolioAnalytics.computeRangeDelta(
            RangePointInput(returnPct = 10.0, eurValue = 20000.0, navValue = null),
            RangePointInput(returnPct = 21.0, eurValue = 22400.0, navValue = null),
        )
        assertTrue(delta.isPositive)
        assertEquals(12.0, delta.returnPct, 0.01)
        assertEquals(2400.0, delta.eurDelta ?: 0.0, 0.01)

        assertEquals("25.000,00 €", Formatters.formatEurES(25000.0))
        assertEquals("+17,32%", Formatters.formatPercentES(17.32))
        assertNull(FundCatalog.getByIsin("UNKNOWN"))
        assertFalse(PortfolioAnalytics.isPositive(-2.5))
    }

    @Test
    fun weightsTerByRealWeightFlagsPartialAndSortsByWeight() {
        val entry = PortfolioEntry(
            id = "pf-ter",
            name = "Mix",
            contributions = ContributionsConfig(10000.0),
            funds = listOf(
                AssetHoldingConfig(id = "LOW_W", symbol = "LOW_W", name = "HighCost", shortName = "HighCost", category = "Fondo", ocf = 0.01, targetWeight = 0.3, shares = 80.0),
                AssetHoldingConfig(id = "HIGH_W", symbol = "HIGH_W", name = "LowCost", shortName = "LowCost", category = "ETF", ocf = 0.001, targetWeight = 0.5, shares = 10.0),
                AssetHoldingConfig(id = "NO_TER", symbol = "NO_TER", name = "Missing", shortName = "Missing", category = "Fondo", ocf = null, targetWeight = 0.2, shares = 10.0),
            ),
        )
        val navs = seriesOf(
            "LOW_W" to listOf("2025-12-30" to 100.0, "2026-12-29" to 100.0),
            "HIGH_W" to listOf("2025-12-30" to 100.0, "2026-12-29" to 100.0),
            "NO_TER" to listOf("2025-12-30" to 100.0, "2026-12-29" to 100.0),
        )
        val partial = PortfolioAnalytics.computeForEntry(navs, entry, "YTD")
        assertEquals(listOf("HIGH_W", "LOW_W", "NO_TER"), partial.funds.map { it.id })
        assertTrue(partial.weightedOcfPartial)
        assertEquals((0.8 * 0.01 + 0.1 * 0.001) / 0.9, partial.weightedOcf ?: 0.0, 0.00001)

        val completeEntry = entry.copy(funds = entry.funds.map { if (it.id == "NO_TER") it.copy(ocf = 0.0) else it })
        val full = PortfolioAnalytics.computeForEntry(navs, completeEntry, "YTD")
        assertFalse(full.weightedOcfPartial)
        assertEquals(0.8 * 0.01 + 0.1 * 0.001, full.weightedOcf ?: 0.0, 0.00001)
    }

    private fun makeSyntheticPoints(startYear: Int, years: Double, dailyRate: Double): List<NavPoint> {
        val out = mutableListOf<NavPoint>()
        var dt = java.time.LocalDate.of(startYear, 1, 2)
        val end = dt.plusDays((years * 365.0).toLong())
        var nav = 100.0
        var i = 0
        while (!dt.isAfter(end)) {
            if (dt.dayOfWeek != java.time.DayOfWeek.SATURDAY && dt.dayOfWeek != java.time.DayOfWeek.SUNDAY) {
                if (i > 0) nav *= 1.0 + dailyRate + kotlin.math.sin(i * 0.4) * 0.004
                out.add(NavPoint(dt.toString(), nav))
                i++
            }
            dt = dt.plusDays(1)
        }
        return out
    }

    @Test
    fun resolves5AAndWeightsAllPortfoliosByLiveEurValue() {
        val longPts = makeSyntheticPoints(2019, 7.2, 0.0002)
        val idx5 = PortfolioAnalytics.resolveRangeStartIndex(longPts.map { it.date }, "5A")
        assertTrue(longPts[idx5].date.startsWith("2021-"))

        val pfA = PortfolioEntry(
            id = "pf-a",
            name = "INDEXA",
            contributions = ContributionsConfig(5000.0),
            funds = listOf(
                AssetHoldingConfig(id = "IE00BFPM9V94", symbol = "0P00011HBK.F", isin = "IE00BFPM9V94", name = "US 500", shortName = "US 500", category = "RV", targetWeight = 1.0, shares = 20.0),
            ),
        )
        val pfB = PortfolioEntry(
            id = "pf-b",
            name = "BANKINTER",
            contributions = ContributionsConfig(5000.0),
            funds = listOf(
                AssetHoldingConfig(id = "EXT", symbol = "EXT.F", name = "External", shortName = "External", category = "Fondo", targetWeight = 1.0, shares = 0.0),
            ),
        )
        val cfg = createDefaultConfigV2().copy(activePortfolioId = ALL_PORTFOLIOS_ID, portfolios = listOf(pfA, pfB))
        val navs = seriesOf(
            "IE00BFPM9V94" to listOf("2025-12-30" to 100.0, "2025-12-31" to 100.0, "2026-01-02" to 101.0), // live EUR = 2020
            "EXT" to listOf("2025-12-30" to 50.0, "2025-12-31" to 50.0, "2026-01-02" to 51.0), // contrib fallback = 5000
        )
        val eff = PortfolioAnalytics.resolveEffectivePortfolio(cfg, ALL_PORTFOLIOS_ID, navs)
        assertEquals(2, eff.portfolioBreakdown.size)
        val shareA = eff.portfolioBreakdown[0].weightRatio
        val shareB = eff.portfolioBreakdown[1].weightRatio
        assertEquals(2020.0 / 7020.0, shareA, 0.001)
        assertEquals(5000.0 / 7020.0, shareB, 0.001)

        val summary = PortfolioAnalytics.compute(navs, cfg, "YTD")
        assertTrue(summary.dailyReturnPct > 1.5) // not zero-weighted on shareless pfB
        assertEquals(2, summary.portfolioBreakdown.size)
        assertTrue(summary.funds.all { it.hasFactsheet })
    }

    @Test
    fun computesFactsheetRiskMetricsCompositePortfolioAndManualParsing() {
        val longPts = makeSyntheticPoints(2016, 10.5, 0.0003)
        val shortPts = makeSyntheticPoints(2024, 2.0, 0.0004)
        val shortMetrics = FactsheetAnalytics.computeHorizonMetrics(shortPts, shortPts, 0.02)
        assertEquals("1A", shortMetrics[0].horizon)
        assertTrue((shortMetrics[0].annualizedReturnPct ?: 0.0) != 0.0)
        assertEquals(1.0, shortMetrics[0].beta ?: 0.0, 0.02)
        assertNull(shortMetrics[1].annualizedReturnPct)
        assertNull(shortMetrics[2].annualizedReturnPct)
        assertNull(shortMetrics[3].annualizedReturnPct)

        val longMetrics = FactsheetAnalytics.computeHorizonMetrics(longPts, longPts, 0.02)
        assertTrue(longMetrics.all { it.annualizedReturnPct != null && it.volatilityPct != null })

        val parsed = FactsheetAnalytics.parseManualWeightsText("Apple Inc. ; 8,5%\nMicrosoft\t6.2%\nNVIDIA Corp.  5.1%")
        assertEquals(3, parsed.size)
        assertEquals("Apple Inc.", parsed[0].name)
        assertEquals(8.5, parsed[0].weightPct, 0.01)

        val pf = PortfolioEntry(
            id = "pf-comp",
            name = "Mix",
            funds = listOf(
                AssetHoldingConfig(id = "IE00BFPM9V94", symbol = "0P00011HBK.F", isin = "IE00BFPM9V94", name = "US 500", shortName = "US 500", category = "RV", targetWeight = 0.6, shares = 0.0),
                AssetHoldingConfig(
                    id = "EXT",
                    symbol = "EXT.F",
                    name = "Ext Fund",
                    shortName = "Ext",
                    category = "Fondo",
                    targetWeight = 0.4,
                    shares = 0.0,
                    customFactsheet = CustomFactsheetOverride(
                        topHoldings = listOf(NameWeight("Apple Inc.", 10.0)),
                        sectors = listOf(NameWeight("Technology", 50.0)),
                        markets = listOf(NameWeight("United States", 80.0)),
                    ),
                ),
            ),
        )
        val map = mapOf(
            "IE00BFPM9V94" to FundNavSeries("IE00BFPM9V94", "test", points = longPts),
            "EXT" to FundNavSeries("EXT", "test", points = longPts),
            BENCHMARK_SERIES_KEY to FundNavSeries(BENCHMARK_SERIES_KEY, "test", points = longPts),
        )
        val view = FactsheetAnalytics.buildPortfolioFactsheetView("Mix", pf, null, map, emptyMap())
        assertEquals("portfolio", view.kind)
        assertEquals(100, view.coveragePct)
        assertTrue(view.topHoldings.isNotEmpty())
        assertTrue(view.sectors.isNotEmpty())
        assertTrue(view.markets.isNotEmpty())
    }
}
