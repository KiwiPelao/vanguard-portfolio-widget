# AGENTS.md — Vanguard Portfolio Widget

## Arquitectura en 3 capas
1. **Núcleo compartido (`packages/core` + `apps/desktop/src-tauri/crates/widget_core`):**
   - Lógica financiera en TypeScript puro (alineación diaria LOCF, TWR, anclaje YTD al último cierre del año previo, modo híbrido `%`/`€` y catálogo oficial extraído de las fichas PDF).
   - Backend Rust sin dependencias GUI (`widget_core`): cliente multi-fuente NAV oficial diario en EUR (Yahoo Finance v8 `0P000*.F` + fallback Financial Times `ISIN:EUR`), caché en disco (TTL 4 h) y cliente Google Drive API v3 (OAuth 2.0 PKCE).
2. **Interfaz web minimalista (`apps/desktop/src`):**
   - React 19 + TypeScript sobre WebView2 con *design tokens* CSS en `src/styles/tokens.css` (fondo negro OLED `#000000`, opacidad configurable 65 %–100 %, tipografía `tabular-nums`, verde `#30D158` / rojo `#FF453A`).
   - Preparada para tarjeta unificada redimensionable (modos compacto y con barra de métricas/ficha desplegable).
3. **Capa Windows 11 aislada (`apps/desktop/src-tauri/src/win_desktop.rs` y `tray.rs`):**
   - Todo el código Win32 debe quedar bajo `#[cfg(target_os = "windows")]` para no romper `cargo test` en Linux.
   - Ventana normal accesible vía `Alt+Tab` y barra de tareas por defecto (`skipTaskbar: false`, sin `WS_EX_TOOLWINDOW`), con modos opcionales `always_on_top` y `desktop_pinned` (`SetWindowSubclass` interceptando `WM_WINDOWPOSCHANGING` → `HWND_BOTTOM`, evitando reparentar WebView2 dentro de `Progman`/`WorkerW`).

## Esquema compartido Windows 11 ↔ Android (Fase 2)
- La fuente de verdad sincronizada es `Fondos/portfolio.json` en Google Drive (`docs/portfolio-schema.v1.json`, `schemaVersion: 1`: `updatedAt`, `portfolioName`, `currency`, `display`, `contributions.totalContributedEur`, `funds[{ isin, targetWeight, shares }]`).
- Cualquier cambio de esquema debe incrementar `schemaVersion` y mantener compatibilidad con la futura app/widget Android (`Kotlin + Jetpack Glance`).

## Seguridad y secretos
- **Prohibido** guardar API keys, OAuth Client Secrets, access/refresh tokens o archivos `drive_tokens.json` en el repositorio, en el frontend o en `.agents/environment.json`.
- En entornos remotos usar exclusivamente **Network secrets** configurados fuera del repo; en escritorio usar OAuth 2.0 PKCE sin secreto embebido.

## Checklist pospuesto a entorno local (Windows 11 / Fase 2 Android)
- `@hypothesi/tauri-mcp-server` + `tauri-plugin-mcp-bridge` (solo bajo `#[cfg(debug_assertions)]` en Windows 11 real con WebView2).
- `Chrome DevTools` MCP local y `SQLite` MCP local (solo si se requiere perfilado avanzado o migración de caché a SQLite).
- `Android Studio` / SDK Android para iniciar `apps/android` (Jetpack Glance + WorkManager).
