import {
  BENCHMARK_SERIES_KEY,
  FUND_CATALOG,
  cloneDefaultConfigV2,
  getFundByIsin,
  migrateConfigToV2,
  validatePortfolioConfigV2,
  type ExternalHoldingsData,
  type NavSeriesMap,
  type PortfolioConfigV2,
  type WindowMode,
} from "@portfolio/core";
import liveSnapshot from "../data/liveSnapshot.json";

export interface DriveSyncStatus {
  connected: boolean;
  email: string | null;
  clientId: string;
  hasClientSecret: boolean;
  hasEmbeddedOauth: boolean;
  storageMode: "appDataFolder";
  fileId: string | null;
  lastSyncedAt: string | null;
  state: "idle" | "syncing" | "synced" | "error";
  message: string | null;
}

export interface YahooSearchHit {
  symbol: string;
  name: string;
  shortName: string;
  quoteType: string;
  exchange: string;
}

export interface AssetTerLookup {
  ocf: number | null;
  isin: string | null;
  ftSymbol: string | null;
}

export interface AssetQuoteMeta {
  symbol: string;
  name: string;
  shortName: string;
  currency: string;
  exchange: string;
  instrumentType: string;
  latestPriceNative: number;
  latestPriceEur: number;
  ocf?: number | null;
  isin?: string | null;
  ftSymbol?: string | null;
}

export interface NavFetchResult {
  series: NavSeriesMap;
  fetchedAt: string;
  origin: "live" | "cache" | "snapshot";
  warnings: string[];
}

export interface UpdateInfo {
  available: boolean;
  currentVersion: string;
  latestVersion: string | null;
  date: string | null;
  notes: string | null;
}

export interface UpdateProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  phase: "downloading" | "installing" | "relaunching";
}

export interface PlatformBridge {
  readonly isTauri: boolean;
  fetchNavHistory(forceRefresh?: boolean, config?: PortfolioConfigV2): Promise<NavFetchResult>;
  searchAssets(query: string): Promise<YahooSearchHit[]>;
  resolveAssetQuote(symbol: string): Promise<AssetQuoteMeta>;
  lookupAssetTer(
    symbol: string,
    name?: string,
    isin?: string | null,
    instrumentType?: string,
  ): Promise<AssetTerLookup>;
  fetchAssetHoldings(
    symbol: string,
    name?: string,
    isin?: string | null,
    ftSymbol?: string | null,
    forceRefresh?: boolean,
  ): Promise<ExternalHoldingsData>;
  loadConfig(): Promise<PortfolioConfigV2>;
  saveConfig(config: PortfolioConfigV2): Promise<PortfolioConfigV2>;
  exportConfigFile(config: PortfolioConfigV2): Promise<string>;
  importConfigJson(rawJson: string): Promise<PortfolioConfigV2>;
  getDriveStatus(): Promise<DriveSyncStatus>;
  connectDrive(clientId?: string, clientSecret?: string): Promise<DriveSyncStatus>;
  syncDriveNow(direction?: "auto" | "upload" | "download"): Promise<{
    status: DriveSyncStatus;
    config: PortfolioConfigV2;
  }>;
  disconnectDrive(): Promise<DriveSyncStatus>;
  setWindowMode(mode: WindowMode): Promise<void>;
  setLockedPosition(locked: boolean): Promise<void>;
  closeWindow(): Promise<void>;
  getAutostart(): Promise<boolean>;
  setAutostart(enabled: boolean): Promise<void>;
  getAppVersion(): Promise<string>;
  checkForUpdate(): Promise<UpdateInfo>;
  downloadAndInstallUpdate(onProgress?: (progress: UpdateProgress) => void): Promise<void>;
}

const LOCAL_CONFIG_KEY_V2 = "vanguard_widget_config_v2";
const LOCAL_CONFIG_KEY_V1 = "vanguard_widget_config_v1";
const LOCAL_DRIVE_META_KEY = "vanguard_widget_drive_meta_v2";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

function getSnapshotFallback(warning?: string): NavFetchResult {
  const snap = liveSnapshot as {
    fetchedAt: string;
    series: NavSeriesMap;
  };
  return {
    series: snap.series,
    fetchedAt: snap.fetchedAt,
    origin: "snapshot",
    warnings: warning ? [warning] : [],
  };
}

function canUseLocalProxy(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.location.protocol === "http:" || window.location.protocol === "https:") &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
  );
}

