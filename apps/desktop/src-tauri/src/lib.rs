mod commands;
mod tray;
mod win_desktop;

use commands::AppState;
use tauri::{Manager, PhysicalPosition, PhysicalSize, WindowEvent};
use widget_core::cache::LocalStorage;
use widget_core::types::WindowGeometry;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--silent"]),
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;

            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("vanguard-portfolio-widget"));
            let storage = LocalStorage::new(app_data_dir);
            let cfg = storage.load_config();
            let window_mode = cfg.display.window_mode.clone();

            if let Some(win) = app.get_webview_window("main") {
                if let Some(geo) = storage.load_window_geometry() {
                    if win_desktop::is_geometry_visible(&geo) {
                        let _ = win.set_position(PhysicalPosition::new(geo.x, geo.y));
                        let _ = win.set_size(PhysicalSize::new(geo.width, geo.height));
                    }
                }
                win_desktop::setup_tool_window(&win, &window_mode);

                // Persist window geometry when moved or resized
                let geo_storage = storage.clone();
                let win_clone = win.clone();
                win.on_window_event(move |event| match event {
                    WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                        if let (Ok(pos), Ok(size)) = (win_clone.outer_position(), win_clone.outer_size()) {
                            if size.width >= 200 && size.height >= 200 {
                                let _ = geo_storage.save_window_geometry(&WindowGeometry {
                                    x: pos.x,
                                    y: pos.y,
                                    width: size.width,
                                    height: size.height,
                                });
                            }
                        }
                    }
                    _ => {}
                });
            }

            tray::setup_tray(app.handle(), storage.clone())?;
            app.manage(AppState { storage });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fetch_nav_history,
            commands::search_assets,
            commands::resolve_asset_quote,
            commands::lookup_asset_ter,
            commands::fetch_asset_holdings,
            commands::load_config,
            commands::save_config,
            commands::export_config_file,
            commands::import_config_json,
            commands::get_drive_status,
            commands::connect_drive,
            commands::sync_drive_now,
            commands::disconnect_drive,
            commands::set_window_mode,
            commands::set_locked_position,
            commands::close_widget,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Vanguard Portfolio Widget");
}
