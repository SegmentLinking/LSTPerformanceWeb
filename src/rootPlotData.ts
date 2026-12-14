import type { DecompressedFile } from './decompress';
import {
  CMSS_GROUP_ORDER,
  detectCmssGroup,
  makeNavKey,
  sortVariables,
} from './plotLayout';

// ── Minimal JSROOT runtime type definitions ──────────────────────────────────

export interface JsRootKey {
  fName: string;
  fClassName: string;
  fCycle?: number;
}

export interface JsRootDirectory {
  fKeys?: JsRootKey[];
  readObject: (name: string) => Promise<unknown>;
}

export interface JsRootFile extends JsRootDirectory {
  fFileName?: string;
}

interface JsRootAxis {
  fNbins: number;
  fXmin: number;
  fXmax: number;
  fXbins?: number[];
}

interface JsRootTH1 {
  _typename?: string;
  fName?: string;
  fTitle?: string;
  fXaxis?: JsRootAxis;
  fArray?: number[];
  fSumw2?: number[];
}

interface JsRootTNamed {
  fName?: string;
  fTitle?: string;
}

export interface JsRootIoModule {
  openFile: (source: ArrayBuffer | string) => Promise<JsRootFile>;
}

export interface JsRootDrawModule {
  draw: (dom: HTMLElement | string, obj: unknown, opt?: string) => Promise<unknown>;
  cleanup: (dom: HTMLElement | string) => void;
}

let jsrootIoPromise: Promise<JsRootIoModule> | null = null;
let jsrootDrawPromise: Promise<JsRootDrawModule> | null = null;

export function loadJsRootIo(): Promise<JsRootIoModule> {
  if (!jsrootIoPromise) {
    jsrootIoPromise = import('jsroot/io') as unknown as Promise<JsRootIoModule>;
  }
  return jsrootIoPromise;
}

export function loadJsRootDraw(): Promise<JsRootDrawModule> {
  if (!jsrootDrawPromise) {
    jsrootDrawPromise = import('jsroot/draw') as unknown as Promise<JsRootDrawModule>;
  }
  return jsrootDrawPromise;
}

// ── Public data structures ───────────────────────────────────────────────────

export interface TH1Data {
  name: string;
  title: string;
  edges: number[];   // length nbins + 1
  values: number[];  // length nbins (ROOT bins 1..nbins)
  errors: number[];  // length nbins
}

export interface PlotPoint {
  xLow: number;
  xHigh: number;
  xCenter: number;
  y: number;
  eyLow: number;
  eyHigh: number;
}

export interface PlotSeries {
  id: string;
  label: string;
  color: string;
  points: PlotPoint[];
  stepMode?: boolean;
  dashed?: boolean;
  hollow?: boolean;
}

export interface ParsedRootSample {
  fileName: string;
  label: string;
  githash?: string;
  input?: string;
  histograms: Map<string, TH1Data>;
  objectTypes: string[];
  metricsForObj: Map<string, string[]>;
  selectionsForObjMetric: Map<string, string[]>;
  chargesForObjMetricSel: Map<string, number[]>;
  pdgidsForObjMetricSelCharge: Map<string, number[]>;
  variablesForNav: Map<string, string[]>;
}

export interface CmssRootCanvasEntry {
  fileIndex: number;
  objectPath: string;
  category: string;
  stem: string;
  group: string;
}

export interface ParsedCmssRootArchive {
  files: JsRootFile[];
  categories: string[];
  groupsForCategory: Map<string, string[]>;
  entriesForCategoryGroup: Map<string, CmssRootCanvasEntry[]>;
}

export type ParsedRootArchive =
  | {
      kind: 'mtv';
      prSample: ParsedRootSample;
      refSample: ParsedRootSample | null;
      hasComparison: boolean;
    }
  | {
      kind: 'cmssw';
      cmssw: ParsedCmssRootArchive;
    }
  | {
      kind: 'none';
    };

// ── Exact Clopper-Pearson (1σ, 68.268949%) binomial intervals ────────────────

