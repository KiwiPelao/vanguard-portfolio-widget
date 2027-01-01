import { useRef, useState } from "react";
import {
  ALL_PORTFOLIOS_ID,
  TIME_RANGES,
  createPortfolioEntry,
  distributeSharesByWeights,
  formatEurES,
  formatFullDateES,
  normalizeWeights,
  sortHoldingsByWeight,
  type AssetHoldingConfig,
  type DisplayMode,
  type PortfolioConfigV2,
  type PortfolioEntry,
  type TimeRange,
  type WindowMode,
} from "@portfolio/core";
import type {
  AssetQuoteMeta,
  AssetTerLookup,
  DriveSyncStatus,
  UpdateInfo,
  UpdateProgress,
  YahooSearchHit,
} from "../services/bridge.ts";

export type SettingsTabId = "positions" | "appearance" | "drive" | "updates";
export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "installing"
  | "error";

interface SettingsSheetProps {
  config: PortfolioConfigV2;
  latestNavById: Record<string, number>;
  driveStatus: DriveSyncStatus;
  autostart: boolean;
  isTauri: boolean;
  lockedPosition?: boolean;
  appVersion: string;
  initialTab?: SettingsTabId;
  updateStatus: UpdateStatus;
  updateInfo: UpdateInfo | null;
  updateProgress: UpdateProgress | null;
  updateError: string | null;
  onSearchAssets: (query: string) => Promise<YahooSearchHit[]>;
  onResolveAssetQuote: (symbol: string) => Promise<AssetQuoteMeta>;
  onLookupAssetTer: (
    symbol: string,
    name?: string,
    isin?: string | null,
    instrumentType?: string,
  ) => Promise<AssetTerLookup>;
  onExportJson: (draft: PortfolioConfigV2) => Promise<string>;
  onImportJson: (rawJson: string) => Promise<PortfolioConfigV2>;
  onCheckUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onSaveConfig: (next: PortfolioConfigV2) => Promise<void>;
  onConnectDrive: (clientId?: string, clientSecret?: string) => Promise<void>;
  onSyncDrive: (direction: "auto" | "upload" | "download") => Promise<void>;
  onDisconnectDrive: () => Promise<void>;
  onToggleAutostart: (enabled: boolean) => Promise<void>;
  onClose: () => void;
}

function cloneConfigV2(cfg: PortfolioConfigV2): PortfolioConfigV2 {
  return {
    ...cfg,
    display: { ...cfg.display },
    portfolios: cfg.portfolios.map((p) => ({
      ...p,
      contributions: { ...p.contributions },
      funds: sortHoldingsByWeight(p.funds.map((f) => ({ ...f }))),
    })),
  };
}

