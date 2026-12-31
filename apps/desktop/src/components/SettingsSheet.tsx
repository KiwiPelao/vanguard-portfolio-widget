import { useState } from "react";
import {
  DEFAULT_DRIVE_FOLDER_ID,
  TIME_RANGES,
  formatFullDateES,
  getFundByIsin,
  normalizeWeights,
  type DisplayMode,
  type PortfolioConfigV1,
  type TimeRange,
  type WindowMode,
} from "@portfolio/core";
import type { DriveSyncStatus } from "../services/bridge.ts";

type TabId = "positions" | "appearance" | "drive";

interface SettingsSheetProps {
  config: PortfolioConfigV1;
  driveStatus: DriveSyncStatus;
  autostart: boolean;
  isTauri: boolean;
  onSaveConfig: (next: PortfolioConfigV1) => Promise<void>;
  onConnectDrive: (clientId: string, folderId: string) => Promise<void>;
  onSyncDrive: (direction: "auto" | "upload" | "download") => Promise<void>;
  onDisconnectDrive: () => Promise<void>;
  onToggleAutostart: (enabled: boolean) => Promise<void>;
  onClose: () => void;
}

export function SettingsSheet({
  config,
  driveStatus,
  autostart,
  isTauri,
  onSaveConfig,
  onConnectDrive,
  onSyncDrive,
  onDisconnectDrive,
  onToggleAutostart,
  onClose,
}: SettingsSheetProps) {
  const [tab, setTab] = useState<TabId>("positions");
  const [draft, setDraft] = useState<PortfolioConfigV1>(() => ({
    ...config,
    display: { ...config.display },
    contributions: { ...config.contributions },
    funds: config.funds.map((f) => ({ ...f })),
  }));
  const [clientId, setClientId] = useState(driveStatus.clientId);
  const [folderId, setFolderId] = useState(driveStatus.folderId || DEFAULT_DRIVE_FOLDER_ID);
  const [saving, setSaving] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const weightSumPct = draft.funds.reduce((acc, f) => acc + f.targetWeight * 100, 0);
  const weightsValid = Math.abs(weightSumPct - 100) <= 0.1;

  const updateFundField = (idx: number, field: "targetWeight" | "shares", rawVal: string) => {
    const num = Number.parseFloat(rawVal.replace(",", "."));
    const safe = Number.isFinite(num) && num >= 0 ? num : 0;
    setDraft((prev) => ({
      ...prev,
      funds: prev.funds.map((f, i) =>
        i === idx
          ? {
              ...f,
              [field]: field === "targetWeight" ? safe / 100 : safe,
            }
          : f,
      ),
    }));
  };

  const handleNormalize = () => {
    setDraft((prev) => ({
      ...prev,
      funds: normalizeWeights(prev.funds),
    }));
  };

  const handleLoadDemo = () => {
    // Realistic sample holdings (~25.000 € invested, split near 44/27/11/10/8)
    const demoShares: Record<string, number> = {
      IE00BFPM9V94: 18.0,
      IE00BFPM9L96: 22.8,
      IE00BFPM9J74: 11.0,
      IE00BFRTDD83: 7.0,
      IE00BFPM9P35: 6.2,
    };
    setDraft((prev) => ({
      ...prev,
      contributions: { totalContributedEur: 22500 },
      display: { ...prev.display, defaultMode: "eur" },
      funds: prev.funds.map((f) => ({
        ...f,
        shares: demoShares[f.isin] ?? 0,
      })),
    }));
    setNotice("Ejemplo cargado (~25.000 €). Pulsa Guardar para verlo en el widget.");
  };

  const handleClearPositions = () => {
    setDraft((prev) => ({
      ...prev,
      contributions: { totalContributedEur: 0 },
      display: { ...prev.display, defaultMode: "percent" },
      funds: prev.funds.map((f) => ({ ...f, shares: 0 })),
    }));
    setNotice("Posiciones borradas (modo modelo % por defecto).");
  };

  const handleSave = async () => {
    if (!weightsValid) return;
    setSaving(true);
    try {
      await onSaveConfig({
        ...draft,
        funds: normalizeWeights(draft.funds),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDriveConnect = async () => {
    setDriveBusy(true);
    setNotice(null);
    try {
      await onConnectDrive(clientId.trim(), folderId.trim() || DEFAULT_DRIVE_FOLDER_ID);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "No se pudo conectar con Google Drive.");
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDriveSync = async (direction: "auto" | "upload" | "download") => {
    setDriveBusy(true);
    setNotice(null);
    try {
      await onSyncDrive(direction);
      setNotice("Sincronización completada.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Error al sincronizar con Google Drive.");
    } finally {
      setDriveBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Ajustes">
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="sheet-title-wrap">
            <div className="sheet-title">Ajustes</div>
            <div className="sheet-subtitle">Esquema compartido portfolio.json (v1)</div>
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
        </div>

        <div className="sheet-body">
          {tab === "positions" && (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="total-contributed">
                  <span>Capital total aportado (€)</span>
                  <span style={{ color: "var(--text-tertiary)" }}>Opcional</span>
                </label>
                <input
                  id="total-contributed"
                  type="number"
                  min="0"
                  step="any"
                  className="field-input num"
                  value={draft.contributions.totalContributedEur || ""}
                  placeholder="0"
                  onChange={(e) => {
                    const val = Number.parseFloat(e.target.value);
                    setDraft((prev) => ({
                      ...prev,
                      contributions: {
                        totalContributedEur: Number.isFinite(val) && val >= 0 ? val : 0,
                      },
                    }));
                  }}
                />
              </div>

              <div>
                <div className="field-label" style={{ marginBottom: "6px" }}>
                  <span>Participaciones y peso objetivo</span>
                  <span className={`validation-badge num ${weightsValid ? "ok" : "err"}`}>
                    {weightSumPct.toFixed(1).replace(".", ",")}%
                  </span>
                </div>

                <div className="holding-cols-head">
                  <span>Fondo</span>
                  <span>Peso %</span>
                  <span>Particip.</span>
                </div>

                {draft.funds.map((f, idx) => {
                  const def = getFundByIsin(f.isin);
                  return (
                    <div key={f.isin} className="holding-edit-row">
                      <div style={{ minWidth: 0 }}>
                        <div className="name">{def?.shortName ?? f.isin}</div>
                        <div className="mini-label">{f.isin}</div>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        className="field-input compact num"
                        aria-label={`Peso objetivo ${def?.shortName ?? f.isin}`}
                        value={Number((f.targetWeight * 100).toFixed(2))}
                        onChange={(e) => updateFundField(idx, "targetWeight", e.target.value)}
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="field-input compact num"
                        aria-label={`Participaciones ${def?.shortName ?? f.isin}`}
                        value={f.shares === 0 ? "" : f.shares}
                        placeholder="0"
                        onChange={(e) => updateFundField(idx, "shares", e.target.value)}
                      />
                    </div>
                  );
                })}
              </div>

              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {!weightsValid && (
                  <button type="button" className="btn-secondary" onClick={handleNormalize}>
                    Normalizar a 100%
                  </button>
                )}
                <button type="button" className="btn-secondary" onClick={handleLoadDemo}>
                  Probar demo €
                </button>
                <button type="button" className="btn-secondary" onClick={handleClearPositions}>
                  Limpiar €
                </button>
              </div>
            </>
          )}

          {tab === "appearance" && (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="portfolio-name">Nombre del widget</label>
                <input
                  id="portfolio-name"
                  type="text"
                  className="field-input"
                  maxLength={40}
                  value={draft.portfolioName}
                  onChange={(e) => setDraft((prev) => ({ ...prev, portfolioName: e.target.value }))}
                />
              </div>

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
                  <div className="control-row-hint">Solo aplica en Windows 11</div>
                </div>
                <div className="segmented-mini">
                  {(
                    [
                      { id: "desktop_pinned", label: "Escritorio" },
                      { id: "always_on_top", label: "Encima" },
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
                <strong>Fondos/portfolio.json</strong>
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
                <label className="field-label" htmlFor="gdrive-folder-id">
                  ID de carpeta Fondos/
                </label>
                <input
                  id="gdrive-folder-id"
                  type="text"
                  className="field-input"
                  value={folderId}
                  onChange={(e) => setFolderId(e.target.value)}
                />
              </div>

              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {!driveStatus.connected ? (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={driveBusy || clientId.trim().length < 8}
                    onClick={() => void handleDriveConnect()}
                  >
                    {driveBusy ? "Conectando..." : "Conectar Google Drive"}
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

              <div className="info-box" style={{ fontSize: "10px" }}>
                Guía gratuita paso a paso (3 min) disponible en <strong>docs/google-drive-setup.md</strong>. Scope mínimo: <code>drive.file</code>.
              </div>
            </>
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
          <button type="button" className="btn-primary" disabled={!weightsValid || saving} onClick={() => void handleSave()}>
            {saving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
