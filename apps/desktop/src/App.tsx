import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_DRIVE_FOLDER_ID,
  cloneDefaultConfig,
  computePortfolioAnalytics,
  formatShortDateES,
  formatWeightES,
  type DisplayMode,
  type NavSeriesMap,
  type PortfolioConfigV1,
  type TimeRange,
} from "@portfolio/core";
import { AreaChart, type ChartDatum } from "./components/AreaChart.tsx";
import { FactsheetDrawer } from "./components/FactsheetDrawer.tsx";
import { FundList } from "./components/FundList.tsx";
import { FundMetricsBar } from "./components/FundMetricsBar.tsx";
import { HeroHeader, type ScrubSelection } from "./components/HeroHeader.tsx";
import { SettingsSheet, type SettingsTabId, type UpdateStatus } from "./components/SettingsSheet.tsx";
import { WidgetShell } from "./components/WidgetShell.tsx";
import {
  getBridge,
  type DriveSyncStatus,
  type UpdateInfo,
  type UpdateProgress,
} from "./services/bridge.ts";

const INITIAL_DRIVE: DriveSyncStatus = {
  connected: false,
  email: null,
  clientId: "",
  folderId: DEFAULT_DRIVE_FOLDER_ID,
  fileId: null,
  lastSyncedAt: null,
  state: "idle",
  message: null,
};

