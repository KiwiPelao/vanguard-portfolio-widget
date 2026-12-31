export interface NameWeight {
  name: string;
  weightPct: number;
}

export interface AnnualReturnPoint {
  period: string;
  year: number;
  fundPct: number;
  benchmarkPct: number;
}

export interface FundFactsheetData {
  asOfDate: string;
  launchDate: string;
  aumEurM: number;
  classAumEurM: number;
  sedol: string;
  bloomberg: string;
  domicile: string;
  structure: string;
  settlement: string;
  cutoff: string;
  benchmark: string;
  benchmarkSymbol: string;
  sri: number;
  ocf: number;
  holdingsCount: number;
  medianMarketCapEurB: number;
  pe: number;
  pb: number;
  roe: number;
  earningsGrowth: number;
  dividendYield: number;
  top10TotalPct: number;
  topHoldings: NameWeight[];
  sectors: NameWeight[];
  markets: NameWeight[];
  annualReturns: AnnualReturnPoint[];
}

export interface FundDefinition {
  isin: string;
  shortName: string;
  fullName: string;
  category: string;
  assetClass: string;
  yahooSymbol: string;
  ftSymbol: string;
  morningstarId: string;
  defaultWeight: number;
  accentColor: string;
  factsheet: FundFactsheetData;
}

const ANNUAL_LABELS = [
  { period: "2017", year: 2017 },
  { period: "2018", year: 2018 },
  { period: "2019", year: 2019 },
  { period: "2020", year: 2020 },
  { period: "2021", year: 2021 },
  { period: "2022", year: 2022 },
  { period: "2023", year: 2023 },
  { period: "2024", year: 2024 },
  { period: "2025", year: 2025 },
  { period: "2026", year: 2026 },
];

function buildAnnualReturns(fund: number[], bench: number[]): AnnualReturnPoint[] {
  return ANNUAL_LABELS.map((item, idx) => ({
    period: item.period,
    year: item.year,
    fundPct: fund[idx] ?? 0,
    benchmarkPct: bench[idx] ?? 0,
  }));
}

