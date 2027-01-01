use crate::win_desktop;
use chrono::Utc;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use widget_core::cache::LocalStorage;
use widget_core::gdrive_sync::{
    embedded_oauth_credentials, run_oauth_pkce_flow, sync_portfolio_with_drive,
};
use widget_core::market_data::{
    fetch_assets_in_eur, resolve_asset_quote as fetch_asset_quote_meta, search_yahoo_assets,
};
use widget_core::types::{
    parse_or_migrate_config, AssetHoldingsData, AssetQuoteMeta, AssetTerLookup, DriveSyncStatus,
    NavCacheFile, NavFetchResult, PortfolioConfigV2, YahooSearchHit, BENCHMARK_SERIES_KEY,
};

pub struct AppState {
    pub storage: LocalStorage,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResponse {
    pub status: DriveSyncStatus,
    pub config: PortfolioConfigV2,
}

#[tauri::command]
pub async fn fetch_nav_history(
    state: State<'_, AppState>,
    force_refresh: Option<bool>,
) -> Result<NavFetchResult, String> {
    let cfg = state.storage.load_config();
    let specs = cfg.collect_unique_fetch_specs();
    let cached = state.storage.load_nav_cache();
    let force = force_refresh.unwrap_or(false);

    if !force {
        if let Some(ref c) = cached {
            let all_present = specs.iter().all(|s| c.series.contains_key(&s.id))
                && c.series.contains_key(BENCHMARK_SERIES_KEY);
            if all_present && LocalStorage::is_cache_fresh(c, Utc::now()) {
                return Ok(NavFetchResult {
                    series: c.series.clone(),
                    fetched_at: c.fetched_at.clone(),
                    origin: "cache".to_string(),
                    warnings: vec![],
                });
            }
        }
    }

    match fetch_assets_in_eur(&specs, cached.as_ref()).await {
        Ok(res) => {
            let mut merged_series = cached.map(|c| c.series).unwrap_or_default();
            for (k, v) in &res.series {
                merged_series.insert(k.clone(), v.clone());
            }
            let cache_file = NavCacheFile {
                fetched_at: res.fetched_at.clone(),
                series: merged_series,
            };
            let _ = state.storage.save_nav_cache(&cache_file);
            Ok(res)
        }
        Err(err) => {
            if let Some(c) = cached {
                let mut series = c.series;
                for s in series.values_mut() {
                    s.is_stale = true;
                }
                Ok(NavFetchResult {
                    series,
                    fetched_at: c.fetched_at,
                    origin: "cache".to_string(),
                    warnings: vec![err.to_string()],
                })
            } else {
                Err(err.to_string())
            }
        }
    }
}

#[tauri::command]
pub async fn search_assets(query: String) -> Result<Vec<YahooSearchHit>, String> {
    search_yahoo_assets(&query)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn resolve_asset_quote(symbol: String) -> Result<AssetQuoteMeta, String> {
    fetch_asset_quote_meta(&symbol)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn lookup_asset_ter(
    symbol: String,
    name: Option<String>,
    isin: Option<String>,
    instrument_type: Option<String>,
) -> Result<AssetTerLookup, String> {
    Ok(widget_core::market_data::lookup_asset_ter(
        &symbol,
        name.as_deref().unwrap_or(""),
        isin.as_deref(),
        instrument_type.as_deref(),
    )
    .await)
}

#[tauri::command]
pub async fn fetch_asset_holdings(
    state: State<'_, AppState>,
    symbol: String,
    name: Option<String>,
    isin: Option<String>,
    ft_symbol: Option<String>,
    force_refresh: Option<bool>,
) -> Result<AssetHoldingsData, String> {
    let key = isin
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(symbol.as_str())
        .trim()
        .to_uppercase();
    let force = force_refresh.unwrap_or(false);
    let mut cache = state.storage.load_holdings_cache();
    if !force {
        if let Some(existing) = cache.entries.get(&key) {
            if let Some(ref ts) = existing.fetched_at {
                if LocalStorage::is_holdings_fresh(ts, Utc::now()) {
                    return Ok(existing.clone());
                }
            }
        }
    }

    let mut data = widget_core::market_data::fetch_asset_holdings(
        &symbol,
        name.as_deref().unwrap_or(""),
        isin.as_deref(),
        ft_symbol.as_deref(),
    )
    .await;
    if !data.top_holdings.is_empty() || !data.sectors.is_empty() || !data.markets.is_empty() {
        data.fetched_at = Some(Utc::now().to_rfc3339());
        cache.entries.insert(key, data.clone());
        let _ = state.storage.save_holdings_cache(&cache);
    } else if let Some(existing) = cache.entries.get(&key) {
        return Ok(existing.clone());
    }
    Ok(data)
}

#[tauri::command]
pub fn load_config(state: State<'_, AppState>) -> PortfolioConfigV2 {
    state.storage.load_config()
}

#[tauri::command]
pub fn save_config(
    state: State<'_, AppState>,
    config: PortfolioConfigV2,
) -> Result<PortfolioConfigV2, String> {
    state
        .storage
        .save_config(&config)
        .map_err(|e| e.to_string())?;
    Ok(config)
}

#[tauri::command]
pub fn export_config_file(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let cfg = state.storage.load_config();
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    let date_tag = Utc::now().format("%Y-%m-%d").to_string();
    let filename = format!("vanguard-portfolio-backup-{date_tag}.json");
    let target_dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().document_dir())
        .unwrap_or_else(|_| state.storage.base_dir().to_path_buf());
    let _ = std::fs::create_dir_all(&target_dir);
    let target_path = target_dir.join(filename);
    std::fs::write(&target_path, json).map_err(|e| e.to_string())?;
    Ok(target_path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn import_config_json(
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<PortfolioConfigV2, String> {
    let (mut cfg, _) = parse_or_migrate_config(&raw_json).map_err(|e| e.to_string())?;
    cfg.updated_at = Utc::now().to_rfc3339();
    let current = state.storage.load_config();
    let _ = state.storage.backup_config(&current);
    state.storage.save_config(&cfg).map_err(|e| e.to_string())?;
    Ok(cfg)
}

#[tauri::command]
pub fn get_drive_status(state: State<'_, AppState>) -> DriveSyncStatus {
    let has_embedded = embedded_oauth_credentials().is_some();
    match state.storage.load_drive_tokens() {
        Some(tok) => DriveSyncStatus {
            connected: true,
            email: tok.email,
            client_id: tok.client_id,
            has_client_secret: tok.client_secret.is_some() || has_embedded,
            has_embedded_oauth: has_embedded,
            storage_mode: "appDataFolder".to_string(),
            file_id: tok.file_id,
            last_synced_at: tok.last_synced_at,
            state: "synced".to_string(),
            message: Some("Listo para sincronizar en tu Drive privado (appDataFolder).".to_string()),
        },
        None => DriveSyncStatus::disconnected(has_embedded),
    }
}

#[tauri::command]
pub async fn connect_drive(
    app: AppHandle,
    state: State<'_, AppState>,
    client_id: Option<String>,
    client_secret: Option<String>,
) -> Result<DriveSyncStatus, String> {
    let embedded = embedded_oauth_credentials();
    let cid = client_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| embedded.as_ref().map(|(id, _)| id.clone()))
        .ok_or_else(|| {
            "Falta el OAuth Client ID de escritorio. Ábrelo en 'Credenciales OAuth' o usa Exportar/Importar JSON."
                .to_string()
        })?;

    let csecret = client_secret
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| embedded.as_ref().and_then(|(_, sec)| sec.clone()));

    let opener_app = app.clone();
    let tokens = run_oauth_pkce_flow(&cid, csecret.as_deref(), move |url| {
        opener_app
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?;

    state
        .storage
        .save_drive_tokens(&tokens)
        .map_err(|e| e.to_string())?;

    let has_embedded = embedded.is_some();
    Ok(DriveSyncStatus {
        connected: true,
        email: tokens.email,
        client_id: tokens.client_id,
        has_client_secret: tokens.client_secret.is_some() || has_embedded,
        has_embedded_oauth: has_embedded,
        storage_mode: "appDataFolder".to_string(),
        file_id: tokens.file_id,
        last_synced_at: tokens.last_synced_at,
        state: "synced".to_string(),
        message: Some("Conectado a tu Drive privado (appDataFolder).".to_string()),
    })
}

#[tauri::command]
pub async fn sync_drive_now(
    state: State<'_, AppState>,
    direction: Option<String>,
) -> Result<SyncResponse, String> {
    let dir = direction.unwrap_or_else(|| "auto".to_string());
    let (status, config) = sync_portfolio_with_drive(&state.storage, &dir)
        .await
        .map_err(|e| e.to_string())?;
    Ok(SyncResponse { status, config })
}

#[tauri::command]
pub fn disconnect_drive(state: State<'_, AppState>) -> Result<DriveSyncStatus, String> {
    state
        .storage
        .clear_drive_tokens()
        .map_err(|e| e.to_string())?;
    Ok(DriveSyncStatus::disconnected(
        embedded_oauth_credentials().is_some(),
    ))
}

#[tauri::command]
pub fn set_window_mode(app: AppHandle, mode: String) {
    if let Some(win) = app.get_webview_window("main") {
        win_desktop::set_window_mode(&win, &mode);
    }
}

#[tauri::command]
pub fn set_locked_position(_app: AppHandle, _locked: bool) {
    // Drag blocking is enforced client-side via data-tauri-drag-region toggle
}

#[tauri::command]
pub fn close_widget(app: AppHandle) {
    app.exit(0);
}
