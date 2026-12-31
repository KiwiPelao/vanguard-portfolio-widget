import {
  cloneDefaultConfig,
  DEFAULT_DRIVE_FOLDER_ID,
  FUND_CATALOG,
  validatePortfolioConfig,
  type NavSeriesMap,
  type PortfolioConfigV1,
  type WindowMode,
} from "@portfolio/core";
import liveSnapshot from "../data/liveSnapshot.json";

export interface DriveSyncStatus {
  connected: boolean;
  email: string | null;
  clientId: string;
  folderId: string;
  fileId: string | null;
  lastSyncedAt: string | null;
  state: "idle" | "syncing" | "synced" | "error";
  message: string | null;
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
  fetchNavHistory(forceRefresh?: boolean): Promise<NavFetchResult>;
  loadConfig(): Promise<PortfolioConfigV1>;
  saveConfig(config: PortfolioConfigV1): Promise<PortfolioConfigV1>;
  getDriveStatus(): Promise<DriveSyncStatus>;
  connectDrive(clientId: string, folderId: string): Promise<DriveSyncStatus>;
  syncDriveNow(direction?: "auto" | "upload" | "download"): Promise<{
    status: DriveSyncStatus;
    config: PortfolioConfigV1;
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

const LOCAL_CONFIG_KEY = "vanguard_widget_config_v1";
const LOCAL_DRIVE_META_KEY = "vanguard_widget_drive_meta_v1";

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

async function fetchYahooViaProxy(symbol: string, isin: string): Promise<{ isin: string; source: string; symbol: string; points: Array<{ date: string; nav: number }> }> {
  const res = await fetch(`/api/yahoo/v8/finance/chart/${encodeURIComponent(symbol)}?range=5y&interval=1d`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} para ${symbol}`);
  }
  const payload = await res.json();
  const result = payload?.chart?.result?.[0];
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
  return { isin, source: "yahoo", symbol, points };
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
    async loadConfig() {
      const cfg = await tauriInvoke<PortfolioConfigV1>("load_config");
      const check = validatePortfolioConfig(cfg);
      return check.valid && check.normalized ? check.normalized : cloneDefaultConfig();
    },
    async saveConfig(config) {
      const withTime: PortfolioConfigV1 = {
        ...config,
        updatedAt: new Date().toISOString(),
      };
      return tauriInvoke<PortfolioConfigV1>("save_config", { config: withTime });
    },
    async getDriveStatus() {
      return tauriInvoke<DriveSyncStatus>("get_drive_status");
    },
    async connectDrive(clientId, folderId) {
      return tauriInvoke<DriveSyncStatus>("connect_drive", { clientId, folderId });
    },
    async syncDriveNow(direction = "auto") {
      return tauriInvoke<{ status: DriveSyncStatus; config: PortfolioConfigV1 }>("sync_drive_now", {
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
      // ignore storage parse error
    }
    return {
      connected: false,
      email: null,
      clientId: "",
      folderId: DEFAULT_DRIVE_FOLDER_ID,
      fileId: "1SVSJlR_Cs7zYgJ17KNEGHTiTACqGzns0",
      lastSyncedAt: null,
      state: "idle",
      message: "Modo vista previa: la conexión OAuth se ejecuta en la app nativa Windows 11.",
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
    async fetchNavHistory(_forceRefresh = false) {
      // In standalone file:// preview or hosted preview without proxy, avoid noisy failed fetches.
      const canUseProxy =
        typeof window !== "undefined" &&
        (window.location.protocol === "http:" || window.location.protocol === "https:") &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

      if (!canUseProxy) {
        return getSnapshotFallback();
      }

      try {
        const results = await Promise.all(
          FUND_CATALOG.map((fund) => fetchYahooViaProxy(fund.yahooSymbol, fund.isin)),
        );
        const series: NavSeriesMap = {};
        for (const r of results) {
          series[r.isin] = r;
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
    async loadConfig() {
      try {
        const raw = localStorage.getItem(LOCAL_CONFIG_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const check = validatePortfolioConfig(parsed);
          if (check.valid && check.normalized) return check.normalized;
        }
      } catch {
        // ignore storage errors
      }
      return cloneDefaultConfig();
    },
    async saveConfig(config) {
      const updated: PortfolioConfigV1 = {
        ...config,
        updatedAt: new Date().toISOString(),
      };
      try {
        localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
      return updated;
    },
    async getDriveStatus() {
      return readDriveMeta();
    },
    async connectDrive(clientId, folderId) {
      const next: DriveSyncStatus = {
        connected: false,
        email: null,
        clientId,
        folderId: folderId || DEFAULT_DRIVE_FOLDER_ID,
        fileId: "1SVSJlR_Cs7zYgJ17KNEGHTiTACqGzns0",
        lastSyncedAt: null,
        state: "idle",
        message: "Configuración guardada. Autoriza Google Drive al instalar el widget en Windows 11.",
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
        folderId: DEFAULT_DRIVE_FOLDER_ID,
        fileId: "1SVSJlR_Cs7zYgJ17KNEGHTiTACqGzns0",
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
