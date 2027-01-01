# Vanguard Portfolio Widget

Widget minimalista estilo **Apple Stocks** sobre fondo negro puro OLED (`#000000`) para seguir tu cartera (o múltiples carteras) de fondos indexados **Vanguard**, ETFs o acciones en **EUR**.

- **Escritorio Windows 11 (`v1.5.0`):** Tauri v2 + WebView2 + React 19 + TypeScript + Rust, con auto-actualizador oficial **Ed25519** (`latest.json`).
- **Móvil Android (`v1.3.0`):** Kotlin + **Jetpack Glance `1.1.1`** (estado reactivo `PreferencesGlanceStateDefinition`, `SizeMode.Exact`, 4 formatos en el selector: `2×1`, `2×2`, `4×2` y `4×4`, redimensionables libremente con `LazyColumn` para mostrar todos los fondos) + Jetpack Compose Material 3 OLED + WorkManager, APK firmado en GitHub Releases **sin permiso `REQUEST_INSTALL_PACKAGES`**.

## Cartera Modelo Inicial (5 Fondos Vanguard Institutional Plus EUR Acc)

| Fondo | Peso obj. | ISIN | OCF | Ticker Yahoo (primario) | Fallback FT |
| :--- | :---: | :--- | :---: | :--- | :--- |
| **US 500** | 44,0% | `IE00BFPM9V94` | 0,06% | `0P00011HBK.F` | `IE00BFPM9V94:EUR` |
| **Europa** | 27,0% | `IE00BFPM9L96` | 0,08% | `0P00011HBL.F` | `IE00BFPM9L96:EUR` |
| **Emergentes** | 11,0% | `IE00BFPM9J74` | 0,16% | `0P00011HBQ.F` | `IE00BFPM9J74:EUR` |
| **Small-Cap** | 10,0% | `IE00BFRTDD83` | 0,24% | `0P00011OE2.F` | `IE00BFRTDD83:EUR` |
| **Japón** | 8,0% | `IE00BFPM9P35` | 0,12% | `0P00011HBN.F` | `IE00BFPM9P35:EUR` |

## Novedades Clave (`v1.5.0` / `v1.3.0`)

- **Fichas enriquecidas (fondo y cartera compuesta):** Tabla `1A / 3A / 5A / 10A` con **Rentabilidad anualizada**, **Volatilidad**, **Sharpe** (`Rf = 2,0% €STR`) y **Beta** vs **MSCI World EUR (`EUNL.DE`/`IWDA.AS`)** calculadas sobre histórico real de **10 años**; gráfico anual divergente (verde hacia arriba, **rojo hacia abajo** para años negativos); Top 10, sectores y geografía desde catálogo Vanguard oficial, caché **Financial Times `/holdings`** o **edición/importación manual (`Nombre; %`)** sincronizada en `portfolio.json`.
- **Botón `Ficha` de cartera ponderada:** Disponible en la cabecera junto a `TER`, agrega ponderaciones reales/objetivo y muestra el `%` de cobertura de holdings; `Ficha ›` activo para **todos** los fondos.
- **Etiquetas editables:** Personaliza el **nombre corto** y la **categoría/subtítulo** de cada fondo en Ajustes → Posiciones (Windows y Android) sin que salte el orden mientras escribes.
- **Temporalidad `5A` y rangos adaptativos en widget Android:** Apps con **`1S · 1M · 3M · YTD · 1A · 3A · 5A`**; widgets Android por ancho real: estrecho (`<215dp`) → `1S · 1M · 3M`, medio (`215–289dp`) → `1S · 1M · 3M · 1A`, ancho (`≥290dp`) → `1S · 1M · 3M · 1A · 3A`.
- **Ventana flotante en Windows fija en overlays:** Las cabeceras de Ajustes y Ficha mantienen arrastre (`data-tauri-drag-region`) y `HWND_TOPMOST` reforzado en `WM_WINDOWPOSCHANGING`.
- **«Todas las carteras» ponderado en €:** Ponderación en vivo por valor de mercado (`Σ participaciones × NAV`) con fallback a capital aportado o equiponderación, desglose compacto (`INDEXA XX% · BANKINTER YY%`) y corrección de rentabilidad diaria mixta.
- **Multi-cartera (`portfolio.json` v2), TER ponderado, FX→EUR y Google Drive privado (`appDataFolder`):** Cada familiar gestiona sus propias carteras en un espacio aislado o por JSON local.
- **Widgets Android independientes (`2×1`, `2×2`, `4×2`, `4×4` + `LazyColumn`):** Estado reactivo real (`% ↔ €`, periodo y refresco sin congelarse tras el primer toque), 6 diseños adaptativos al redimensionar y lista completa de fondos ordenada por peso `%`.

## Estructura del Monorepo

```text
vanguard-portfolio-widget/
├── packages/core/                # Motor financiero TS (LOCF, TWR, TER, FX, esquema v2, tests Vitest)
├── apps/desktop/                 # Windows 11 (Tauri v2 + React 19 OLED + updater Ed25519)
├── apps/android/                 # Android (Kotlin + Jetpack Glance + Compose OLED + WorkManager)
├── .github/workflows/
│   ├── build-windows.yml         # Publica v* (.exe/.msi + latest.json)
│   └── build-android.yml         # Publica android-v* (.apk firmado + android-latest.json)
└── docs/
    ├── portfolio-schema.v2.json
    ├── portfolio-schema.v1.json
    ├── google-drive-setup.md
    ├── android-developer-verification.md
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
- **Android (`8.0+`):** Descarga el APK firmado desde la Release **`android-v*`**. La app avisa de nuevas versiones en **Ajustes → Versión** y abre la descarga en el navegador (sin permisos `REQUEST_INSTALL_PACKAGES`).

## Documentación

- [Configuración de Google Drive privado (`appDataFolder`) — Windows + Android](docs/google-drive-setup.md)
- [Verificación gratuita Android Developer Console (`0 €`, sin avisos de Play Protect)](docs/android-developer-verification.md)
- [Esquema compartido `portfolio.json` v2](docs/portfolio-schema.v2.json)
