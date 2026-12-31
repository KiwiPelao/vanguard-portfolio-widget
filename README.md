# Vanguard Portfolio Widget

Widget minimalista estilo **Apple Stocks** sobre fondo negro puro OLED (`#000000`) para seguir tu cartera de 5 fondos indexados **Vanguard Institutional Plus EUR Acc** con su **valor liquidativo (NAV) oficial diario en EUR**.

- **Fase 1 (este proyecto):** Widget nativo de escritorio sin bordes para **Windows 11** (**Tauri v2 + WebView2 + React 19 + TypeScript + Rust**).
- **Fase 2 (planificada):** Widget nativo **Android** (**Kotlin + Jetpack Glance**) compartiendo el mismo archivo de configuración `Fondos/portfolio.json` en Google Drive.

## Cartera Configurada

| Fondo | Peso obj. | ISIN | OCF | Ticker Yahoo (primario) | Fallback FT |
| :--- | :---: | :--- | :---: | :--- | :--- |
| **US 500** | 44,0% | `IE00BFPM9V94` | 0,06% | `0P00011HBK.F` | `IE00BFPM9V94:EUR` |
| **Europa** | 27,0% | `IE00BFPM9L96` | 0,08% | `0P00011HBL.F` | `IE00BFPM9L96:EUR` |
| **Emergentes** | 11,0% | `IE00BFPM9J74` | 0,16% | `0P00011HBQ.F` | `IE00BFPM9J74:EUR` |
| **Small-Cap** | 10,0% | `IE00BFRTDD83` | 0,24% | `0P00011OE2.F` | `IE00BFRTDD83:EUR` |
| **Japón** | 8,0% | `IE00BFPM9P35` | 0,12% | `0P00011HBN.F` | `IE00BFPM9P35:EUR` |

*OCF medio ponderado: **0,10%**.*

## Estructura del Monorepo

```text
vanguard-portfolio-widget/
├── packages/core/                # Motor financiero (LOCF, TWR, híbrido €/%) + fichas PDF + esquema v1 + tests
├── apps/desktop/
│   ├── src/                      # UI React 19 + TypeScript (Apple Stocks OLED)
│   ├── src-tauri/                # Backend Rust (Tauri v2): Yahoo/FT, caché, Win32 pinning, tray, Drive OAuth
│   └── scripts/build-windows.ps1 # Compilación local de 1 comando en Windows 11
├── .github/workflows/
│   └── build-windows.yml         # CI en windows-latest -> instaladores .exe (NSIS) y .msi
└── docs/
    ├── portfolio-schema.v1.json
    ├── google-drive-setup.md
    └── android-phase2-blueprint.md
```

## Funcionalidades Principales

- **Estética Apple Stocks OLED:** Negro puro `#000000` con borde sutil `1px`, tipografía `tabular-nums`, verde `#30D158` / rojo `#FF453A` y deslizador opcional de opacidad/cristal (`65%–100%`).
- **Modo Híbrido (`%` ↔ `€`):** Vista `%` por defecto sobre cartera modelo (`44/27/11/10/8`). Introduce tus participaciones y capital aportado en Ajustes para alternar con 1 clic (icono ojo) a tu saldo real en `€`, ganancia/pérdida total y desviación de peso real vs. objetivo.
- **Gráfico interactivo artesanal:** Curva SVG suavizada con *hover scrub* magnético, línea base 0% y rangos `1S · 1M · 3M · YTD · 1A · 3A` (anclando `YTD` en el último cierre del año previo).
- **Inspección de fondos y Fichas PDF:** Haz clic en cualquiera de los 5 fondos para ver su evolución, línea compacta (`NAV · fecha · ISIN · peso · OCF`) y abrir la ficha técnica extraída de tus PDFs de Vanguard.
- **Integración nativa Windows 11 (24H2):** Anclaje al escritorio (`HWND_BOTTOM` + `WS_EX_TOOLWINDOW`), alternancia a *Siempre encima*, bloqueo de posición, inicio con Windows y menú en bandeja del sistema.
- **Offline-first + Google Drive:** Caché local de NAVs (TTL 4 h) + sincronización opcional OAuth 2.0 PKCE con `Fondos/portfolio.json`.

## Desarrollo y Pruebas

```bash
npm install
npm test                # Tests unitarios de @portfolio/core (Vitest)
npm run typecheck       # Comprobación TypeScript estricta
npm run dev             # Previsualización en navegador con proxy en vivo a Yahoo Finance
npm run build:preview   # Genera HTML standalone autocontenido
cargo test --manifest-path apps/desktop/src-tauri/crates/widget_core/Cargo.toml
```

## Compilar Instalador para Windows 11

### Opción A — Automática en la nube (recomendada, sin instalar nada en tu PC)
1. Sube este repositorio a GitHub.
2. Ejecuta el workflow **Build Windows Widget** (`.github/workflows/build-windows.yml`) desde la pestaña *Actions* (o crea un tag `v1.2.0`).
3. Descarga el instalador `.exe` (NSIS) o `.msi` desde la pestaña **Releases**.

### Actualizaciones automáticas en 1 clic (`v1.2.0+`)
A partir de `v1.2.0`, el widget integra **`tauri-plugin-updater` + `tauri-plugin-process`** verificando firmas criptográficas **Ed25519** contra `latest.json` en GitHub Releases (`releaseDraft: false`, instalador NSIS `currentUser` en modo `passive`). Ve a **Ajustes → Versión** (o al menú de bandeja del sistema → *Buscar actualizaciones…*) para descargar, instalar y reiniciar sin perder tus posiciones en `%APPDATA%` ni tu configuración de Google Drive.

### Opción B — Compilación local en Windows 11
Requiere Node.js 20+, Rust (`rustup`) y Visual Studio C++ Build Tools:

```powershell
.\apps\desktop\scripts\build-windows.ps1
```

## Documentación Adicional

- [Configuración de Google Drive OAuth 2.0 (3 min)](docs/google-drive-setup.md)
- [Esquema compartido `portfolio.json` v1](docs/portfolio-schema.v1.json)
- [Hoja de ruta Android (Fase 2)](docs/android-phase2-blueprint.md)