const CL_1SIGMA = 0.6826894921370859; // erf(1 / sqrt(2))
const ALPHA_HALF = (1 - CL_1SIGMA) / 2;

const LANCZOS_G = 7;
const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

function logGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    x += LANCZOS_COEFFS[i] / (zm1 + i);
  }
  const t = zm1 + LANCZOS_G + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

function logBeta(a: number, b: number): number {
  return logGamma(a) + logGamma(b) - logGamma(a + b);
}

function betacf(x: number, a: number, b: number): number {
  const MAX_ITER = 200;
  const EPS = 3e-14;
  const FPMIN = 1e-300;

  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= MAX_ITER; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta function I_x(a, b). */
export function betainc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    a * Math.log(x) + b * Math.log(1 - x) - logBeta(a, b)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(x, a, b)) / a;
  }
  return 1 - (bt * betacf(1 - x, b, a)) / b;
}

/** Inverse regularized incomplete beta function: finds x in [0, 1] such that I_x(a, b) = p. */
export function betaincinv(p: number, a: number, b: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (a === 1) return 1 - Math.pow(1 - p, 1 / b);
  if (b === 1) return Math.pow(p, 1 / a);

  const lbeta = logBeta(a, b);
  let lo = 0;
  let hi = 1;
  let x = a / (a + b);

  for (let iter = 0; iter < 80; iter++) {
    const fx = betainc(x, a, b) - p;
    if (Math.abs(fx) < 1e-13) return x;
    if (fx < 0) {
      lo = x;
    } else {
      hi = x;
    }
    if (hi - lo < 1e-13) return 0.5 * (lo + hi);

    // Beta PDF derivative for Newton step
    const logPdf = (a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - lbeta;
    const pdf = Math.exp(logPdf);
    let nextX = pdf > 1e-300 ? x - fx / pdf : 0.5 * (lo + hi);
    if (!Number.isFinite(nextX) || nextX <= lo || nextX >= hi) {
      nextX = 0.5 * (lo + hi);
    }
    x = nextX;
  }
  return 0.5 * (lo + hi);
}

/**
 * Exact 1σ (68.27%) Clopper-Pearson binomial confidence interval matching
 * ROOT's TGraphAsymmErrors::Divide(..., "cp").
 */
export function clopperPearson(
  passed: number,
  total: number
): { value: number; eyLow: number; eyHigh: number } {
  if (total <= 0) return { value: 0, eyLow: 0, eyHigh: 0 };
  const k = Math.max(0, Math.min(passed, total));
  const p = k / total;
  const pLow = k <= 0 ? 0 : betaincinv(ALPHA_HALF, k, total - k + 1);
  const pHigh = k >= total ? 1 : betaincinv(1 - ALPHA_HALF, k + 1, total - k);
  return {
    value: p,
    eyLow: Math.max(0, p - pLow),
    eyHigh: Math.max(0, pHigh - p),
  };
}

// ── Point & Ratio computation ────────────────────────────────────────────────

export function computeRatePoints(num: TH1Data, den: TH1Data): PlotPoint[] {
  const nbins = Math.min(num.values.length, den.values.length);
  const points: PlotPoint[] = [];
  for (let i = 0; i < nbins; i++) {
    const d = den.values[i];
    const n = num.values[i];
    if (d <= 0 || n < 0) continue;
    const xLow = den.edges[i];
    const xHigh = den.edges[i + 1];
    const { value, eyLow, eyHigh } = clopperPearson(n, d);
    points.push({
      xLow,
      xHigh,
      xCenter: 0.5 * (xLow + xHigh),
      y: value,
      eyLow,
      eyHigh,
    });
  }
  return points;
}

export function computeAvgOtLenPoints(
  num: TH1Data,
  numSq: TH1Data | undefined,
  den: TH1Data
): PlotPoint[] {
  const nbins = Math.min(num.values.length, den.values.length);
  const points: PlotPoint[] = [];
  for (let i = 0; i < nbins; i++) {
    const d = den.values[i];
    if (d <= 0) continue;
    const xLow = den.edges[i];
    const xHigh = den.edges[i + 1];
    const mean = num.values[i] / d;
    let err = 0;
    if (numSq && i < numSq.values.length) {
      const variance = Math.max(0, numSq.values[i] / d - mean * mean);
      err = Math.sqrt(variance / d);
    }
    points.push({
      xLow,
      xHigh,
      xCenter: 0.5 * (xLow + xHigh),
      y: mean,
      eyLow: err,
      eyHigh: err,
    });
  }
  return points;
}

export function computeCountPoints(h: TH1Data): PlotPoint[] {
  const points: PlotPoint[] = [];
  for (let i = 0; i < h.values.length; i++) {
    const xLow = h.edges[i];
    const xHigh = h.edges[i + 1];
    const y = h.values[i];
    const err = h.errors[i] ?? Math.sqrt(Math.max(0, Math.abs(y)));
    points.push({
      xLow,
      xHigh,
      xCenter: 0.5 * (xLow + xHigh),
      y,
      eyLow: err,
      eyHigh: err,
    });
  }
  return points;
}

export function computeRatioPoints(
  numPoints: PlotPoint[],
  denPoints: PlotPoint[]
): PlotPoint[] {
  const denMap = new Map<string, PlotPoint>();
  for (const p of denPoints) {
    denMap.set(`${p.xLow.toPrecision(8)}:${p.xHigh.toPrecision(8)}`, p);
  }
  const result: PlotPoint[] = [];
  for (const p of numPoints) {
    const q = denMap.get(`${p.xLow.toPrecision(8)}:${p.xHigh.toPrecision(8)}`);
    if (!q || q.y <= 0 || p.y < 0) continue;
    const r = p.y / q.y;
    let eyLow = 0;
    let eyHigh: number;
    if (p.y > 0) {
      eyLow = r * Math.hypot(p.eyLow / p.y, q.eyHigh / q.y);
      eyHigh = r * Math.hypot(p.eyHigh / p.y, q.eyLow / q.y);
    } else {
      eyHigh = p.eyHigh / q.y;
    }
    result.push({
      xLow: p.xLow,
      xHigh: p.xHigh,
      xCenter: p.xCenter,
      y: r,
      eyLow,
      eyHigh,
    });
  }
  return result;
}

// ── MTV ROOT histogram key helpers ───────────────────────────────────────────

const OBJECT_ORDER = ['TC', 'pT5', 'pT3', 'T5', 'T4', 'pLS'];
const METRIC_ORDER = ['eff', 'fakerate', 'duplrate', 'fakeorduplrate', 'avgOTlen'];
const SELECTION_ORDER = ['base', 'loweta', 'xtr', 'vtr'];
const PDGID_ORDER = [0, 11, 13, 211, 321];
const CHARGE_ORDER = [0, 1, -1];

const RECO_CODE_TO_METRIC: Record<string, string> = {
  fr: 'fakerate',
  dr: 'duplrate',
  fdr: 'fakeorduplrate',
};

const METRIC_TO_RECO_CODE: Record<string, string> = {
  fakerate: 'fr',
  duplrate: 'dr',
  fakeorduplrate: 'fdr',
};

export const SERIES_COLORS = [
  '#1f77b4', // blue
  '#d62728', // red
  '#2ca02c', // green
  '#ff7f0e', // orange
  '#9467bd', // purple
  '#17becf', // cyan
  '#8c564b', // brown
  '#e377c2', // pink
];

const LOG_X_VARIABLES = new Set([
  'pt', 'ptzoom', 'ptlow', 'ptlowzoom', 'ptmtv', 'ptmtvzoom',
]);

export function isLogXVariable(variable: string): boolean {
  return LOG_X_VARIABLES.has(variable);
}

const EFF_KEY_RE = /^Root__([^_]+)_([^_]+)_(-?\d+)_(-?\d+)_ef_(numer|denom)_(.+)$/;
const RECO_KEY_RE = /^Root__([^_]+)_(fr|dr|fdr)_(numer|denom)_(.+)$/;
const OL_KEY_RE = /^Root__([^_]+)_ol_(numer|numerSq|denom)_(.+)$/;

export function getRootMetricHistograms(
  sample: ParsedRootSample,
  params: {
    objectType: string;
    metric: string;
    variable: string;
    selection?: string;
    pdgid?: number;
    charge?: number;
  }
): {
  num?: TH1Data;
  den?: TH1Data;
  numSq?: TH1Data;
  points: PlotPoint[];
} {
  const { objectType, metric, variable, selection, pdgid, charge } = params;

  if (metric === 'eff' && selection !== undefined && pdgid !== undefined && charge !== undefined) {
    const numKey = `Root__${objectType}_${selection}_${pdgid}_${charge}_ef_numer_${variable}`;
    const ownDenKey = `Root__${objectType}_${selection}_${pdgid}_${charge}_ef_denom_${variable}`;
    const tcDenKey = `Root__TC_${selection}_${pdgid}_${charge}_ef_denom_${variable}`;
    const num = sample.histograms.get(numKey);
    const den = sample.histograms.get(ownDenKey) ?? sample.histograms.get(tcDenKey);
    if (!num || !den) return { num, den, points: [] };
    return { num, den, points: computeRatePoints(num, den) };
  }

  if (metric === 'avgOTlen') {
    const numKey = `Root__${objectType}_ol_numer_${variable}`;
    const numSqKey = `Root__${objectType}_ol_numerSq_${variable}`;
    const denKey = `Root__${objectType}_ol_denom_${variable}`;
    const num = sample.histograms.get(numKey);
    const numSq = sample.histograms.get(numSqKey);
    const den = sample.histograms.get(denKey) ?? sample.histograms.get(`Root__TC_ol_denom_${variable}`);
    if (!num || !den) return { num, numSq, den, points: [] };
    return { num, numSq, den, points: computeAvgOtLenPoints(num, numSq, den) };
  }

  const code = METRIC_TO_RECO_CODE[metric];
  if (code) {
    const numKey = `Root__${objectType}_${code}_numer_${variable}`;
    const ownDenKey = `Root__${objectType}_${code}_denom_${variable}`;
    const tcDenKey = `Root__TC_${code}_denom_${variable}`;
    const num = sample.histograms.get(numKey);
    const den = sample.histograms.get(ownDenKey) ?? sample.histograms.get(tcDenKey);
    if (!num || !den) return { num, den, points: [] };
    return { num, den, points: computeRatePoints(num, den) };
  }

  return { points: [] };
}

// ── Extracting TH1D from JSROOT ──────────────────────────────────────────────

function extractTH1Data(raw: JsRootTH1, fallbackName: string): TH1Data | null {
  const axis = raw.fXaxis;
  const arr = raw.fArray;
  if (!axis || !arr || axis.fNbins <= 0) return null;

  const nbins = axis.fNbins;
  const edges: number[] = new Array(nbins + 1);
  if (axis.fXbins && axis.fXbins.length === nbins + 1) {
    for (let i = 0; i <= nbins; i++) {
      edges[i] = axis.fXbins[i];
    }
  } else {
    const step = (axis.fXmax - axis.fXmin) / nbins;
    for (let i = 0; i <= nbins; i++) {
      edges[i] = axis.fXmin + i * step;
    }
  }

  const values: number[] = new Array(nbins);
  const errors: number[] = new Array(nbins);
  const sumw2 = raw.fSumw2;
  const hasSumw2 = Array.isArray(sumw2) && sumw2.length > nbins;

  for (let i = 0; i < nbins; i++) {
    const val = arr[i + 1] ?? 0;
    values[i] = val;
    errors[i] = hasSumw2 ? Math.sqrt(Math.max(0, sumw2[i + 1])) : Math.sqrt(Math.max(0, Math.abs(val)));
  }

  return {
    name: raw.fName || fallbackName,
    title: raw.fTitle || '',
    edges,
    values,
    errors,
  };
}

function buildParsedSample(
  fileName: string,
  histograms: Map<string, TH1Data>,
  githash?: string,
  input?: string
): ParsedRootSample {
  const objTypesSet = new Set<string>();
  const metricsSet = new Map<string, Set<string>>();
  const selectionsSet = new Map<string, Set<string>>();
  const chargesSet = new Map<string, Set<number>>();
  const pdgidsSet = new Map<string, Set<number>>();
  const variablesSet = new Map<string, Set<string>>();

  for (const key of histograms.keys()) {
    const effMatch = EFF_KEY_RE.exec(key);
    if (effMatch) {
      const [, obj, sel, pdgStr, chStr, kind, variable] = effMatch;
      if (kind !== 'numer') continue;
      const pdgid = parseInt(pdgStr, 10);
      const charge = parseInt(chStr, 10);
      if (isNaN(pdgid) || isNaN(charge)) continue;
      // Ensure denominator exists (own or TC fallback)
      const hasDen =
        histograms.has(`Root__${obj}_${sel}_${pdgid}_${charge}_ef_denom_${variable}`) ||
        histograms.has(`Root__TC_${sel}_${pdgid}_${charge}_ef_denom_${variable}`);
      if (!hasDen) continue;

      objTypesSet.add(obj);
      if (!metricsSet.has(obj)) metricsSet.set(obj, new Set());
      metricsSet.get(obj)!.add('eff');

      const selKey = makeNavKey(obj, 'eff');
      if (!selectionsSet.has(selKey)) selectionsSet.set(selKey, new Set());
      selectionsSet.get(selKey)!.add(sel);

      const chKey = makeNavKey(obj, 'eff', sel);
      if (!chargesSet.has(chKey)) chargesSet.set(chKey, new Set());
      chargesSet.get(chKey)!.add(charge);

      const pgKey = makeNavKey(obj, 'eff', sel, charge);
      if (!pdgidsSet.has(pgKey)) pdgidsSet.set(pgKey, new Set());
      pdgidsSet.get(pgKey)!.add(pdgid);

      const vKey = makeNavKey(obj, 'eff', sel, charge, pdgid);
      if (!variablesSet.has(vKey)) variablesSet.set(vKey, new Set());
      variablesSet.get(vKey)!.add(variable);
      continue;
    }

    const recoMatch = RECO_KEY_RE.exec(key);
    if (recoMatch) {
      const [, obj, code, kind, variable] = recoMatch;
      if (kind !== 'numer') continue;
      const metric = RECO_CODE_TO_METRIC[code];
      if (!metric) continue;
      const hasDen =
        histograms.has(`Root__${obj}_${code}_denom_${variable}`) ||
        histograms.has(`Root__TC_${code}_denom_${variable}`);
      if (!hasDen) continue;

      objTypesSet.add(obj);
      if (!metricsSet.has(obj)) metricsSet.set(obj, new Set());
      metricsSet.get(obj)!.add(metric);

      const vKey = makeNavKey(obj, metric);
      if (!variablesSet.has(vKey)) variablesSet.set(vKey, new Set());
      variablesSet.get(vKey)!.add(variable);
      continue;
    }

    const olMatch = OL_KEY_RE.exec(key);
    if (olMatch) {
      const [, obj, kind, variable] = olMatch;
      if (kind !== 'numer') continue;
      const hasDen =
        histograms.has(`Root__${obj}_ol_denom_${variable}`) ||
        histograms.has(`Root__TC_ol_denom_${variable}`);
      if (!hasDen) continue;

      objTypesSet.add(obj);
      if (!metricsSet.has(obj)) metricsSet.set(obj, new Set());
      metricsSet.get(obj)!.add('avgOTlen');

      const vKey = makeNavKey(obj, 'avgOTlen');
      if (!variablesSet.has(vKey)) variablesSet.set(vKey, new Set());
      variablesSet.get(vKey)!.add(variable);
    }
  }

  const objectTypes = [
    ...OBJECT_ORDER.filter(o => objTypesSet.has(o)),
    ...[...objTypesSet].filter(o => !OBJECT_ORDER.includes(o)).sort(),
  ];

  const metricsForObj = new Map<string, string[]>();
  metricsSet.forEach((v, k) => {
    const ordered = METRIC_ORDER.filter(m => v.has(m));
    const remaining = [...v].filter(m => !METRIC_ORDER.includes(m)).sort();
    metricsForObj.set(k, [...ordered, ...remaining]);
  });

  const selectionsForObjMetric = new Map<string, string[]>();
  selectionsSet.forEach((v, k) => {
    const ordered = SELECTION_ORDER.filter(s => v.has(s));
    const remaining = [...v].filter(s => !SELECTION_ORDER.includes(s)).sort();
    selectionsForObjMetric.set(k, [...ordered, ...remaining]);
  });

  const chargesForObjMetricSel = new Map<string, number[]>();
  chargesSet.forEach((v, k) => {
    chargesForObjMetricSel.set(k, CHARGE_ORDER.filter(c => v.has(c)));
  });

  const pdgidsForObjMetricSelCharge = new Map<string, number[]>();
  pdgidsSet.forEach((v, k) => {
    const ordered = PDGID_ORDER.filter(p => v.has(p));
    const remaining = [...v].filter(p => !PDGID_ORDER.includes(p)).sort((a, b) => a - b);
    pdgidsForObjMetricSelCharge.set(k, [...ordered, ...remaining]);
  });

  const variablesForNav = new Map<string, string[]>();
  variablesSet.forEach((v, k) => {
    variablesForNav.set(k, sortVariables([...v]));
  });

  const shortHash = githash ? githash.slice(0, 7) : undefined;
  const label = shortHash && input ? `${shortHash} (${input})` : shortHash ?? fileName.split('/').at(-1) ?? 'Sample';

  return {
    fileName,
    label,
    githash,
    input,
    histograms,
    objectTypes,
    metricsForObj,
    selectionsForObjMetric,
    chargesForObjMetricSel,
    pdgidsForObjMetricSelCharge,
    variablesForNav,
  };
}

async function parseSingleMtvRootFile(
  file: JsRootFile,
  fileName: string
): Promise<ParsedRootSample | null> {
  const keys = file.fKeys ?? [];
  const histKeys = keys.filter(
    k => k.fName.startsWith('Root__') && k.fClassName.startsWith('TH1')
  );
  if (histKeys.length === 0) return null;

  // Deduplicate by key name (keep highest cycle if present)
  const uniqueKeys = new Map<string, JsRootKey>();
  for (const k of histKeys) {
    const prev = uniqueKeys.get(k.fName);
    if (!prev || (k.fCycle ?? 0) > (prev.fCycle ?? 0)) {
      uniqueKeys.set(k.fName, k);
    }
  }

  let githash: string | undefined;
  let input: string | undefined;

  const hasGithash = keys.some(k => k.fName === 'githash');
  const hasInput = keys.some(k => k.fName === 'input');

  const [ghObj, inpObj] = await Promise.all([
    hasGithash ? file.readObject('githash').catch(() => null) : Promise.resolve(null),
    hasInput ? file.readObject('input').catch(() => null) : Promise.resolve(null),
  ]);

  if (ghObj && typeof (ghObj as JsRootTNamed).fTitle === 'string') {
    githash = (ghObj as JsRootTNamed).fTitle;
  }
  if (inpObj && typeof (inpObj as JsRootTNamed).fTitle === 'string') {
    input = (inpObj as JsRootTNamed).fTitle;
  }

  const histograms = new Map<string, TH1Data>();
  const keyNames = [...uniqueKeys.keys()];

  // Read histograms in parallel batches to keep memory/promises smooth
  const BATCH_SIZE = 64;
  for (let i = 0; i < keyNames.length; i += BATCH_SIZE) {
    const batch = keyNames.slice(i, i + BATCH_SIZE);
    const objs = await Promise.all(
      batch.map(name => file.readObject(name).catch(() => null))
    );
    for (let j = 0; j < batch.length; j++) {
      const raw = objs[j] as JsRootTH1 | null;
      if (!raw) continue;
      const th1 = extractTH1Data(raw, batch[j]);
      if (th1) histograms.set(batch[j], th1);
    }
  }

  if (histograms.size === 0) return null;
  return buildParsedSample(fileName, histograms, githash, input);
}

// ── CMSSW / HLT TCanvas discovery ────────────────────────────────────────────

async function collectCanvasesFromDir(
  dir: JsRootDirectory,
  fileIndex: number,
  prefixPath: string,
  category: string,
  depth: number,
  out: CmssRootCanvasEntry[]
): Promise<void> {
  const keys = dir.fKeys ?? [];
  const seenCanvas = new Set<string>();
  const subdirs: JsRootKey[] = [];

  for (const k of keys) {
    if (k.fClassName === 'TCanvas') {
      if (seenCanvas.has(k.fName)) continue;
      seenCanvas.add(k.fName);
      const objectPath = prefixPath ? `${prefixPath}/${k.fName}` : k.fName;
      const stem = k.fName;
      const group = detectCmssGroup(stem);
      out.push({ fileIndex, objectPath, category, stem, group });
    } else if (
      depth < 2 &&
      (k.fClassName === 'TDirectory' || k.fClassName === 'TDirectoryFile')
    ) {
      subdirs.push(k);
    }
  }

  for (const sub of subdirs) {
    const subPath = prefixPath ? `${prefixPath}/${sub.fName}` : sub.fName;
    try {
      const subDirObj = (await dir.readObject(sub.fName)) as JsRootDirectory | null;
      if (subDirObj && Array.isArray(subDirObj.fKeys)) {
        const nextCat = prefixPath ? category : sub.fName;
        await collectCanvasesFromDir(subDirObj, fileIndex, subPath, nextCat, depth + 1, out);
      }
    } catch {
      // Skip unreadable subdirectory
    }
  }
}

function buildCmssRootArchive(
  files: JsRootFile[],
  entries: CmssRootCanvasEntry[]
): ParsedCmssRootArchive {
  const categoriesSet = new Set<string>();
  const groupsForCategorySet = new Map<string, Set<string>>();
  const entriesForCategoryGroup = new Map<string, CmssRootCanvasEntry[]>();

  for (const entry of entries) {
    categoriesSet.add(entry.category);
    if (!groupsForCategorySet.has(entry.category)) {
      groupsForCategorySet.set(entry.category, new Set());
    }
    groupsForCategorySet.get(entry.category)!.add(entry.group);

    const key = `${entry.category}\x00${entry.group}`;
    if (!entriesForCategoryGroup.has(key)) entriesForCategoryGroup.set(key, []);
    entriesForCategoryGroup.get(key)!.push(entry);
  }

  const sortCat = (cat: string) => {
    if (cat === 'plots_ootb') return 0;
    if (cat.startsWith('plots_building_')) return 2;
    return 1;
  };

  const categories = [...categoriesSet].sort((a, b) => {
    const d = sortCat(a) - sortCat(b);
    return d !== 0 ? d : a.localeCompare(b);
  });

  const groupsForCategory = new Map<string, string[]>();
  groupsForCategorySet.forEach((v, k) => {
    groupsForCategory.set(k, CMSS_GROUP_ORDER.filter(g => v.has(g)));
  });

  entriesForCategoryGroup.forEach(list => {
    list.sort((a, b) => a.stem.localeCompare(b.stem));
  });

  return {
    files,
    categories,
    groupsForCategory,
    entriesForCategoryGroup,
  };
}

// ── Top-level archive parser ─────────────────────────────────────────────────

const PR_NAME_RE = /(?:^|[_/-])(after|pr)(?:\.root$|[_-])/i;
const REF_NAME_RE = /(?:^|[_/-])(before|ref|master|base)(?:\.root$|[_-])/i;

function selectMtvSamples(samples: ParsedRootSample[]): {
  prSample: ParsedRootSample;
  refSample: ParsedRootSample | null;
} {
  if (samples.length === 1) {
    return { prSample: samples[0], refSample: null };
  }

  // 1. Explicit after/pr vs before/ref/master naming
  const explicitPr = samples.find(s => PR_NAME_RE.test(s.fileName));
  const explicitRef = samples.find(s => REF_NAME_RE.test(s.fileName) && s !== explicitPr);
  if (explicitPr && explicitRef) {
    return {
      prSample: { ...explicitPr, label: explicitPr.githash ? `PR (${explicitPr.githash.slice(0, 7)})` : 'PR' },
      refSample: { ...explicitRef, label: explicitRef.githash ? `Ref (${explicitRef.githash.slice(0, 7)})` : 'Ref' },
    };
  }

  // 2. Distinct non-empty githashes
  const sortedByRichness = [...samples].sort((a, b) => {
    const aVal = a.fileName.includes('validation_plots_') ? 1 : 0;
    const bVal = b.fileName.includes('validation_plots_') ? 1 : 0;
    if (b.histograms.size !== a.histograms.size) {
      return b.histograms.size - a.histograms.size;
    }
    return bVal - aVal;
  });

  const primary = sortedByRichness[0];
  const distinctRef = sortedByRichness.find(
    s => s !== primary && s.githash && primary.githash && s.githash !== primary.githash
  );
  if (distinctRef) {
    return {
      prSample: { ...primary, label: `PR (${primary.githash!.slice(0, 7)})` },
      refSample: { ...distinctRef, label: `Ref (${distinctRef.githash!.slice(0, 7)})` },
    };
  }

  // 3. Single PR sample (e.g. legacy archives where comparison/efficiency.root is a TC-only subset with the same githash)
  return { prSample: primary, refSample: null };
}

export async function parseRootArchive(
  files: DecompressedFile[]
): Promise<ParsedRootArchive> {
  const rootFiles = files.filter(f => f.kind === 'root' && f.buffer);
  if (rootFiles.length === 0) return { kind: 'none' };

  const jsrootIo = await loadJsRootIo();
  const opened: { file: JsRootFile; name: string }[] = [];

  for (const rf of rootFiles) {
    if (!rf.buffer) continue;
    try {
      const f = await jsrootIo.openFile(rf.buffer);
      opened.push({ file: f, name: rf.name });
    } catch (err) {
      console.warn(`Failed to open ROOT file ${rf.name}:`, err);
    }
  }

  if (opened.length === 0) return { kind: 'none' };

  // First check for standalone MTV histograms
  const mtvSamples: ParsedRootSample[] = [];
  for (const { file, name } of opened) {
    const sample = await parseSingleMtvRootFile(file, name);
    if (sample) mtvSamples.push(sample);
  }

  if (mtvSamples.length > 0) {
    const { prSample, refSample } = selectMtvSamples(mtvSamples);
    return {
      kind: 'mtv',
      prSample,
      refSample,
      hasComparison: refSample !== null,
    };
  }

  // Otherwise check for CMSSW / HLT TCanvas objects
  const canvasEntries: CmssRootCanvasEntry[] = [];
  const jsFiles: JsRootFile[] = [];
  for (let i = 0; i < opened.length; i++) {
    const { file, name } = opened[i];
    jsFiles.push(file);
    const defaultCat = name.split('/').at(-1)?.replace(/\.root$/i, '') || 'plots';
    await collectCanvasesFromDir(file, i, '', defaultCat, 0, canvasEntries);
  }

  if (canvasEntries.length > 0) {
    return {
      kind: 'cmssw',
      cmssw: buildCmssRootArchive(jsFiles, canvasEntries),
    };
  }

  return { kind: 'none' };
}
