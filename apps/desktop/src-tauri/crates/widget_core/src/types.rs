use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const PORTFOLIO_FILENAME: &str = "portfolio.json";
pub const DEFAULT_PORTFOLIO_ID: &str = "vanguard-default";
pub const ALL_PORTFOLIOS_ID: &str = "__ALL__";
pub const BENCHMARK_SERIES_KEY: &str = "__BENCH_MSCI_WORLD__";
pub const CACHE_TTL_SECONDS: i64 = 4 * 60 * 60; // 4 hours
pub const HOLDINGS_CACHE_TTL_SECONDS: i64 = 7 * 24 * 60 * 60; // 7 days

#[derive(Debug, Clone)]
pub struct FundSymbolSpec {
    pub isin: &'static str,
    pub yahoo_symbol: &'static str,
    pub ft_symbol: &'static str,
    pub name: &'static str,
    pub short_name: &'static str,
    pub category: &'static str,
    pub ocf: f64,
    pub default_weight: f64,
}

pub const DEFAULT_FUNDS: [FundSymbolSpec; 5] = [
    FundSymbolSpec {
        isin: "IE00BFPM9V94",
        yahoo_symbol: "0P00011HBK.F",
        ft_symbol: "IE00BFPM9V94:EUR",
        name: "Vanguard U.S. 500 Stock Index Fund Institutional Plus EUR Acc",
        short_name: "US 500",
        category: "S&P 500",
        ocf: 0.0006,
        default_weight: 0.44,
    },
    FundSymbolSpec {
        isin: "IE00BFPM9L96",
        yahoo_symbol: "0P00011HBL.F",
        ft_symbol: "IE00BFPM9L96:EUR",
        name: "Vanguard European Stock Index Fund Institutional Plus EUR Acc",
        short_name: "Europa",
        category: "MSCI Europe",
        ocf: 0.0008,
        default_weight: 0.27,
    },
    FundSymbolSpec {
        isin: "IE00BFPM9J74",
        yahoo_symbol: "0P00011HBQ.F",
        ft_symbol: "IE00BFPM9J74:EUR",
        name: "Vanguard Emerging Markets Stock Index Fund Institutional Plus EUR Acc",
        short_name: "Emergentes",
        category: "MSCI EM",
        ocf: 0.0016,
        default_weight: 0.11,
    },
    FundSymbolSpec {
        isin: "IE00BFRTDD83",
        yahoo_symbol: "0P00011OE2.F",
        ft_symbol: "IE00BFRTDD83:EUR",
        name: "Vanguard Global Small-Cap Index Fund Institutional Plus EUR Acc",
        short_name: "Small-Cap",
        category: "MSCI Small Cap",
        ocf: 0.0024,
        default_weight: 0.10,
    },
    FundSymbolSpec {
        isin: "IE00BFPM9P35",
        yahoo_symbol: "0P00011HBN.F",
        ft_symbol: "IE00BFPM9P35:EUR",
        name: "Vanguard Japan Stock Index Fund Institutional Plus EUR Acc",
        short_name: "Japón",
        category: "MSCI Japan",
        ocf: 0.0012,
        default_weight: 0.08,
    },
];

pub fn find_default_fund(isin: &str) -> Option<&'static FundSymbolSpec> {
    DEFAULT_FUNDS.iter().find(|f| f.isin == isin)
}

pub fn find_default_fund_by_symbol(symbol: &str) -> Option<&'static FundSymbolSpec> {
    let s = symbol.trim();
    DEFAULT_FUNDS
        .iter()
        .find(|f| f.yahoo_symbol.eq_ignore_ascii_case(s) || f.isin.eq_ignore_ascii_case(s))
}