function fxBaseCurrency(nativeCurrency: string): { fxCcy: string; scale: number } | null {
  const c = nativeCurrency.trim();
  if (c.toUpperCase() === "EUR") return null;
  if (c === "GBp" || c === "GBX" || c === "gbp") return { fxCcy: "GBP", scale: 0.01 };
  return { fxCcy: c.toUpperCase(), scale: 1.0 };
}

async function fetchYahooSeriesViaProxy(
  id: string,
  symbol: string,
  range = "10y",
): Promise<{
  id: string;
  symbol: string;
  currency: string;
  name: string;
  shortName: string;
  exchange: string;
  instrumentType: string;
  points: Array<{ date: string; nav: number }>;
}> {
  const res = await fetch(
    `/api/yahoo/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`,
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} para ${symbol}`);
  }
  const payload = await res.json();
  const result = payload?.chart?.result?.[0];
  const meta = result?.meta ?? {};
  const timestamps: number[] = result?.timestamp ?? [];
  const closes: Array<number | null> = result?.indicators?.quote?.[0]?.close ?? [];
  const byDate = new Map<string, number>();

  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i];
    const close = closes[i];
    if (typeof ts === "number" && typeof close === "number" && Number.isFinite(close) && close > 0) {
      const dateStr = new Date(ts * 1000).toISOString().slice(0, 10);
      byDate.set(dateStr, Number(close.toFixed(4)));
    }
  }

  const points = Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, nav]) => ({ date, nav }));

  if (points.length === 0) {
    throw new Error(`Sin datos NAV en respuesta para ${symbol}`);
  }
  const currency = typeof meta.currency === "string" ? meta.currency : "EUR";
  const longName = typeof meta.longName === "string" ? meta.longName.trim() : "";
  const shortName = typeof meta.shortName === "string" ? meta.shortName.trim() : "";
  const name = longName || shortName || symbol;
  return {
    id,
    symbol: typeof meta.symbol === "string" ? meta.symbol : symbol,
    currency,
    name,
    shortName: shortName && shortName !== symbol ? shortName : name.slice(0, 24),
    exchange: typeof meta.exchangeName === "string" ? meta.exchangeName : "",
    instrumentType: typeof meta.instrumentType === "string" ? meta.instrumentType : "ASSET",
    points,
  };
}

function convertPointsToEur(
  points: Array<{ date: string; nav: number }>,
  scale: number,
  fxPoints: Array<{ date: string; nav: number }>,
): Array<{ date: string; nav: number }> {
  if (fxPoints.length === 0) return points;
  let fxIdx = 0;
  let currentRate = fxPoints[0]!.nav;
  return points.map((pt) => {
    while (fxIdx < fxPoints.length && fxPoints[fxIdx]!.date <= pt.date) {
      currentRate = fxPoints[fxIdx]!.nav;
      fxIdx++;
    }
    return { date: pt.date, nav: Number((pt.nav * scale * currentRate).toFixed(4)) };
  });
}

function parseFtOngoingChargeHtml(html: string): number | null {
  const m = html.match(
    /(?:Ongoing charge|Expense ratio|Total expense ratio)[^0-9]{0,200}([0-9]+(?:\.[0-9]+)?)\s*%/i,
  );
  if (!m?.[1]) return null;
  const pct = Number.parseFloat(m[1]);
  if (Number.isFinite(pct) && pct >= 0 && pct <= 15) {
    return Number((pct / 100).toFixed(5));
  }
  return null;
}

function extractIsinFromFtSymbol(ftSym: string): string | null {
  const prefix = (ftSym.split(":")[0] ?? "").trim().toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(prefix) ? prefix : null;
}

async function lookupAssetTerViaProxy(
  symbol: string,
  name = "",
  isinHint?: string | null,
  instrumentType?: string,
): Promise<AssetTerLookup> {
  const cleanIsin = isinHint?.trim().toUpperCase() || null;
  const def =
    (cleanIsin ? getFundByIsin(cleanIsin) : undefined) ??
    FUND_CATALOG.find(
      (f) =>
        f.yahooSymbol.toUpperCase() === symbol.trim().toUpperCase() ||
        f.isin.toUpperCase() === symbol.trim().toUpperCase(),
    );
  if (def) {
    return { ocf: def.factsheet.ocf, isin: def.isin, ftSymbol: def.ftSymbol };
  }
  if (instrumentType?.toUpperCase() === "EQUITY") {
    return { ocf: 0, isin: cleanIsin, ftSymbol: null };
  }
  if (!canUseLocalProxy()) {
    return { ocf: null, isin: cleanIsin, ftSymbol: null };
  }

  const fetchTerFromPath = async (pathAndQuery: string): Promise<number | null> => {
    try {
      const r = await fetch(`/api/ft${pathAndQuery}`);
      if (!r.ok) return null;
      return parseFtOngoingChargeHtml(await r.text());
    } catch {
      return null;
    }
  };

  if (cleanIsin) {
    const ftSym = `${cleanIsin}:EUR`;
    const ocf = await fetchTerFromPath(
      `/data/funds/tearsheet/summary?s=${encodeURIComponent(ftSym)}`,
    );
    if (ocf !== null) {
      return { ocf, isin: cleanIsin, ftSymbol: ftSym };
    }
  }

  const trimmedSym = symbol.trim();
  const baseSym = (trimmedSym.split(".")[0] ?? "").trim();
  const shortName = name.split(/\s+/).slice(0, 5).join(" ").trim();
  const queries = Array.from(
    new Set([baseSym, trimmedSym, shortName].filter((q) => q.length >= 2)),
  );

  for (const q of queries) {
    try {
      const sr = await fetch(
        `/api/ft/data/searchapi/searchsecurities?query=${encodeURIComponent(q)}`,
      );
      if (!sr.ok) continue;
      const json = (await sr.json()) as {
        data?: { security?: Array<{ url?: string; symbol?: string }> };
      };
      const items = (json.data?.security ?? [])
        .filter(
          (s) =>
            typeof s.url === "string" &&
            (s.url.includes("/funds/tearsheet/") || s.url.includes("/etfs/tearsheet/")),
        )
        .map((s) => ({
          path: `/data${s.url!.replace(/^~/, "")}`,
          ftSym: (s.symbol ?? "").trim(),
          isEur: (s.symbol ?? "").trim().endsWith(":EUR"),
        }))
        .sort((a, b) => Number(b.isEur) - Number(a.isEur))
        .slice(0, 2);

      for (const cand of items) {
        const ocf = await fetchTerFromPath(cand.path);
        if (ocf !== null) {
          return {
            ocf,
            isin: cleanIsin ?? extractIsinFromFtSymbol(cand.ftSym),
            ftSymbol: cand.ftSym || null,
          };
        }
      }
    } catch {
      // continue to next query
    }
  }

  return { ocf: null, isin: cleanIsin, ftSymbol: null };
}

function parsePctCell(raw: string): number | null {
  const t = raw.trim();
  if (t.startsWith("+") || t.startsWith("-")) return null;
  const m = t.match(/([0-9]+(?:\.[0-9]+)?)\s*%/);
  if (!m?.[1]) return null;
  const v = Number.parseFloat(m[1]);
  return Number.isFinite(v) && v >= 0 && v <= 100 ? Number(v.toFixed(2)) : null;
}

function parseFtHoldingsHtml(html: string, ftSymbol: string | null): ExternalHoldingsData | null {
  if (typeof DOMParser === "undefined") return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const lower = html.toLowerCase();
  const hasWeightings = lower.includes("weightings");
  const hasTop10 = lower.includes("top 10 holdings");
  if (!hasWeightings && !hasTop10) return null;

  const sectors: Array<{ name: string; weightPct: number }> = [];
  const rawMarkets: Array<{ name: string; weightPct: number }> = [];
  const topHoldings: Array<{ name: string; weightPct: number }> = [];
  let top10TotalPct: number | null = null;

  const headings = Array.from(doc.querySelectorAll("h2,h3,h4"));
  const getTablesBetween = (startLabel: string, endLabel?: string): HTMLTableElement[] => {
    const startH = headings.find((h) => h.textContent?.toLowerCase().includes(startLabel));
    if (!startH) return [];
    const endH = endLabel
      ? headings.find((h) => h.textContent?.toLowerCase().includes(endLabel))
      : undefined;
    const allTables = Array.from(doc.querySelectorAll("table"));
    return allTables.filter((t) => {
      const afterStart = Boolean(
        startH.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      if (!afterStart) return false;
      if (!endH) return true;
      return Boolean(t.compareDocumentPosition(endH) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
  };

  const wTables = getTablesBetween("weightings", "top 10 holdings");
  if (wTables[0]) {
    for (const tr of Array.from(wTables[0].querySelectorAll("tr"))) {
      const cells = Array.from(tr.querySelectorAll("th,td")).map((c) => c.textContent?.trim() ?? "");
      if (cells.length >= 2 && cells[0]) {
        const pct = parsePctCell(cells[1]!);
        if (pct !== null && pct > 0) sectors.push({ name: cells[0], weightPct: pct });
      }
    }
  }
  if (wTables[1]) {
    for (const tr of Array.from(wTables[1].querySelectorAll("tr"))) {
      const cells = Array.from(tr.querySelectorAll("th,td")).map((c) => c.textContent?.trim() ?? "");
      if (cells.length >= 2 && cells[0]) {
        const pct = parsePctCell(cells[1]!);
        if (pct !== null && pct > 0) rawMarkets.push({ name: cells[0], weightPct: pct });
      }
    }
  }

  const hasAny = (names: string[]) =>
    rawMarkets.some((m) => names.some((n) => m.name.toLowerCase() === n.toLowerCase()));
  const dropAmericas = hasAny(["United States", "Canada", "Latin America"]);
  const dropAsia = hasAny(["Developed Asia", "Emerging Asia", "Japan", "Australasia"]);
  const dropEurope = hasAny(["Eurozone", "United Kingdom", "Europe - ex Euro", "Europe - Emerging"]);
  const markets = rawMarkets.filter((m) => {
    const low = m.name.toLowerCase();
    if (dropAmericas && low === "americas") return false;
    if (dropAsia && low === "greater asia") return false;
    if (dropEurope && low === "greater europe") return false;
    return true;
  });

  const tTables = getTablesBetween("top 10 holdings");
  for (const tbl of tTables.slice(0, 3)) {
    const rows = Array.from(tbl.querySelectorAll("tr")).map((tr) =>
      Array.from(tr.querySelectorAll("th,td")).map((c) =>
        (c.textContent ?? "").replace(/\s+/g, " ").trim(),
      ),
    );
    if (
      top10TotalPct === null &&
      rows.some((r) => r.some((c) => c.toLowerCase().includes("per cent of portfolio")))
    ) {
      for (const r of rows) {
        if (r.length >= 2 && r[0]?.includes("--")) {
          top10TotalPct = parsePctCell(r[1]!);
        }
      }
      continue;
    }
    if (topHoldings.length === 0) {
      for (const r of rows) {
        const pct = r.length >= 3 ? parsePctCell(r[2]!) : r.length === 2 ? parsePctCell(r[1]!) : null;
        if (pct !== null && pct > 0 && r[0] && !r[0].toLowerCase().includes("category")) {
          const clean = r[0].replace(/\s+[A-Z0-9.]{1,8}:[A-Z]{2,5}$/i, "").trim();
          topHoldings.push({ name: clean, weightPct: pct });
        }
      }
    }
  }

  if (topHoldings.length === 0 && sectors.length === 0 && markets.length === 0) return null;
  const trimmedTop = topHoldings.slice(0, 10);
  if (top10TotalPct === null && trimmedTop.length > 0) {
    top10TotalPct = Number(trimmedTop.reduce((a, h) => a + h.weightPct, 0).toFixed(1));
  }
  return { ftSymbol, top10TotalPct, topHoldings: trimmedTop, sectors, markets };
}

async function fetchAssetHoldingsViaProxy(
  symbol: string,
  name = "",
  isinHint?: string | null,
  ftSymbolHint?: string | null,
): Promise<ExternalHoldingsData> {
  const empty: ExternalHoldingsData = { top10TotalPct: null, topHoldings: [], sectors: [], markets: [] };
  if (!canUseLocalProxy()) return empty;

  const tryPath = async (pathAndQuery: string, ftSym: string | null) => {
    try {
      const r = await fetch(`/api/ft${pathAndQuery}`);
      if (!r.ok) return null;
      return parseFtHoldingsHtml(await r.text(), ftSym);
    } catch {
      return null;
    }
  };

  const cleanFt = ftSymbolHint?.trim() || null;
  const cleanIsin = isinHint?.trim().toUpperCase() || null;
  if (cleanFt) {
    const enc = encodeURIComponent(cleanFt);
    const a = await tryPath(`/data/funds/tearsheet/holdings?s=${enc}`, cleanFt);
    if (a) return a;
    const b = await tryPath(`/data/etfs/tearsheet/holdings?s=${enc}`, cleanFt);
    if (b) return b;
  }
  if (cleanIsin) {
    for (const sfx of ["EUR", "USD"]) {
      const sym = `${cleanIsin}:${sfx}`;
      const hit = await tryPath(`/data/funds/tearsheet/holdings?s=${encodeURIComponent(sym)}`, sym);
      if (hit) return hit;
    }
  }

  const queries = Array.from(
    new Set(
      [
        cleanIsin,
        symbol.split(".")[0]?.trim(),
        name.trim().split(/\s+/).slice(0, 5).join(" "),
      ].filter((q): q is string => Boolean(q && q.length >= 2)),
    ),
  );
  for (const q of queries) {
    try {
      const r = await fetch(`/api/ft/data/searchapi/searchsecurities?query=${encodeURIComponent(q)}`);
      if (!r.ok) continue;
      const json = (await r.json()) as { data?: { security?: Array<{ symbol?: string; url?: string }> } };
      const cands = (json.data?.security ?? [])
        .filter((s) => s.url && (s.url.includes("/funds/tearsheet/") || s.url.includes("/etfs/tearsheet/")))
        .map((s) => ({
          ftSym: (s.symbol ?? "").trim(),
          path: s.url!.replace(/^~/, "").replace("/tearsheet/summary?", "/tearsheet/holdings?"),
          rank: (s.symbol ?? "").endsWith(":EUR") ? 0 : (s.symbol ?? "").endsWith(":USD") ? 1 : 2,
        }))
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 3);
      for (const c of cands) {
        const hit = await tryPath(`/data${c.path}`, c.ftSym || null);
        if (hit) return hit;
      }
    } catch {
      // continue
    }
  }
  return empty;
}

function createTauriBridge(): PlatformBridge {
  let pendingUpdate: import("@tauri-apps/plugin-updater").Update | null = null;

  const getVersionSafe = async (): Promise<string> => {
    try {
      const { getVersion } = await import("@tauri-apps/api/app");
      return await getVersion();
    } catch {
      return __APP_VERSION__;
    }
  };

  return {
    isTauri: true,
    async fetchNavHistory(forceRefresh = false) {
      return tauriInvoke<NavFetchResult>("fetch_nav_history", { forceRefresh });
    },
    async searchAssets(query) {
      return tauriInvoke<YahooSearchHit[]>("search_assets", { query });
    },
    async resolveAssetQuote(symbol) {
      return tauriInvoke<AssetQuoteMeta>("resolve_asset_quote", { symbol });
    },
    async lookupAssetTer(symbol, name, isin, instrumentType) {
      return tauriInvoke<AssetTerLookup>("lookup_asset_ter", {
        symbol,
        name: name ?? null,
        isin: isin ?? null,
        instrumentType: instrumentType ?? null,
      });
    },
    async fetchAssetHoldings(symbol, name, isin, ftSymbol, forceRefresh = false) {
      return tauriInvoke<ExternalHoldingsData>("fetch_asset_holdings", {
        symbol,
        name: name ?? null,
        isin: isin ?? null,
        ftSymbol: ftSymbol ?? null,
        forceRefresh,
      });
    },
    async loadConfig() {
      const raw = await tauriInvoke<unknown>("load_config");
      const check = validatePortfolioConfigV2(raw);
      return check.valid && check.normalized ? check.normalized : migrateConfigToV2(raw);
    },
    async saveConfig(config) {
      const withTime: PortfolioConfigV2 = {
        ...config,
        schemaVersion: 2,
        updatedAt: new Date().toISOString(),
      };
      return tauriInvoke<PortfolioConfigV2>("save_config", { config: withTime });
    },
    async exportConfigFile() {
      return tauriInvoke<string>("export_config_file");
    },
    async importConfigJson(rawJson) {
      return tauriInvoke<PortfolioConfigV2>("import_config_json", { rawJson });
    },
    async getDriveStatus() {
      return tauriInvoke<DriveSyncStatus>("get_drive_status");
    },
    async connectDrive(clientId, clientSecret) {
      return tauriInvoke<DriveSyncStatus>("connect_drive", {
        clientId: clientId?.trim() || null,
        clientSecret: clientSecret?.trim() || null,
      });
    },
    async syncDriveNow(direction = "auto") {
      return tauriInvoke<{ status: DriveSyncStatus; config: PortfolioConfigV2 }>("sync_drive_now", {
        direction,
      });
    },
    async disconnectDrive() {
      return tauriInvoke<DriveSyncStatus>("disconnect_drive");
    },
    async setWindowMode(mode) {
      await tauriInvoke<void>("set_window_mode", { mode });
    },
    async setLockedPosition(locked) {
      await tauriInvoke<void>("set_locked_position", { locked });
    },
    async closeWindow() {
      try {
        await tauriInvoke<void>("close_widget");
      } catch {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        await getCurrentWindow().close();
      }
    },
    async getAutostart() {
      const { isEnabled } = await import("@tauri-apps/plugin-autostart");
      return isEnabled();
    },
    async setAutostart(enabled) {
      const { enable, disable } = await import("@tauri-apps/plugin-autostart");
      if (enabled) {
        await enable();
      } else {
        await disable();
      }
    },
    async getAppVersion() {
      return getVersionSafe();
    },
    async checkForUpdate() {
      const { check } = await import("@tauri-apps/plugin-updater");
      const currentVersion = await getVersionSafe();
      const update = await check({ timeout: 15000 });
      if (pendingUpdate) {
        await pendingUpdate.close().catch(() => {});
        pendingUpdate = null;
      }
      if (!update) {
        return {
          available: false,
          currentVersion,
          latestVersion: currentVersion,
          date: null,
          notes: null,
        };
      }
      pendingUpdate = update;
      return {
        available: true,
        currentVersion: update.currentVersion || currentVersion,
        latestVersion: update.version,
        date: update.date ?? null,
        notes: update.body ?? null,
      };
    },
    async downloadAndInstallUpdate(onProgress) {
      let target = pendingUpdate;
      if (!target) {
        const { check } = await import("@tauri-apps/plugin-updater");
        target = await check({ timeout: 15000 });
      }
      if (!target) {
        throw new Error("No hay ninguna actualización disponible para instalar.");
      }

      let downloadedBytes = 0;
      let totalBytes: number | null = null;
      await target.downloadAndInstall((event) => {
        if (event.event === "Started") {
          totalBytes = event.data.contentLength ?? null;
          onProgress?.({
            downloadedBytes: 0,
            totalBytes,
            percent: totalBytes ? 0 : null,
            phase: "downloading",
          });
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          const percent =
            totalBytes && totalBytes > 0
              ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
              : null;
          onProgress?.({
            downloadedBytes,
            totalBytes,
            percent,
            phase: "downloading",
          });
        } else if (event.event === "Finished") {
          onProgress?.({
            downloadedBytes,
            totalBytes,
            percent: 100,
            phase: "installing",
          });
        }
      });

      pendingUpdate = null;
      onProgress?.({
        downloadedBytes,
        totalBytes,
        percent: 100,
        phase: "relaunching",
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}

function createBrowserBridge(): PlatformBridge {
  let autostartPreview = false;

  const readDriveMeta = (): DriveSyncStatus => {
    try {
      const raw = localStorage.getItem(LOCAL_DRIVE_META_KEY);
      if (raw) return JSON.parse(raw) as DriveSyncStatus;
    } catch {
      // ignore storage error
    }
    return {
      connected: false,
      email: null,
      clientId: "",
      hasClientSecret: false,
      hasEmbeddedOauth: false,
      storageMode: "appDataFolder",
      fileId: null,
      lastSyncedAt: null,
      state: "idle",
      message: "Modo vista previa: la conexión Google appDataFolder se ejecuta en Windows 11 y Android.",
    };
  };

  const writeDriveMeta = (status: DriveSyncStatus) => {
    try {
      localStorage.setItem(LOCAL_DRIVE_META_KEY, JSON.stringify(status));
    } catch {
      // ignore quota error
    }
  };

  return {
    isTauri: false,
    async fetchNavHistory(_forceRefresh = false, config?: PortfolioConfigV2) {
      if (!canUseLocalProxy()) {
        return getSnapshotFallback();
      }
      const cfg = config ?? (await this.loadConfig());
      const uniqueSpecs = new Map<string, { id: string; symbol: string }>();
      for (const p of cfg.portfolios) {
        for (const f of p.funds) {
          if (!uniqueSpecs.has(f.id)) {
            uniqueSpecs.set(f.id, { id: f.id, symbol: f.symbol });
          }
        }
      }

      try {
        const fetched = await Promise.all(
          Array.from(uniqueSpecs.values()).map((s) => fetchYahooSeriesViaProxy(s.id, s.symbol)),
        );
        const neededFx = new Set<string>();
        for (const item of fetched) {
          const fx = fxBaseCurrency(item.currency);
          if (fx) neededFx.add(fx.fxCcy);
        }
        const fxMap = new Map<string, Array<{ date: string; nav: number }>>();
        await Promise.all(
          Array.from(neededFx).map(async (ccy) => {
            try {
              const pair = `${ccy}EUR=X`;
              const fxRes = await fetchYahooSeriesViaProxy(pair, pair);
              fxMap.set(ccy, fxRes.points);
            } catch {
              // ignore fx error in preview
            }
          }),
        );

        const series: NavSeriesMap = {};
        for (const item of fetched) {
          const fx = fxBaseCurrency(item.currency);
          const pts =
            fx && fxMap.has(fx.fxCcy)
              ? convertPointsToEur(item.points, fx.scale, fxMap.get(fx.fxCcy)!)
              : item.points;
          series[item.id] = {
            isin: item.id,
            source: "yahoo",
            symbol: item.symbol,
            nativeCurrency: item.currency,
            points: pts,
          };
        }

        for (const benchSym of ["EUNL.DE", "IWDA.AS"]) {
          try {
            const bench = await fetchYahooSeriesViaProxy(BENCHMARK_SERIES_KEY, benchSym, "10y");
            series[BENCHMARK_SERIES_KEY] = {
              isin: BENCHMARK_SERIES_KEY,
              source: "yahoo",
              symbol: bench.symbol,
              nativeCurrency: bench.currency,
              points: bench.points,
            };
            break;
          } catch {
            // try fallback benchmark
          }
        }

        return {
          series,
          fetchedAt: new Date().toISOString(),
          origin: "live",
          warnings: [],
        };
      } catch {
        return getSnapshotFallback("Usando snapshot NAV real embebido (proxy local no disponible).");
      }
    },
    async searchAssets(query) {
      const trimmed = query.trim();
      if (trimmed.length < 2 || !canUseLocalProxy()) return [];
      const res = await fetch(
        `/api/yahoo/v1/finance/search?q=${encodeURIComponent(trimmed)}&quotesCount=8&newsCount=0`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status} buscando activos`);
      const payload = (await res.json()) as {
        quotes?: Array<{
          symbol?: string;
          shortname?: string;
          longname?: string;
          quoteType?: string;
          exchDisp?: string;
          exchange?: string;
        }>;
      };
      return (payload.quotes ?? [])
        .filter(
          (q) =>
            typeof q.symbol === "string" &&
            q.symbol.trim().length > 0 &&
            ["MUTUALFUND", "ETF", "EQUITY", "INDEX", ""].includes(
              (q.quoteType ?? "").toUpperCase(),
            ),
        )
        .map((q) => {
          const symbol = q.symbol!.trim();
          const name = (q.longname ?? q.shortname ?? symbol).trim();
          const shortName =
            q.shortname && q.shortname !== symbol ? q.shortname.trim() : name.slice(0, 24);
          return {
            symbol,
            name,
            shortName,
            quoteType: (q.quoteType ?? "ASSET").toUpperCase(),
            exchange: (q.exchDisp ?? q.exchange ?? "").trim(),
          };
        });
    },
    async resolveAssetQuote(symbol) {
      if (!canUseLocalProxy()) {
        throw new Error("El buscador en vivo requiere conexión a Yahoo Finance.");
      }
      const data = await fetchYahooSeriesViaProxy(symbol, symbol, "5d");
      const latestNative = data.points[data.points.length - 1]?.nav ?? 0;
      let latestEur = latestNative;
      const fx = fxBaseCurrency(data.currency);
      if (fx) {
        try {
          const fxRes = await fetchYahooSeriesViaProxy(`${fx.fxCcy}EUR=X`, `${fx.fxCcy}EUR=X`, "5d");
          const rate = fxRes.points[fxRes.points.length - 1]?.nav ?? 1;
          latestEur = Number((latestNative * fx.scale * rate).toFixed(4));
        } catch {
          latestEur = latestNative;
        }
      }
      const terInfo = await lookupAssetTerViaProxy(
        data.symbol,
        data.name,
        null,
        data.instrumentType,
      );
      return {
        symbol: data.symbol,
        name: data.name,
        shortName: data.shortName,
        currency: data.currency,
        exchange: data.exchange,
        instrumentType: data.instrumentType,
        latestPriceNative: latestNative,
        latestPriceEur: latestEur,
        ocf: terInfo.ocf,
        isin: terInfo.isin,
        ftSymbol: terInfo.ftSymbol,
      };
    },
    async lookupAssetTer(symbol, name, isin, instrumentType) {
      return lookupAssetTerViaProxy(symbol, name, isin, instrumentType);
    },
    async fetchAssetHoldings(symbol, name, isin, ftSymbol) {
      return fetchAssetHoldingsViaProxy(symbol, name, isin, ftSymbol);
    },
    async loadConfig() {
      try {
        const rawV2 = localStorage.getItem(LOCAL_CONFIG_KEY_V2);
        if (rawV2) {
          const parsed = JSON.parse(rawV2);
          return migrateConfigToV2(parsed);
        }
        const rawV1 = localStorage.getItem(LOCAL_CONFIG_KEY_V1);
        if (rawV1) {
          const migrated = migrateConfigToV2(JSON.parse(rawV1));
          localStorage.setItem(LOCAL_CONFIG_KEY_V2, JSON.stringify(migrated));
          return migrated;
        }
      } catch {
        // ignore storage errors
      }
      return cloneDefaultConfigV2();
    },
    async saveConfig(config) {
      const updated: PortfolioConfigV2 = {
        ...config,
        schemaVersion: 2,
        updatedAt: new Date().toISOString(),
      };
      try {
        localStorage.setItem(LOCAL_CONFIG_KEY_V2, JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
      return updated;
    },
    async exportConfigFile(config) {
      const dateTag = new Date().toISOString().slice(0, 10);
      const filename = `vanguard-portfolio-backup-${dateTag}.json`;
      const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return filename;
    },
    async importConfigJson(rawJson) {
      const parsed = JSON.parse(rawJson);
      const check = validatePortfolioConfigV2(parsed);
      if (!check.valid || !check.normalized) {
        throw new Error(check.errors[0] ?? "Archivo JSON de cartera inválido.");
      }
      const next: PortfolioConfigV2 = {
        ...check.normalized,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(LOCAL_CONFIG_KEY_V2, JSON.stringify(next));
      return next;
    },
    async getDriveStatus() {
      return readDriveMeta();
    },
    async connectDrive(clientId, clientSecret) {
      const next: DriveSyncStatus = {
        connected: false,
        email: null,
        clientId: clientId?.trim() ?? "",
        hasClientSecret: Boolean(clientSecret?.trim()),
        hasEmbeddedOauth: false,
        storageMode: "appDataFolder",
        fileId: null,
        lastSyncedAt: null,
        state: "idle",
        message: "Credenciales guardadas en vista previa. Inicia sesión desde la app nativa Windows 11 o Android.",
      };
      writeDriveMeta(next);
      return next;
    },
    async syncDriveNow() {
      const config = await this.loadConfig();
      const status = readDriveMeta();
      return { status, config };
    },
    async disconnectDrive() {
      const next: DriveSyncStatus = {
        connected: false,
        email: null,
        clientId: "",
        hasClientSecret: false,
        hasEmbeddedOauth: false,
        storageMode: "appDataFolder",
        fileId: null,
        lastSyncedAt: null,
        state: "idle",
        message: "Desconectado.",
      };
      writeDriveMeta(next);
      return next;
    },
    async setWindowMode() {},
    async setLockedPosition() {},
    async closeWindow() {},
    async getAutostart() {
      return autostartPreview;
    },
    async setAutostart(enabled) {
      autostartPreview = enabled;
    },
    async getAppVersion() {
      return __APP_VERSION__;
    },
    async checkForUpdate() {
      return {
        available: false,
        currentVersion: __APP_VERSION__,
        latestVersion: __APP_VERSION__,
        date: null,
        notes: "En la app instalada de Windows 11 comprobará GitHub Releases y actualizará en 1 clic.",
      };
    },
    async downloadAndInstallUpdate() {
      throw new Error("La instalación automática solo está disponible en el widget instalado en Windows 11.");
    },
  };
}

let cachedBridge: PlatformBridge | null = null;

export function getBridge(): PlatformBridge {
  if (!cachedBridge) {
    cachedBridge = isTauriRuntime() ? createTauriBridge() : createBrowserBridge();
  }
  return cachedBridge;
}
