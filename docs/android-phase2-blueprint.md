# Fase 2 — Hoja de Ruta Técnica: Widget Nativo Android

Esta guía documenta cómo reutilizar el **100 % del contrato de datos (`Fondos/portfolio.json` v1)**, las fichas técnicas y el motor de cálculo de la Fase 1 para construir el widget nativo de Android con mínimo consumo de batería.

## Arquitectura Recomendada

| Capa | Tecnología | Justificación |
| :--- | :--- | :--- |
| **Widget Home Screen** | **Kotlin + Jetpack Glance** (`androidx.glance:glance-appwidget`) | UI declarativa idéntica a Compose, soporte nativo de temas OLED `#000000`, esquinas redondeadas `22dp` y redimensionamiento limpio (`4×2`, `4×3`, `4×4`). |
| **App de Ajustes** | **Jetpack Compose + Material 3 Dark OLED** | Permite editar participaciones, capital aportado, pesos objetivo, opacidad y cuenta de Google Drive. |
| **Actualización en 2.º plano** | **`WorkManager` (PeriodicWorkRequest cada 6 h / 1× día hábil)** | Respeta Doze Mode; no gasta batería buscando cotizaciones intradía ya que los fondos publican 1 NAV oficial al día. |
| **Persistencia local** | **DataStore (config) + Room / archivo JSON (caché NAV)** | Arranque instantáneo offline y caché de históricos diarios igual que Windows (`nav_cache.json`). |
| **Sincronización Drive** | **Google Drive API v3 (`AuthorizationClient` / OAuth PKCE)** | Lee y escribe el mismo `Fondos/portfolio.json` (`schemaVersion: 1`) resolviendo conflictos por `updatedAt`. |
| **Gráficos del Widget** | **`Canvas` → `Bitmap` pre-renderizado en DPI nativo** | Glance no soporta paths SVG arbitrarios complejos en `RemoteViews`; renderizar la curva suavizada y sparklines en `Bitmap` de alta densidad logra fidelidad visual 100 % estilo Apple Stocks. |

## Contratos Reutilizados Directamente de Fase 1

1. **Esquema `docs/portfolio-schema.v1.json`:**
   - Exactamente los mismos campos: `schemaVersion`, `updatedAt`, `portfolioName`, `currency`, `display`, `contributions.totalContributedEur`, `funds[{ isin, targetWeight, shares }]`.
2. **Catálogo de fondos e identificadores verificados:**
   - `IE00BFPM9V94` → `0P00011HBK.F` (fallback FT: `IE00BFPM9V94:EUR`)
   - `IE00BFPM9L96` → `0P00011HBL.F` (fallback FT: `IE00BFPM9L96:EUR`)
   - `IE00BFPM9J74` → `0P00011HBQ.F` (fallback FT: `IE00BFPM9J74:EUR`)
   - `IE00BFRTDD83` → `0P00011OE2.F` (fallback FT: `IE00BFRTDD83:EUR`)
   - `IE00BFPM9P35` → `0P00011HBN.F` (fallback FT: `IE00BFPM9P35:EUR`)
3. **Motor financiero (port directo de `packages/core/src/analytics.ts` a Kotlin):**
   - Alineación diaria **LOCF** (*Last Observation Carried Forward*) para festivos locales desfasados.
   - Índice base 100 ponderado (`44/27/11/10/8`) para modo `%`.
   - Valor real (`shares × NAV`) y ganancia/pérdida frente a `totalContributedEur` para modo `€`.
   - Anclaje `YTD` en el último cierre del año calendario anterior.

## Tamaños de Widget Previstos en Android

- **Compacto (`4×2`):** Hero `Mi Cartera` + curva `YTD` + píldora `1D` (ideal sobre pantalla principal).
- **Completo (`4×4`):** Diseño unificado idéntico al escritorio Windows 11 (Hero + gráfico con selector `1M · YTD · 1A · 3A` + lista de los 5 fondos con sparklines y píldoras).
- **Botón rápido de Privacidad (ojo):** `ActionCallback` de Glance que alterna `% ↔ €` instantáneamente sin abrir la app.

## Estructura futura dentro del monorepo

```text
apps/android/
├── app/src/main/java/com/vanguard/portfoliowidget/
│   ├── data/          # YahooNavClient, FtFallbackClient, DriveSyncClient, NavCache
│   ├── domain/        # FundCatalog, PortfolioAnalytics (espejo de @portfolio/core)
│   ├── widget/        # PortfolioGlanceWidget, ChartBitmapRenderer, RefreshWorker
│   └── ui/            # MainActivity (Compose Settings + Drawer de Fichas PDF)
```
