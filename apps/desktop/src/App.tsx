import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildFundFactsheetView,
  buildPortfolioFactsheetView,
  cloneDefaultConfigV2,
  computePortfolioAnalytics,
  formatShortDateES,
  formatWeightES,
  getFundByIsin,
  resolveEffectivePortfolio,
  type CustomFactsheetOverride,
  type DisplayMode,
  type ExternalHoldingsData,
  type NavSeriesMap,
  type PortfolioConfigV2,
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
  hasClientSecret: false,
  hasEmbeddedOauth: false,
  storageMode: "appDataFolder",
  fileId: null,
  lastSyncedAt: null,
  state: "idle",
  message: null,
};

export default function App() {
  const bridge = useMemo(() => getBridge(), []);
  const [config, setConfig] = useState<PortfolioConfigV2>(() => cloneDefaultConfigV2());
  const [seriesMap, setSeriesMap] = useState<NavSeriesMap | null>(null);
  const [dataOrigin, setDataOrigin] = useState<"live" | "cache" | "snapshot">("snapshot");
  const [range, setRange] = useState<TimeRange>("YTD");
  const [displayMode, setDisplayMode] = useState<DisplayMode>("percent");
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [factsheetTarget, setFactsheetTarget] = useState<
    { kind: "portfolio" } | { kind: "fund"; holdingId: string } | null
  >(null);
  const [externalHoldings, setExternalHoldings] = useState<Record<string, ExternalHoldingsData>>({});
  const [holdingsLoading, setHoldingsLoading] = useState(false);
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
  const terBackfillDoneRef = useRef(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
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
    async (forceRefresh = false, targetConfig?: PortfolioConfigV2) => {
      setRefreshing(true);
      setError(null);
      try {
        const res = await bridge.fetchNavHistory(forceRefresh, targetConfig);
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
      let loadedConfig = cloneDefaultConfigV2();
      try {
        const [cfg, status, auto, version] = await Promise.all([
          bridge.loadConfig(),
          bridge.getDriveStatus(),
          bridge.getAutostart().catch(() => false),
          bridge.getAppVersion().catch(() => __APP_VERSION__),
        ]);
        if (!mounted) return;
        loadedConfig = cfg;
        setConfig(cfg);
        setRange(cfg.display.defaultRange);
        setDisplayMode(cfg.display.defaultMode);
        setDriveStatus(status);
        setAutostart(auto);
        setAppVersion(version);
      } catch {
        // Keep defaults
      }
      if (mounted) {
        await loadMarketData(false, loadedConfig);
      }

      if (mounted && !terBackfillDoneRef.current) {
        terBackfillDoneRef.current = true;
        const missing = new Map<string, { symbol: string; name: string; isin: string | null; category: string }>();
        for (const p of loadedConfig.portfolios) {
          for (const f of p.funds) {
            if (f.ocf === null || f.ocf === undefined) {
              missing.set(f.symbol.toUpperCase(), {
                symbol: f.symbol,
                name: f.name || f.shortName,
                isin: f.isin ?? null,
                category: f.category,
              });
            }
          }
        }
        if (missing.size > 0) {
          const found = new Map<string, { ocf: number; isin: string | null; ftSymbol: string | null }>();
          for (const [key, item] of missing) {
            try {
              const info = await bridge.lookupAssetTer(
                item.symbol,
                item.name,
                item.isin,
                item.category.toUpperCase() === "EQUITY" ? "EQUITY" : undefined,
              );
              if (info.ocf !== null && Number.isFinite(info.ocf)) {
                found.set(key, { ocf: info.ocf, isin: info.isin, ftSymbol: info.ftSymbol });
              }
            } catch {
              // ignore network errors during silent backfill
            }
          }
          if (mounted && found.size > 0) {
            let changed = false;
            const patched: PortfolioConfigV2 = {
              ...loadedConfig,
              portfolios: loadedConfig.portfolios.map((p) => ({
                ...p,
                funds: p.funds.map((f) => {
                  if (f.ocf !== null && f.ocf !== undefined) return f;
                  const hit = found.get(f.symbol.toUpperCase());
                  if (!hit) return f;
                  changed = true;
                  return {
                    ...f,
                    ocf: hit.ocf,
                    isin: f.isin ?? hit.isin ?? null,
                    ftSymbol: f.ftSymbol ?? hit.ftSymbol ?? null,
                  };
                }),
              })),
            };
            if (changed) {
              try {
                const saved = await bridge.saveConfig(patched);
                if (mounted) setConfig(saved);
              } catch {
                // ignore save errors
              }
            }
          }
        }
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
          void loadMarketData(true, config);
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
        listen<PortfolioConfigV2>("config://updated", (event) => {
          setConfig(event.payload);
        }),
      ]);
    })();
    return () => {
      for (const fn of unlisten) fn();
    };
  }, [bridge.isTauri, config, handleCheckUpdate, loadMarketData]);

  // Reinforce Windows topmost/layering mode whenever an overlay sheet opens or closes
  useEffect(() => {
    if (!bridge.isTauri) return;
    void bridge.setWindowMode(config.display.windowMode).catch(() => {});
  }, [bridge, config.display.windowMode, settingsOpen, factsheetTarget]);

  const effectivePortfolio = useMemo(
    () => resolveEffectivePortfolio(config, undefined, seriesMap ?? undefined),
    [config, seriesMap],
  );

  const loadExternalHoldingsFor = useCallback(
    async (
      holdings: readonly typeof effectivePortfolio.entry.funds[number][],
      forceRefresh = false,
    ) => {
      const targets = holdings.filter((h) => {
        const hasCatalog = Boolean(h.isin && getFundByIsin(h.isin));
        if (forceRefresh) return !hasCatalog;
        if (hasCatalog) return false;
        const hasCustom = Boolean(
          h.customFactsheet &&
            (h.customFactsheet.topHoldings.length > 0 ||
              h.customFactsheet.sectors.length > 0 ||
              h.customFactsheet.markets.length > 0),
        );
        if (hasCustom) return false;
        return !externalHoldings[h.id] && !externalHoldings[h.symbol];
      });
      if (targets.length === 0) return;
      setHoldingsLoading(true);
      try {
        const settled = await Promise.allSettled(
          targets.map(async (h) => {
            const data = await bridge.fetchAssetHoldings(
              h.symbol,
              h.name,
              h.isin ?? null,
              h.ftSymbol ?? null,
              forceRefresh,
            );
            return { id: h.id, symbol: h.symbol, data };
          }),
        );
        const updates: Record<string, ExternalHoldingsData> = {};
        for (const r of settled) {
          if (r.status === "fulfilled") {
            updates[r.value.id] = r.value.data;
            updates[r.value.symbol] = r.value.data;
          }
        }
        if (Object.keys(updates).length > 0) {
          setExternalHoldings((prev) => ({ ...prev, ...updates }));
        }
      } finally {
        setHoldingsLoading(false);
      }
    },
    [bridge, externalHoldings],
  );

  useEffect(() => {
    if (!factsheetTarget) return;
    if (factsheetTarget.kind === "portfolio") {
      void loadExternalHoldingsFor(effectivePortfolio.entry.funds, false);
    } else {
      const targetHolding = effectivePortfolio.entry.funds.find(
        (h) => h.id === factsheetTarget.holdingId,
      );
      if (targetHolding) {
        void loadExternalHoldingsFor([targetHolding], false);
      }
    }
    // Intentionally omit loadExternalHoldingsFor to avoid refetch loops on externalHoldings state updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [factsheetTarget, effectivePortfolio.id]);

  const analytics = useMemo(() => {
    if (!seriesMap) return null;
    try {
      return computePortfolioAnalytics(seriesMap, config, range);
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [seriesMap, config, range]);

  const factsheetHolding = useMemo(() => {
    if (!factsheetTarget || factsheetTarget.kind !== "fund") return null;
    return (
      effectivePortfolio.entry.funds.find((h) => h.id === factsheetTarget.holdingId) ?? null
    );
  }, [effectivePortfolio.entry.funds, factsheetTarget]);

  const factsheetView = useMemo(() => {
    if (!factsheetTarget || !seriesMap) return null;
    if (factsheetTarget.kind === "portfolio") {
      return buildPortfolioFactsheetView(
        effectivePortfolio.name,
        effectivePortfolio.entry,
        analytics,
        seriesMap,
        externalHoldings,
      );
    }
    if (!factsheetHolding) return null;
    return buildFundFactsheetView(
      factsheetHolding,
      seriesMap,
      externalHoldings[factsheetHolding.id] ?? externalHoldings[factsheetHolding.symbol],
    );
  }, [
    analytics,
    effectivePortfolio.entry,
    effectivePortfolio.name,
    externalHoldings,
    factsheetHolding,
    factsheetTarget,
    seriesMap,
  ]);

  const latestNavById = useMemo(() => {
    const map: Record<string, number> = {};
    if (seriesMap) {
      for (const [k, s] of Object.entries(seriesMap)) {
        const last = s.points[s.points.length - 1];
        if (last) {
          map[k] = last.nav;
          if (s.symbol) map[s.symbol] = last.nav;
        }
      }
    }
    if (analytics) {
      for (const f of analytics.funds) {
        map[f.id] = f.latestNav;
        map[f.symbol] = f.latestNav;
      }
    }
    return map;
  }, [analytics, seriesMap]);

  const selectedFund = useMemo(
    () =>
      selectedAssetId && analytics
        ? analytics.funds.find((f) => f.id === selectedAssetId) ?? null
        : null,
    [analytics, selectedAssetId],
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
      setSettingsInitialTab("positions");
      setSettingsOpen(true);
      return;
    }
    setDisplayMode((prev) => (prev === "percent" ? "eur" : "percent"));
  };

  const handleSelectFund = (id: string) => {
    setScrub(null);
    setSelectedAssetId((prev) => (prev === id ? null : id));
  };

  const handleSelectPortfolio = async (portfolioId: string) => {
    setScrub(null);
    setSelectedAssetId(null);
    const saved = await bridge.saveConfig({ ...config, activePortfolioId: portfolioId });
    setConfig(saved);
  };

  const handleSaveConfig = async (next: PortfolioConfigV2) => {
    const saved = await bridge.saveConfig(next);
    setConfig(saved);
    setSelectedAssetId(null);
    setRange(saved.display.defaultRange);
    const eff = resolveEffectivePortfolio(saved, undefined, seriesMap ?? undefined);
    const hasShares = eff.entry.funds.some((f) => f.shares > 0);
    setDisplayMode(saved.display.defaultMode === "eur" && hasShares ? "eur" : "percent");
    await bridge.setWindowMode(saved.display.windowMode);
    await bridge.setLockedPosition(saved.display.lockedPosition);

    const anyMissing = saved.portfolios.some((p) =>
      p.funds.some((f) => !seriesMap || (!seriesMap[f.id] && !seriesMap[f.symbol])),
    );
    if (anyMissing) {
      await loadMarketData(true, saved);
    }
  };

  const handleSaveCustomFactsheet = async (
    holdingId: string,
    override: CustomFactsheetOverride | null,
  ) => {
    const matchTarget = effectivePortfolio.entry.funds.find((h) => h.id === holdingId);
    const matchSym = matchTarget?.symbol.toUpperCase();
    const patched: PortfolioConfigV2 = {
      ...config,
      portfolios: config.portfolios.map((p) => ({
        ...p,
        funds: p.funds.map((f) => {
          if (f.id === holdingId || (matchSym && f.symbol.toUpperCase() === matchSym)) {
            return { ...f, customFactsheet: override };
          }
          return f;
        }),
      })),
    };
    const saved = await bridge.saveConfig(patched);
    setConfig(saved);
    showToast(override ? "Ficha manual guardada en la cartera" : "Restablecida ficha automática");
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

  const handleConnectDrive = async (clientId?: string, clientSecret?: string) => {
    const st = await bridge.connectDrive(clientId, clientSecret);
    setDriveStatus(st);
  };

  const handleSyncDrive = async (direction: "auto" | "upload" | "download") => {
    const res = await bridge.syncDriveNow(direction);
    setDriveStatus(res.status);
    setConfig(res.config);
    await loadMarketData(false, res.config);
  };

  const handleDisconnectDrive = async () => {
    const st = await bridge.disconnectDrive();
    setDriveStatus(st);
  };

  const handleToggleAutostart = async (enabled: boolean) => {
    await bridge.setAutostart(enabled);
    setAutostart(enabled);
  };

  const activeReturnPct = selectedFund
    ? selectedFund.periodReturnPct
    : (analytics?.periodReturnPct ?? 0);
  const activeDailyPct = selectedFund
    ? selectedFund.dailyReturnPct
    : (analytics?.dailyReturnPct ?? 0);
  const isPositiveChart = scrub
    ? scrub.kind === "range"
      ? scrub.isPositive
      : scrub.returnPct >= -0.0005
    : activeReturnPct >= -0.0005;
  const anyStale = Boolean(analytics?.funds.some((f) => f.isStale)) || dataOrigin === "cache";

  const widgetContent = (
    <WidgetShell
      title={selectedFund ? selectedFund.shortName : effectivePortfolio.name}
      subtitleTag={
        analytics && analytics.weightedOcf !== null
          ? `TER ${analytics.weightedOcfPartial ? "~" : ""}${formatWeightES(analytics.weightedOcf, 2)}`
          : undefined
      }
      showBack={Boolean(selectedFund)}
      onBack={() => {
        setScrub(null);
        setSelectedAssetId(null);
      }}
      portfolios={config.portfolios.map((p) => ({ id: p.id, name: p.name }))}
      activePortfolioId={effectivePortfolio.id}
      onSelectPortfolio={(pid) => void handleSelectPortfolio(pid)}
      displayMode={displayMode}
      onToggleMode={handleToggleMode}
      refreshing={refreshing}
      onRefresh={() => void loadMarketData(true, config)}
      onOpenSettings={() => {
        setSettingsInitialTab("positions");
        setSettingsOpen(true);
      }}
      onOpenPortfolioFactsheet={() => setFactsheetTarget({ kind: "portfolio" })}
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
          <button type="button" className="btn-secondary" onClick={() => void loadMarketData(true, config)}>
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

          {!selectedFund &&
            effectivePortfolio.isConsolidated &&
            analytics.portfolioBreakdown &&
            analytics.portfolioBreakdown.length > 1 && (
              <div className="breakdown-strip num">
                {analytics.portfolioBreakdown
                  .map((b) => `${b.name} ${formatWeightES(b.weightRatio, 1)}`)
                  .join(" · ")}
              </div>
            )}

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
              onOpenFactsheet={() =>
                setFactsheetTarget({ kind: "fund", holdingId: selectedFund.id })
              }
            />
          )}

          <FundList
            funds={analytics.funds}
            mode={displayMode}
            hasRealPositions={analytics.hasRealPositions}
            selectedId={selectedAssetId}
            onSelectFund={handleSelectFund}
          />

          <footer className="widget-footer num">
            <span className="footer-left">
              <span>Cierre oficial</span>
              <span>·</span>
              <span>{formatShortDateES(analytics.lastNavDate)}</span>
              {analytics.hiddenCount > 0 && (
                <>
                  <span>·</span>
                  <span>{analytics.hiddenCount} oculto(s)</span>
                </>
              )}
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

      {factsheetView && factsheetTarget && (
        <FactsheetDrawer
          view={factsheetView}
          lockedPosition={config.display.lockedPosition}
          loadingHoldings={holdingsLoading}
          initialCustom={factsheetHolding?.customFactsheet ?? null}
          onRefreshHoldings={
            factsheetHolding
              ? () => loadExternalHoldingsFor([factsheetHolding], true)
              : undefined
          }
          onSaveCustomFactsheet={
            factsheetHolding
              ? (override) => handleSaveCustomFactsheet(factsheetHolding.id, override)
              : undefined
          }
          onClose={() => setFactsheetTarget(null)}
        />
      )}

      {settingsOpen && (
        <SettingsSheet
          config={config}
          latestNavById={latestNavById}
          driveStatus={driveStatus}
          autostart={autostart}
          isTauri={bridge.isTauri}
          lockedPosition={config.display.lockedPosition}
          appVersion={appVersion}
          initialTab={settingsInitialTab}
          updateStatus={updateStatus}
          updateInfo={updateInfo}
          updateProgress={updateProgress}
          updateError={updateError}
          onSearchAssets={(q) => bridge.searchAssets(q)}
          onResolveAssetQuote={(sym) => bridge.resolveAssetQuote(sym)}
          onLookupAssetTer={(sym, name, isin, instType) =>
            bridge.lookupAssetTer(sym, name, isin, instType)
          }
          onExportJson={(draft) => bridge.exportConfigFile(draft)}
          onImportJson={(raw) => bridge.importConfigJson(raw)}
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
          Vista previa · Multi-cartera · Pincha y arrastra el gráfico · Ojo para €/%
        </span>
      </div>
    </main>
  );
}