#[derive(Debug, Clone)]
pub struct AssetFetchSpec {
    pub id: String,
    pub symbol: String,
    pub ft_symbol: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YahooSearchHit {
    pub symbol: String,
    pub name: String,
    pub short_name: String,
    pub quote_type: String,
    pub exchange: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AssetTerLookup {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ocf: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub isin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ft_symbol: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetQuoteMeta {
    pub symbol: String,
    pub name: String,
    pub short_name: String,
    pub currency: String,
    pub exchange: String,
    pub instrument_type: String,
    pub latest_price_native: f64,
    pub latest_price_eur: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ocf: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub isin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ft_symbol: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NavPoint {
    pub date: String,
    pub nav: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundNavSeries {
    pub isin: String,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_currency: Option<String>,
    #[serde(default)]
    pub is_stale: bool,
    pub points: Vec<NavPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavCacheFile {
    pub fetched_at: String,
    pub series: BTreeMap<String, FundNavSeries>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavFetchResult {
    pub series: BTreeMap<String, FundNavSeries>,
    pub fetched_at: String,
    pub origin: String, // "live" | "cache" | "snapshot"
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayConfig {
    pub default_mode: String,
    pub default_range: String,
    pub background_opacity: f64,
    pub window_mode: String,
    pub locked_position: bool,
}

impl Default for DisplayConfig {
    fn default() -> Self {
        Self {
            default_mode: "percent".to_string(),
            default_range: "YTD".to_string(),
            background_opacity: 1.0,
            window_mode: "normal".to_string(),
            locked_position: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributionsConfig {
    pub total_contributed_eur: f64,
}

/// Legacy v1 holding kept for lossless migration.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundHoldingConfig {
    pub isin: String,
    pub target_weight: f64,
    pub shares: f64,
}

/// Legacy v1 config kept for lossless migration.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioConfigV1 {
    pub schema_version: u32,
    pub updated_at: String,
    pub portfolio_name: String,
    pub currency: String,
    pub display: DisplayConfig,
    pub contributions: ContributionsConfig,
    pub funds: Vec<FundHoldingConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NameWeight {
    pub name: String,
    pub weight_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CustomFactsheetOverride {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub as_of_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top10_total_pct: Option<f64>,
    #[serde(default)]
    pub top_holdings: Vec<NameWeight>,
    #[serde(default)]
    pub sectors: Vec<NameWeight>,
    #[serde(default)]
    pub markets: Vec<NameWeight>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pe: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dividend_yield: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sri: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AssetHoldingsData {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ft_symbol: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub as_of_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fetched_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top10_total_pct: Option<f64>,
    #[serde(default)]
    pub top_holdings: Vec<NameWeight>,
    #[serde(default)]
    pub sectors: Vec<NameWeight>,
    #[serde(default)]
    pub markets: Vec<NameWeight>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HoldingsCacheFile {
    #[serde(default)]
    pub entries: BTreeMap<String, AssetHoldingsData>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetHoldingConfig {
    pub id: String,
    pub symbol: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub isin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ft_symbol: Option<String>,
    pub name: String,
    pub short_name: String,
    pub category: String,
    #[serde(default = "default_eur")]
    pub currency: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ocf: Option<f64>,
    pub target_weight: f64,
    pub shares: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_factsheet: Option<CustomFactsheetOverride>,
}

fn default_eur() -> String {
    "EUR".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioEntry {
    pub id: String,
    pub name: String,
    #[serde(default = "default_eur")]
    pub currency: String,
    pub contributions: ContributionsConfig,
    pub funds: Vec<AssetHoldingConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioConfigV2 {
    pub schema_version: u32,
    pub updated_at: String,
    pub active_portfolio_id: String,
    pub display: DisplayConfig,
    pub portfolios: Vec<PortfolioEntry>,
}

impl Default for PortfolioConfigV2 {
    fn default() -> Self {
        Self {
            schema_version: 2,
            updated_at: "2026-12-31T17:00:00Z".to_string(),
            active_portfolio_id: DEFAULT_PORTFOLIO_ID.to_string(),
            display: DisplayConfig::default(),
            portfolios: vec![PortfolioEntry {
                id: DEFAULT_PORTFOLIO_ID.to_string(),
                name: "Mi Cartera".to_string(),
                currency: "EUR".to_string(),
                contributions: ContributionsConfig {
                    total_contributed_eur: 0.0,
                },
                funds: DEFAULT_FUNDS
                    .iter()
                    .map(|f| AssetHoldingConfig {
                        id: f.isin.to_string(),
                        symbol: f.yahoo_symbol.to_string(),
                        isin: Some(f.isin.to_string()),
                        ft_symbol: Some(f.ft_symbol.to_string()),
                        name: f.name.to_string(),
                        short_name: f.short_name.to_string(),
                        category: f.category.to_string(),
                        currency: "EUR".to_string(),
                        ocf: Some(f.ocf),
                        target_weight: f.default_weight,
                        shares: 0.0,
                        custom_factsheet: None,
                    })
                    .collect(),
            }],
        }
    }
}

impl PortfolioConfigV2 {
    pub fn collect_unique_fetch_specs(&self) -> Vec<AssetFetchSpec> {
        let mut seen = BTreeMap::new();
        for p in &self.portfolios {
            for f in &p.funds {
                if !seen.contains_key(&f.id) {
                    let ft_sym = f.ft_symbol.clone().or_else(|| {
                        f.isin
                            .as_deref()
                            .and_then(find_default_fund)
                            .map(|d| d.ft_symbol.to_string())
                    });
                    seen.insert(
                        f.id.clone(),
                        AssetFetchSpec {
                            id: f.id.clone(),
                            symbol: f.symbol.clone(),
                            ft_symbol: ft_sym,
                        },
                    );
                }
            }
        }
        seen.into_values().collect()
    }
}

/// Parses raw JSON as either schemaVersion 2 or legacy schemaVersion 1,
/// returning `(config_v2, migrated_from_v1)`.
pub fn parse_or_migrate_config(raw: &str) -> Result<(PortfolioConfigV2, bool), WidgetError> {
    let val: serde_json::Value = serde_json::from_str(raw)?;
    let version = val
        .get("schemaVersion")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);

    if version == 2 {
        let mut cfg: PortfolioConfigV2 = serde_json::from_value(val)?;
        if cfg.portfolios.is_empty() {
            return Err(WidgetError::Parse(
                "El archivo portfolio.json no contiene ninguna cartera.".to_string(),
            ));
        }
        if cfg.active_portfolio_id != ALL_PORTFOLIOS_ID
            && !cfg.portfolios.iter().any(|p| p.id == cfg.active_portfolio_id)
        {
            cfg.active_portfolio_id = cfg.portfolios[0].id.clone();
        }
        return Ok((cfg, false));
    }

    if version == 1 || val.get("funds").is_some() {
        let v1: PortfolioConfigV1 = serde_json::from_value(val)?;
        let mut display = v1.display;
        if v1.updated_at == "2026-12-31T14:51:00Z" && display.window_mode == "desktop_pinned" {
            display.window_mode = "normal".to_string();
        }
        let funds: Vec<AssetHoldingConfig> = v1
            .funds
            .into_iter()
            .map(|h| {
                if let Some(def) = find_default_fund(&h.isin) {
                    AssetHoldingConfig {
                        id: h.isin.clone(),
                        symbol: def.yahoo_symbol.to_string(),
                        isin: Some(h.isin),
                        ft_symbol: Some(def.ft_symbol.to_string()),
                        name: def.name.to_string(),
                        short_name: def.short_name.to_string(),
                        category: def.category.to_string(),
                        currency: "EUR".to_string(),
                        ocf: Some(def.ocf),
                        target_weight: h.target_weight,
                        shares: h.shares,
                        custom_factsheet: None,
                    }
                } else {
                    AssetHoldingConfig {
                        id: h.isin.clone(),
                        symbol: h.isin.clone(),
                        isin: Some(h.isin.clone()),
                        ft_symbol: Some(format!("{}:EUR", h.isin)),
                        name: h.isin.clone(),
                        short_name: h.isin,
                        category: "Fondo Indexado".to_string(),
                        currency: "EUR".to_string(),
                        ocf: None,
                        target_weight: h.target_weight,
                        shares: h.shares,
                        custom_factsheet: None,
                    }
                }
            })
            .collect();

        let cfg = PortfolioConfigV2 {
            schema_version: 2,
            updated_at: v1.updated_at,
            active_portfolio_id: DEFAULT_PORTFOLIO_ID.to_string(),
            display,
            portfolios: vec![PortfolioEntry {
                id: DEFAULT_PORTFOLIO_ID.to_string(),
                name: v1.portfolio_name,
                currency: "EUR".to_string(),
                contributions: v1.contributions,
                funds,
            }],
        };
        return Ok((cfg, true));
    }

    Err(WidgetError::Parse(
        "Versión de esquema de portfolio.json no soportada.".to_string(),
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveSyncStatus {
    pub connected: bool,
    pub email: Option<String>,
    pub client_id: String,
    pub has_client_secret: bool,
    pub has_embedded_oauth: bool,
    pub storage_mode: String, // "appDataFolder"
    pub file_id: Option<String>,
    pub last_synced_at: Option<String>,
    pub state: String, // "idle" | "syncing" | "synced" | "error"
    pub message: Option<String>,
}

impl DriveSyncStatus {
    pub fn disconnected(has_embedded_oauth: bool) -> Self {
        Self {
            connected: false,
            email: None,
            client_id: String::new(),
            has_client_secret: has_embedded_oauth,
            has_embedded_oauth,
            storage_mode: "appDataFolder".to_string(),
            file_id: None,
            last_synced_at: None,
            state: "idle".to_string(),
            message: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveTokens {
    pub client_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_secret: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>, // Legacy field ignored for appDataFolder
    pub file_id: Option<String>,
    pub email: Option<String>,
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at_epoch: i64,
    pub last_synced_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, thiserror::Error)]
pub enum WidgetError {
    #[error("Error de red: {0}")]
    Network(String),
    #[error("Error de formato de datos: {0}")]
    Parse(String),
    #[error("Error de almacenamiento local: {0}")]
    Io(#[from] std::io::Error),
    #[error("Error JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Error Google Drive OAuth/API: {0}")]
    Drive(String),
}