export const FUND_CATALOG: readonly FundDefinition[] = [
  {
    isin: "IE00BFPM9V94",
    shortName: "US 500",
    fullName: "Vanguard U.S. 500 Stock Index Fund Institutional Plus EUR Acc",
    category: "S&P 500",
    assetClass: "Acciones Estados Unidos",
    yahooSymbol: "0P00011HBK.F",
    ftSymbol: "IE00BFPM9V94:EUR",
    morningstarId: "0P00011HBK",
    defaultWeight: 0.44,
    accentColor: "#30D158",
    factsheet: {
      asOfDate: "2026-11-30",
      launchDate: "2013-12-06",
      aumEurM: 18654,
      classAumEurM: 3818,
      sedol: "BFPM9V9",
      bloomberg: "VANUIEP",
      domicile: "Irlanda",
      structure: "UCITS",
      settlement: "T+2",
      cutoff: "Diaria (14:00 Irlanda)",
      benchmark: "Standard & Poor's 500 Index",
      benchmarkSymbol: "SPTRNE",
      sri: 4,
      ocf: 0.0006,
      holdingsCount: 505,
      medianMarketCapEurB: 379.4,
      pe: 22.5,
      pb: 4.9,
      roe: 29.0,
      earningsGrowth: 21.5,
      dividendYield: 1.1,
      top10TotalPct: 38.6,
      topHoldings: [
        { name: "Apple Inc.", weightPct: 8.2 },
        { name: "NVIDIA Corp.", weightPct: 5.8 },
        { name: "Microsoft Corp.", weightPct: 5.7 },
        { name: "Alphabet Inc.", weightPct: 4.9 },
        { name: "Amazon.com Inc.", weightPct: 4.0 },
        { name: "Broadcom Inc.", weightPct: 2.4 },
        { name: "Meta Platforms Inc.", weightPct: 2.2 },
        { name: "Tesla Inc.", weightPct: 1.8 },
        { name: "Eli Lilly & Co.", weightPct: 1.8 },
        { name: "Berkshire Hathaway Inc.", weightPct: 1.7 },
      ],
      sectors: [
        { name: "Tecnologías de la información", weightPct: 35.0 },
        { name: "Finanzas", weightPct: 12.6 },
        { name: "Sanidad", weightPct: 10.5 },
        { name: "Consumo discrecional", weightPct: 9.8 },
        { name: "Communication Services", weightPct: 9.2 },
        { name: "Industriales", weightPct: 8.4 },
        { name: "Bienes de consumo básicos", weightPct: 5.2 },
        { name: "Energía", weightPct: 3.6 },
        { name: "Servicios públicos", weightPct: 2.2 },
        { name: "Inmobiliario", weightPct: 1.9 },
        { name: "Materiales", weightPct: 1.8 },
      ],
      markets: [{ name: "Estados Unidos", weightPct: 100.0 }],
      annualReturns: buildAnnualReturns(
        [8.60, 11.17, 18.49, 7.62, 35.33, -1.25, 6.85, 37.67, 4.21, 15.27],
        [8.66, 11.27, 18.52, 7.67, 35.36, -1.23, 6.89, 37.75, 4.26, 15.33],
      ),
    },
  },
  {
    isin: "IE00BFPM9L96",
    shortName: "Europa",
    fullName: "Vanguard European Stock Index Fund Institutional Plus EUR Acc",
    category: "MSCI Europe",
    assetClass: "Acciones Europa",
    yahooSymbol: "0P00011HBL.F",
    ftSymbol: "IE00BFPM9L96:EUR",
    morningstarId: "0P00011HBL",
    defaultWeight: 0.27,
    accentColor: "#64D2FF",
    factsheet: {
      asOfDate: "2026-11-30",
      launchDate: "2013-12-06",
      aumEurM: 7713,
      classAumEurM: 3855,
      sedol: "BFPM9L9",
      bloomberg: "VANEIEP",
      domicile: "Irlanda",
      structure: "UCITS",
      settlement: "T+2",
      cutoff: "Diaria (11:00 Irlanda)",
      benchmark: "MSCI Europe Index",
      benchmarkSymbol: "MSDEE15N",
      sri: 4,
      ocf: 0.0008,
      holdingsCount: 387,
      medianMarketCapEurB: 93.5,
      pe: 16.9,
      pb: 2.5,
      roe: 14.1,
      earningsGrowth: 11.1,
      dividendYield: 2.8,
      top10TotalPct: 21.4,
      topHoldings: [
        { name: "ASML Holding NV", weightPct: 3.9 },
        { name: "Roche Holding AG", weightPct: 2.6 },
        { name: "HSBC Holdings plc", weightPct: 2.1 },
        { name: "Shell plc", weightPct: 2.1 },
        { name: "Novartis AG", weightPct: 2.0 },
        { name: "AstraZeneca plc", weightPct: 2.0 },
        { name: "Nestle SA", weightPct: 2.0 },
        { name: "SAP SE", weightPct: 1.6 },
        { name: "Siemens AG", weightPct: 1.5 },
        { name: "Allianz SE", weightPct: 1.5 },
      ],
      sectors: [
        { name: "Finanzas", weightPct: 24.5 },
        { name: "Industriales", weightPct: 17.8 },
        { name: "Sanidad", weightPct: 14.6 },
        { name: "Bienes de consumo básicos", weightPct: 9.4 },
        { name: "Tecnologías de la información", weightPct: 7.9 },
        { name: "Consumo discrecional", weightPct: 6.1 },
        { name: "Energía", weightPct: 5.4 },
        { name: "Materiales", weightPct: 5.4 },
        { name: "Servicios públicos", weightPct: 5.1 },
        { name: "Communication Services", weightPct: 3.1 },
        { name: "Inmobiliario", weightPct: 0.5 },
      ],
      markets: [
        { name: "Reino Unido", weightPct: 23.0 },
        { name: "Suiza", weightPct: 15.4 },
        { name: "Francia", weightPct: 14.9 },
        { name: "Alemania", weightPct: 13.4 },
        { name: "Países Bajos", weightPct: 8.0 },
        { name: "España", weightPct: 6.1 },
        { name: "Suecia", weightPct: 5.5 },
        { name: "Italia", weightPct: 4.9 },
        { name: "Dinamarca", weightPct: 2.7 },
        { name: "Bélgica", weightPct: 1.9 },
      ],
      annualReturns: buildAnnualReturns(
        [16.23, -4.46, 16.96, -3.32, 21.74, -0.74, 8.11, 13.51, 16.05, 15.02],
        [15.77, -4.59, 16.67, -3.61, 21.39, -1.02, 7.77, 13.17, 15.71, 14.71],
      ),
    },
  },
  {
    isin: "IE00BFPM9J74",
    shortName: "Emergentes",
    fullName: "Vanguard Emerging Markets Stock Index Fund Institutional Plus EUR Acc",
    category: "MSCI EM",
    assetClass: "Acciones economías emergentes",
    yahooSymbol: "0P00011HBQ.F",
    ftSymbol: "IE00BFPM9J74:EUR",
    morningstarId: "0P00011HBQ",
    defaultWeight: 0.11,
    accentColor: "#FF9F0A",
    factsheet: {
      asOfDate: "2026-11-30",
      launchDate: "2013-12-06",
      aumEurM: 18348,
      classAumEurM: 2549,
      sedol: "BFPM9J7",
      bloomberg: "VANEMEP",
      domicile: "Irlanda",
      structure: "UCITS",
      settlement: "T+2",
      cutoff: "Diaria (T-1 16:00 Irlanda)",
      benchmark: "MSCI Emerging Markets Index",
      benchmarkSymbol: "MSDEEEMN",
      sri: 4,
      ocf: 0.0016,
      holdingsCount: 1137,
      medianMarketCapEurB: 57.7,
      pe: 11.6,
      pb: 2.3,
      roe: 16.0,
      earningsGrowth: 21.1,
      dividendYield: 2.2,
      top10TotalPct: 37.2,
      topHoldings: [
        { name: "TSMC", weightPct: 15.7 },
        { name: "Samsung Electronics Co. Ltd.", weightPct: 7.1 },
        { name: "SK hynix Inc.", weightPct: 4.8 },
        { name: "Tencent Holdings Ltd.", weightPct: 2.6 },
        { name: "Alibaba Group Holding Ltd.", weightPct: 1.8 },
        { name: "MediaTek Inc.", weightPct: 1.6 },
        { name: "China Construction Bank Corp.", weightPct: 1.0 },
        { name: "HDFC Bank Ltd.", weightPct: 1.0 },
        { name: "ICICI Bank Ltd.", weightPct: 0.9 },
        { name: "Reliance Industries Ltd.", weightPct: 0.8 },
      ],
      sectors: [
        { name: "Tecnologías de la información", weightPct: 39.6 },
        { name: "Finanzas", weightPct: 21.7 },
        { name: "Consumo discrecional", weightPct: 8.1 },
        { name: "Industriales", weightPct: 6.1 },
        { name: "Communication Services", weightPct: 6.1 },
        { name: "Materiales", weightPct: 5.6 },
        { name: "Energía", weightPct: 3.7 },
        { name: "Sanidad", weightPct: 3.1 },
        { name: "Bienes de consumo básicos", weightPct: 2.9 },
        { name: "Servicios públicos", weightPct: 2.0 },
        { name: "Inmobiliario", weightPct: 1.1 },
      ],
      markets: [
        { name: "Taiwán", weightPct: 27.5 },
        { name: "China", weightPct: 19.4 },
        { name: "Corea", weightPct: 18.4 },
        { name: "India", weightPct: 14.2 },
        { name: "Brasil", weightPct: 4.1 },
        { name: "Sudáfrica", weightPct: 3.0 },
        { name: "Arabia Saudí", weightPct: 2.5 },
        { name: "México", weightPct: 1.8 },
        { name: "EAU", weightPct: 1.6 },
        { name: "Polonia", weightPct: 1.2 },
      ],
      annualReturns: buildAnnualReturns(
        [18.15, -4.41, 9.81, 9.04, 8.36, -9.65, -1.90, 15.53, 17.81, 21.47],
        [18.17, -4.27, 10.17, 9.16, 9.14, -9.74, -1.66, 15.56, 17.86, 21.44],
      ),
    },
  },
  {
    isin: "IE00BFRTDD83",
    shortName: "Small-Cap",
    fullName: "Vanguard Global Small-Cap Index Fund Institutional Plus EUR Acc",
    category: "World Small Cap",
    assetClass: "Acciones globales pequeña capitalización",
    yahooSymbol: "0P00011OE2.F",
    ftSymbol: "IE00BFRTDD83:EUR",
    morningstarId: "0P00011OE2",
    defaultWeight: 0.1,
    accentColor: "#BF5AF2",
    factsheet: {
      asOfDate: "2026-11-30",
      launchDate: "2013-12-19",
      aumEurM: 7207,
      classAumEurM: 758,
      sedol: "BFRTDD8",
      bloomberg: "VANPEUS",
      domicile: "Irlanda",
      structure: "UCITS",
      settlement: "T+2",
      cutoff: "Diaria (T-1 16:00 Irlanda)",
      benchmark: "MSCI World Small Cap Index",
      benchmarkSymbol: "MSDEWSCN",
      sri: 4,
      ocf: 0.0024,
      holdingsCount: 3851,
      medianMarketCapEurB: 5.2,
      pe: 16.0,
      pb: 1.9,
      roe: 10.2,
      earningsGrowth: 9.0,
      dividendYield: 1.9,
      top10TotalPct: 2.7,
      topHoldings: [
        { name: "Moderna Inc.", weightPct: 0.8 },
        { name: "US Foods Holding Corp.", weightPct: 0.2 },
        { name: "Tenet Healthcare Corp.", weightPct: 0.2 },
        { name: "Viatris Inc.", weightPct: 0.2 },
        { name: "Royal Gold Inc.", weightPct: 0.2 },
        { name: "Woodward Inc.", weightPct: 0.2 },
        { name: "Guardant Health Inc.", weightPct: 0.2 },
        { name: "ITT Inc.", weightPct: 0.2 },
        { name: "Rubrik Inc.", weightPct: 0.2 },
        { name: "Reinsurance Group of America", weightPct: 0.2 },
      ],
      sectors: [
        { name: "Industriales", weightPct: 19.3 },
        { name: "Finanzas", weightPct: 14.6 },
        { name: "Tecnologías de la información", weightPct: 12.2 },
        { name: "Sanidad", weightPct: 11.7 },
        { name: "Consumo discrecional", weightPct: 10.7 },
        { name: "Inmobiliario", weightPct: 8.8 },
        { name: "Materiales", weightPct: 7.7 },
        { name: "Energía", weightPct: 4.7 },
        { name: "Bienes de consumo básicos", weightPct: 4.4 },
        { name: "Communication Services", weightPct: 3.3 },
        { name: "Servicios públicos", weightPct: 2.7 },
      ],
      markets: [
        { name: "Estados Unidos", weightPct: 63.0 },
        { name: "Japón", weightPct: 12.4 },
        { name: "Reino Unido", weightPct: 4.1 },
        { name: "Canadá", weightPct: 3.9 },
        { name: "Australia", weightPct: 3.4 },
        { name: "Suecia", weightPct: 1.8 },
        { name: "Suiza", weightPct: 1.5 },
        { name: "Israel", weightPct: 1.4 },
        { name: "Alemania", weightPct: 1.2 },
        { name: "Francia", weightPct: 1.2 },
      ],
      annualReturns: buildAnnualReturns(
        [9.93, 1.37, 13.40, 2.92, 27.26, -4.61, -3.72, 30.18, 1.62, 18.79],
        [10.07, 1.48, 13.65, 3.00, 27.36, -4.63, -3.77, 30.25, 1.65, 18.85],
      ),
    },
  },
  {
    isin: "IE00BFPM9P35",
    shortName: "Japón",
    fullName: "Vanguard Japan Stock Index Fund Institutional Plus EUR Acc",
    category: "MSCI Japan",
    assetClass: "Acciones Japón",
    yahooSymbol: "0P00011HBN.F",
    ftSymbol: "IE00BFPM9P35:EUR",
    morningstarId: "0P00011HBN",
    defaultWeight: 0.08,
    accentColor: "#FF375F",
    factsheet: {
      asOfDate: "2026-11-30",
      launchDate: "2013-12-06",
      aumEurM: 4791,
      classAumEurM: 1053,
      sedol: "BFPM9P3",
      bloomberg: "VANJIEP",
      domicile: "Irlanda",
      structure: "UCITS",
      settlement: "T+2",
      cutoff: "Diaria (T-1 16:00 Irlanda)",
      benchmark: "MSCI Japan Index",
      benchmarkSymbol: "MSDEJNN",
      sri: 5,
      ocf: 0.0012,
      holdingsCount: 162,
      medianMarketCapEurB: 58.5,
      pe: 16.0,
      pb: 1.9,
      roe: 11.4,
      earningsGrowth: 16.4,
      dividendYield: 2.0,
      top10TotalPct: 30.2,
      topHoldings: [
        { name: "Mitsubishi UFJ Financial Group", weightPct: 4.4 },
        { name: "Toyota Motor Corp.", weightPct: 4.1 },
        { name: "Sony Group Corp.", weightPct: 3.3 },
        { name: "Hitachi Ltd.", weightPct: 3.1 },
        { name: "Recruit Holdings Co. Ltd.", weightPct: 2.9 },
        { name: "Sumitomo Mitsui Financial Group", weightPct: 2.9 },
        { name: "Advantest Corp.", weightPct: 2.6 },
        { name: "Tokyo Electron Ltd.", weightPct: 2.5 },
        { name: "Mizuho Financial Group Inc.", weightPct: 2.3 },
        { name: "Mitsubishi Corp.", weightPct: 2.1 },
      ],
      sectors: [
        { name: "Industriales", weightPct: 24.1 },
        { name: "Finanzas", weightPct: 19.4 },
        { name: "Consumo discrecional", weightPct: 16.7 },
        { name: "Tecnologías de la información", weightPct: 16.0 },
        { name: "Sanidad", weightPct: 6.4 },
        { name: "Communication Services", weightPct: 6.2 },
        { name: "Bienes de consumo básicos", weightPct: 3.8 },
        { name: "Materiales", weightPct: 3.7 },
        { name: "Inmobiliario", weightPct: 1.8 },
        { name: "Servicios públicos", weightPct: 1.0 },
        { name: "Energía", weightPct: 0.9 },
      ],
      markets: [{ name: "Japón", weightPct: 100.0 }],
      annualReturns: buildAnnualReturns(
        [10.44, -1.19, 12.14, 3.36, 10.26, -7.44, 9.01, 17.05, 12.30, 21.06],
        [10.61, -1.00, 12.28, 3.46, 10.46, -7.40, 9.08, 17.17, 12.40, 21.16],
      ),
    },
  },
];

export const FUND_BY_ISIN: ReadonlyMap<string, FundDefinition> = new Map(
  FUND_CATALOG.map((fund) => [fund.isin, fund]),
);

export function getFundByIsin(isin: string): FundDefinition | undefined {
  return FUND_BY_ISIN.get(isin);
}
