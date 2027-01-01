package com.vanguard.portfoliowidget

import com.vanguard.portfoliowidget.data.GitHubApkUpdater
import com.vanguard.portfoliowidget.data.YahooFinanceClient
import com.vanguard.portfoliowidget.domain.FundNavSeries
import com.vanguard.portfoliowidget.domain.NavPoint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class YahooFinanceClientTest {

    @Test
    fun parsesYahooChartAndSkipsNulls() {
        val json = """
            {
              "chart": {
                "result": [{
                  "meta": { "currency": "EUR" },
                  "timestamp": [1766966400, 1767052800, 1767052800],
                  "indicators": { "quote": [{ "close": [611.51724, null, 613.26591] }] }
                }]
              }
            }
        """.trimIndent()
        val (series, ccy) = YahooFinanceClient.parseYahooChartWithCurrency("IE00BFPM9V94", "0P00011HBK.F", json)
        assertEquals("EUR", ccy)
        assertEquals(2, series.points.size)
        assertEquals(611.5172, series.points[0].nav, 0.0001)
        assertEquals(613.2659, series.points[1].nav, 0.0001)
    }

    @Test
    fun convertsUsdAndGbpPenceToEur() {
        val usd = FundNavSeries(
            isin = "VOO",
            source = "yahoo",
            points = listOf(NavPoint("2026-01-02", 100.0), NavPoint("2026-01-05", 110.0)),
        )
        val usdFx = FundNavSeries("USDEUR=X", "yahoo", points = listOf(NavPoint("2026-01-02", 0.90)))
        val outUsd = YahooFinanceClient.convertSeriesToEur(usd, "USD", usdFx)
        assertEquals(90.0, outUsd.points[0].nav, 0.001)
        assertEquals(99.0, outUsd.points[1].nav, 0.001)

        val gbpPence = FundNavSeries("VUAG.L", "yahoo", points = listOf(NavPoint("2026-01-02", 8000.0)))
        val gbpFx = FundNavSeries("GBPEUR=X", "yahoo", points = listOf(NavPoint("2026-01-02", 1.20)))
        val outGbp = YahooFinanceClient.convertSeriesToEur(gbpPence, "GBp", gbpFx)
        assertEquals(96.0, outGbp.points[0].nav, 0.001)
    }

    @Test
    fun parsesYahooSearchAndFtFallbackAndSemVer() {
        val searchJson = """
            { "quotes": [
              {"symbol": "VWCE.DE", "shortname": "Vanguard FTSE All-World", "quoteType": "ETF", "exchDisp": "XETRA"},
              {"symbol": "EURUSD=X", "shortname": "EUR/USD", "quoteType": "CURRENCY", "exchDisp": "CCY"}
            ]}
        """.trimIndent()
        val hits = YahooFinanceClient.parseYahooSearchJson(searchJson)
        assertEquals(1, hits.size)
        assertEquals("VWCE.DE", hits[0].symbol)

        val html = """<li><span class="mod-ui-data-list__label">Price (EUR)</span><span>1,234.56</span></li><div>As of Nov 30 2026.</div>"""
        val pt = YahooFinanceClient.parseFtSummaryHtml(html)
        assertEquals(1234.56, pt.nav, 0.001)
        assertEquals("2026-11-30", pt.date)

        assertTrue(GitHubApkUpdater.isNewerSemVer("1.0.0", "1.0.1"))
        assertTrue(GitHubApkUpdater.isNewerSemVer("1.0.0", "android-v1.1.0"))
        assertFalse(GitHubApkUpdater.isNewerSemVer("1.1.0", "1.0.9"))
    }

    @Test
    fun parsesFtOngoingChargeAndIsin() {
        val fundHtml = """<li><span>Ongoing charge</span><span>1.09%</span></li>"""
        assertEquals(0.0109, YahooFinanceClient.parseFtOngoingChargeHtml(fundHtml) ?: -1.0, 0.00001)

        val etfHtml = """<li><span>Expense ratio</span><span>0.03%</span></li>"""
        assertEquals(0.0003, YahooFinanceClient.parseFtOngoingChargeHtml(etfHtml) ?: -1.0, 0.00001)

        assertEquals(null, YahooFinanceClient.parseFtOngoingChargeHtml("<div>sin dato</div>"))
        assertEquals("LU0690375182", YahooFinanceClient.extractIsinFromFtSymbol("LU0690375182:EUR"))
        assertEquals(null, YahooFinanceClient.extractIsinFromFtSymbol("VWCE:GER:EUR"))
    }

    @Test
    fun parsesFtHoldingsAndFiltersGeoRollups() {
        val html = """
            <h2>Weightings</h2>
            <table>
              <tr><td>Technology</td><td>32.5%</td></tr>
              <tr><td>Healthcare</td><td>18.2%</td></tr>
            </table>
            <table>
              <tr><td>Americas</td><td>72.0%</td></tr>
              <tr><td>United States</td><td>70.0%</td></tr>
              <tr><td>Greater Europe</td><td>16.86%</td></tr>
            </table>
            <h2>Top 10 holdings</h2>
            <table>
              <tr><td>--</td><td>49.40%</td><td>per cent of portfolio</td></tr>
            </table>
            <table>
              <tr><td>Microsoft Corp MSFT:NSQ</td><td>+15.20%</td><td>9.50%</td></tr>
              <tr><td>Novo Nordisk A/S NOVO B:CPH</td><td>-5.44%</td><td>6.20%</td></tr>
            </table>
        """.trimIndent()
        val parsed = YahooFinanceClient.parseFtHoldingsHtml(html)!!
        assertEquals(49.4, parsed.top10TotalPct ?: 0.0, 0.01)
        assertEquals(2, parsed.sectors.size)
        assertEquals("Technology", parsed.sectors[0].name)
        assertEquals(listOf("United States", "Greater Europe"), parsed.markets.map { it.name })
        assertEquals("Microsoft Corp", parsed.topHoldings[0].name)
        assertEquals(9.5, parsed.topHoldings[0].weightPct, 0.01)
        assertEquals("Novo Nordisk A/S", parsed.topHoldings[1].name)
        assertEquals(6.2, parsed.topHoldings[1].weightPct, 0.01)
    }
}
