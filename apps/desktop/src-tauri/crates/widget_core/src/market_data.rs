use crate::types::{
    find_default_fund, find_default_fund_by_symbol, AssetFetchSpec, AssetHoldingsData,
    AssetQuoteMeta, AssetTerLookup, FundNavSeries, NameWeight, NavCacheFile, NavFetchResult,
    NavPoint, WidgetError, YahooSearchHit, BENCHMARK_SERIES_KEY,
};
use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use regex::Regex;
use reqwest::Client;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

pub fn build_http_client() -> Result<Client, WidgetError> {
    Client::builder()
        .user_agent(BROWSER_UA)
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| WidgetError::Network(e.to_string()))
}

/// Parses Yahoo Finance v8 chart JSON into deduplicated, sorted daily points plus currency.
pub fn parse_yahoo_chart_with_currency(
    id: &str,
    symbol: &str,
    json_body: &str,
) -> Result<(FundNavSeries, String), WidgetError> {
    let root: Value = serde_json::from_str(json_body)?;
    let result = root.pointer("/chart/result/0").ok_or_else(|| {
        WidgetError::Parse(format!("Respuesta Yahoo sin chart.result[0] para {symbol}"))
    })?;

    let currency = result
        .pointer("/meta/currency")
        .and_then(|v| v.as_str())
        .unwrap_or("EUR")
        .trim()
        .to_string();

    let timestamps = result
        .get("timestamp")
        .and_then(|v| v.as_array())
        .ok_or_else(|| WidgetError::Parse(format!("Sin timestamps para {symbol}")))?;

    let closes = result
        .pointer("/indicators/quote/0/close")
        .and_then(|v| v.as_array())
        .ok_or_else(|| WidgetError::Parse(format!("Sin precios close para {symbol}")))?;

    let mut by_date: BTreeMap<String, f64> = BTreeMap::new();
    for (ts_val, close_val) in timestamps.iter().zip(closes.iter()) {
        if let (Some(ts), Some(close)) = (ts_val.as_i64(), close_val.as_f64()) {
            if close.is_finite() && close > 0.0 {
                if let Some(dt) = Utc.timestamp_opt(ts, 0).single() {
                    let date_key = dt.format("%Y-%m-%d").to_string();
                    let rounded = (close * 10000.0).round() / 10000.0;
                    by_date.insert(date_key, rounded);
                }
            }
        }
    }

    if by_date.is_empty() {
        return Err(WidgetError::Parse(format!("Serie NAV vacía para {symbol}")));
    }

    let points = by_date
        .into_iter()
        .map(|(date, nav)| NavPoint { date, nav })
        .collect();

    Ok((
        FundNavSeries {
            isin: id.to_string(),
            source: "yahoo".to_string(),
            symbol: Some(symbol.to_string()),
            native_currency: Some(currency.clone()),
            is_stale: false,
            points,
        },
        currency,
    ))
}

/// Backward-compatible wrapper returning only the series.
pub fn parse_yahoo_chart_json(
    isin: &str,
    symbol: &str,
    json_body: &str,
) -> Result<FundNavSeries, WidgetError> {
    parse_yahoo_chart_with_currency(isin, symbol, json_body).map(|(s, _)| s)
}

/// Normalizes currency code for FX ticker lookup (GBp/GBX pence -> GBP).
pub fn fx_base_currency(native_currency: &str) -> Option<(String, f64)> {
    let trimmed = native_currency.trim();
    if trimmed.eq_ignore_ascii_case("EUR") {
        return None;
    }
    if trimmed == "GBp" || trimmed == "GBX" || trimmed == "gbp" {
        return Some(("GBP".to_string(), 0.01));
    }
    Some((trimmed.to_uppercase(), 1.0))
}

/// Converts a historical price series into EUR using LOCF-aligned FX rates.
pub fn convert_series_to_eur(
    mut series: FundNavSeries,
    native_currency: &str,
    fx_series: Option<&FundNavSeries>,
) -> FundNavSeries {
    let Some((_, unit_scale)) = fx_base_currency(native_currency) else {
        series.native_currency = Some("EUR".to_string());
        return series;
    };
    let Some(fx) = fx_series else {
        series.native_currency = Some(native_currency.to_string());
        return series;
    };
    if fx.points.is_empty() {
        return series;
    }

    let fx_map: BTreeMap<&str, f64> = fx.points.iter().map(|p| (p.date.as_str(), p.nav)).collect();
    let earliest_rate = fx.points[0].nav;
    let fx_dates: Vec<(&str, f64)> = fx_map.into_iter().collect();

    let mut fx_idx = 0usize;
    let mut current_rate = earliest_rate;
    let converted = series
        .points
        .into_iter()
        .map(|pt| {
            while fx_idx < fx_dates.len() && fx_dates[fx_idx].0 <= pt.date.as_str() {
                current_rate = fx_dates[fx_idx].1;
                fx_idx += 1;
            }
            let eur_val = pt.nav * unit_scale * current_rate;
            NavPoint {
                date: pt.date,
                nav: (eur_val * 10000.0).round() / 10000.0,
            }
        })
        .collect();

    series.points = converted;
    series.native_currency = Some(native_currency.to_string());
    series
}

