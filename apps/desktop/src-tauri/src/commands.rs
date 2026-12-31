use crate::win_desktop;
use chrono::Utc;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use widget_core::cache::LocalStorage;
use widget_core::gdrive_sync::{run_oauth_pkce_flow, sync_portfolio_with_drive};
use widget_core::market_data::fetch_all_funds;
use widget_core::types::{
    DriveSyncStatus, NavCacheFile, NavFetchResult, PortfolioConfigV1, DEFAULT_DRIVE_FOLDER_ID,
};

pub struct AppState {
    pub storage: LocalStorage,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResponse {
    pub status: DriveSyncStatus,
    pub config: PortfolioConfigV1,
}

#[tauri::command]
pub async fn fetch_nav_history(
    state: State<'_, AppState>,
    force_refresh: Option<bool>,
) -> Result<NavFetchResult, String> {
    let cached = state.storage.load_nav_cache();
    let force = force_refresh.unwrap_or(false);

    if !force {
        if let Some(ref c) = cached {
            if LocalStorage::is_cache_fresh(c, Utc::now()) {
                return Ok(NavFetchResult {
                    series: c.series.clone(),
                    fetched_at: c.fetched_at.clone(),
                    origin: "cache".to_string(),
                    warnings: vec![],
                });
            }
        }
    }

    match fetch_all_funds(cached.as_ref()).await {
        Ok(res) => {
            let cache_file = NavCacheFile {
                fetched_at: res.fetched_at.clone(),
                series: res.series.clone(),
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
pub fn load_config(state: State<'_, AppState>) -> PortfolioConfigV1 {
    state.storage.load_config()
}

#[tauri::command]
pub fn save_config(
    state: State<'_, AppState>,
    config: PortfolioConfigV1,
) -> Result<PortfolioConfigV1, String> {
    state
        .storage
        .save_config(&config)
        .map_err(|e| e.to_string())?;
    Ok(config)
}

#[tauri::command]
pub fn get_drive_status(state: State<'_, AppState>) -> DriveSyncStatus {
    match state.storage.load_drive_tokens() {
        Some(tok) => DriveSyncStatus {
            connected: true,
            email: tok.email,
            client_id: tok.client_id,
            folder_id: tok.folder_id,
            file_id: tok.file_id,
            last_synced_at: tok.last_synced_at,
            state: "synced".to_string(),
            message: Some("Listo para sincronizar con Fondos/portfolio.json.".to_string()),
        },
        None => DriveSyncStatus {
            folder_id: DEFAULT_DRIVE_FOLDER_ID.to_string(),
            ..Default::default()
        },
    }
}

#[tauri::command]
pub async fn connect_drive(
    app: AppHandle,
    state: State<'_, AppState>,
    client_id: String,
    folder_id: String,
) -> Result<DriveSyncStatus, String> {
    let cid = client_id.trim().to_string();
    let fid = if folder_id.trim().is_empty() {
        DEFAULT_DRIVE_FOLDER_ID.to_string()
    } else {
        folder_id.trim().to_string()
    };

    let opener_app = app.clone();
    let tokens = run_oauth_pkce_flow(&cid, &fid, move |url| {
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

    Ok(DriveSyncStatus {
        connected: true,
        email: tokens.email,
        client_id: tokens.client_id,
        folder_id: tokens.folder_id,
        file_id: tokens.file_id,
        last_synced_at: tokens.last_synced_at,
        state: "synced".to_string(),
        message: Some("Conectado a Google Drive.".to_string()),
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
    Ok(DriveSyncStatus::default())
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
