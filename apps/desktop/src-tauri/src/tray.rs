use crate::win_desktop;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt;
use widget_core::cache::LocalStorage;

pub fn setup_tray(app: &AppHandle, storage: LocalStorage) -> tauri::Result<()> {
    let cfg = storage.load_config();
    let cur_mode = cfg.display.window_mode.as_str();
    let is_normal = cur_mode != "always_on_top" && cur_mode != "desktop_pinned";
    let is_top = cur_mode == "always_on_top";
    let is_pinned = cur_mode == "desktop_pinned";
    let is_locked = cfg.display.locked_position;
    let is_auto = app.autolaunch().is_enabled().unwrap_or(false);

    let refresh_item = MenuItem::with_id(app, "refresh", "Actualizar cotizaciones", true, None::<&str>)?;
    let privacy_item = MenuItem::with_id(app, "toggle_privacy", "Alternar modo Privacidad (% / €)", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "open_settings", "Ajustes…", true, None::<&str>)?;
    let check_updates_item = MenuItem::with_id(app, "check_updates", "Buscar actualizaciones…", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;

    let mode_normal = CheckMenuItem::with_id(app, "mode_normal", "Ventana normal (Alt+Tab)", true, is_normal, None::<&str>)?;
    let mode_top = CheckMenuItem::with_id(app, "mode_top", "Siempre encima", true, is_top, None::<&str>)?;
    let mode_pinned = CheckMenuItem::with_id(app, "mode_pinned", "Fijado al fondo", true, is_pinned, None::<&str>)?;
    let lock_item = CheckMenuItem::with_id(app, "toggle_lock", "Bloquear posición", true, is_locked, None::<&str>)?;
    let auto_item = CheckMenuItem::with_id(app, "toggle_auto", "Iniciar con Windows", true, is_auto, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;

    let center_item = MenuItem::with_id(app, "center", "Centrar ventana", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &refresh_item,
            &privacy_item,
            &settings_item,
            &check_updates_item,
            &sep1,
            &mode_normal,
            &mode_top,
            &mode_pinned,
            &lock_item,
            &auto_item,
            &sep2,
            &center_item,
            &quit_item,
        ],
    )?;

    let normal_c = mode_normal.clone();
    let top_c = mode_top.clone();
    let pinned_c = mode_pinned.clone();
    let lock_c = lock_item.clone();
    let auto_c = auto_item.clone();

    let apply_mode = move |app: &AppHandle, storage: &LocalStorage, next: &str| {
        let mut c = storage.load_config();
        c.display.window_mode = next.to_string();
        c.updated_at = chrono::Utc::now().to_rfc3339();
        let _ = storage.save_config(&c);
        let _ = normal_c.set_checked(next == "normal");
        let _ = top_c.set_checked(next == "always_on_top");
        let _ = pinned_c.set_checked(next == "desktop_pinned");
        if let Some(win) = app.get_webview_window("main") {
            win_desktop::set_window_mode(&win, next);
            if next == "normal" {
                let _ = win.set_focus();
            }
        }
        let _ = app.emit("config://updated", c);
    };

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("Vanguard Portfolio Widget")
        .on_menu_event(move |app, event| {
            let id = event.id().as_ref();
            match id {
                "refresh" => {
                    let _ = app.emit("tray://refresh", ());
                }
                "toggle_privacy" => {
                    let _ = app.emit("tray://toggle-privacy", ());
                }
                "open_settings" => {
                    let _ = app.emit("tray://open-settings", ());
                }
                "check_updates" => {
                    let _ = app.emit("tray://check-updates", ());
                }
                "mode_normal" => apply_mode(app, &storage, "normal"),
                "mode_top" => apply_mode(app, &storage, "always_on_top"),
                "mode_pinned" => apply_mode(app, &storage, "desktop_pinned"),
                "toggle_lock" => {
                    let mut c = storage.load_config();
                    c.display.locked_position = !c.display.locked_position;
                    c.updated_at = chrono::Utc::now().to_rfc3339();
                    let _ = storage.save_config(&c);
                    let _ = lock_c.set_checked(c.display.locked_position);
                    let _ = app.emit("config://updated", c);
                }
                "toggle_auto" => {
                    let current = app.autolaunch().is_enabled().unwrap_or(false);
                    if current {
                        let _ = app.autolaunch().disable();
                        let _ = auto_c.set_checked(false);
                    } else {
                        let _ = app.autolaunch().enable();
                        let _ = auto_c.set_checked(true);
                    }
                }
                "center" => {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.center();
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
                "quit" => {
                    app.exit(0);
                }
                _ => {}
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let _tray = builder.build(app)?;
    Ok(())
}
