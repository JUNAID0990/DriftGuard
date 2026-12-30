import type {
  CategoryDistributionItem,
  ColumnProfile,
  DriftStatus,
  DriftThresholds,
  FeatureDriftResult,
  FeatureNumericSummary,
  FeatureType,
  HistogramBin,
  OverallStatus,
  SchemaChanges,
} from '../shared/types.ts';
import { DEFAULT_THRESHOLDS } from '../shared/types.ts';

const EPSILON = 1e-4;
const MISSING_TOKENS = new Set(['', 'null', 'nan', 'na', 'n/a', 'none', 'undefined', '-']);

export interface ParsedTable {
  headers: string[];
  rows: Array<Record<string, string>>;
  rowCount: number;
  duplicateRows: number;
  duplicatePct: number;
  missingValuesTotal: number;
  missingPct: number;
  columns: ColumnProfile[];
}

export function isMissingValue(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  const s = String(raw).trim();
  if (s === '') return true;
  return MISSING_TOKENS.has(s.toLowerCase());
}

function parseFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (isMissingValue(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function roundTo(val: number, digits = 6): number {
  if (!Number.isFinite(val)) return 0;
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

export function computeQuantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function computeNumericSummary(values: number[]): FeatureNumericSummary {
  if (values.length === 0) {
    return { mean: null, std: null, min: null, max: null, median: null, q25: null, q75: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((acc, v) => acc + v, 0) / n;
  const variance =
    n > 1 ? sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1) : 0;
  return {
    mean: roundTo(mean, 4),
    std: roundTo(Math.sqrt(variance), 4),
    min: roundTo(sorted[0], 4),
    max: roundTo(sorted[n - 1], 4),
    median: roundTo(computeQuantile(sorted, 0.5), 4),
    q25: roundTo(computeQuantile(sorted, 0.25), 4),
    q75: roundTo(computeQuantile(sorted, 0.75), 4),
  };
}

export function inferColumnType(values: string[]): FeatureType {
  const nonMissing = values.filter((v) => !isMissingValue(v));
  if (nonMissing.length === 0) return 'categorical';
  let numericCount = 0;
  const uniqueNumeric = new Set<number>();
  for (const val of nonMissing) {
    const n = parseFiniteNumber(val);
    if (n !== null) {
      numericCount += 1;
      uniqueNumeric.add(n);
    }
  }
  // Treat column as numerical if >= 90% parse as numbers and either continuous or >= 3 distinct values
  // (or binary numeric 0/1 flags that aren't obviously strings)
  if (numericCount / nonMissing.length >= 0.9) {
    if (uniqueNumeric.size >= 2 || nonMissing.length <= 5) {
      return 'numerical';
    }
    return 'numerical';
  }
  return 'categorical';
}

export function profileTable(headers: string[], rows: Array<Record<string, string>>): ParsedTable {
  const rowCount = rows.length;
  const seen = new Set<string>();
  let duplicateRows = 0;
  let missingValuesTotal = 0;

  for (const row of rows) {
    const key = headers.map((h) => String(row[h] ?? '').trim()).join('\u0001');
    if (seen.has(key)) {
      duplicateRows += 1;
    } else {
      seen.add(key);
    }
    for (const h of headers) {
      if (isMissingValue(row[h])) missingValuesTotal += 1;
    }
  }

  const totalCells = rowCount * headers.length;
  const columns: ColumnProfile[] = headers.map((name) => {
    const rawValues = rows.map((r) => String(r[name] ?? ''));
    const nonMissing = rawValues.filter((v) => !isMissingValue(v));
    const missingCount = rowCount - nonMissing.length;
    const uniqueValues = new Set(nonMissing.map((v) => v.trim()));
    const inferredType = inferColumnType(rawValues);
    const isEmpty = nonMissing.length === 0;
    const isConstant = !isEmpty && uniqueValues.size <= 1;

    const profile: ColumnProfile = {
      name,
      inferredType,
      nonNullCount: nonMissing.length,
      missingCount,
      missingPct: rowCount > 0 ? roundTo((missingCount / rowCount) * 100, 2) : 0,
      uniqueCount: uniqueValues.size,
      isConstant,
      isEmpty,
      sampleValues: Array.from(uniqueValues).slice(0, 5),
    };

    if (inferredType === 'numerical' && !isEmpty) {
      const nums = nonMissing.map(parseFiniteNumber).filter((x): x is number => x !== null);
      if (nums.length > 0) {
        const s = computeNumericSummary(nums);
        profile.mean = s.mean;
        profile.std = s.std;
        profile.min = s.min;
        profile.max = s.max;
        profile.median = s.median;
      }
    }

    return profile;
  });

  return {
    headers,
    rows,
    rowCount,
    duplicateRows,
    duplicatePct: rowCount > 0 ? roundTo((duplicateRows / rowCount) * 100, 2) : 0,
    missingValuesTotal,
    missingPct: totalCells > 0 ? roundTo((missingValuesTotal / totalCells) * 100, 2) : 0,
    columns,
  };
}

/**
 * Kolmogorov survival function Q_KS(lambda) = 2 * sum_{k=1..inf} (-1)^(k-1) exp(-2 k^2 lambda^2)
 */
export function kolmogorovSurvival(lambda: number): number {
  if (!Number.isFinite(lambda) || lambda <= 0) return 1;
  if (lambda < 0.27) return 1; // avoids slow alternating convergence where Q_KS > 0.999999
  let sum = 0;
  for (let k = 1; k <= 100; k += 1) {
    const term = Math.exp(-2 * k * k * lambda * lambda);
    sum += (k % 2 === 1 ? 1 : -1) * term;
    if (term < 1e-12) break;
  }
  const p = 2 * sum;
  return Math.max(0, Math.min(1, p));
}

/**
 * Two-sample Kolmogorov-Smirnov test using exact ECDF sweep and Stephens-adjusted asymptotic p-value.
 */
export function ksTestTwoSample(
  refValues: number[],
  curValues: number[]
): { statistic: number; pValue: number } {
  const n1 = refValues.length;
  const n2 = curValues.length;
  if (n1 === 0 || n2 === 0) {
    return { statistic: 0, pValue: 1 };
  }

  const a = [...refValues].sort((x, y) => x - y);
  const b = [...curValues].sort((x, y) => x - y);

  let i = 0;
  let j = 0;
  let maxDiff = 0;

  while (i < n1 && j < n2) {
    const valA = a[i];
    const valB = b[j];
    if (valA <= valB) {
      while (i < n1 && a[i] === valA) i += 1;
    }
    if (valB <= valA) {
      while (j < n2 && b[j] === valB) j += 1;
    }
    const diff = Math.abs(i / n1 - j / n2);
    if (diff > maxDiff) maxDiff = diff;
  }

  // Exact boundary: for n1=1 and n2=1, two-sided KS p-value is always 1.0
  if (n1 === 1 && n2 === 1) {
    return { statistic: roundTo(maxDiff, 6), pValue: 1 };
  }
  if (maxDiff === 0) {
    return { statistic: 0, pValue: 1 };
  }

  const en = Math.sqrt((n1 * n2) / (n1 + n2));
  const lambda = (en + 0.12 + 0.11 / en) * maxDiff;
  const pValue = kolmogorovSurvival(lambda);

  return {
    statistic: roundTo(maxDiff, 6),
    pValue: roundTo(pValue, 8),
  };
}

function formatBound(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 10000) return v.toFixed(0);
  if (abs >= 100) return v.toFixed(1);
  if (abs >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

/**
 * Population Stability Index using reference-derived quantile bins.
 * Captures tail observations outside the reference range cleanly.
 */
export function calculatePSI(
  refValues: number[],
  curValues: number[],
  numBins = 10
): { psi: number; histogram: HistogramBin[] } {
  if (refValues.length === 0 || curValues.length === 0) {
    return { psi: 0, histogram: [] };
  }

  const refSorted = [...refValues].sort((a, b) => a - b);
  const refMin = refSorted[0];
  const refMax = refSorted[refSorted.length - 1];
  const curMin = Math.min(...curValues);
  const curMax = Math.max(...curValues);

  // Constant reference column
  if (refMin === refMax) {
    const constantVal = refMin;
    const curSame = curValues.filter((v) => v === constantVal).length;
    const curOther = curValues.length - curSame;
    const refSameProp = 1 - EPSILON;
    const refOtherProp = EPSILON;
    const curSameProp = Math.max(EPSILON, curSame / curValues.length);
    const curOtherProp = Math.max(EPSILON, curOther / curValues.length);
    const sumCur = curSameProp + curOtherProp;
    const pRefSame = refSameProp;
    const pRefOther = refOtherProp;
    const pCurSame = curSameProp / sumCur;
    const pCurOther = curOtherProp / sumCur;
    const contribSame = (pCurSame - pRefSame) * Math.log(pCurSame / pRefSame);
    const contribOther = curOther > 0 ? (pCurOther - pRefOther) * Math.log(pCurOther / pRefOther) : 0;
    const psi = Math.max(0, curOther === 0 ? 0 : contribSame + contribOther);

    const histogram: HistogramBin[] = [
      {
        label: `= ${formatBound(constantVal)}`,
        lowerBound: constantVal,
        upperBound: constantVal,
        referenceCount: refValues.length,
        currentCount: curSame,
        referencePct: 100,
        currentPct: roundTo((curSame / curValues.length) * 100, 2),
        psiContribution: roundTo(curOther === 0 ? 0 : contribSame, 6),
      },
    ];
    if (curOther > 0) {
      histogram.push({
        label: `≠ ${formatBound(constantVal)}`,
        lowerBound: null,
        upperBound: null,
        referenceCount: 0,
        currentCount: curOther,
        referencePct: 0,
        currentPct: roundTo((curOther / curValues.length) * 100, 2),
        psiContribution: roundTo(contribOther, 6),
      });
    }
    return { psi: roundTo(psi, 6), histogram };
  }

  // Derive strictly increasing interior breakpoints from reference quantiles
  const safeBins = Math.max(2, Math.min(20, Math.floor(numBins)));
  const breakpoints: number[] = [];
  for (let b = 1; b < safeBins; b += 1) {
    const q = computeQuantile(refSorted, b / safeBins);
    if (breakpoints.length === 0 || q > breakpoints[breakpoints.length - 1]) {
      breakpoints.push(q);
    }
  }

  const edges = [-Infinity, ...breakpoints, Infinity];
  const binCount = edges.length - 1;
  const refCounts = new Array<number>(binCount).fill(0);
  const curCounts = new Array<number>(binCount).fill(0);

  const assignBin = (val: number): number => {
    for (let k = 0; k < binCount; k += 1) {
      if (k === binCount - 1) return k;
      if (val <= edges[k + 1]) return k;
    }
    return binCount - 1;
  };

  for (const v of refValues) refCounts[assignBin(v)] += 1;
  for (const v of curValues) curCounts[assignBin(v)] += 1;

  // Compute smoothed probabilities
  const refRawProps = refCounts.map((c) => Math.max(EPSILON, c / refValues.length));
  const curRawProps = curCounts.map((c) => Math.max(EPSILON, c / curValues.length));
  const refSum = refRawProps.reduce((a, b) => a + b, 0);
  const curSum = curRawProps.reduce((a, b) => a + b, 0);

  let psi = 0;
  const histogram: HistogramBin[] = [];
  const overallMin = Math.min(refMin, curMin);
  const overallMax = Math.max(refMax, curMax);

  for (let k = 0; k < binCount; k += 1) {
    const pRef = refRawProps[k] / refSum;
    const pCur = curRawProps[k] / curSum;
    const contrib = (pCur - pRef) * Math.log(pCur / pRef);
    psi += contrib;

    const lower = Number.isFinite(edges[k]) ? edges[k] : overallMin;
    const upper = Number.isFinite(edges[k + 1]) ? edges[k + 1] : overallMax;
    const label =
      k === 0
        ? `≤ ${formatBound(edges[1] ?? overallMax)}`
        : k === binCount - 1
          ? `> ${formatBound(edges[k])}`
          : `${formatBound(edges[k])}–${formatBound(edges[k + 1])}`;

    histogram.push({
      label,
      lowerBound: roundTo(lower, 4),
      upperBound: roundTo(upper, 4),
      referenceCount: refCounts[k],
      currentCount: curCounts[k],
      referencePct: roundTo((refCounts[k] / refValues.length) * 100, 2),
      currentPct: roundTo((curCounts[k] / curValues.length) * 100, 2),
      psiContribution: roundTo(contrib, 6),
    });
  }

  return { psi: roundTo(Math.max(0, psi), 6), histogram };
}

/**
 * Lanczos approximation of ln(Gamma(z)) for z > 0.
 */
function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i += 1) {
    x += p[i] / (zm + i);
  }
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Upper regularized incomplete gamma function Q(a, x) = Gamma(a, x) / Gamma(a),
 * which gives the exact Chi-Square upper-tail survival probability for a = df / 2, x = chi2 / 2.
 */
export function chiSquareSurvival(chi2: number, df: number): number {
  if (df <= 0 || !Number.isFinite(chi2)) return 1;
  if (chi2 <= 0) return 1;

  const a = df / 2;
  const x = chi2 / 2;
  const gln = logGamma(a);

  if (x < a + 1) {
    // Series expansion for lower regularized gamma P(a, x), return 1 - P
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n += 1) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    const lower = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.max(0, Math.min(1, 1 - lower));
  }

  // Lentz continued fraction for upper regularized gamma Q(a, x)
  const fpMin = 1e-30;
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = 1 / (Math.abs(b) < fpMin ? fpMin : b);
  let h = d;

  for (let i = 1; i <= 200; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }

  const upper = Math.exp(-x + a * Math.log(x) - gln) * h;
  return Math.max(0, Math.min(1, upper));
}

/**
 * Chi-square test of homogeneity across a 2 x K contingency table,
 * paired with Jensen-Shannon Divergence (base 2, bounded in [0, 1]).
 */
export function analyzeCategoricalDistribution(
  refValues: string[],
  curValues: string[]
): {
  chiSquareStatistic: number;
  degreesOfFreedom: number;
  pValue: number;
  jsDivergence: number;
  categories: CategoryDistributionItem[];
  newCategories: string[];
  missingCategories: string[];
  lowExpectedWarning: boolean;
} {
  const refCounts = new Map<string, number>();
  const curCounts = new Map<string, number>();

  for (const raw of refValues) {
    const k = raw.trim();
    refCounts.set(k, (refCounts.get(k) ?? 0) + 1);
  }
  for (const raw of curValues) {
    const k = raw.trim();
    curCounts.set(k, (curCounts.get(k) ?? 0) + 1);
  }

  const allCategories = Array.from(new Set([...refCounts.keys(), ...curCounts.keys()])).sort();
  const nRef = refValues.length;
  const nCur = curValues.length;
  const total = nRef + nCur;

  const newCategories: string[] = [];
  const missingCategories: string[] = [];
  const categories: CategoryDistributionItem[] = [];

  let chi2 = 0;
  let jsd = 0;
  let lowExpectedWarning = false;

  for (const cat of allCategories) {
    const cRef = refCounts.get(cat) ?? 0;
    const cCur = curCounts.get(cat) ?? 0;
    const isNew = cRef === 0 && cCur > 0;
    const isMissing = cRef > 0 && cCur === 0;
    if (isNew) newCategories.push(cat);
    if (isMissing) missingCategories.push(cat);

    const p = nRef > 0 ? cRef / nRef : 0;
    const q = nCur > 0 ? cCur / nCur : 0;
    const m = 0.5 * (p + q);
    if (p > 0 && m > 0) jsd += 0.5 * p * Math.log2(p / m);
    if (q > 0 && m > 0) jsd += 0.5 * q * Math.log2(q / m);

    if (total > 0 && allCategories.length > 1) {
      const colTotal = cRef + cCur;
      const eRef = (nRef * colTotal) / total;
      const eCur = (nCur * colTotal) / total;
      if (eRef < 5 || eCur < 5) lowExpectedWarning = true;
      if (eRef > 0) chi2 += (cRef - eRef) ** 2 / eRef;
      if (eCur > 0) chi2 += (cCur - eCur) ** 2 / eCur;
    }

    categories.push({
      category: cat,
      referenceCount: cRef,
      currentCount: cCur,
      referencePct: nRef > 0 ? roundTo((cRef / nRef) * 100, 2) : 0,
      currentPct: nCur > 0 ? roundTo((cCur / nCur) * 100, 2) : 0,
      isNewInCurrent: isNew,
      isMissingInCurrent: isMissing,
    });
  }

  // Order categories by total frequency descending for readable charts
  categories.sort((a, b) => b.referenceCount + b.currentCount - (a.referenceCount + a.currentCount));

  const df = Math.max(0, allCategories.length - 1);
  const pValue = df > 0 ? chiSquareSurvival(chi2, df) : 1;

  return {
    chiSquareStatistic: roundTo(chi2, 6),
    degreesOfFreedom: df,
    pValue: roundTo(pValue, 8),
    jsDivergence: roundTo(Math.max(0, Math.min(1, jsd)), 6),
    categories,
    newCategories,
    missingCategories,
    lowExpectedWarning,
  };
}

/**
 * Benjamini-Hochberg False Discovery Rate correction across a list of p-values.
 * Null p-values (untested features) remain null.
 */
export function applyBenjaminiHochberg(pValues: Array<number | null>): Array<number | null> {
  const indexed: Array<{ idx: number; p: number }> = [];
  pValues.forEach((p, idx) => {
    if (p !== null && Number.isFinite(p)) {
      indexed.push({ idx, p });
    }
  });

  const m = indexed.length;
  const result: Array<number | null> = new Array(pValues.length).fill(null);
  if (m === 0) return result;

  indexed.sort((a, b) => a.p - b.p);
  const adjusted = new Array<number>(m).fill(1);
  for (let i = m - 1; i >= 0; i -= 1) {
    const rank = i + 1;
    const rawAdj = (indexed[i].p * m) / rank;
    adjusted[i] = i === m - 1 ? Math.min(1, rawAdj) : Math.min(adjusted[i + 1], Math.min(1, rawAdj));
  }

  for (let i = 0; i < m; i += 1) {
    result[indexed[i].idx] = roundTo(adjusted[i], 8);
  }
  return result;
}

function formatPExpr(label: string, p: number | null): string {
  if (p === null) return `${label} N/A`;
  if (p < 0.0001) return `${label} < 0.0001`;
  return `${label} = ${p.toFixed(4)}`;
}

export interface RunDriftOutput {
  overallStatus: OverallStatus;
  schemaChanges: SchemaChanges;
  features: FeatureDriftResult[];
  meanPsi: number | null;
  meanJsd: number | null;
  summaryText: string;
}

export function runDriftAnalysis(
  analysisId: string,
  refTable: ParsedTable,
  curTable: ParsedTable,
  customThresholds?: Partial<DriftThresholds>
): RunDriftOutput {
  const thresholds: DriftThresholds = {
    ...DEFAULT_THRESHOLDS,
    ...customThresholds,
  };

  const refColMap = new Map(refTable.columns.map((c) => [c.name, c]));
  const curColMap = new Map(curTable.columns.map((c) => [c.name, c]));

  const addedColumns = curTable.headers.filter((h) => !refColMap.has(h));
  const removedColumns = refTable.headers.filter((h) => !curColMap.has(h));
  const commonColumns = refTable.headers.filter((h) => curColMap.has(h));
  const typeMismatches: SchemaChanges['typeMismatches'] = [];

  const features: FeatureDriftResult[] = [];

  for (const colName of commonColumns) {
    const refCol = refColMap.get(colName)!;
    const curCol = curColMap.get(colName)!;
    const refRaw = refTable.rows.map((r) => String(r[colName] ?? ''));
    const curRaw = curTable.rows.map((r) => String(r[colName] ?? ''));
    const refNonMissing = refRaw.filter((v) => !isMissingValue(v));
    const curNonMissing = curRaw.filter((v) => !isMissingValue(v));

    const warnings: string[] = [];
    if (refCol.inferredType !== curCol.inferredType && !refCol.isEmpty && !curCol.isEmpty) {
      typeMismatches.push({
        column: colName,
        referenceType: refCol.inferredType,
        currentType: curCol.inferredType,
      });
      warnings.push(
        `Incompatible data types detected (${refCol.inferredType} in reference vs. ${curCol.inferredType} in current).`
      );
      features.push({
        id: `${analysisId}_${colName}`,
        analysisId,
        featureName: colName,
        featureType: refCol.inferredType,
        ksStatistic: null,
        pValue: null,
        adjustedPValue: null,
        psi: null,
        chiSquareStatistic: null,
        degreesOfFreedom: null,
        jsDivergence: null,
        statisticallySignificant: false,
        practicalMagnitude: 'none',
        driftStatus: 'error',
        referenceMissingPct: refCol.missingPct,
        currentMissingPct: curCol.missingPct,
        missingPctDelta: roundTo(curCol.missingPct - refCol.missingPct, 2),
        referenceUniqueCount: refCol.uniqueCount,
        currentUniqueCount: curCol.uniqueCount,
        newCategories: [],
        missingCategories: [],
        warnings,
        referenceSummary: null,
        currentSummary: null,
        histogram: [],
        categories: [],
        explanation: `Column "${colName}" changed inferred type from ${refCol.inferredType} to ${curCol.inferredType}, preventing direct distribution testing.`,
        suggestedAction: `Audit upstream ETL serialization for "${colName}" and enforce consistent schema typing.`,
      });
      continue;
    }

    if (refCol.isEmpty || curCol.isEmpty) {
      warnings.push(
        refCol.isEmpty && curCol.isEmpty
          ? 'Column is completely empty in both datasets.'
          : refCol.isEmpty
            ? 'Column is completely empty in reference dataset.'
            : 'Column is completely empty in current dataset.'
      );
      features.push({
        id: `${analysisId}_${colName}`,
        analysisId,
        featureName: colName,
        featureType: refCol.inferredType,
        ksStatistic: null,
        pValue: null,
        adjustedPValue: null,
        psi: null,
        chiSquareStatistic: null,
        degreesOfFreedom: null,
        jsDivergence: null,
        statisticallySignificant: false,
        practicalMagnitude: 'none',
        driftStatus: 'error',
        referenceMissingPct: refCol.missingPct,
        currentMissingPct: curCol.missingPct,
        missingPctDelta: roundTo(curCol.missingPct - refCol.missingPct, 2),
        referenceUniqueCount: refCol.uniqueCount,
        currentUniqueCount: curCol.uniqueCount,
        newCategories: [],
        missingCategories: [],
        warnings,
        referenceSummary: null,
        currentSummary: null,
        histogram: [],
        categories: [],
        explanation: `Unable to compute statistical drift for "${colName}" because one or both datasets contain no non-null values.`,
        suggestedAction: `Verify data ingestion pipelines populating "${colName}" and resolve unexpected null saturation.`,
      });
      continue;
    }

    if (refNonMissing.length < 30 || curNonMissing.length < 30) {
      warnings.push(
        `Small sample size (reference n=${refNonMissing.length}, current n=${curNonMissing.length}); asymptotic test assumptions may be weakened.`
      );
    }

    if (Math.abs(curCol.missingPct - refCol.missingPct) >= 5) {
      warnings.push(
        `Missingness shifted by ${curCol.missingPct - refCol.missingPct > 0 ? '+' : ''}${roundTo(curCol.missingPct - refCol.missingPct, 1)} percentage points.`
      );
    }

    if (refCol.inferredType === 'numerical') {
      const refNums = refNonMissing.map(parseFiniteNumber).filter((x): x is number => x !== null);
      const curNums = curNonMissing.map(parseFiniteNumber).filter((x): x is number => x !== null);

      if (refNums.length === 0 || curNums.length === 0) {
        warnings.push('No parseable numeric values remained after cleaning malformed entries.');
        features.push({
          id: `${analysisId}_${colName}`,
          analysisId,
          featureName: colName,
          featureType: 'numerical',
          ksStatistic: null,
          pValue: null,
          adjustedPValue: null,
          psi: null,
          chiSquareStatistic: null,
          degreesOfFreedom: null,
          jsDivergence: null,
          statisticallySignificant: false,
          practicalMagnitude: 'none',
          driftStatus: 'error',
          referenceMissingPct: refCol.missingPct,
          currentMissingPct: curCol.missingPct,
          missingPctDelta: roundTo(curCol.missingPct - refCol.missingPct, 2),
          referenceUniqueCount: refCol.uniqueCount,
          currentUniqueCount: curCol.uniqueCount,
          newCategories: [],
          missingCategories: [],
          warnings,
          referenceSummary: null,
          currentSummary: null,
          histogram: [],
          categories: [],
          explanation: `Unable to compute numerical drift for "${colName}" because no valid numeric entries remained after cleaning.`,
          suggestedAction: `Inspect formatting and type consistency for "${colName}" in the source CSV.`,
        });
        continue;
      }

      if (refCol.isConstant && curCol.isConstant && refNums[0] === curNums[0]) {
        warnings.push('Feature is constant with the same value in both datasets.');
      } else if (refCol.isConstant) {
        warnings.push('Reference column is constant; incoming variance or value shift detected.');
      }

      const ks = ksTestTwoSample(refNums, curNums);
      const { psi, histogram } = calculatePSI(refNums, curNums, thresholds.numBins);
      const refSummary = computeNumericSummary(refNums);
      const curSummary = computeNumericSummary(curNums);

      const practicalMagnitude: 'none' | 'moderate' | 'significant' =
        psi >= thresholds.psiCritical
          ? 'significant'
          : psi >= thresholds.psiWarning
            ? 'moderate'
            : 'none';

      features.push({
        id: `${analysisId}_${colName}`,
        analysisId,
        featureName: colName,
        featureType: 'numerical',
        ksStatistic: ks.statistic,
        pValue: ks.pValue,
        adjustedPValue: ks.pValue, // replaced below by BH if enabled
        psi,
        chiSquareStatistic: null,
        degreesOfFreedom: null,
        jsDivergence: null,
        statisticallySignificant: false, // finalized after FDR correction
        practicalMagnitude,
        driftStatus: 'normal', // finalized after FDR correction
        referenceMissingPct: refCol.missingPct,
        currentMissingPct: curCol.missingPct,
        missingPctDelta: roundTo(curCol.missingPct - refCol.missingPct, 2),
        referenceUniqueCount: refCol.uniqueCount,
        currentUniqueCount: curCol.uniqueCount,
        newCategories: [],
        missingCategories: [],
        warnings,
        referenceSummary: refSummary,
        currentSummary: curSummary,
        histogram,
        categories: [],
        explanation: '',
        suggestedAction: '',
      });
    } else {
      const cat = analyzeCategoricalDistribution(refNonMissing, curNonMissing);
      if (cat.newCategories.length > 0) {
        warnings.push(
          `${cat.newCategories.length} unseen categorical value(s) appeared in current data: ${cat.newCategories.slice(0, 5).join(', ')}.`
        );
      }
      if (cat.missingCategories.length > 0) {
        warnings.push(
          `${cat.missingCategories.length} reference category(ies) absent in current data: ${cat.missingCategories.slice(0, 5).join(', ')}.`
        );
      }
      if (cat.lowExpectedWarning) {
        warnings.push(
          'Some contingency cells have expected count < 5; pair Chi-square p-value with Jensen-Shannon divergence.'
        );
      }

      const practicalMagnitude: 'none' | 'moderate' | 'significant' =
        cat.jsDivergence >= thresholds.jsdCritical
          ? 'significant'
          : cat.jsDivergence >= thresholds.jsdWarning
            ? 'moderate'
            : 'none';

      features.push({
        id: `${analysisId}_${colName}`,
        analysisId,
        featureName: colName,
        featureType: 'categorical',
        ksStatistic: null,
        pValue: cat.pValue,
        adjustedPValue: cat.pValue,
        psi: null,
        chiSquareStatistic: cat.chiSquareStatistic,
        degreesOfFreedom: cat.degreesOfFreedom,
        jsDivergence: cat.jsDivergence,
        statisticallySignificant: false,
        practicalMagnitude,
        driftStatus: 'normal',
        referenceMissingPct: refCol.missingPct,
        currentMissingPct: curCol.missingPct,
        missingPctDelta: roundTo(curCol.missingPct - refCol.missingPct, 2),
        referenceUniqueCount: refCol.uniqueCount,
        currentUniqueCount: curCol.uniqueCount,
        newCategories: cat.newCategories,
        missingCategories: cat.missingCategories,
        warnings,
        referenceSummary: null,
        currentSummary: null,
        histogram: [],
        categories: cat.categories,
        explanation: '',
        suggestedAction: '',
      });
    }
  }

  // Multiple-testing correction (Benjamini-Hochberg FDR)
  const adjustedPValues = applyBenjaminiHochberg(features.map((f) => f.pValue));

  for (let i = 0; i < features.length; i += 1) {
    const f = features[i];
    if (f.driftStatus === 'error') continue;

    f.adjustedPValue = adjustedPValues[i];
    const effectiveP = thresholds.useFdrCorrection ? f.adjustedPValue : f.pValue;
    const alpha = f.featureType === 'numerical' ? thresholds.ksAlpha : thresholds.chiSquareAlpha;
    f.statisticallySignificant = effectiveP !== null && effectiveP < alpha;

    // Clearly distinguish statistical significance from practical magnitude
    if (f.featureType === 'numerical') {
      const psi = f.psi ?? 0;
      const ks = f.ksStatistic ?? 0;
      const refMean = f.referenceSummary?.mean;
      const curMean = f.currentSummary?.mean;
      const refStd = f.referenceSummary?.std;
      const curStd = f.currentSummary?.std;

      if (f.practicalMagnitude === 'significant' && f.statisticallySignificant) {
        f.driftStatus = 'significant';
      } else if (f.practicalMagnitude === 'significant' && !f.statisticallySignificant) {
        f.driftStatus = 'warning';
        f.warnings.push('Large PSI observed without crossing significance threshold (likely small sample size).');
      } else if (f.practicalMagnitude === 'moderate') {
        f.driftStatus = 'warning';
      } else if (f.statisticallySignificant && f.practicalMagnitude === 'none') {
        // Large samples often yield low p-values for tiny practical changes
        f.driftStatus = 'warning';
        f.warnings.push(
          'Statistically significant p-value with low practical magnitude (PSI below warning threshold).'
        );
      } else {
        f.driftStatus = 'normal';
      }

      const meanDesc =
        refMean !== null && refMean !== undefined && curMean !== null && curMean !== undefined
          ? `Mean shifted from ${refMean} to ${curMean} (${curMean - refMean >= 0 ? '+' : ''}${roundTo(curMean - refMean, 2)}).`
          : '';
      const stdDesc =
        refStd !== null && refStd !== undefined && curStd !== null && curStd !== undefined
          ? `Std dev moved from ${refStd} to ${curStd}.`
          : '';

      if (f.driftStatus === 'significant') {
        f.explanation = `Significant numerical drift detected on "${f.featureName}". KS statistic is ${ks.toFixed(3)} (${formatPExpr(thresholds.useFdrCorrection ? 'FDR q' : 'p', effectiveP)}) and PSI reached ${psi.toFixed(3)}, exceeding the ${thresholds.psiCritical} critical threshold. ${meanDesc} ${stdDesc}`.trim();
        f.suggestedAction = `Investigate upstream changes affecting "${f.featureName}", evaluate downstream model calibration, and consider retraining on recent labeled data.`;
      } else if (f.driftStatus === 'warning') {
        f.explanation =
          f.practicalMagnitude === 'none'
            ? `Statistically detectable but practically minor shift on "${f.featureName}" (KS = ${ks.toFixed(3)}, ${formatPExpr(thresholds.useFdrCorrection ? 'q' : 'p', effectiveP)}, PSI = ${psi.toFixed(3)}). ${meanDesc}`.trim()
            : `Moderate numerical shift on "${f.featureName}" (KS = ${ks.toFixed(3)}, PSI = ${psi.toFixed(3)} between ${thresholds.psiWarning} and ${thresholds.psiCritical}). ${meanDesc} ${stdDesc}`.trim();
        f.suggestedAction = `Monitor "${f.featureName}" over the next scheduled batch window before triggering model retraining.`;
      } else {
        f.explanation = `Distribution of "${f.featureName}" remains stable relative to the reference baseline (KS = ${ks.toFixed(3)}, ${formatPExpr(thresholds.useFdrCorrection ? 'q' : 'p', effectiveP)}, PSI = ${psi.toFixed(3)}).`;
        f.suggestedAction = `No intervention required. Continue automated monitoring.`;
      }
    } else {
      const jsd = f.jsDivergence ?? 0;
      const chi2 = f.chiSquareStatistic ?? 0;

      if (f.practicalMagnitude === 'significant' && f.statisticallySignificant) {
        f.driftStatus = 'significant';
      } else if (f.practicalMagnitude === 'significant' && !f.statisticallySignificant) {
        f.driftStatus = 'warning';
      } else if (f.practicalMagnitude === 'moderate') {
        f.driftStatus = 'warning';
      } else if (f.statisticallySignificant && f.practicalMagnitude === 'none') {
        f.driftStatus = 'warning';
        f.warnings.push(
          'Statistically significant Chi-square test with low Jensen-Shannon divergence (minor practical shift).'
        );
      } else {
        f.driftStatus = 'normal';
      }

      const unseenNote =
        f.newCategories.length > 0
          ? ` Detected ${f.newCategories.length} unseen category(ies): ${f.newCategories.slice(0, 4).join(', ')}.`
          : '';

      if (f.driftStatus === 'significant') {
        f.explanation = `Significant categorical shift detected on "${f.featureName}". Chi-square = ${chi2.toFixed(2)} (${formatPExpr(thresholds.useFdrCorrection ? 'FDR q' : 'p', effectiveP)}), Jensen-Shannon divergence = ${jsd.toFixed(4)} (threshold ${thresholds.jsdCritical}).${unseenNote}`;
        f.suggestedAction = `Inspect category encoding, verify incoming segment mix for "${f.featureName}", and check how unseen values are handled by the model pipeline.`;
      } else if (f.driftStatus === 'warning') {
        f.explanation =
          f.practicalMagnitude === 'none'
            ? `Chi-square test flagged a statistically significant change on "${f.featureName}" (χ² = ${chi2.toFixed(2)}, ${formatPExpr(thresholds.useFdrCorrection ? 'q' : 'p', effectiveP)}), though practical JS divergence remains low (${jsd.toFixed(4)}).${unseenNote}`
            : `Moderate categorical shift on "${f.featureName}" (χ² = ${chi2.toFixed(2)}, JSD = ${jsd.toFixed(4)}).${unseenNote}`;
        f.suggestedAction = `Review category proportions for "${f.featureName}" and watch for escalating frequency shifts in upcoming batches.`;
      } else {
        f.explanation = `Category proportions for "${f.featureName}" closely match the reference dataset (χ² = ${chi2.toFixed(2)}, ${formatPExpr(thresholds.useFdrCorrection ? 'q' : 'p', effectiveP)}, JSD = ${jsd.toFixed(4)}).`;
        f.suggestedAction = `No intervention required. Continue automated monitoring.`;
      }
    }
  }

  // Sort features: significant -> warning -> error -> normal, then by PSI/JSD desc
  const statusRank: Record<DriftStatus, number> = {
    significant: 0,
    warning: 1,
    error: 2,
    normal: 3,
  };
  features.sort((a, b) => {
    const rankDiff = statusRank[a.driftStatus] - statusRank[b.driftStatus];
    if (rankDiff !== 0) return rankDiff;
    const scoreA = a.psi ?? a.jsDivergence ?? 0;
    const scoreB = b.psi ?? b.jsDivergence ?? 0;
    return scoreB - scoreA;
  });

  const psiValues = features.map((f) => f.psi).filter((v): v is number => v !== null);
  const jsdValues = features.map((f) => f.jsDivergence).filter((v): v is number => v !== null);
  const meanPsi =
    psiValues.length > 0 ? roundTo(psiValues.reduce((a, b) => a + b, 0) / psiValues.length, 4) : null;
  const meanJsd =
    jsdValues.length > 0 ? roundTo(jsdValues.reduce((a, b) => a + b, 0) / jsdValues.length, 4) : null;

  const significantCount = features.filter((f) => f.driftStatus === 'significant').length;
  const warningCount = features.filter((f) => f.driftStatus === 'warning').length;
  const errorCount = features.filter((f) => f.driftStatus === 'error').length;

  let overallStatus: OverallStatus = 'healthy';
  if (significantCount > 0 || typeMismatches.length > 0) {
    overallStatus = 'critical';
  } else if (warningCount > 0 || errorCount > 0 || removedColumns.length > 0) {
    overallStatus = 'warning';
  }

  const schemaChanges: SchemaChanges = {
    addedColumns,
    removedColumns,
    typeMismatches,
    commonColumnsCount: commonColumns.length,
  };

  const summaryParts: string[] = [];
  if (significantCount > 0) {
    summaryParts.push(`${significantCount} feature(s) exhibit significant drift`);
  }
  if (warningCount > 0) {
    summaryParts.push(`${warningCount} feature(s) require monitoring`);
  }
  if (errorCount > 0) {
    summaryParts.push(`${errorCount} feature(s) could not be tested due to quality/type issues`);
  }
  if (removedColumns.length > 0 || addedColumns.length > 0) {
    summaryParts.push(
      `schema delta of ${addedColumns.length} added / ${removedColumns.length} removed column(s)`
    );
  }
  const summaryText =
    summaryParts.length === 0
      ? `All ${features.length} monitored features remain statistically consistent with the reference baseline.`
      : `Evaluation completed across ${features.length} common feature(s): ${summaryParts.join('; ')}.`;

  return {
    overallStatus,
    schemaChanges,
    features,
    meanPsi,
    meanJsd,
    summaryText,
  };
}
