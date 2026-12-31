# Vanguard Portfolio Widget

Widget minimalista estilo **Apple Stocks** sobre fondo negro puro OLED (`#000000`) para seguir tu cartera (o múltiples carteras) de fondos indexados **Vanguard**, ETFs o acciones en **EUR**.

- **Escritorio Windows 11 (`v1.3.0`):** Tauri v2 + WebView2 + React 19 + TypeScript + Rust, con auto-actualizador oficial **Ed25519** (`latest.json`).
- **Móvil Android (`v1.0.0`):** Kotlin + **Jetpack Glance `1.1.1`** (widgets adaptativos `4×2` y `4×4`) + Jetpack Compose Material 3 OLED + WorkManager, con instalador APK firmado en GitHub Releases.

## Cartera Modelo Inicial (5 Fondos Vanguard Institutional Plus EUR Acc)

| Fondo | Peso obj. | ISIN | OCF | Ticker Yahoo (primario) | Fallback FT |
| :--- | :---: | :--- | :---: | :--- | :--- |
| **US 500** | 44,0% | `IE00BFPM9V94` | 0,06% | `0P00011HBK.F` | `IE00BFPM9V94:EUR` |
| **Europa** | 27,0% | `IE00BFPM9L96` | 0,08% | `0P00011HBL.F` | `IE00BFPM9L96:EUR` |
| **Emergentes** | 11,0% | `IE00BFPM9J74` | 0,16% | `0P00011HBQ.F` | `IE00BFPM9J74:EUR` |
| **Small-Cap** | 10,0% | `IE00BFRTDD83` | 0,24% | `0P00011OE2.F` | `IE00BFRTDD83:EUR` |
| **Japón** | 8,0% | `IE00BFPM9P35` | 0,12% | `0P00011HBN.F` | `IE00BFPM9P35:EUR` |

## Novedades Clave (Edición Familia)

- **Multi-cartera (`portfolio.json` v2):** Crea y gestiona varias carteras, alterna con 1 clic desde la cabecera o consulta la vista consolidada **«Todas las carteras»** (con migración automática y sin pérdida desde `v1`).
- **Buscador Yahoo Finance + FX→EUR:** Añade cualquier fondo, ETF o acción por ISIN, nombre o ticker. Los activos en `USD`, `GBP`/`GBp`, etc. se convierten automáticamente a EUR histórico (`{CCY}EUR=X` con alineación LOCF).
- **Google Drive privado por usuario (`appDataFolder`):** Cada familiar inicia sesión con su propia cuenta de Google en un espacio oculto y aislado. Nadie ve los datos de los demás.
- **Exportar / Importar JSON:** Copia local o transferencia directa entre Windows y Android sin necesidad de nube.
- **Ocultado automático:** Los fondos con `0%` y `0` participaciones se ocultan en la vista principal y siguen editables en Ajustes.
- **Widgets Android independientes:** Al añadir un widget en Android (`4×2` Compacto o `4×4` Completo) puedes fijarlo a cualquier cartera concreta o a *Todas las carteras*.

## Estructura del Monorepo

```text
vanguard-portfolio-widget/
├── packages/core/                # Motor financiero TS (LOCF, TWR, FX, esquema v2, tests Vitest)
├── apps/desktop/                 # Windows 11 (Tauri v2 + React 19 OLED + updater Ed25519)
├── apps/android/                 # Android (Kotlin + Jetpack Glance + Compose OLED + WorkManager)
├── .github/workflows/
│   ├── build-windows.yml         # Publica v* (.exe/.msi + latest.json)
│   └── build-android.yml         # Publica android-v* (.apk firmado + android-latest.json)
└── docs/
    ├── portfolio-schema.v2.json
    ├── portfolio-schema.v1.json
    ├── google-drive-setup.md
    └── android-phase2-blueprint.md
```

## Pruebas y Compilación Local

```bash
# Core TypeScript + Desktop
npm test
npm run typecheck
npm run build
cargo test --manifest-path apps/desktop/src-tauri/crates/widget_core/Cargo.toml

# Android (JDK 21 + Android SDK 35)
cd apps/android && ./gradlew testDebugUnitTest assembleRelease
```

## Descargas y Actualizaciones

- **Windows 11:** Descarga el instalador desde la última **Release `v*`** y actualiza futuras versiones en 1 clic desde **Ajustes → Versión**.
- **Android (`8.0+`):** Descarga el APK firmado desde la Release **`android-v*`** y actualiza futuras versiones desde **Ajustes → Versión** dentro de la app.

## Documentación

- [Configuración de Google Drive privado (`appDataFolder`) — Windows + Android](docs/google-drive-setup.md)
- [Esquema compartido `portfolio.json` v2](docs/portfolio-schema.v2.json)
