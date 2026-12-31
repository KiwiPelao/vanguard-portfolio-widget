use crate::types::{
    FundNavSeries, FundSymbolSpec, NavCacheFile, NavFetchResult, NavPoint, WidgetError,
    DEFAULT_FUNDS,
};
use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use regex::Regex;
use reqwest::Client;
use serde_json::Value;
use std::collections::BTreeMap;
use std::time::Duration;

const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

pub fn build_http_client() -> Result<Client, WidgetError> {
    Client::builder()
        .user_agent(BROWSER_UA)
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| WidgetError::Network(e.to_string()))
}

/// Parses Yahoo Finance v8 chart JSON into deduplicated, sorted daily EUR NAV points.
pub fn parse_yahoo_chart_json(isin: &str, symbol: &str, json_body: &str) -> Result<FundNavSeries, WidgetError> {
    let root: Value = serde_json::from_str(json_body)?;
    let result = root
        .pointer("/chart/result/0")
        .ok_or_else(|| WidgetError::Parse(format!("Respuesta Yahoo sin chart.result[0] para {symbol}")))?;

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

    Ok(FundNavSeries {
        isin: isin.to_string(),
        source: "yahoo".to_string(),
        symbol: Some(symbol.to_string()),
        is_stale: false,
        points,
    })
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

async fn fetch_yahoo_fund(client: &Client, spec: &FundSymbolSpec) -> Result<FundNavSeries, WidgetError> {
    let hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
    let mut last_err = String::new();

    for host in hosts {
        let url = format!(
            "https://{host}/v8/finance/chart/{}?range=5y&interval=1d",
            spec.yahoo_symbol
        );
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
                return parse_yahoo_chart_json(spec.isin, spec.yahoo_symbol, &body);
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

async fn fetch_ft_latest(client: &Client, spec: &FundSymbolSpec) -> Result<NavPoint, WidgetError> {
    let url = format!(
        "https://markets.ft.com/data/funds/tearsheet/summary?s={}",
        spec.ft_symbol
    );
    let resp = client
        .get(&url)
        .header("Accept", "text/html")
        .send()
        .await
        .map_err(|e| WidgetError::Network(e.to_string()))?;
    if !resp.status().is_success() {
        return Err(WidgetError::Network(format!(
            "FT respondió HTTP {} para {}",
            resp.status(),
            spec.ft_symbol
        )));
    }
    let html = resp
        .text()
        .await
        .map_err(|e| WidgetError::Network(e.to_string()))?;
    parse_ft_summary_html(&html)
}

fn merge_point_into_series(mut series: FundNavSeries, point: NavPoint, source: &str) -> FundNavSeries {
    let mut by_date: BTreeMap<String, f64> = series
        .points
        .into_iter()
        .map(|p| (p.date, p.nav))
        .collect();
    // Only insert FT point if it is strictly newer or absent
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

pub async fn fetch_all_funds(cached: Option<&NavCacheFile>) -> Result<NavFetchResult, WidgetError> {
    let client = build_http_client()?;
    let mut warnings: Vec<String> = Vec::new();
    let mut out_series: BTreeMap<String, FundNavSeries> = BTreeMap::new();
    let mut any_live = false;

    // Fetch all 5 funds in parallel from Yahoo Finance
    let mut handles = Vec::new();
    for spec in DEFAULT_FUNDS {
        let c = client.clone();
        handles.push(tokio::spawn(async move {
            let res = fetch_yahoo_fund(&c, &spec).await;
            (spec, res)
        }));
    }

    for handle in handles {
        let (spec, res) = handle
            .await
            .map_err(|e| WidgetError::Network(e.to_string()))?;

        match res {
            Ok(series) => {
                any_live = true;
                out_series.insert(spec.isin.to_string(), series);
            }
            Err(yahoo_err) => {
                let prev_cached = cached.and_then(|c| c.series.get(spec.isin)).cloned();
                match fetch_ft_latest(&client, &spec).await {
                    Ok(ft_pt) => {
                        any_live = true;
                        warnings.push(format!(
                            "{}: Yahoo falló ({yahoo_err}); actualizado con FT ({}).",
                            spec.isin, ft_pt.date
                        ));
                        let merged = if let Some(prev) = prev_cached {
                            merge_point_into_series(prev, ft_pt, "yahoo+ft")
                        } else {
                            FundNavSeries {
                                isin: spec.isin.to_string(),
                                source: "ft".to_string(),
                                symbol: Some(spec.ft_symbol.to_string()),
                                is_stale: false,
                                points: vec![ft_pt],
                            }
                        };
                        out_series.insert(spec.isin.to_string(), merged);
                    }
                    Err(ft_err) => {
                        if let Some(mut stale) = prev_cached {
                            stale.is_stale = true;
                            warnings.push(format!(
                                "{}: usando caché local (Yahoo: {yahoo_err}; FT: {ft_err}).",
                                spec.isin
                            ));
                            out_series.insert(spec.isin.to_string(), stale);
                        } else {
                            return Err(WidgetError::Network(format!(
                                "Sin datos para {} (Yahoo: {yahoo_err}; FT: {ft_err})",
                                spec.isin
                            )));
                        }
                    }
                }
            }
        }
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
                    "timestamp": [1766966400, 1767052800, 1767052800],
                    "indicators": {
                        "quote": [{
                            "close": [611.51724, null, 613.26591]
                        }]
                    }
                }]
            }
        }"#;
        let series = parse_yahoo_chart_json("IE00BFPM9V94", "0P00011HBK.F", sample).unwrap();
        assert_eq!(series.isin, "IE00BFPM9V94");
        assert_eq!(series.points.len(), 2);
        assert_eq!(series.points[0].nav, 611.5172);
        assert_eq!(series.points[1].nav, 613.2659);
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
}