/// Parses Yahoo Finance v1 search JSON into clean asset suggestions.
pub fn parse_yahoo_search_json(json_body: &str) -> Result<Vec<YahooSearchHit>, WidgetError> {
    let root: Value = serde_json::from_str(json_body)?;
    let quotes = root
        .get("quotes")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut out = Vec::new();
    for q in quotes {
        let symbol = q
            .get("symbol")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if symbol.is_empty() {
            continue;
        }
        let quote_type = q
            .get("quoteType")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_uppercase();
        if !matches!(
            quote_type.as_str(),
            "MUTUALFUND" | "ETF" | "EQUITY" | "INDEX" | ""
        ) {
            continue;
        }
        let long_name = q
            .get("longname")
            .or_else(|| q.get("longName"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let short_name = q
            .get("shortname")
            .or_else(|| q.get("shortName"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let exchange = q
            .get("exchDisp")
            .or_else(|| q.get("exchange"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        let display_name = if !long_name.is_empty() {
            long_name
        } else if !short_name.is_empty() {
            short_name.clone()
        } else {
            symbol.clone()
        };
        let display_short = if !short_name.is_empty() && short_name != symbol {
            short_name
        } else {
            display_name.chars().take(24).collect()
        };

        out.push(YahooSearchHit {
            symbol,
            name: display_name,
            short_name: display_short,
            quote_type: if quote_type.is_empty() {
                "ASSET".to_string()
            } else {
                quote_type
            },
            exchange,
        });
    }
    Ok(out)
}

/// Parses Financial Times tearsheet summary HTML to extract the latest official EUR NAV and date.
pub fn parse_ft_summary_html(html: &str) -> Result<NavPoint, WidgetError> {
    let price_re = Regex::new(r"Price \(EUR\)</span><span[^>]*>([0-9.,]+)")
        .map_err(|e| WidgetError::Parse(e.to_string()))?;
    let date_re = Regex::new(r"As of ([A-Za-z]{3} \d{1,2} \d{4})")
        .map_err(|e| WidgetError::Parse(e.to_string()))?;

    let price_cap = price_re
        .captures(html)
        .ok_or_else(|| WidgetError::Parse("No se encontró 'Price (EUR)' en FT.".to_string()))?;
    let price_raw = price_cap[1].replace(',', "");
    let nav: f64 = price_raw
        .parse()
        .map_err(|_| WidgetError::Parse(format!("Precio FT inválido: {price_raw}")))?;

    let date_str = if let Some(date_cap) = date_re.captures(html) {
        let raw_date = &date_cap[1];
        if let Ok(nd) = NaiveDate::parse_from_str(raw_date, "%b %d %Y") {
            nd.format("%Y-%m-%d").to_string()
        } else {
            Utc::now().format("%Y-%m-%d").to_string()
        }
    } else {
        Utc::now().format("%Y-%m-%d").to_string()
    };

    Ok(NavPoint { date: date_str, nav })
}

/// Parses Financial Times fund/ETF tearsheet HTML to extract Ongoing charge / Expense ratio as a decimal ratio (e.g. 1.09% -> 0.0109).
pub fn parse_ft_ongoing_charge_html(html: &str) -> Option<f64> {
    let re = Regex::new(
        r"(?i)(?:Ongoing charge|Expense ratio|Total expense ratio)[^0-9]{0,200}([0-9]+(?:\.[0-9]+)?)\s*%",
    )
    .ok()?;
    let cap = re.captures(html)?;
    let pct: f64 = cap[1].parse().ok()?;
    if pct.is_finite() && (0.0..=15.0).contains(&pct) {
        Some(((pct / 100.0) * 100000.0).round() / 100000.0)
    } else {
        None
    }
}

/// Extracts an ISIN prefix if an FT symbol starts with a valid 12-char ISIN (e.g. LU0690375182:EUR -> LU0690375182).
pub fn extract_isin_from_ft_symbol(ft_symbol: &str) -> Option<String> {
    let prefix = ft_symbol.split(':').next()?.trim().to_uppercase();
    let re = Regex::new(r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$").ok()?;
    if re.is_match(&prefix) {
        Some(prefix)
    } else {
        None
    }
}

async fn fetch_ft_ter_from_url(client: &Client, url: &str) -> Option<f64> {
    let resp = client
        .get(url)
        .header("Accept", "text/html")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let html = resp.text().await.ok()?;
    parse_ft_ongoing_charge_html(&html)
}

async fn resolve_ft_fund_ter(
    client: &Client,
    symbol: &str,
    name: &str,
    isin_hint: Option<&str>,
    instrument_type: Option<&str>,
) -> AssetTerLookup {
    let clean_isin = isin_hint
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_uppercase());

    if let Some(def) = clean_isin
        .as_deref()
        .and_then(find_default_fund)
        .or_else(|| find_default_fund_by_symbol(symbol))
    {
        return AssetTerLookup {
            ocf: Some(def.ocf),
            isin: Some(def.isin.to_string()),
            ft_symbol: Some(def.ft_symbol.to_string()),
        };
    }

    if instrument_type
        .map(|t| t.eq_ignore_ascii_case("EQUITY"))
        .unwrap_or(false)
    {
        return AssetTerLookup {
            ocf: Some(0.0),
            isin: clean_isin,
            ft_symbol: None,
        };
    }

    // 1. Direct FT fund tearsheet lookup when ISIN is known
    if let Some(ref isin) = clean_isin {
        let ft_sym = format!("{isin}:EUR");
        let url = format!(
            "https://markets.ft.com/data/funds/tearsheet/summary?s={}",
            urlencoding::encode(&ft_sym)
        );
        if let Some(ocf) = fetch_ft_ter_from_url(client, &url).await {
            return AssetTerLookup {
                ocf: Some(ocf),
                isin: Some(isin.clone()),
                ft_symbol: Some(ft_sym),
            };
        }
    }

    // 2. FT search API candidates: base symbol (before '.'), full symbol, short name
    let mut queries: Vec<String> = Vec::new();
    let trimmed_sym = symbol.trim();
    if let Some(base) = trimmed_sym.split('.').next() {
        let b = base.trim();
        if b.len() >= 2 {
            queries.push(b.to_string());
        }
    }
    if trimmed_sym.len() >= 2 && !queries.iter().any(|q| q.eq_ignore_ascii_case(trimmed_sym)) {
        queries.push(trimmed_sym.to_string());
    }
    let short_words: String = name.split_whitespace().take(5).collect::<Vec<_>>().join(" ");
    if short_words.len() >= 3
        && !short_words.eq_ignore_ascii_case(trimmed_sym)
        && !queries.iter().any(|q| q.eq_ignore_ascii_case(&short_words))
    {
        queries.push(short_words);
    }

    for q in queries {
        let search_url = format!(
            "https://markets.ft.com/data/searchapi/searchsecurities?query={}",
            urlencoding::encode(&q)
        );
        let Ok(resp) = client
            .get(&search_url)
            .header("Accept", "application/json")
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(body) = resp.text().await else {
            continue;
        };
        let Ok(root) = serde_json::from_str::<Value>(&body) else {
            continue;
        };
        let Some(items) = root.pointer("/data/security").and_then(|v| v.as_array()) else {
            continue;
        };

        let mut candidates: Vec<(String, String, bool)> = Vec::new();
        for item in items {
            let rel_url = item.get("url").and_then(|v| v.as_str()).unwrap_or("");
            if !rel_url.contains("/funds/tearsheet/") && !rel_url.contains("/etfs/tearsheet/") {
                continue;
            }
            let ft_sym = item
                .get("symbol")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let path = rel_url.trim_start_matches('~');
            let full_url = format!("https://markets.ft.com/data{path}");
            let is_eur = ft_sym.ends_with(":EUR");
            candidates.push((full_url, ft_sym, is_eur));
        }
        candidates.sort_by_key(|c| !c.2);

        for (full_url, ft_sym, _) in candidates.into_iter().take(2) {
            if let Some(ocf) = fetch_ft_ter_from_url(client, &full_url).await {
                let resolved_isin = clean_isin
                    .clone()
                    .or_else(|| extract_isin_from_ft_symbol(&ft_sym));
                return AssetTerLookup {
                    ocf: Some(ocf),
                    isin: resolved_isin,
                    ft_symbol: if ft_sym.is_empty() {
                        None
                    } else {
                        Some(ft_sym)
                    },
                };
            }
        }
    }

    AssetTerLookup {
        ocf: None,
        isin: clean_isin,
        ft_symbol: None,
    }
}

pub async fn lookup_asset_ter(
    symbol: &str,
    name: &str,
    isin_hint: Option<&str>,
    instrument_type: Option<&str>,
) -> AssetTerLookup {
    let Ok(client) = build_http_client() else {
        return AssetTerLookup::default();
    };
    resolve_ft_fund_ter(&client, symbol, name, isin_hint, instrument_type).await
}

fn strip_html_tags(input: &str) -> String {
    let tag_re = Regex::new(r"<[^>]+>").unwrap();
    let ws_re = Regex::new(r"\s+").unwrap();
    let no_tags = tag_re.replace_all(input, " ");
    let decoded = no_tags
        .replace("&amp;", "&")
        .replace("&nbsp;", " ")
        .replace("&#39;", "'")
        .replace("&quot;", "\"");
    ws_re.replace_all(decoded.trim(), " ").to_string()
}

fn parse_pct_cell(cell: &str) -> Option<f64> {
    let re = Regex::new(r"([0-9]+(?:\.[0-9]+)?)\s*%").ok()?;
    let trimmed = cell.trim();
    // Skip signed 1-year return cells like "+25.65%" or "-5.44%"
    if trimmed.starts_with('+') || trimmed.starts_with('-') {
        return None;
    }
    let cap = re.captures(trimmed)?;
    let val: f64 = cap.get(1)?.as_str().parse().ok()?;
    if val.is_finite() && (0.0..=100.0).contains(&val) {
        Some((val * 100.0).round() / 100.0)
    } else {
        None
    }
}

fn parse_table_rows(table_html: &str) -> Vec<Vec<String>> {
    let tr_re = Regex::new(r"(?is)<tr[^>]*>(.*?)</tr>").unwrap();
    let cell_re = Regex::new(r"(?is)<t[hd][^>]*>(.*?)</t[hd]>").unwrap();
    let mut rows = Vec::new();
    for tr_cap in tr_re.captures_iter(table_html) {
        let mut cells = Vec::new();
        if let Some(inner) = tr_cap.get(1) {
            for c_cap in cell_re.captures_iter(inner.as_str()) {
                if let Some(c) = c_cap.get(1) {
                    cells.push(strip_html_tags(c.as_str()));
                }
            }
        }
        if !cells.is_empty() {
            rows.push(cells);
        }
    }
    rows
}

/// Parses Financial Times `/funds/tearsheet/holdings` or `/etfs/tearsheet/holdings` HTML.
pub fn parse_ft_holdings_html(html: &str, ft_symbol: Option<String>) -> Option<AssetHoldingsData> {
    let tbl_re = Regex::new(r"(?is)<table[^>]*>(.*?)</table>").ok()?;
    let ticker_re = Regex::new(r"\s+[A-Z0-9.]{1,8}:[A-Z]{2,5}$").ok()?;
    let w_re = Regex::new(r"(?i)weightings").ok()?;
    let t10_re = Regex::new(r"(?i)top 10 holdings").ok()?;

    let mut sectors: Vec<NameWeight> = Vec::new();
    let mut raw_markets: Vec<NameWeight> = Vec::new();
    let mut top_holdings: Vec<NameWeight> = Vec::new();
    let mut top10_total_pct: Option<f64> = None;

    let weightings_pos = w_re.find(html).map(|m| m.start()).unwrap_or(0);
    let top10_pos = t10_re.find(html).map(|m| m.start()).unwrap_or(html.len());

    // Extract tables inside the Weightings section (Table 1 = sectors, Table 2 = geography)
    if weightings_pos < top10_pos {
        let weight_slice = &html[weightings_pos..top10_pos];
        let tables: Vec<Vec<Vec<String>>> = tbl_re
            .captures_iter(weight_slice)
            .filter_map(|c| c.get(1).map(|m| parse_table_rows(m.as_str())))
            .collect();

        if let Some(sec_rows) = tables.first() {
            for row in sec_rows {
                if row.len() >= 2 && !row[0].is_empty() {
                    if let Some(pct) = parse_pct_cell(&row[1]) {
                        if pct > 0.0 {
                            sectors.push(NameWeight {
                                name: row[0].clone(),
                                weight_pct: pct,
                            });
                        }
                    }
                }
            }
        }
        if let Some(geo_rows) = tables.get(1) {
            for row in geo_rows {
                if row.len() >= 2 && !row[0].is_empty() {
                    if let Some(pct) = parse_pct_cell(&row[1]) {
                        if pct > 0.0 {
                            raw_markets.push(NameWeight {
                                name: row[0].clone(),
                                weight_pct: pct,
                            });
                        }
                    }
                }
            }
        }
    }

    // Filter out FT parent geographic rollups ONLY when their sub-regions are present
    let has_any = |names: &[&str]| {
        raw_markets
            .iter()
            .any(|m| names.iter().any(|n| m.name.eq_ignore_ascii_case(n)) && m.weight_pct > 0.0)
    };
    let drop_americas = has_any(&["United States", "Canada", "Latin America"]);
    let drop_asia = has_any(&["Developed Asia", "Emerging Asia", "Japan", "Australasia"]);
    let drop_europe = has_any(&[
        "Eurozone",
        "United Kingdom",
        "Europe - ex Euro",
        "Europe - Emerging",
    ]);
    let markets: Vec<NameWeight> = raw_markets
        .into_iter()
        .filter(|m| {
            let n = m.name.as_str();
            if drop_americas && n.eq_ignore_ascii_case("Americas") {
                return false;
            }
            if drop_asia && n.eq_ignore_ascii_case("Greater Asia") {
                return false;
            }
            if drop_europe && n.eq_ignore_ascii_case("Greater Europe") {
                return false;
            }
            true
        })
        .collect();

    // Extract Top 10 holdings summary and rows
    if top10_pos < html.len() {
        let top_slice = &html[top10_pos..];
        for cap in tbl_re.captures_iter(top_slice).take(3) {
            let rows = parse_table_rows(cap.get(1).map(|m| m.as_str()).unwrap_or(""));
            if top10_total_pct.is_none()
                && rows
                    .iter()
                    .any(|r| r.iter().any(|c| c.to_lowercase().contains("per cent of portfolio")))
            {
                for r in &rows {
                    if r.len() >= 2 && r[0].contains("--") {
                        top10_total_pct = parse_pct_cell(&r[1]);
                    }
                }
                continue;
            }
            if top_holdings.is_empty() {
                for r in &rows {
                    if r.len() >= 3 {
                        if let Some(pct) = parse_pct_cell(&r[2]) {
                            let clean_name = ticker_re.replace(&r[0], "").trim().to_string();
                            if !clean_name.is_empty() && pct > 0.0 {
                                top_holdings.push(NameWeight {
                                    name: clean_name,
                                    weight_pct: pct,
                                });
                            }
                        }
                    } else if r.len() == 2 {
                        if let Some(pct) = parse_pct_cell(&r[1]) {
                            let clean_name = ticker_re.replace(&r[0], "").trim().to_string();
                            if !clean_name.is_empty()
                                && !clean_name.to_lowercase().contains("category")
                                && pct > 0.0
                            {
                                top_holdings.push(NameWeight {
                                    name: clean_name,
                                    weight_pct: pct,
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    if top_holdings.is_empty() && sectors.is_empty() && markets.is_empty() {
        return None;
    }

    top_holdings.truncate(10);
    if top10_total_pct.is_none() && !top_holdings.is_empty() {
        let sum: f64 = top_holdings.iter().map(|h| h.weight_pct).sum();
        top10_total_pct = Some((sum * 10.0).round() / 10.0);
    }

    Some(AssetHoldingsData {
        ft_symbol,
        as_of_date: None,
        fetched_at: None,
        top10_total_pct,
        top_holdings,
        sectors,
        markets,
    })
}

async fn fetch_ft_holdings_from_url(
    client: &Client,
    url: &str,
    ft_symbol: Option<String>,
) -> Option<AssetHoldingsData> {
    let resp = client.get(url).header("Accept", "text/html").send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let html = resp.text().await.ok()?;
    parse_ft_holdings_html(&html, ft_symbol)
}

pub async fn fetch_asset_holdings(
    symbol: &str,
    name: &str,
    isin_hint: Option<&str>,
    ft_symbol_hint: Option<&str>,
) -> AssetHoldingsData {
    let Ok(client) = build_http_client() else {
        return AssetHoldingsData::default();
    };

    let clean_ft = ft_symbol_hint
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let clean_isin = isin_hint
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_uppercase());

    // 1. Direct tearsheet lookup when ftSymbol or ISIN is known
    let mut direct_urls: Vec<(String, String)> = Vec::new();
    if let Some(ref ft_sym) = clean_ft {
        let enc = urlencoding::encode(ft_sym);
        direct_urls.push((
            format!("https://markets.ft.com/data/funds/tearsheet/holdings?s={enc}"),
            ft_sym.clone(),
        ));
        direct_urls.push((
            format!("https://markets.ft.com/data/etfs/tearsheet/holdings?s={enc}"),
            ft_sym.clone(),
        ));
    }
    if let Some(ref isin) = clean_isin {
        let eur_sym = format!("{isin}:EUR");
        let usd_sym = format!("{isin}:USD");
        if clean_ft.as_deref() != Some(eur_sym.as_str()) {
            direct_urls.push((
                format!(
                    "https://markets.ft.com/data/funds/tearsheet/holdings?s={}",
                    urlencoding::encode(&eur_sym)
                ),
                eur_sym,
            ));
        }
        if clean_ft.as_deref() != Some(usd_sym.as_str()) {
            direct_urls.push((
                format!(
                    "https://markets.ft.com/data/funds/tearsheet/holdings?s={}",
                    urlencoding::encode(&usd_sym)
                ),
                usd_sym,
            ));
        }
    }

    for (url, sym) in direct_urls {
        if let Some(data) = fetch_ft_holdings_from_url(&client, &url, Some(sym)).await {
            return data;
        }
    }

    // 2. Fallback to FT search API
    let mut queries: Vec<String> = Vec::new();
    if let Some(ref isin) = clean_isin {
        queries.push(isin.clone());
    }
    let trimmed_sym = symbol.trim();
    if let Some(base) = trimmed_sym.split('.').next() {
        let b = base.trim();
        if b.len() >= 2 && !queries.iter().any(|q| q.eq_ignore_ascii_case(b)) {
            queries.push(b.to_string());
        }
    }
    let short_words: String = name.split_whitespace().take(5).collect::<Vec<_>>().join(" ");
    if short_words.len() >= 3 && !queries.iter().any(|q| q.eq_ignore_ascii_case(&short_words)) {
        queries.push(short_words);
    }

    for q in queries {
        let search_url = format!(
            "https://markets.ft.com/data/searchapi/searchsecurities?query={}",
            urlencoding::encode(&q)
        );
        let Ok(resp) = client
            .get(&search_url)
            .header("Accept", "application/json")
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(body) = resp.text().await else {
            continue;
        };
        let Ok(root) = serde_json::from_str::<Value>(&body) else {
            continue;
        };
        let Some(items) = root.pointer("/data/security").and_then(|v| v.as_array()) else {
            continue;
        };

        let mut candidates: Vec<(String, String, u8)> = Vec::new();
        for item in items {
            let rel_url = item.get("url").and_then(|v| v.as_str()).unwrap_or("");
            if !rel_url.contains("/funds/tearsheet/") && !rel_url.contains("/etfs/tearsheet/") {
                continue;
            }
            let ft_sym = item
                .get("symbol")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let path = rel_url
                .trim_start_matches('~')
                .replace("/tearsheet/summary?", "/tearsheet/holdings?");
            let full_url = format!("https://markets.ft.com/data{path}");
            let rank = if ft_sym.ends_with(":EUR") {
                0
            } else if ft_sym.ends_with(":USD") {
                1
            } else {
                2
            };
            candidates.push((full_url, ft_sym, rank));
        }
        candidates.sort_by_key(|c| c.2);

        for (full_url, ft_sym, _) in candidates.into_iter().take(3) {
            if let Some(data) =
                fetch_ft_holdings_from_url(&client, &full_url, Some(ft_sym)).await
            {
                return data;
            }
        }
    }

    AssetHoldingsData::default()
}

async fn fetch_yahoo_chart_raw(
    client: &Client,
    symbol: &str,
    range: &str,
) -> Result<String, WidgetError> {
    let hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
    let encoded = urlencoding::encode(symbol);
    let mut last_err = String::new();

    for host in hosts {
        let url = format!("https://{host}/v8/finance/chart/{encoded}?range={range}&interval=1d");
        match client
            .get(&url)
            .header("Accept", "application/json")
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                return resp
                    .text()
                    .await
                    .map_err(|e| WidgetError::Network(e.to_string()));
            }
            Ok(resp) => {
                last_err = format!("{host} respondió HTTP {}", resp.status());
            }
            Err(e) => {
                last_err = format!("{host}: {e}");
            }
        }
    }
    Err(WidgetError::Network(last_err))
}

async fn fetch_ft_latest(client: &Client, ft_symbol: &str) -> Result<NavPoint, WidgetError> {
    let url = format!(
        "https://markets.ft.com/data/funds/tearsheet/summary?s={}",
        urlencoding::encode(ft_symbol)
    );
    let resp = client
        .get(&url)
        .header("Accept", "text/html")
        .send()
        .await
        .map_err(|e| WidgetError::Network(e.to_string()))?;
    if !resp.status().is_success() {
        return Err(WidgetError::Network(format!(
            "FT respondió HTTP {} para {ft_symbol}",
            resp.status()
        )));
    }
    let html = resp
        .text()
        .await
        .map_err(|e| WidgetError::Network(e.to_string()))?;
    parse_ft_summary_html(&html)
}

fn merge_point_into_series(
    mut series: FundNavSeries,
    point: NavPoint,
    source: &str,
) -> FundNavSeries {
    let mut by_date: BTreeMap<String, f64> =
        series.points.into_iter().map(|p| (p.date, p.nav)).collect();
    if !by_date.contains_key(&point.date) {
        by_date.insert(point.date, point.nav);
    }
    series.points = by_date
        .into_iter()
        .map(|(date, nav)| NavPoint { date, nav })
        .collect();
    series.source = source.to_string();
    series.is_stale = false;
    series
}

pub async fn search_yahoo_assets(query: &str) -> Result<Vec<YahooSearchHit>, WidgetError> {
    let trimmed = query.trim();
    if trimmed.len() < 2 {
        return Ok(vec![]);
    }
    let client = build_http_client()?;
    let encoded = urlencoding::encode(trimmed);
    let hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
    let mut last_err = String::new();

    for host in hosts {
        let url =
            format!("https://{host}/v1/finance/search?q={encoded}&quotesCount=8&newsCount=0");
        match client
            .get(&url)
            .header("Accept", "application/json")
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                let body = resp
                    .text()
                    .await
                    .map_err(|e| WidgetError::Network(e.to_string()))?;
                return parse_yahoo_search_json(&body);
            }
            Ok(resp) => last_err = format!("{host} respondió HTTP {}", resp.status()),
            Err(e) => last_err = format!("{host}: {e}"),
        }
    }
    Err(WidgetError::Network(last_err))
}

pub async fn resolve_asset_quote(symbol: &str) -> Result<AssetQuoteMeta, WidgetError> {
    let client = build_http_client()?;
    let body = fetch_yahoo_chart_raw(&client, symbol.trim(), "5d").await?;
    let root: Value = serde_json::from_str(&body)?;
    let meta = root
        .pointer("/chart/result/0/meta")
        .ok_or_else(|| WidgetError::Parse(format!("Sin metadata para {symbol}")))?;

    let canonical_symbol = meta
        .get("symbol")
        .and_then(|v| v.as_str())
        .unwrap_or(symbol)
        .to_string();
    let currency = meta
        .get("currency")
        .and_then(|v| v.as_str())
        .unwrap_or("EUR")
        .to_string();
    let long_name = meta
        .get("longName")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let short_name = meta
        .get("shortName")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let exchange = meta
        .get("exchangeName")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let instrument_type = meta
        .get("instrumentType")
        .and_then(|v| v.as_str())
        .unwrap_or("ASSET")
        .to_string();

    let (series, _) = parse_yahoo_chart_with_currency(&canonical_symbol, &canonical_symbol, &body)?;
    let latest_native = series
        .points
        .last()
        .map(|p| p.nav)
        .or_else(|| meta.get("regularMarketPrice").and_then(|v| v.as_f64()))
        .unwrap_or(0.0);

    let latest_eur = if let Some((fx_ccy, scale)) = fx_base_currency(&currency) {
        let fx_symbol = format!("{fx_ccy}EUR=X");
        match fetch_yahoo_chart_raw(&client, &fx_symbol, "5d").await {
            Ok(fx_body) => {
                let (fx_s, _) = parse_yahoo_chart_with_currency(&fx_symbol, &fx_symbol, &fx_body)?;
                let rate = fx_s.points.last().map(|p| p.nav).unwrap_or(1.0);
                (latest_native * scale * rate * 10000.0).round() / 10000.0
            }
            Err(_) => latest_native,
        }
    } else {
        latest_native
    };

    let name = if !long_name.is_empty() {
        long_name
    } else if !short_name.is_empty() {
        short_name.clone()
    } else {
        canonical_symbol.clone()
    };
    let display_short = if !short_name.is_empty() && short_name != canonical_symbol {
        short_name
    } else {
        name.chars().take(24).collect()
    };

    let ter_info = resolve_ft_fund_ter(
        &client,
        &canonical_symbol,
        &name,
        None,
        Some(&instrument_type),
    )
    .await;

    Ok(AssetQuoteMeta {
        symbol: canonical_symbol,
        name,
        short_name: display_short,
        currency,
        exchange,
        instrument_type,
        latest_price_native: latest_native,
        latest_price_eur: latest_eur,
        ocf: ter_info.ocf,
        isin: ter_info.isin,
        ft_symbol: ter_info.ft_symbol,
    })
}

pub async fn fetch_assets_in_eur(
    specs: &[AssetFetchSpec],
    cached: Option<&NavCacheFile>,
) -> Result<NavFetchResult, WidgetError> {
    let client = build_http_client()?;
    let mut warnings: Vec<String> = Vec::new();
    let mut pending_series: Vec<(AssetFetchSpec, FundNavSeries, String)> = Vec::new();
    let mut out_series: BTreeMap<String, FundNavSeries> = BTreeMap::new();
    let mut needed_fx: BTreeSet<String> = BTreeSet::new();
    let mut any_live = false;

    let mut handles = Vec::new();
    for spec in specs {
        let c = client.clone();
        let sp = spec.clone();
        handles.push(tokio::spawn(async move {
            let res = fetch_yahoo_chart_raw(&c, &sp.symbol, "10y")
                .await
                .and_then(|body| parse_yahoo_chart_with_currency(&sp.id, &sp.symbol, &body));
            (sp, res)
        }));
    }

    for handle in handles {
        let (spec, res) = handle
            .await
            .map_err(|e| WidgetError::Network(e.to_string()))?;

        match res {
            Ok((series, currency)) => {
                any_live = true;
                if let Some((fx_ccy, _)) = fx_base_currency(&currency) {
                    needed_fx.insert(fx_ccy);
                }
                pending_series.push((spec, series, currency));
            }
            Err(yahoo_err) => {
                let prev_cached = cached.and_then(|c| c.series.get(&spec.id)).cloned();
                if let Some(ft_sym) = spec.ft_symbol.as_deref() {
                    match fetch_ft_latest(&client, ft_sym).await {
                        Ok(ft_pt) => {
                            any_live = true;
                            warnings.push(format!(
                                "{}: Yahoo falló ({yahoo_err}); actualizado con FT ({}).",
                                spec.id, ft_pt.date
                            ));
                            let merged = if let Some(prev) = prev_cached {
                                merge_point_into_series(prev, ft_pt, "yahoo+ft")
                            } else {
                                FundNavSeries {
                                    isin: spec.id.clone(),
                                    source: "ft".to_string(),
                                    symbol: Some(ft_sym.to_string()),
                                    native_currency: Some("EUR".to_string()),
                                    is_stale: false,
                                    points: vec![ft_pt],
                                }
                            };
                            out_series.insert(spec.id.clone(), merged);
                            continue;
                        }
                        Err(ft_err) => {
                            warnings.push(format!("{}: FT también falló ({ft_err}).", spec.id));
                        }
                    }
                }

                if let Some(mut stale) = prev_cached {
                    stale.is_stale = true;
                    warnings.push(format!(
                        "{}: usando caché local (Yahoo: {yahoo_err}).",
                        spec.id
                    ));
                    out_series.insert(spec.id.clone(), stale);
                } else {
                    warnings.push(format!("Sin datos para {}: {yahoo_err}", spec.id));
                }
            }
        }
    }

    // Fetch each required FX pair ({CCY}EUR=X) once in parallel
    let mut fx_map: BTreeMap<String, FundNavSeries> = BTreeMap::new();
    let mut fx_handles = Vec::new();
    for ccy in needed_fx {
        let c = client.clone();
        fx_handles.push(tokio::spawn(async move {
            let pair = format!("{ccy}EUR=X");
            let res = fetch_yahoo_chart_raw(&c, &pair, "10y")
                .await
                .and_then(|body| parse_yahoo_chart_with_currency(&pair, &pair, &body));
            (ccy, res)
        }));
    }
    for handle in fx_handles {
        if let Ok((ccy, Ok((fx_series, _)))) = handle.await {
            fx_map.insert(ccy, fx_series);
        }
    }

    for (spec, series, currency) in pending_series {
        if let Some((fx_ccy, _)) = fx_base_currency(&currency) {
            if let Some(fx_s) = fx_map.get(&fx_ccy) {
                let converted = convert_series_to_eur(series, &currency, Some(fx_s));
                out_series.insert(spec.id, converted);
            } else {
                warnings.push(format!(
                    "{}: no se pudo obtener FX {fx_ccy}EUR=X; mostrando en {currency}.",
                    spec.id
                ));
                out_series.insert(spec.id, series);
            }
        } else {
            out_series.insert(spec.id, series);
        }
    }

    // Fetch MSCI World EUR benchmark (EUNL.DE, fallback IWDA.AS) for Beta calculations
    let mut bench_series: Option<FundNavSeries> = None;
    for bench_sym in ["EUNL.DE", "IWDA.AS"] {
        if let Ok(body) = fetch_yahoo_chart_raw(&client, bench_sym, "10y").await {
            if let Ok((s, _)) = parse_yahoo_chart_with_currency(BENCHMARK_SERIES_KEY, bench_sym, &body) {
                if !s.points.is_empty() {
                    bench_series = Some(s);
                    break;
                }
            }
        }
    }
    if let Some(bs) = bench_series {
        out_series.insert(BENCHMARK_SERIES_KEY.to_string(), bs);
    } else if let Some(prev_bench) = cached.and_then(|c| c.series.get(BENCHMARK_SERIES_KEY)) {
        out_series.insert(BENCHMARK_SERIES_KEY.to_string(), prev_bench.clone());
    }

    if out_series.is_empty() {
        return Err(WidgetError::Network(
            warnings.join(" | "),
        ));
    }

    let fetched_at: DateTime<Utc> = Utc::now();
    Ok(NavFetchResult {
        series: out_series,
        fetched_at: fetched_at.to_rfc3339(),
        origin: if any_live { "live" } else { "cache" }.to_string(),
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_yahoo_chart_json_and_skips_nulls() {
        let sample = r#"{
            "chart": {
                "result": [{
                    "meta": { "currency": "EUR" },
                    "timestamp": [1766966400, 1767052800, 1767052800],
                    "indicators": {
                        "quote": [{
                            "close": [611.51724, null, 613.26591]
                        }]
                    }
                }]
            }
        }"#;
        let (series, ccy) =
            parse_yahoo_chart_with_currency("IE00BFPM9V94", "0P00011HBK.F", sample).unwrap();
        assert_eq!(ccy, "EUR");
        assert_eq!(series.isin, "IE00BFPM9V94");
        assert_eq!(series.points.len(), 2);
        assert_eq!(series.points[0].nav, 611.5172);
        assert_eq!(series.points[1].nav, 613.2659);
    }

    #[test]
    fn converts_usd_and_gbp_pence_series_to_eur_with_locf() {
        let usd_series = FundNavSeries {
            isin: "VOO".to_string(),
            source: "yahoo".to_string(),
            symbol: Some("VOO".to_string()),
            native_currency: Some("USD".to_string()),
            is_stale: false,
            points: vec![
                NavPoint { date: "2026-01-02".to_string(), nav: 100.0 },
                NavPoint { date: "2026-01-05".to_string(), nav: 110.0 },
            ],
        };
        let usd_fx = FundNavSeries {
            isin: "USDEUR=X".to_string(),
            source: "yahoo".to_string(),
            symbol: Some("USDEUR=X".to_string()),
            native_currency: Some("EUR".to_string()),
            is_stale: false,
            points: vec![
                NavPoint { date: "2026-01-02".to_string(), nav: 0.90 },
                // 2026-01-05 missing -> LOCF keeps 0.90
            ],
        };
        let eur_from_usd = convert_series_to_eur(usd_series, "USD", Some(&usd_fx));
        assert_eq!(eur_from_usd.points[0].nav, 90.0);
        assert_eq!(eur_from_usd.points[1].nav, 99.0);

        let gbp_pence = FundNavSeries {
            isin: "VUAG.L".to_string(),
            source: "yahoo".to_string(),
            symbol: Some("VUAG.L".to_string()),
            native_currency: Some("GBp".to_string()),
            is_stale: false,
            points: vec![NavPoint { date: "2026-01-02".to_string(), nav: 8000.0 }], // £80.00
        };
        let gbp_fx = FundNavSeries {
            isin: "GBPEUR=X".to_string(),
            source: "yahoo".to_string(),
            symbol: Some("GBPEUR=X".to_string()),
            native_currency: Some("EUR".to_string()),
            is_stale: false,
            points: vec![NavPoint { date: "2026-01-02".to_string(), nav: 1.20 }],
        };
        let eur_from_gbp = convert_series_to_eur(gbp_pence, "GBp", Some(&gbp_fx));
        assert_eq!(eur_from_gbp.points[0].nav, 96.0);
    }

    #[test]
    fn parses_yahoo_search_results() {
        let json = r#"{
            "quotes": [
                {"symbol": "VWCE.DE", "shortname": "Vanguard FTSE All-World", "quoteType": "ETF", "exchDisp": "XETRA"},
                {"symbol": "EURUSD=X", "shortname": "EUR/USD", "quoteType": "CURRENCY", "exchDisp": "CCY"}
            ]
        }"#;
        let hits = parse_yahoo_search_json(json).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].symbol, "VWCE.DE");
        assert_eq!(hits[0].quote_type, "ETF");
    }

    #[test]
    fn parses_ft_summary_html_price_and_date() {
        let html = r#"
            <li><span class="mod-ui-data-list__label">Price (EUR)</span><span class="mod-ui-data-list__value">1,234.56</span></li>
            <div class="mod-disclaimer">Data delayed at least 15 minutes, as of ... As of Nov 30 2026.</div>
        "#;
        let pt = parse_ft_summary_html(html).unwrap();
        assert_eq!(pt.nav, 1234.56);
        assert_eq!(pt.date, "2026-11-30");
    }

    #[test]
    fn parses_ft_ongoing_charge_and_isin() {
        let fund_html = r#"<li><span>Ongoing charge</span><span>1.09%</span></li>"#;
        assert_eq!(parse_ft_ongoing_charge_html(fund_html), Some(0.0109));

        let etf_html = r#"<li><span>Expense ratio</span><span>0.03%</span></li>"#;
        assert_eq!(parse_ft_ongoing_charge_html(etf_html), Some(0.0003));

        assert_eq!(parse_ft_ongoing_charge_html("<div>no fee data</div>"), None);
        assert_eq!(
            extract_isin_from_ft_symbol("LU0690375182:EUR"),
            Some("LU0690375182".to_string())
        );
        assert_eq!(extract_isin_from_ft_symbol("VWCE:GER:EUR"), None);
    }

    #[test]
    fn parses_ft_holdings_sectors_and_geography() {
        let html = r#"
            <h3>Weightings</h3>
            <table>
                <tr><td>Technology</td><td>32.24%</td><td>34.10%</td></tr>
                <tr><td>Healthcare</td><td>17.89%</td><td>11.41%</td></tr>
            </table>
            <table>
                <tr><td>Americas</td><td>79.58%</td><td>64.33%</td></tr>
                <tr><td>United States</td><td>79.58%</td><td>64.33%</td></tr>
                <tr><td>Greater Asia</td><td>3.56%</td><td>8.58%</td></tr>
                <tr><td>Developed Asia</td><td>3.56%</td><td>6.60%</td></tr>
                <tr><td>Greater Europe</td><td>16.86%</td><td>16.95%</td></tr>
            </table>
            <h3>Top 10 holdings</h3>
            <table>
                <tr><td>Top 10 holdings as a per cent of portfolio</td></tr>
                <tr><td>--</td><td>49.40%</td><td>0.00%</td><td>49.40%</td></tr>
                <tr><td>Category average</td><td>% Net assets</td><td>% Short</td><td>% Long</td></tr>
            </table>
            <table>
                <tr><td>Waters Corp <span>WAT:NYQ</span></td><td>+25.65%</td><td>6.47%</td><td></td></tr>
                <tr><td>Mastercard Incorporated <span>MA:NYQ</span></td><td>-3.10%</td><td>5.58%</td><td></td></tr>
            </table>
        "#;
        let parsed = parse_ft_holdings_html(html, Some("LU0690375182:EUR".to_string())).unwrap();
        assert_eq!(parsed.top10_total_pct, Some(49.4));
        assert_eq!(parsed.sectors.len(), 2);
        assert_eq!(parsed.sectors[0].name, "Technology");
        assert_eq!(parsed.sectors[0].weight_pct, 32.24);
        // Americas & Greater Asia dropped (sub-regions present), Greater Europe kept (no sub-region)
        assert_eq!(parsed.markets.len(), 3);
        assert!(parsed.markets.iter().any(|m| m.name == "United States"));
        assert!(parsed.markets.iter().any(|m| m.name == "Developed Asia"));
        assert!(parsed.markets.iter().any(|m| m.name == "Greater Europe"));
        assert!(!parsed.markets.iter().any(|m| m.name == "Americas"));
        assert_eq!(parsed.top_holdings.len(), 2);
        assert_eq!(parsed.top_holdings[0].name, "Waters Corp");
        assert_eq!(parsed.top_holdings[0].weight_pct, 6.47);
    }
}