export default function App() {
  const bridge = useMemo(() => getBridge(), []);
  const [config, setConfig] = useState<PortfolioConfigV1>(() => cloneDefaultConfig());
  const [seriesMap, setSeriesMap] = useState<NavSeriesMap | null>(null);
  const [dataOrigin, setDataOrigin] = useState<"live" | "cache" | "snapshot">("snapshot");
  const [range, setRange] = useState<TimeRange>("YTD");
  const [displayMode, setDisplayMode] = useState<DisplayMode>("percent");
  const [selectedIsin, setSelectedIsin] = useState<string | null>(null);
  const [factsheetIsin, setFactsheetIsin] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>("positions");
  const [scrub, setScrub] = useState<ScrubSelection | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [driveStatus, setDriveStatus] = useState<DriveSyncStatus>(INITIAL_DRIVE);
  const [autostart, setAutostart] = useState(false);
  const [appVersion, setAppVersion] = useState<string>(__APP_VERSION__);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>("idle");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  const handleCheckUpdate = useCallback(
    async (silent = false) => {
      if (!silent) {
        setUpdateStatus("checking");
        setUpdateError(null);
      }
      try {
        const info = await bridge.checkForUpdate();
        setAppVersion(info.currentVersion);
        setUpdateInfo(info);
        if (info.available) {
          setUpdateStatus("available");
        } else if (!silent) {
          setUpdateStatus("up-to-date");
        }
      } catch (e) {
        if (!silent) {
          setUpdateStatus("error");
          setUpdateError(
            e instanceof Error ? e.message : "No se pudo comprobar si hay actualizaciones.",
          );
        }
      }
    },
    [bridge],
  );

  const handleInstallUpdate = useCallback(async () => {
    setUpdateStatus("downloading");
    setUpdateError(null);
    setUpdateProgress({
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      phase: "downloading",
    });
    try {
      await bridge.downloadAndInstallUpdate((progress) => {
        setUpdateProgress(progress);
        if (progress.phase === "installing" || progress.phase === "relaunching") {
          setUpdateStatus("installing");
        }
      });
    } catch (e) {
      setUpdateStatus("error");
      setUpdateError(
        e instanceof Error ? e.message : "Error al descargar o instalar la actualización.",
      );
    }
  }, [bridge]);

  const loadMarketData = useCallback(
    async (forceRefresh = false) => {
      setRefreshing(true);
      setError(null);
      try {
        const res = await bridge.fetchNavHistory(forceRefresh);
        setSeriesMap(res.series);
        setDataOrigin(res.origin);
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudieron cargar los datos.");
      } finally {
        setRefreshing(false);
      }
    },
    [bridge],
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [loadedConfig, status, auto, version] = await Promise.all([
          bridge.loadConfig(),
          bridge.getDriveStatus(),
          bridge.getAutostart().catch(() => false),
          bridge.getAppVersion().catch(() => __APP_VERSION__),
        ]);
        if (!mounted) return;
        setConfig(loadedConfig);
        setRange(loadedConfig.display.defaultRange);
        setDisplayMode(loadedConfig.display.defaultMode);
        setDriveStatus(status);
        setAutostart(auto);
        setAppVersion(version);
      } catch {
        // Keep defaults
      }
      if (mounted) {
        await loadMarketData(false);
      }
    })();

    const silentUpdateTimer = bridge.isTauri
      ? window.setTimeout(() => {
          if (mounted) {
            void handleCheckUpdate(true);
          }
        }, 4000)
      : null;

    return () => {
      mounted = false;
      if (silentUpdateTimer !== null) {
        window.clearTimeout(silentUpdateTimer);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [bridge, handleCheckUpdate, loadMarketData]);

  // Listen to native Tauri tray events when running on Windows desktop
  useEffect(() => {
    if (!bridge.isTauri) return;
    let unlisten: Array<() => void> = [];
    (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      unlisten = await Promise.all([
        listen("tray://refresh", () => {
          void loadMarketData(true);
        }),
        listen("tray://toggle-privacy", () => {
          setDisplayMode((prev) => (prev === "eur" ? "percent" : "eur"));
        }),
        listen("tray://open-settings", () => {
          setSettingsInitialTab("positions");
          setSettingsOpen(true);
        }),
        listen("tray://check-updates", () => {
          setSettingsInitialTab("updates");
          setSettingsOpen(true);
          void handleCheckUpdate(false);
        }),
        listen<PortfolioConfigV1>("config://updated", (event) => {
          setConfig(event.payload);
        }),
      ]);
    })();
    return () => {
      for (const fn of unlisten) fn();
    };
  }, [bridge.isTauri, handleCheckUpdate, loadMarketData]);

  const analytics = useMemo(() => {
    if (!seriesMap) return null;
    try {
      return computePortfolioAnalytics(seriesMap, config, range);
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [seriesMap, config, range]);

  const latestNavByIsin = useMemo(() => {
    const map: Record<string, number> = {};
    if (analytics) {
      for (const f of analytics.funds) {
        map[f.isin] = f.latestNav;
      }
    }
    return map;
  }, [analytics]);

  const selectedFund = useMemo(
    () => (selectedIsin && analytics ? analytics.funds.find((f) => f.isin === selectedIsin) ?? null : null),
    [analytics, selectedIsin],
  );

  const chartPoints: ChartDatum[] = useMemo(() => {
    if (!analytics) return [];
    if (selectedFund) {
      return selectedFund.sparkline.map((pt) => ({
        date: pt.date,
        returnPct: pt.returnPct,
        eurValue: selectedFund.shares > 0 ? selectedFund.shares * pt.nav : null,
        navValue: pt.nav,
      }));
    }
    return analytics.chartPoints.map((pt) => ({
      date: pt.date,
      returnPct: pt.returnPct,
      indexValue: pt.indexValue,
      eurValue: pt.eurValue,
      navValue: null,
    }));
  }, [analytics, selectedFund]);

  const handleToggleMode = () => {
    if (displayMode === "percent" && !analytics?.hasRealPositions) {
      setSettingsOpen(true);
      return;
    }
    setDisplayMode((prev) => (prev === "percent" ? "eur" : "percent"));
  };

  const handleSelectFund = (isin: string) => {
    setScrub(null);
    setSelectedIsin((prev) => (prev === isin ? null : isin));
  };

  const handleSaveConfig = async (next: PortfolioConfigV1) => {
    const saved = await bridge.saveConfig(next);
    setConfig(saved);
    setRange(saved.display.defaultRange);
    const hasShares = saved.funds.some((f) => f.shares > 0);
    setDisplayMode(saved.display.defaultMode === "eur" && hasShares ? "eur" : "percent");
    await bridge.setWindowMode(saved.display.windowMode);
    await bridge.setLockedPosition(saved.display.lockedPosition);
  };

  const handleToggleWindowMode = async () => {
    const nextMode = config.display.windowMode === "always_on_top" ? "normal" : "always_on_top";
    const saved = await bridge.saveConfig({
      ...config,
      display: { ...config.display, windowMode: nextMode },
    });
    setConfig(saved);
    await bridge.setWindowMode(nextMode);
  };

  const handleCloseWindow = () => {
    if (bridge.isTauri) {
      void bridge.closeWindow();
    } else {
      showToast("En Windows 11 este botón cierra el widget");
    }
  };

  const handleConnectDrive = async (clientId: string, folderId: string) => {
    const st = await bridge.connectDrive(clientId, folderId);
    setDriveStatus(st);
  };

  const handleSyncDrive = async (direction: "auto" | "upload" | "download") => {
    const res = await bridge.syncDriveNow(direction);
    setDriveStatus(res.status);
    setConfig(res.config);
  };

  const handleDisconnectDrive = async () => {
    const st = await bridge.disconnectDrive();
    setDriveStatus(st);
  };

  const handleToggleAutostart = async (enabled: boolean) => {
    await bridge.setAutostart(enabled);
    setAutostart(enabled);
  };

  const activeReturnPct = selectedFund ? selectedFund.periodReturnPct : (analytics?.periodReturnPct ?? 0);
  const activeDailyPct = selectedFund ? selectedFund.dailyReturnPct : (analytics?.dailyReturnPct ?? 0);
  const isPositiveChart = scrub
    ? scrub.kind === "range"
      ? scrub.isPositive
      : scrub.returnPct >= -0.0005
    : activeReturnPct >= -0.0005;
  const anyStale = Boolean(analytics?.funds.some((f) => f.isStale)) || dataOrigin === "cache";

  const widgetContent = (
    <WidgetShell
      title={selectedFund ? selectedFund.shortName : config.portfolioName}
      subtitleTag={analytics ? `TER ${formatWeightES(analytics.weightedOcf, 2)}` : undefined}
      showBack={Boolean(selectedFund)}
      onBack={() => {
        setScrub(null);
        setSelectedIsin(null);
      }}
      displayMode={displayMode}
      onToggleMode={handleToggleMode}
      refreshing={refreshing}
      onRefresh={() => void loadMarketData(true)}
      onOpenSettings={() => {
        setSettingsInitialTab("positions");
        setSettingsOpen(true);
      }}
      onClose={handleCloseWindow}
      windowMode={config.display.windowMode}
      onToggleWindowMode={() => void handleToggleWindowMode()}
      lockedPosition={config.display.lockedPosition}
      backgroundOpacity={config.display.backgroundOpacity}
      isTauri={bridge.isTauri}
      driveState={driveStatus.state}
      isStale={anyStale}
      hasUpdateAvailable={updateStatus === "available"}
      availableVersion={updateInfo?.latestVersion ?? null}
    >
      {error && !analytics ? (
        <div className="center-state">
          <div>{error}</div>
          <button type="button" className="btn-secondary" onClick={() => void loadMarketData(true)}>
            Reintentar
          </button>
        </div>
      ) : !analytics ? (
        <div className="center-state">
          <div>Cargando posiciones…</div>
        </div>
      ) : (
        <>
          <HeroHeader
            mode={displayMode}
            range={range}
            isFundSelected={Boolean(selectedFund)}
            hasRealPositions={analytics.hasRealPositions}
            lastNavDate={selectedFund ? selectedFund.lastNavDate : analytics.lastNavDate}
            periodReturnPct={activeReturnPct}
            dailyReturnPct={activeDailyPct}
            totalValueEur={selectedFund ? selectedFund.valueEur : analytics.totalValueEur}
            periodDeltaEur={selectedFund ? selectedFund.periodDeltaEur : analytics.periodDeltaEur}
            totalGainEur={analytics.totalGainEur}
            totalGainPct={analytics.totalGainPct}
            fundCategory={selectedFund ? selectedFund.category : null}
            fundWeightRatio={
              selectedFund ? (selectedFund.realWeight ?? selectedFund.targetWeight) : null
            }
            scrub={scrub}
          />

          <AreaChart
            points={chartPoints}
            range={range}
            onRangeChange={(nextRange) => {
              setScrub(null);
              setRange(nextRange);
            }}
            onScrub={setScrub}
            isPositive={isPositiveChart}
          />

          {selectedFund && (
            <FundMetricsBar
              fund={selectedFund}
              mode={displayMode}
              hasRealPositions={analytics.hasRealPositions}
              onOpenFactsheet={() => setFactsheetIsin(selectedFund.isin)}
            />
          )}

          <FundList
            funds={analytics.funds}
            mode={displayMode}
            hasRealPositions={analytics.hasRealPositions}
            selectedIsin={selectedIsin}
            onSelectFund={handleSelectFund}
          />

          <footer className="widget-footer num">
            <span className="footer-left">
              <span>Cierre oficial</span>
              <span>·</span>
              <span>{formatShortDateES(analytics.lastNavDate)}</span>
            </span>
            <span>
              {dataOrigin === "live"
                ? "Yahoo · EUR"
                : dataOrigin === "cache"
                  ? "Caché local"
                  : "Snapshot EUR"}
            </span>
          </footer>
        </>
      )}

      {toast && <div className="preview-toast">{toast}</div>}

      {factsheetIsin && (
        <FactsheetDrawer isin={factsheetIsin} onClose={() => setFactsheetIsin(null)} />
      )}

      {settingsOpen && (
        <SettingsSheet
          config={config}
          latestNavByIsin={latestNavByIsin}
          driveStatus={driveStatus}
          autostart={autostart}
          isTauri={bridge.isTauri}
          appVersion={appVersion}
          initialTab={settingsInitialTab}
          updateStatus={updateStatus}
          updateInfo={updateInfo}
          updateProgress={updateProgress}
          updateError={updateError}
          onCheckUpdate={() => handleCheckUpdate(false)}
          onInstallUpdate={handleInstallUpdate}
          onSaveConfig={handleSaveConfig}
          onConnectDrive={handleConnectDrive}
          onSyncDrive={handleSyncDrive}
          onDisconnectDrive={handleDisconnectDrive}
          onToggleAutostart={handleToggleAutostart}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </WidgetShell>
  );

  if (bridge.isTauri) {
    return widgetContent;
  }

  return (
    <main className="preview-stage">
      {widgetContent}
      <div className="preview-caption">
        <span className="dot" />
        <span>
          Vista previa · Pincha y arrastra el gráfico para medir un rango · Clic en un fondo para ver ficha · Ojo para €/%
        </span>
      </div>
    </main>
  );
}