export function SettingsSheet({
  config,
  latestNavById,
  driveStatus,
  autostart,
  isTauri,
  lockedPosition = false,
  appVersion,
  initialTab = "positions",
  updateStatus,
  updateInfo,
  updateProgress,
  updateError,
  onSearchAssets,
  onResolveAssetQuote,
  onLookupAssetTer,
  onExportJson,
  onImportJson,
  onCheckUpdate,
  onInstallUpdate,
  onSaveConfig,
  onConnectDrive,
  onSyncDrive,
  onDisconnectDrive,
  onToggleAutostart,
  onClose,
}: SettingsSheetProps) {
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [draft, setDraft] = useState<PortfolioConfigV2>(() => cloneConfigV2(config));
  const [editingPortfolioId, setEditingPortfolioId] = useState<string>(() => {
    if (
      config.activePortfolioId !== ALL_PORTFOLIOS_ID &&
      config.portfolios.some((p) => p.id === config.activePortfolioId)
    ) {
      return config.activePortfolioId;
    }
    return config.portfolios[0]!.id;
  });
  const [autoDistribute, setAutoDistribute] = useState(true);
  const [localNavs, setLocalNavs] = useState<Record<string, number>>(latestNavById);

  // New portfolio inline form
  const [newPfOpen, setNewPfOpen] = useState(false);
  const [newPfName, setNewPfName] = useState("");
  const [newPfTemplate, setNewPfTemplate] = useState<"vanguard" | "empty">("vanguard");

  // Asset search & TER lookup state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<YahooSearchHit[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [addingSymbol, setAddingSymbol] = useState<string | null>(null);
  const [terBusy, setTerBusy] = useState(false);

  // Drive OAuth credentials state (collapsed when build has embedded OAuth)
  const [clientId, setClientId] = useState(driveStatus.clientId);
  const [clientSecret, setClientSecret] = useState("");
  const [oauthExpanded, setOauthExpanded] = useState(
    !driveStatus.hasEmbeddedOauth && !driveStatus.connected,
  );
  const [saving, setSaving] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activePf: PortfolioEntry =
    draft.portfolios.find((p) => p.id === editingPortfolioId) ?? draft.portfolios[0]!;

  const weightSumPct = activePf.funds.reduce((acc, f) => acc + f.targetWeight * 100, 0);
  const weightsValid = activePf.funds.length > 0 && Math.abs(weightSumPct - 100) <= 0.15;
  const allPortfoliosValid = draft.portfolios.every((p) => {
    if (p.funds.length === 0) return false;
    const sum = p.funds.reduce((acc, f) => acc + f.targetWeight * 100, 0);
    return Math.abs(sum - 100) <= 0.15;
  });

  const navForHolding = (h: AssetHoldingConfig) =>
    localNavs[h.id] ?? localNavs[h.symbol] ?? (h.isin ? localNavs[h.isin] : undefined) ?? 0;

  const updateActivePortfolio = (updater: (p: PortfolioEntry) => PortfolioEntry) => {
    setDraft((prev) => ({
      ...prev,
      portfolios: prev.portfolios.map((p) => (p.id === activePf.id ? updater(p) : p)),
    }));
  };

  const handleCapitalChange = (rawVal: string) => {
    const val = Number.parseFloat(rawVal.replace(",", "."));
    const total = Number.isFinite(val) && val >= 0 ? val : 0;
    const hadShares = activePf.funds.some((f) => f.shares > 0);
    setDraft((prev) => ({
      ...prev,
      display:
        !hadShares && total > 0 && autoDistribute
          ? { ...prev.display, defaultMode: "eur" }
          : prev.display,
      portfolios: prev.portfolios.map((p) => {
        if (p.id !== activePf.id) return p;
        const nextFunds = autoDistribute
          ? distributeSharesByWeights(total, p.funds, localNavs)
          : p.funds;
        return { ...p, contributions: { totalContributedEur: total }, funds: nextFunds };
      }),
    }));
  };

  const updateFundLabel = (idx: number, field: "shortName" | "category", rawVal: string) => {
    const safe = rawVal.slice(0, 48);
    updateActivePortfolio((p) => ({
      ...p,
      funds: p.funds.map((f, i) => (i === idx ? { ...f, [field]: safe } : f)),
    }));
  };

  const updateFundField = (idx: number, field: "targetWeight" | "shares" | "ocf", rawVal: string) => {
    const trimmed = rawVal.trim();
    if (field === "ocf") {
      if (trimmed === "") {
        updateActivePortfolio((p) => ({
          ...p,
          funds: p.funds.map((f, i) => (i === idx ? { ...f, ocf: null } : f)),
        }));
        return;
      }
      const num = Number.parseFloat(trimmed.replace(",", "."));
      const safePct = Number.isFinite(num) && num >= 0 && num <= 15 ? num : 0;
      updateActivePortfolio((p) => ({
        ...p,
        funds: p.funds.map((f, i) =>
          i === idx ? { ...f, ocf: Number((safePct / 100).toFixed(5)) } : f,
        ),
      }));
      return;
    }

    const num = Number.parseFloat(trimmed.replace(",", "."));
    const safe = Number.isFinite(num) && num >= 0 ? num : 0;

    if (field === "shares") {
      setAutoDistribute(false);
      updateActivePortfolio((p) => ({
        ...p,
        funds: p.funds.map((f, i) => (i === idx ? { ...f, shares: safe } : f)),
      }));
      return;
    }

    updateActivePortfolio((p) => {
      const updatedWeights = p.funds.map((f, i) =>
        i === idx ? { ...f, targetWeight: safe / 100 } : f,
      );
      const nextFunds =
        autoDistribute && p.contributions.totalContributedEur > 0
          ? distributeSharesByWeights(p.contributions.totalContributedEur, updatedWeights, localNavs)
          : updatedWeights;
      return { ...p, funds: nextFunds };
    });
  };

  const handleRemoveFund = (idx: number) => {
    if (activePf.funds.length <= 1) return;
    updateActivePortfolio((p) => {
      const remaining = p.funds.filter((_, i) => i !== idx);
      const normalized = sortHoldingsByWeight(normalizeWeights(remaining));
      const nextFunds =
        autoDistribute && p.contributions.totalContributedEur > 0
          ? distributeSharesByWeights(p.contributions.totalContributedEur, normalized, localNavs)
          : normalized;
      return { ...p, funds: nextFunds };
    });
  };

  const handleDistributeNow = () => {
    setAutoDistribute(true);
    setErrorMsg(null);
    updateActivePortfolio((p) => {
      const normalized = sortHoldingsByWeight(normalizeWeights(p.funds));
      return {
        ...p,
        funds: distributeSharesByWeights(p.contributions.totalContributedEur, normalized, localNavs),
      };
    });
    if (activePf.contributions.totalContributedEur > 0) {
      setDraft((prev) => ({ ...prev, display: { ...prev.display, defaultMode: "eur" } }));
    }
    setNotice("Participaciones distribuidas según los pesos objetivo.");
  };

  const handleNormalize = () => {
    updateActivePortfolio((p) => {
      const normalized = sortHoldingsByWeight(normalizeWeights(p.funds));
      return {
        ...p,
        funds:
          autoDistribute && p.contributions.totalContributedEur > 0
            ? distributeSharesByWeights(p.contributions.totalContributedEur, normalized, localNavs)
            : normalized,
      };
    });
  };

  const handleClearPositions = () => {
    setAutoDistribute(true);
    updateActivePortfolio((p) => ({
      ...p,
      contributions: { totalContributedEur: 0 },
      funds: p.funds.map((f) => ({ ...f, shares: 0 })),
    }));
    setNotice("Posiciones borradas en esta cartera.");
  };

  const handleDetectMissingTers = async () => {
    const missing = activePf.funds.filter((f) => f.ocf === null || f.ocf === undefined);
    if (missing.length === 0) return;
    setTerBusy(true);
    setErrorMsg(null);
    setNotice(null);
    let foundCount = 0;
    try {
      const patches = new Map<string, AssetTerLookup>();
      for (const f of missing) {
        const res = await onLookupAssetTer(
          f.symbol,
          f.name || f.shortName,
          f.isin ?? null,
          f.category.toUpperCase() === "EQUITY" ? "EQUITY" : undefined,
        );
        if (res.ocf !== null && Number.isFinite(res.ocf)) {
          patches.set(f.id, res);
          foundCount++;
        }
      }
      if (patches.size > 0) {
        updateActivePortfolio((p) => ({
          ...p,
          funds: p.funds.map((f) => {
            const hit = patches.get(f.id);
            if (!hit) return f;
            return {
              ...f,
              ocf: hit.ocf,
              isin: f.isin ?? hit.isin ?? null,
              ftSymbol: f.ftSymbol ?? hit.ftSymbol ?? null,
            };
          }),
        }));
      }
      setNotice(
        foundCount > 0
          ? `TER detectado en ${foundCount}/${missing.length} activo(s).`
          : "No se pudo autodetectar el TER. Puedes editarlo manualmente.",
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Error detectando TER.");
    } finally {
      setTerBusy(false);
    }
  };

  const handleCreatePortfolio = () => {
    const safeName = newPfName.trim() || `Cartera ${draft.portfolios.length + 1}`;
    const created = createPortfolioEntry(safeName, newPfTemplate === "vanguard");
    setDraft((prev) => ({
      ...prev,
      activePortfolioId: created.id,
      portfolios: [...prev.portfolios, created],
    }));
    setEditingPortfolioId(created.id);
    setNewPfName("");
    setNewPfOpen(false);
    setSearchOpen(newPfTemplate === "empty");
    setNotice(`Cartera «${safeName}» creada.`);
    setErrorMsg(null);
  };

  const handleDeletePortfolio = () => {
    if (draft.portfolios.length <= 1) return;
    const remaining = draft.portfolios.filter((p) => p.id !== activePf.id);
    const nextActive =
      draft.activePortfolioId === activePf.id ? remaining[0]!.id : draft.activePortfolioId;
    setDraft((prev) => ({
      ...prev,
      activePortfolioId: nextActive,
      portfolios: remaining,
    }));
    setEditingPortfolioId(remaining[0]!.id);
    setNotice(`Cartera «${activePf.name}» eliminada.`);
  };

  const handleRunSearch = async () => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    setSearchBusy(true);
    setErrorMsg(null);
    try {
      const hits = await onSearchAssets(q);
      setSearchResults(hits);
      if (hits.length === 0) {
        setNotice("Sin resultados en Yahoo Finance para esa búsqueda.");
      } else {
        setNotice(null);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Error buscando en Yahoo Finance.");
    } finally {
      setSearchBusy(false);
    }
  };

  const handleAddSearchHit = async (hit: YahooSearchHit) => {
    if (activePf.funds.some((f) => f.symbol.toUpperCase() === hit.symbol.toUpperCase())) {
      setNotice(`${hit.symbol} ya está en esta cartera.`);
      return;
    }
    setAddingSymbol(hit.symbol);
    setErrorMsg(null);
    try {
      const meta = await onResolveAssetQuote(hit.symbol);
      const isinMatch = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(searchQuery.trim().toUpperCase())
        ? searchQuery.trim().toUpperCase()
        : null;
      const resolvedIsin = isinMatch ?? meta.isin ?? null;
      const newHolding: AssetHoldingConfig = {
        id: resolvedIsin ?? meta.symbol,
        symbol: meta.symbol,
        isin: resolvedIsin,
        ftSymbol: meta.ftSymbol ?? (resolvedIsin ? `${resolvedIsin}:EUR` : null),
        name: meta.name,
        shortName:
          meta.shortName && meta.shortName.length <= 28
            ? meta.shortName
            : hit.shortName || meta.symbol,
        category: hit.quoteType === "MUTUALFUND" ? "Fondo" : hit.quoteType || "Activo",
        currency: meta.currency || "EUR",
        ocf: meta.ocf ?? null,
        targetWeight: activePf.funds.length === 0 ? 1 : 0,
        shares: 0,
      };
      if (meta.latestPriceEur > 0) {
        setLocalNavs((prev) => ({
          ...prev,
          [newHolding.id]: meta.latestPriceEur,
          [newHolding.symbol]: meta.latestPriceEur,
        }));
      }
      updateActivePortfolio((p) => ({
        ...p,
        funds: [...p.funds, newHolding],
      }));
      const terNote =
        typeof newHolding.ocf === "number"
          ? ` · TER ${(newHolding.ocf * 100).toFixed(2).replace(".", ",")}%`
          : "";
      setNotice(
        `Añadido ${newHolding.shortName} (${meta.currency}${
          meta.currency.toUpperCase() !== "EUR" ? " → EUR" : ""
        }${terNote}). Ajusta su peso % o pulsa «Normalizar».`,
      );
      setSearchResults([]);
      setSearchQuery("");
      setSearchOpen(false);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : `No se pudo añadir ${hit.symbol}.`);
    } finally {
      setAddingSymbol(null);
    }
  };

  const handleSave = async () => {
    if (!allPortfoliosValid) {
      setErrorMsg("Revisa que los pesos objetivo sumen 100% en cada cartera.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const normalizedPortfolios = draft.portfolios.map((p) => {
        const sanitized = p.funds.map((f) => ({
          ...f,
          shortName: f.shortName.trim() || f.symbol,
          category: f.category.trim() || "Activo",
        }));
        const normalized = sortHoldingsByWeight(normalizeWeights(sanitized));
        const funds =
          p.id === activePf.id && autoDistribute && p.contributions.totalContributedEur > 0
            ? distributeSharesByWeights(p.contributions.totalContributedEur, normalized, localNavs)
            : normalized;
        return { ...p, funds };
      });
      await onSaveConfig({
        ...draft,
        schemaVersion: 2,
        portfolios: normalizedPortfolios,
      });
      onClose();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "No se pudieron guardar los ajustes.");
    } finally {
      setSaving(false);
    }
  };

  const handleDriveConnect = async () => {
    setDriveBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onConnectDrive(clientId.trim() || undefined, clientSecret.trim() || undefined);
      setNotice("Conectado a tu Google Drive privado (appDataFolder).");
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "No se pudo conectar con Google Drive.");
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDriveSync = async (direction: "auto" | "upload" | "download") => {
    setDriveBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onSyncDrive(direction);
      setNotice("Sincronización completada.");
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Error al sincronizar con Google Drive.");
    } finally {
      setDriveBusy(false);
    }
  };

  const handleExport = async () => {
    setErrorMsg(null);
    try {
      const dest = await onExportJson(draft);
      setNotice(`Copia exportada: ${dest}`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Error exportando copia JSON.");
    }
  };

  const handleImportFileChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const imported = await onImportJson(text);
      setDraft(cloneConfigV2(imported));
      setEditingPortfolioId(imported.portfolios[0]!.id);
      setNotice(`Importadas ${imported.portfolios.length} cartera(s) desde ${file.name}.`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Archivo JSON no válido.");
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Ajustes">
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div
          className={`sheet-header${!lockedPosition ? " drag-region" : ""}`}
          data-tauri-drag-region={!lockedPosition ? "" : undefined}
        >
          <div
            className="sheet-title-wrap"
            data-tauri-drag-region={!lockedPosition ? "" : undefined}
          >
            <div className="sheet-title" data-tauri-drag-region={!lockedPosition ? "" : undefined}>
              Ajustes
            </div>
            <div
              className="sheet-subtitle"
              data-tauri-drag-region={!lockedPosition ? "" : undefined}
            >
              v{appVersion} · portfolio.json v2
            </div>
          </div>
          <button type="button" className="sheet-close-btn" onClick={onClose} aria-label="Cerrar ajustes">
            ×
          </button>
        </div>

        <div className="sheet-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "positions"}
            className={`sheet-tab${tab === "positions" ? " active" : ""}`}
            onClick={() => setTab("positions")}
          >
            Posiciones
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "appearance"}
            className={`sheet-tab${tab === "appearance" ? " active" : ""}`}
            onClick={() => setTab("appearance")}
          >
            Apariencia
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "drive"}
            className={`sheet-tab${tab === "drive" ? " active" : ""}`}
            onClick={() => setTab("drive")}
          >
            Drive
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "updates"}
            className={`sheet-tab${tab === "updates" ? " active" : ""}`}
            onClick={() => setTab("updates")}
          >
            <span>Versión</span>
            {updateStatus === "available" && <span className="tab-dot" aria-hidden="true" />}
          </button>
        </div>

        <div className="sheet-body">
          {tab === "positions" && (
            <>
              <div className="pf-selector-bar">
                <select
                  className="field-input"
                  aria-label="Seleccionar cartera a editar"
                  style={{ flex: 1, padding: "6px 8px" }}
                  value={activePf.id}
                  onChange={(e) => {
                    setEditingPortfolioId(e.target.value);
                    setNotice(null);
                  }}
                >
                  {draft.portfolios.map((p) => (
                    <option key={p.id} value={p.id} style={{ background: "#141416", color: "#fff" }}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setNewPfOpen((prev) => !prev)}
                >
                  + Nueva
                </button>
                {draft.portfolios.length > 1 && (
                  <button
                    type="button"
                    className="btn-secondary danger-ghost"
                    onClick={handleDeletePortfolio}
                    title="Eliminar esta cartera"
                    aria-label="Eliminar esta cartera"
                  >
                    ×
                  </button>
                )}
              </div>

              {newPfOpen && (
                <div className="info-box" style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="Nombre (ej. Renta Fija, Familia...)"
                    maxLength={40}
                    value={newPfName}
                    onChange={(e) => setNewPfName(e.target.value)}
                  />
                  <div className="segmented-mini" style={{ width: "fit-content" }}>
                    <button
                      type="button"
                      className={newPfTemplate === "vanguard" ? "active" : ""}
                      onClick={() => setNewPfTemplate("vanguard")}
                    >
                      Plantilla 5 Vanguard
                    </button>
                    <button
                      type="button"
                      className={newPfTemplate === "empty" ? "active" : ""}
                      onClick={() => setNewPfTemplate("empty")}
                    >
                      Vacía
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button type="button" className="btn-primary" onClick={handleCreatePortfolio}>
                      Crear cartera
                    </button>
                    <button type="button" className="btn-secondary" onClick={() => setNewPfOpen(false)}>
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              <div className="field-group">
                <label className="field-label" htmlFor="active-pf-name">
                  Nombre de la cartera
                </label>
                <input
                  id="active-pf-name"
                  type="text"
                  className="field-input"
                  maxLength={40}
                  value={activePf.name}
                  onChange={(e) =>
                    updateActivePortfolio((p) => ({ ...p, name: e.target.value }))
                  }
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="total-contributed">
                  <span>Capital total aportado (€)</span>
                  <span style={{ color: autoDistribute ? "var(--apple-green)" : "var(--text-tertiary)", fontSize: "10px" }}>
                    {autoDistribute ? "Reparto automático" : "Edición manual"}
                  </span>
                </label>
                <input
                  id="total-contributed"
                  type="number"
                  min="0"
                  step="any"
                  className="field-input num"
                  value={activePf.contributions.totalContributedEur || ""}
                  placeholder="Ej. 25000"
                  onChange={(e) => handleCapitalChange(e.target.value)}
                />
              </div>

              <div>
                <div className="field-label" style={{ marginBottom: "6px" }}>
                  <span>Activos ({activePf.funds.length})</span>
                  <span className={`validation-badge num ${weightsValid ? "ok" : "err"}`}>
                    {weightSumPct.toFixed(1).replace(".", ",")}%
                  </span>
                </div>

                {activePf.funds.map((f, idx) => {
                  const nav = navForHolding(f);
                  const positionEur = f.shares * nav;
                  const fxNote =
                    f.currency && f.currency.toUpperCase() !== "EUR" ? ` · ${f.currency}→€` : "";
                  const posNote = positionEur > 0 ? ` · ${formatEurES(positionEur, { decimals: 0 })}` : "";
                  const terPctValue =
                    f.ocf !== null && f.ocf !== undefined && Number.isFinite(f.ocf)
                      ? Number((f.ocf * 100).toFixed(3))
                      : "";
                  return (
                    <div key={f.id} className="holding-card-v2">
                      <div className="holding-card-top">
                        <div className="holding-label-inputs">
                          <input
                            type="text"
                            className="holding-inline-name"
                            maxLength={48}
                            value={f.shortName}
                            aria-label={`Nombre visible ${f.symbol}`}
                            placeholder="Nombre corto"
                            onChange={(e) => updateFundLabel(idx, "shortName", e.target.value)}
                          />
                          <div className="holding-inline-sub-row">
                            <input
                              type="text"
                              className="holding-inline-cat"
                              maxLength={48}
                              value={f.category}
                              aria-label={`Etiqueta ${f.symbol}`}
                              placeholder="Etiqueta / categoría"
                              onChange={(e) => updateFundLabel(idx, "category", e.target.value)}
                            />
                            {(fxNote || posNote) && (
                              <span className="mini-label num" style={{ whiteSpace: "nowrap" }}>
                                {fxNote}
                                {posNote}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="row-del-btn"
                          disabled={activePf.funds.length <= 1}
                          onClick={() => handleRemoveFund(idx)}
                          title={`Quitar ${f.shortName}`}
                          aria-label={`Quitar ${f.shortName}`}
                        >
                          ×
                        </button>
                      </div>
                      <div className="holding-card-fields">
                        <div className="holding-field-box">
                          <label htmlFor={`w-${f.id}`}>Peso %</label>
                          <input
                            id={`w-${f.id}`}
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            className="field-input compact num"
                            aria-label={`Peso objetivo ${f.shortName}`}
                            value={Number((f.targetWeight * 100).toFixed(2))}
                            onChange={(e) => updateFundField(idx, "targetWeight", e.target.value)}
                          />
                        </div>
                        <div className="holding-field-box">
                          <label htmlFor={`s-${f.id}`}>Particip.</label>
                          <input
                            id={`s-${f.id}`}
                            type="number"
                            min="0"
                            step="any"
                            className="field-input compact num"
                            aria-label={`Participaciones ${f.shortName}`}
                            value={f.shares === 0 ? "" : Number(f.shares.toFixed(4))}
                            placeholder="0"
                            onChange={(e) => updateFundField(idx, "shares", e.target.value)}
                          />
                        </div>
                        <div className="holding-field-box">
                          <label htmlFor={`ter-${f.id}`}>TER %</label>
                          <input
                            id={`ter-${f.id}`}
                            type="number"
                            min="0"
                            max="15"
                            step="0.01"
                            className="field-input compact num"
                            aria-label={`TER ${f.shortName}`}
                            value={terPctValue}
                            placeholder="auto"
                            onChange={(e) => updateFundField(idx, "ocf", e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setSearchOpen((prev) => !prev)}
                >
                  + Añadir fondo / ETF
                </button>
                {activePf.funds.some((f) => f.ocf === null || f.ocf === undefined) && (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={terBusy}
                    onClick={() => void handleDetectMissingTers()}
                  >
                    {terBusy ? "Detectando TER…" : "Detectar TER"}
                  </button>
                )}
                {!weightsValid && activePf.funds.length > 0 && (
                  <button type="button" className="btn-secondary" onClick={handleNormalize}>
                    Normalizar 100%
                  </button>
                )}
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={activePf.contributions.totalContributedEur <= 0 || activePf.funds.length === 0}
                  onClick={handleDistributeNow}
                >
                  Distribuir
                </button>
                <button type="button" className="btn-secondary" onClick={handleClearPositions}>
                  Limpiar €
                </button>
              </div>

              {searchOpen && (
                <div className="info-box" style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                  <div className="field-label">
                    <span>Buscar en Yahoo Finance (ISIN, nombre o ticker)</span>
                  </div>
                  <div style={{ display: "flex", gap: "5px" }}>
                    <input
                      type="text"
                      className="field-input"
                      placeholder="Ej. IE00B03HD191, VWCE, AAPL"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleRunSearch();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={searchBusy || searchQuery.trim().length < 2}
                      onClick={() => void handleRunSearch()}
                    >
                      {searchBusy ? "…" : "Buscar"}
                    </button>
                  </div>
                  {searchResults.length > 0 && (
                    <div className="search-results-list">
                      {searchResults.map((hit) => (
                        <button
                          key={hit.symbol}
                          type="button"
                          className="search-result-row"
                          disabled={addingSymbol !== null}
                          onClick={() => void handleAddSearchHit(hit)}
                        >
                          <div style={{ minWidth: 0, textAlign: "left" }}>
                            <div className="search-result-name">{hit.name}</div>
                            <div className="search-result-meta">
                              {hit.symbol} · {hit.quoteType} {hit.exchange ? `· ${hit.exchange}` : ""}
                            </div>
                          </div>
                          <span className="search-add-pill">
                            {addingSymbol === hit.symbol ? "…" : "Añadir"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === "appearance" && (
            <>
              <div className="control-row">
                <div>
                  <div className="control-row-label">Vista inicial</div>
                  <div className="control-row-hint">Alternable con el botón ojo</div>
                </div>
                <div className="segmented-mini">
                  {(["percent", "eur"] as DisplayMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={draft.display.defaultMode === m ? "active" : ""}
                      onClick={() => setDraft((prev) => ({ ...prev, display: { ...prev.display, defaultMode: m } }))}
                    >
                      {m === "percent" ? "%" : "€"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="control-row">
                <div className="control-row-label">Periodo inicial</div>
                <select
                  className="field-input"
                  style={{ width: "86px", padding: "5px 7px" }}
                  value={draft.display.defaultRange}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      display: { ...prev.display, defaultRange: e.target.value as TimeRange },
                    }))
                  }
                >
                  {TIME_RANGES.map((r) => (
                    <option key={r} value={r} style={{ background: "#141416", color: "#fff" }}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group" style={{ paddingTop: "4px" }}>
                <label className="field-label" htmlFor="opacity-slider">
                  <span>Opacidad fondo OLED</span>
                  <span className="num">{Math.round(draft.display.backgroundOpacity * 100)}%</span>
                </label>
                <input
                  id="opacity-slider"
                  type="range"
                  min="0.65"
                  max="1"
                  step="0.01"
                  className="slider-input"
                  value={draft.display.backgroundOpacity}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      display: { ...prev.display, backgroundOpacity: Number.parseFloat(e.target.value) },
                    }))
                  }
                />
                <div className="control-row-hint">
                  100% = Negro puro OLED · &lt;100% = Cristal translúcido estilo macOS
                </div>
              </div>

              <div className="control-row">
                <div>
                  <div className="control-row-label">Modo de ventana</div>
                  <div className="control-row-hint">Normal permite Alt+Tab y barra de tareas</div>
                </div>
                <div className="segmented-mini">
                  {(
                    [
                      { id: "normal", label: "Normal" },
                      { id: "always_on_top", label: "Encima" },
                      { id: "desktop_pinned", label: "Fondo" },
                    ] as Array<{ id: WindowMode; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={draft.display.windowMode === opt.id ? "active" : ""}
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, display: { ...prev.display, windowMode: opt.id } }))
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="control-row">
                <div>
                  <div className="control-row-label">Bloquear posición</div>
                  <div className="control-row-hint">Impide arrastrar el widget</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.display.lockedPosition}
                  className={`toggle-btn${draft.display.lockedPosition ? " on" : ""}`}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      display: { ...prev.display, lockedPosition: !prev.display.lockedPosition },
                    }))
                  }
                />
              </div>

              <div className="control-row" style={{ borderBottom: "none" }}>
                <div>
                  <div className="control-row-label">Iniciar con Windows</div>
                  <div className="control-row-hint">{isTauri ? "Autostart nativo" : "Activo en la app nativa"}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autostart}
                  className={`toggle-btn${autostart ? " on" : ""}`}
                  onClick={() => void onToggleAutostart(!autostart)}
                />
              </div>
            </>
          )}

          {tab === "drive" && (
            <>
              <div className="info-box">
                <strong>Google Drive privado (appDataFolder)</strong>
                <br />
                Cada familiar inicia sesión con <strong>su propia cuenta de Google</strong>. Los datos se guardan en un espacio oculto y aislado: nadie ve las carteras de los demás.
                <br />
                Estado: {driveStatus.connected ? "Conectado" : "Solo local (offline-first)"}
                {driveStatus.email ? ` · ${driveStatus.email}` : ""}
                {driveStatus.lastSyncedAt ? (
                  <>
                    <br />
                    Última sync: {formatFullDateES(driveStatus.lastSyncedAt)}
                  </>
                ) : null}
                {driveStatus.message ? (
                  <>
                    <br />
                    <span style={{ color: "var(--text-tertiary)" }}>{driveStatus.message}</span>
                  </>
                ) : null}
              </div>

              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {!driveStatus.connected ? (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={driveBusy || (!driveStatus.hasEmbeddedOauth && clientId.trim().length < 8)}
                    onClick={() => void handleDriveConnect()}
                  >
                    {driveBusy ? "Conectando..." : "Conectar con Google"}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={driveBusy}
                      onClick={() => void handleDriveSync("auto")}
                    >
                      Sincronizar ahora
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={driveBusy}
                      onClick={() => void handleDriveSync("upload")}
                    >
                      Subir
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={driveBusy}
                      onClick={() => void handleDriveSync("download")}
                    >
                      Descargar
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={driveBusy}
                      onClick={() => void onDisconnectDrive()}
                    >
                      Desconectar
                    </button>
                  </>
                )}
              </div>

              {!driveStatus.connected && (
                <div>
                  <button
                    type="button"
                    className="oauth-collapse-toggle"
                    onClick={() => setOauthExpanded((prev) => !prev)}
                  >
                    {oauthExpanded ? "▾" : "▸"} Credenciales OAuth de escritorio{" "}
                    {driveStatus.hasEmbeddedOauth ? "(preconfiguradas)" : "(opcional / manual)"}
                  </button>
                  {oauthExpanded && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "6px" }}>
                      <div className="field-group">
                        <label className="field-label" htmlFor="gdrive-client-id">
                          OAuth Client ID (Desktop app)
                        </label>
                        <input
                          id="gdrive-client-id"
                          type="text"
                          className="field-input"
                          placeholder="xxxxxx.apps.googleusercontent.com"
                          value={clientId}
                          onChange={(e) => setClientId(e.target.value)}
                        />
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="gdrive-client-secret">
                          OAuth Client Secret (si Google lo exige)
                        </label>
                        <input
                          id="gdrive-client-secret"
                          type="password"
                          className="field-input"
                          placeholder="Guardado solo en local (%APPDATA%)"
                          value={clientSecret}
                          onChange={(e) => setClientSecret(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="info-box" style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                <strong>Copia local (sin nube)</strong>
                <span style={{ fontSize: "10.5px" }}>
                  Exporta o importa tus carteras como <code>portfolio.json</code> para pasarlas al móvil Android o hacer respaldo.
                </span>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <button type="button" className="btn-secondary" onClick={() => void handleExport()}>
                    Exportar JSON
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Importar JSON
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    style={{ display: "none" }}
                    onChange={(e) => void handleImportFileChange(e)}
                  />
                </div>
              </div>

              <div className="info-box" style={{ fontSize: "10px" }}>
                Guía gratuita (3 min) para activar <code>drive.appdata</code> en tu Google Cloud Console: <strong>docs/google-drive-setup.md</strong>.
              </div>
            </>
          )}

          {tab === "updates" && (
            <>
              <div className="info-box">
                <div className="update-card-header">
                  <strong>Vanguard Portfolio Widget</strong>
                  <span className={`update-version-pill num${updateStatus === "available" ? " new" : ""}`}>
                    v{appVersion}
                  </span>
                </div>

                {updateStatus === "idle" && (
                  <span>Comprueba si hay una versión más reciente publicada en GitHub Releases.</span>
                )}
                {updateStatus === "checking" && (
                  <span>Comprobando última versión en GitHub Releases…</span>
                )}
                {updateStatus === "up-to-date" && (
                  <>
                    <span style={{ color: "var(--apple-green)" }}>
                      Tienes instalada la última versión (v{appVersion}).
                    </span>
                    {updateInfo?.notes && <div className="update-notes">{updateInfo.notes}</div>}
                  </>
                )}
                {updateStatus === "available" && updateInfo?.latestVersion && (
                  <>
                    <div>
                      Nueva versión disponible:{" "}
                      <strong style={{ color: "var(--apple-green)" }}>v{updateInfo.latestVersion}</strong>
                      {updateInfo.date ? ` · ${formatFullDateES(updateInfo.date)}` : ""}
                    </div>
                    {updateInfo.notes && <div className="update-notes">{updateInfo.notes}</div>}
                  </>
                )}
                {updateStatus === "downloading" && (
                  <div className="update-progress-wrap">
                    <div style={{ color: "var(--text-primary)" }}>
                      Descargando v{updateInfo?.latestVersion ?? "nueva"}…
                    </div>
                    <div className="update-progress-track">
                      <div
                        className={`update-progress-fill${updateProgress?.percent === null ? " indeterminate" : ""}`}
                        style={
                          updateProgress?.percent !== null && updateProgress?.percent !== undefined
                            ? { width: `${updateProgress.percent}%` }
                            : undefined
                        }
                      />
                    </div>
                    <div className="update-progress-meta num">
                      <span>
                        {updateProgress
                          ? `${(updateProgress.downloadedBytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB${
                              updateProgress.totalBytes
                                ? ` / ${(updateProgress.totalBytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`
                                : ""
                            }`
                          : "Preparando…"}
                      </span>
                      <span>
                        {updateProgress?.percent !== null && updateProgress?.percent !== undefined
                          ? `${updateProgress.percent}%`
                          : ""}
                      </span>
                    </div>
                  </div>
                )}
                {updateStatus === "installing" && (
                  <div className="update-progress-wrap">
                    <div style={{ color: "var(--apple-green)" }}>
                      {updateProgress?.phase === "relaunching"
                        ? "Reiniciando widget…"
                        : "Instalando actualización de forma segura…"}
                    </div>
                    <div className="update-progress-track">
                      <div className="update-progress-fill indeterminate" />
                    </div>
                  </div>
                )}
                {updateStatus === "error" && (
                  <span style={{ color: "var(--apple-red)" }}>
                    {updateError ?? "No se pudo completar la comprobación."}
                  </span>
                )}
              </div>

              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {updateStatus === "available" && updateInfo?.latestVersion ? (
                  <>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => void onInstallUpdate()}
                    >
                      Actualizar a v{updateInfo.latestVersion} y reiniciar
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void onCheckUpdate()}
                    >
                      Comprobar de nuevo
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={
                      updateStatus === "checking" ||
                      updateStatus === "downloading" ||
                      updateStatus === "installing"
                    }
                    onClick={() => void onCheckUpdate()}
                  >
                    {updateStatus === "checking"
                      ? "Buscando…"
                      : updateStatus === "downloading"
                        ? "Descargando…"
                        : updateStatus === "installing"
                          ? "Instalando…"
                          : "Buscar actualizaciones"}
                  </button>
                )}
              </div>

              <div className="info-box" style={{ fontSize: "10px" }}>
                Las actualizaciones se descargan desde <strong>GitHub Releases</strong> (<code>KiwiPelao/vanguard-portfolio-widget</code>) con verificación de firma criptográfica <strong>Ed25519</strong>. Tus posiciones locales (<code>%APPDATA%</code>) y tu conexión con Google Drive se mantienen intactas.
              </div>
            </>
          )}

          {errorMsg && (
            <div className="info-box" style={{ borderColor: "rgba(255, 69, 58, 0.35)", color: "var(--apple-red)" }}>
              {errorMsg}
            </div>
          )}
          {notice && (
            <div className="info-box" style={{ borderColor: "rgba(48, 209, 88, 0.3)", color: "var(--apple-green)" }}>
              {notice}
            </div>
          )}
        </div>

        <div className="sheet-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!allPortfoliosValid || saving}
            onClick={() => void handleSave()}
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
