use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const DEFAULT_DRIVE_FOLDER_ID: &str = "1KUNz_tJOzgFGZ9WaGw9mleyukMwCx789";
pub const PORTFOLIO_FILENAME: &str = "portfolio.json";
pub const CACHE_TTL_SECONDS: i64 = 4 * 60 * 60; // 4 hours

#[derive(Debug, Clone)]
pub struct FundSymbolSpec {
    pub isin: &'static str,
    pub yahoo_symbol: &'static str,
    pub ft_symbol: &'static str,
    pub default_weight: f64,
}

pub const DEFAULT_FUNDS: [FundSymbolSpec; 5] = [
    FundSymbolSpec {
        isin: "IE00BFPM9V94",
        yahoo_symbol: "0P00011HBK.F",
        ft_symbol: "IE00BFPM9V94:EUR",
        default_weight: 0.44,
    },
    FundSymbolSpec {
        isin: "IE00BFPM9L96",
        yahoo_symbol: "0P00011HBL.F",
        ft_symbol: "IE00BFPM9L96:EUR",
        default_weight: 0.27,
    },
    FundSymbolSpec {
        isin: "IE00BFPM9J74",
        yahoo_symbol: "0P00011HBQ.F",
        ft_symbol: "IE00BFPM9J74:EUR",
        default_weight: 0.11,
    },
    FundSymbolSpec {
        isin: "IE00BFRTDD83",
        yahoo_symbol: "0P00011OE2.F",
        ft_symbol: "IE00BFRTDD83:EUR",
        default_weight: 0.10,
    },
    FundSymbolSpec {
        isin: "IE00BFPM9P35",
        yahoo_symbol: "0P00011HBN.F",
        ft_symbol: "IE00BFPM9P35:EUR",
        default_weight: 0.08,
    },
];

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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributionsConfig {
    pub total_contributed_eur: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FundHoldingConfig {
    pub isin: String,
    pub target_weight: f64,
    pub shares: f64,
}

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

impl Default for PortfolioConfigV1 {
    fn default() -> Self {
        Self {
            schema_version: 1,
            updated_at: "2026-12-31T14:51:00Z".to_string(),
            portfolio_name: "Mi Cartera".to_string(),
            currency: "EUR".to_string(),
            display: DisplayConfig {
                default_mode: "percent".to_string(),
                default_range: "YTD".to_string(),
                background_opacity: 1.0,
                window_mode: "desktop_pinned".to_string(),
                locked_position: false,
            },
            contributions: ContributionsConfig {
                total_contributed_eur: 0.0,
            },
            funds: DEFAULT_FUNDS
                .iter()
                .map(|f| FundHoldingConfig {
                    isin: f.isin.to_string(),
                    target_weight: f.default_weight,
                    shares: 0.0,
                })
                .collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveSyncStatus {
    pub connected: bool,
    pub email: Option<String>,
    pub client_id: String,
    pub folder_id: String,
    pub file_id: Option<String>,
    pub last_synced_at: Option<String>,
    pub state: String, // "idle" | "syncing" | "synced" | "error"
    pub message: Option<String>,
}

impl Default for DriveSyncStatus {
    fn default() -> Self {
        Self {
            connected: false,
            email: None,
            client_id: String::new(),
            folder_id: DEFAULT_DRIVE_FOLDER_ID.to_string(),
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
    pub folder_id: String,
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
