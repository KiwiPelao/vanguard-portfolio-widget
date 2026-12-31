const MONTHS_ES_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

export function formatPercentES(value: number, options?: { withSign?: boolean; decimals?: number }): string {
  const decimals = options?.decimals ?? 2;
  const withSign = options?.withSign ?? true;
  const normalized = Math.abs(value) < 0.0005 ? 0 : value;
  const sign = withSign ? (normalized > 0 ? "+" : normalized < 0 ? "−" : "") : normalized < 0 ? "−" : "";
  const formatted = Math.abs(normalized).toLocaleString("es-ES", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${formatted}%`;
}

export function formatEurES(value: number, options?: { decimals?: number; withSign?: boolean }): string {
  const decimals = options?.decimals ?? 2;
  const withSign = options?.withSign ?? false;
  const normalized = Math.abs(value) < 0.0005 ? 0 : value;
  const sign = withSign ? (normalized > 0 ? "+" : normalized < 0 ? "−" : "") : normalized < 0 ? "−" : "";
  const fixed = Math.abs(normalized).toFixed(decimals);
  const [intPart = "0", decPart] = fixed.split(".");
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const formatted = decimals > 0 && decPart !== undefined ? `${groupedInt},${decPart}` : groupedInt;
  return `${sign}${formatted}\u00a0€`;
}

export function formatShortDateES(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return `${d} ${MONTHS_ES_SHORT[m - 1] ?? ""}`;
}

export function formatFullDateES(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return `${d} ${MONTHS_ES_SHORT[m - 1] ?? ""} ${y}`;
}

export function formatWeightES(weightRatio: number, decimals = 1): string {
  const pct = weightRatio * 100;
  return `${pct.toLocaleString("es-ES", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}
