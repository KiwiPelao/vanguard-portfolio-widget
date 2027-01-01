import { useEffect, useState } from "react";
import {
  formatManualWeightsText,
  formatPercentES,
  formatWeightES,
  parseManualWeightsText,
  type CustomFactsheetOverride,
  type ResolvedFactsheetView,
} from "@portfolio/core";

interface FactsheetDrawerProps {
  view: ResolvedFactsheetView;
  lockedPosition?: boolean;
  loadingHoldings?: boolean;
  onRefreshHoldings?: () => Promise<void>;
  onSaveCustomFactsheet?: (override: CustomFactsheetOverride | null) => Promise<void>;
  initialCustom?: CustomFactsheetOverride | null;
  onClose: () => void;
}

function fmtSigned(val: number | null, suffix = "%", decimals = 1): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val > 0 ? "+" : ""}${val.toLocaleString("es-ES", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${suffix}`;
}

function fmtPlain(val: number | null, suffix = "", decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val.toLocaleString("es-ES", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${suffix}`;
}

export function FactsheetDrawer({
  view,
  lockedPosition = false,
  loadingHoldings = false,
  onRefreshHoldings,
  onSaveCustomFactsheet,
  initialCustom,
  onClose,
}: FactsheetDrawerProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [holdingsText, setHoldingsText] = useState("");
  const [sectorsText, setSectorsText] = useState("");
  const [marketsText, setMarketsText] = useState("");
  const [peInput, setPeInput] = useState("");
  const [divInput, setDivInput] = useState("");
  const [sriInput, setSriInput] = useState("");

  useEffect(() => {
    setHoldingsText(formatManualWeightsText(initialCustom?.topHoldings ?? view.topHoldings));
    setSectorsText(formatManualWeightsText(initialCustom?.sectors ?? view.sectors));
    setMarketsText(formatManualWeightsText(initialCustom?.markets ?? view.markets));
    setPeInput(initialCustom?.pe?.toString() ?? (view.pe !== null ? String(view.pe) : ""));
    setDivInput(
      initialCustom?.dividendYield?.toString() ??
        (view.dividendYield !== null ? String(view.dividendYield) : ""),
    );
    setSriInput(initialCustom?.sri?.toString() ?? (view.sri !== null ? String(view.sri) : ""));
  }, [initialCustom, view.title, view.topHoldings.length, view.sectors.length, view.markets.length]);

  const maxHolding = Math.max(...view.topHoldings.map((h) => h.weightPct), 1);
  const maxSector = Math.max(...view.sectors.map((s) => s.weightPct), 1);
  const maxMarket = Math.max(...view.markets.map((m) => m.weightPct), 1);
  const maxAbsAnnual = Math.max(...view.annualReturns.map((a) => Math.abs(a.returnPct)), 1);

  const handleSaveManual = async () => {
    if (!onSaveCustomFactsheet) return;
    setSaving(true);
    try {
      const topHoldings = parseManualWeightsText(holdingsText);
      const sectors = parseManualWeightsText(sectorsText);
      const markets = parseManualWeightsText(marketsText);
      const pe = Number.parseFloat(peInput.replace(",", "."));
      const div = Number.parseFloat(divInput.replace(",", "."));
      const sri = Number.parseInt(sriInput, 10);
      await onSaveCustomFactsheet({
        asOfDate: new Date().toISOString().slice(0, 10),
        top10TotalPct:
          topHoldings.length > 0
            ? Number(topHoldings.slice(0, 10).reduce((a, h) => a + h.weightPct, 0).toFixed(1))
            : null,
        topHoldings,
        sectors,
        markets,
        pe: Number.isFinite(pe) && pe > 0 ? pe : null,
        dividendYield: Number.isFinite(div) && div >= 0 ? div : null,
        sri: Number.isFinite(sri) && sri >= 1 && sri <= 7 ? sri : null,
        source: "manual",
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleResetAuto = async () => {
    if (!onSaveCustomFactsheet) return;
    setSaving(true);
    try {
      await onSaveCustomFactsheet(null);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="sheet-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Ficha de ${view.title}`}
    >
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
              {view.title} · Ficha
            </div>
            <div
              className="sheet-subtitle"
              data-tauri-drag-region={!lockedPosition ? "" : undefined}
            >
              {view.subtitle}
            </div>
          </div>
          <button
            type="button"
            className="sheet-close-btn"
            onClick={onClose}
            aria-label="Cerrar ficha"
          >
            ×
          </button>
        </div>

        <div className="sheet-body">
          <div className="info-box">
            <strong>{view.kind === "portfolio" ? "Resumen ponderado" : view.sourceLabel}</strong>
            {view.kind === "portfolio" && view.coveragePct < 100 && (
              <span className="coverage-badge num">Cobertura {view.coveragePct}%</span>
            )}
            <br />
            {view.metaLine}
          </div>

          <div className="fs-kpi-grid num">
            <div className="fs-kpi">
              <div className="fs-kpi-label">TER / OCF</div>
              <div className="fs-kpi-value">
                {view.ocf !== null
                  ? `${view.ocfPartial ? "~" : ""}${formatWeightES(view.ocf, 2)}`
                  : "—"}
              </div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">Riesgo SRI</div>
              <div className="fs-kpi-value">{view.sri !== null ? `${view.sri} / 7` : "—"}</div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">Acciones</div>
              <div className="fs-kpi-value">
                {view.holdingsCount !== null ? view.holdingsCount.toLocaleString("es-ES") : "—"}
              </div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">P/E</div>
              <div className="fs-kpi-value">
                {view.pe !== null ? `${view.pe.toLocaleString("es-ES", { minimumFractionDigits: 1 })}x` : "—"}
              </div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">ROE</div>
              <div className="fs-kpi-value">
                {view.roe !== null
                  ? formatPercentES(view.roe, { withSign: false, decimals: 1 })
                  : "—"}
              </div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">Dividendo</div>
              <div className="fs-kpi-value">
                {view.dividendYield !== null
                  ? formatPercentES(view.dividendYield, { withSign: false, decimals: 1 })
                  : "—"}
              </div>
            </div>
          </div>

          {/* Risk & Return Table (1A · 3A · 5A · 10A) */}
          <div>
            <div className="fs-section-title">Rentabilidad y riesgo (EUR)</div>
            <div className="risk-table num">
              <div className="risk-row risk-head">
                <span className="risk-label">Métrica</span>
                {view.horizons.map((h) => (
                  <span key={h.horizon} className="risk-cell">
                    {h.horizon}
                  </span>
                ))}
              </div>
              <div className="risk-row">
                <span className="risk-label">Rent. anual.</span>
                {view.horizons.map((h) => (
                  <span
                    key={h.horizon}
                    className={`risk-cell${
                      h.annualizedReturnPct === null
                        ? ""
                        : h.annualizedReturnPct >= 0
                          ? " pos"
                          : " neg"
                    }`}
                  >
                    {fmtSigned(h.annualizedReturnPct, "%", 1)}
                  </span>
                ))}
              </div>
              <div className="risk-row">
                <span className="risk-label">Volatilidad</span>
                {view.horizons.map((h) => (
                  <span key={h.horizon} className="risk-cell">
                    {fmtPlain(h.volatilityPct, "%", 1)}
                  </span>
                ))}
              </div>
              <div className="risk-row">
                <span className="risk-label">Sharpe</span>
                {view.horizons.map((h) => (
                  <span key={h.horizon} className="risk-cell">
                    {fmtPlain(h.sharpeRatio, "", 2)}
                  </span>
                ))}
              </div>
              <div className="risk-row">
                <span className="risk-label">Beta</span>
                {view.horizons.map((h) => (
                  <span key={h.horizon} className="risk-cell">
                    {fmtPlain(h.beta, "", 2)}
                  </span>
                ))}
              </div>
            </div>
            <div className="risk-caption">Rf 2,0% (€STR) · Beta vs MSCI World EUR (EUNL/IWDA)</div>
          </div>

          {/* Diverging Annual Returns Chart (positive green upward, negative red downward) */}
          {view.annualReturns.length > 0 && (
            <div>
              <div className="fs-section-title">Rentabilidad anual (últimos 10 años, EUR)</div>
              <div className="annual-div-chart">
                {view.annualReturns.map((item) => {
                  const pos = item.returnPct >= 0;
                  const barPct = Math.max(6, (Math.abs(item.returnPct) / maxAbsAnnual) * 78);
                  return (
                    <div
                      key={item.year}
                      className="annual-div-col"
                      title={`${item.year}: ${formatPercentES(item.returnPct)}`}
                    >
                      <div className="annual-div-half upper">
                        {pos && (
                          <>
                            <span className="annual-val num pos">{Math.round(item.returnPct)}</span>
                            <div
                              className="annual-div-bar up"
                              style={{ height: `${barPct}%` }}
                            />
                          </>
                        )}
                      </div>
                      <div className="annual-zero-line" />
                      <div className="annual-div-half lower">
                        {!pos && (
                          <>
                            <div
                              className="annual-div-bar down"
                              style={{ height: `${barPct}%` }}
                            />
                            <span className="annual-val num neg">{Math.round(item.returnPct)}</span>
                          </>
                        )}
                      </div>
                      <span className="annual-yr num">{String(item.year).slice(2)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {loadingHoldings && (
            <div className="info-box" style={{ textAlign: "center" }}>
              Cargando posiciones y sectores desde Financial Times…
            </div>
          )}

          {view.topHoldings.length > 0 && (
            <div>
              <div className="fs-section-title">
                Top 10 posiciones
                {view.top10TotalPct !== null
                  ? ` (${formatPercentES(view.top10TotalPct, { withSign: false, decimals: 1 })} del total)`
                  : ""}
              </div>
              {view.topHoldings.map((h) => (
                <div key={h.name} className="fs-bar-row num">
                  <span className="label">{h.name}</span>
                  <div className="fs-bar-track">
                    <div
                      className="fs-bar-fill"
                      style={{
                        width: `${(h.weightPct / maxHolding) * 100}%`,
                        background: "var(--apple-green)",
                      }}
                    />
                  </div>
                  <span className="pct">
                    {h.weightPct.toLocaleString("es-ES", { minimumFractionDigits: 1 })}%
                  </span>
                </div>
              ))}
            </div>
          )}

          {view.sectors.length > 0 && (
            <div>
              <div className="fs-section-title">Exposición sectorial (GICS)</div>
              {view.sectors.slice(0, 6).map((s) => (
                <div key={s.name} className="fs-bar-row num">
                  <span className="label">{s.name}</span>
                  <div className="fs-bar-track">
                    <div
                      className="fs-bar-fill"
                      style={{
                        width: `${(s.weightPct / maxSector) * 100}%`,
                        background: "rgba(255,255,255,0.68)",
                      }}
                    />
                  </div>
                  <span className="pct">
                    {s.weightPct.toLocaleString("es-ES", { minimumFractionDigits: 1 })}%
                  </span>
                </div>
              ))}
            </div>
          )}

          {view.markets.length > 0 && (
            <div>
              <div className="fs-section-title">Exposición geográfica</div>
              {view.markets.slice(0, 6).map((m) => (
                <div key={m.name} className="fs-bar-row num">
                  <span className="label">{m.name}</span>
                  <div className="fs-bar-track">
                    <div
                      className="fs-bar-fill"
                      style={{
                        width: `${(m.weightPct / maxMarket) * 100}%`,
                        background: "#64D2FF",
                      }}
                    />
                  </div>
                  <span className="pct">
                    {m.weightPct.toLocaleString("es-ES", { minimumFractionDigits: 1 })}%
                  </span>
                </div>
              ))}
            </div>
          )}

          {view.kind === "fund" && (onSaveCustomFactsheet || onRefreshHoldings) && (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {onSaveCustomFactsheet && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setEditing((prev) => !prev)}
                  >
                    {editing ? "Ocultar editor" : "Editar / Importar datos"}
                  </button>
                )}
                {onRefreshHoldings && (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={loadingHoldings}
                    onClick={() => void onRefreshHoldings()}
                  >
                    {loadingHoldings ? "Cargando…" : "Recargar FT"}
                  </button>
                )}
                {view.hasCustomOverride && onSaveCustomFactsheet && (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={saving}
                    onClick={() => void handleResetAuto()}
                  >
                    Restablecer auto
                  </button>
                )}
              </div>

              {editing && (
                <div className="fs-editor">
                  <div className="fs-editor-hint">
                    Pega una línea por entrada con formato <code>Nombre; 8,5%</code>
                  </div>
                  <label className="field-label" htmlFor="fs-top10">
                    Top 10 posiciones
                  </label>
                  <textarea
                    id="fs-top10"
                    className="field-textarea num"
                    rows={4}
                    value={holdingsText}
                    onChange={(e) => setHoldingsText(e.target.value)}
                    placeholder="Apple Inc.; 8,2%"
                  />
                  <label className="field-label" htmlFor="fs-sectors">
                    Sectores
                  </label>
                  <textarea
                    id="fs-sectors"
                    className="field-textarea num"
                    rows={4}
                    value={sectorsText}
                    onChange={(e) => setSectorsText(e.target.value)}
                    placeholder="Tecnología; 32,0%"
                  />
                  <label className="field-label" htmlFor="fs-markets">
                    Geografía
                  </label>
                  <textarea
                    id="fs-markets"
                    className="field-textarea num"
                    rows={3}
                    value={marketsText}
                    onChange={(e) => setMarketsText(e.target.value)}
                    placeholder="Estados Unidos; 75,0%"
                  />
                  <div className="holding-card-fields">
                    <div className="holding-field-box">
                      <label htmlFor="fs-pe">P/E</label>
                      <input
                        id="fs-pe"
                        type="number"
                        step="0.1"
                        className="field-input compact num"
                        value={peInput}
                        onChange={(e) => setPeInput(e.target.value)}
                      />
                    </div>
                    <div className="holding-field-box">
                      <label htmlFor="fs-div">Div. %</label>
                      <input
                        id="fs-div"
                        type="number"
                        step="0.1"
                        className="field-input compact num"
                        value={divInput}
                        onChange={(e) => setDivInput(e.target.value)}
                      />
                    </div>
                    <div className="holding-field-box">
                      <label htmlFor="fs-sri">SRI (1-7)</label>
                      <input
                        id="fs-sri"
                        type="number"
                        min="1"
                        max="7"
                        className="field-input compact num"
                        value={sriInput}
                        onChange={(e) => setSriInput(e.target.value)}
                      />
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "6px", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setEditing(false)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={saving}
                      onClick={() => void handleSaveManual()}
                    >
                      {saving ? "Guardando…" : "Guardar en cartera"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
