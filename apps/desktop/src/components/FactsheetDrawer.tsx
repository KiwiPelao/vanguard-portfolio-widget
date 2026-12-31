import { formatPercentES, formatWeightES, getFundByIsin } from "@portfolio/core";

interface FactsheetDrawerProps {
  isin: string;
  onClose: () => void;
}

export function FactsheetDrawer({ isin, onClose }: FactsheetDrawerProps) {
  const fund = getFundByIsin(isin);
  if (!fund) return null;

  const fs = fund.factsheet;
  const maxHolding = Math.max(...fs.topHoldings.map((h) => h.weightPct), 1);
  const maxSector = Math.max(...fs.sectors.map((s) => s.weightPct), 1);
  const maxMarket = Math.max(...fs.markets.map((m) => m.weightPct), 1);
  const maxAbsAnnual = Math.max(...fs.annualReturns.map((a) => Math.abs(a.fundPct)), 1);

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Ficha de ${fund.shortName}`}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="sheet-title-wrap">
            <div className="sheet-title">{fund.shortName} · Ficha</div>
            <div className="sheet-subtitle">{fs.benchmark} · {fund.isin}</div>
          </div>
          <button type="button" className="sheet-close-btn" onClick={onClose} aria-label="Cerrar ficha">
            ×
          </button>
        </div>

        <div className="sheet-body">
          <div className="info-box">
            <strong>{fund.fullName}</strong>
            <br />
            Datos oficiales Vanguard a {fs.asOfDate} · {fs.domicile} ({fs.structure}) · Corte: {fs.cutoff}
          </div>

          <div className="fs-kpi-grid num">
            <div className="fs-kpi">
              <div className="fs-kpi-label">OCF</div>
              <div className="fs-kpi-value">{formatWeightES(fs.ocf, 2)}</div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">Riesgo SRI</div>
              <div className="fs-kpi-value">{fs.sri} / 7</div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">Acciones</div>
              <div className="fs-kpi-value">{fs.holdingsCount.toLocaleString("es-ES")}</div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">P/E</div>
              <div className="fs-kpi-value">{fs.pe.toLocaleString("es-ES", { minimumFractionDigits: 1 })}x</div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">ROE</div>
              <div className="fs-kpi-value">{formatPercentES(fs.roe, { withSign: false, decimals: 1 })}</div>
            </div>
            <div className="fs-kpi">
              <div className="fs-kpi-label">Dividendo</div>
              <div className="fs-kpi-value">{formatPercentES(fs.dividendYield, { withSign: false, decimals: 1 })}</div>
            </div>
          </div>

          <div>
            <div className="fs-section-title">Rentabilidad anual (dic–nov, neta EUR)</div>
            <div className="annual-bars">
              {fs.annualReturns.map((item) => {
                const pos = item.fundPct >= 0;
                const heightPct = Math.max(6, (Math.abs(item.fundPct) / maxAbsAnnual) * 100);
                return (
                  <div key={item.year} className="annual-col" title={`${item.year}: ${formatPercentES(item.fundPct)}`}>
                    <span className="annual-val num">{Math.round(item.fundPct)}</span>
                    <div
                      className="annual-bar-fill"
                      style={{
                        height: `${heightPct * 0.56}%`,
                        background: pos ? "var(--apple-green)" : "var(--apple-red)",
                      }}
                    />
                    <span className="annual-yr num">{String(item.year).slice(2)}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="fs-section-title">
              Top 10 posiciones ({formatPercentES(fs.top10TotalPct, { withSign: false, decimals: 1 })} del total)
            </div>
            {fs.topHoldings.map((h) => (
              <div key={h.name} className="fs-bar-row num">
                <span className="label">{h.name}</span>
                <div className="fs-bar-track">
                  <div
                    className="fs-bar-fill"
                    style={{ width: `${(h.weightPct / maxHolding) * 100}%`, background: fund.accentColor }}
                  />
                </div>
                <span className="pct">{h.weightPct.toLocaleString("es-ES", { minimumFractionDigits: 1 })}%</span>
              </div>
            ))}
          </div>

          <div>
            <div className="fs-section-title">Exposición sectorial (GICS)</div>
            {fs.sectors.slice(0, 6).map((s) => (
              <div key={s.name} className="fs-bar-row num">
                <span className="label">{s.name}</span>
                <div className="fs-bar-track">
                  <div
                    className="fs-bar-fill"
                    style={{ width: `${(s.weightPct / maxSector) * 100}%`, background: "rgba(255,255,255,0.68)" }}
                  />
                </div>
                <span className="pct">{s.weightPct.toLocaleString("es-ES", { minimumFractionDigits: 1 })}%</span>
              </div>
            ))}
          </div>

          <div>
            <div className="fs-section-title">Exposición geográfica</div>
            {fs.markets.slice(0, 6).map((m) => (
              <div key={m.name} className="fs-bar-row num">
                <span className="label">{m.name}</span>
                <div className="fs-bar-track">
                  <div
                    className="fs-bar-fill"
                    style={{ width: `${(m.weightPct / maxMarket) * 100}%`, background: "#64D2FF" }}
                  />
                </div>
                <span className="pct">{m.weightPct.toLocaleString("es-ES", { minimumFractionDigits: 1 })}%</span>
              </div>
            ))}
          </div>

          <div className="info-box num" style={{ fontSize: "10px" }}>
            Patrimonio fondo: €{fs.aumEurM.toLocaleString("es-ES")} M · Clase: €{fs.classAumEurM.toLocaleString("es-ES")} M · Bloomberg: {fs.bloomberg} · SEDOL: {fs.sedol}
          </div>
        </div>
      </div>
    </div>
  );
}
