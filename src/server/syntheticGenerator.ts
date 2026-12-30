import type { DriftScenario } from '../shared/types.ts';

export const SYNTHETIC_NUMERIC_FEATURES = [
  'customer_age',
  'annual_income',
  'credit_score',
  'account_tenure_months',
  'monthly_spend',
  'transactions_per_month',
] as const;

export const SYNTHETIC_CATEGORICAL_FEATURES = [
  'region',
  'subscription_tier',
  'payment_method',
] as const;

export const ALL_SYNTHETIC_FEATURES = [
  ...SYNTHETIC_NUMERIC_FEATURES,
  ...SYNTHETIC_CATEGORICAL_FEATURES,
] as const;

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(rng: () => number, mean: number, std: number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z * std;
}

function pickWeighted(rng: () => number, items: Array<{ value: string; weight: number }>): string {
  const total = items.reduce((a, b) => a + b.weight, 0);
  let r = rng() * total;
  for (const item of items) {
    r -= item.weight;
    if (r <= 0) return item.value;
  }
  return items[items.length - 1].value;
}

export interface SyntheticGenerationOptions {
  scenario: DriftScenario;
  sampleSize: number;
  strength: number; // 0.1 to 1.0
  targetFeatures: string[];
  seed?: number;
  missingRate?: number;
}

export interface GeneratedCsvPair {
  headers: string[];
  referenceRows: Array<Record<string, string>>;
  currentRows: Array<Record<string, string>>;
  referenceCsv: string;
  currentCsv: string;
  scenarioLabel: string;
}

export function rowsToCsv(headers: string[], rows: Array<Record<string, string>>): string {
  const escapeCell = (v: string): string => {
    if (/[",\n\r]/.test(v)) {
      return `"${v.replace(/"/g, '""')}"`;
    }
    return v;
  };
  const lines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCell(String(row[h] ?? ''))).join(','));
  }
  return lines.join('\n') + '\n';
}

const SCENARIO_LABELS: Record<DriftScenario, string> = {
  none: 'No Drift (Stable Baseline)',
  mean_shift: 'Mean Shift',
  variance_shift: 'Variance Shift',
  sudden_change: 'Sudden Distribution Change',
  categorical_shift: 'Categorical Distribution Change',
};

export function generateSyntheticDatasetPair(opts: SyntheticGenerationOptions): GeneratedCsvPair {
  const n = Math.max(80, Math.min(5000, Math.floor(opts.sampleSize)));
  const strength = Math.max(0.1, Math.min(1.0, opts.strength));
  const missingRate = Math.max(0, Math.min(0.15, opts.missingRate ?? 0.015));
  const baseSeed = opts.seed ?? Math.floor(Date.now() % 1000000);
  const rngRef = createRng(baseSeed);
  const rngCur = createRng(baseSeed + 7919);

  const selected = new Set(opts.targetFeatures.length > 0 ? opts.targetFeatures : ['customer_age', 'monthly_spend']);
  const headers: string[] = [...ALL_SYNTHETIC_FEATURES];

  const makeBaselineRow = (rng: () => number): Record<string, string> => {
    const age = Math.round(Math.max(18, Math.min(82, randNormal(rng, 36, 9))));
    const income = Math.round(Math.max(22000, Math.min(220000, randNormal(rng, 68000, 18000))));
    const creditScore = Math.round(Math.max(350, Math.min(850, randNormal(rng, 695, 55))));
    const tenure = Math.round(Math.max(1, Math.min(120, randNormal(rng, 28, 12))));
    const spend = Math.max(25, Math.min(4000, randNormal(rng, 420, 125)));
    const txCount = Math.round(Math.max(1, Math.min(90, randNormal(rng, 18, 6))));

    const region = pickWeighted(rng, [
      { value: 'North', weight: 0.32 },
      { value: 'South', weight: 0.28 },
      { value: 'East', weight: 0.22 },
      { value: 'West', weight: 0.18 },
    ]);
    const tier = pickWeighted(rng, [
      { value: 'Standard', weight: 0.55 },
      { value: 'Plus', weight: 0.30 },
      { value: 'Enterprise', weight: 0.15 },
    ]);
    const payment = pickWeighted(rng, [
      { value: 'Card', weight: 0.52 },
      { value: 'Bank Transfer', weight: 0.28 },
      { value: 'Digital Wallet', weight: 0.20 },
    ]);

    return {
      customer_age: String(age),
      annual_income: String(income),
      credit_score: String(creditScore),
      account_tenure_months: String(tenure),
      monthly_spend: spend.toFixed(2),
      transactions_per_month: String(txCount),
      region,
      subscription_tier: tier,
      payment_method: payment,
    };
  };

  const applyMissing = (rng: () => number, row: Record<string, string>, rate: number): Record<string, string> => {
    const out = { ...row };
    for (const h of headers) {
      if (rng() < rate) {
        out[h] = '';
      }
    }
    return out;
  };

  const referenceRows: Array<Record<string, string>> = [];
  for (let i = 0; i < n; i += 1) {
    referenceRows.push(applyMissing(rngRef, makeBaselineRow(rngRef), missingRate));
  }

  // Add realistic ~1% duplicates to reference for data quality telemetry
  const dupCount = Math.max(1, Math.floor(n * 0.01));
  for (let d = 0; d < dupCount; d += 1) {
    referenceRows.push({ ...referenceRows[d % referenceRows.length] });
  }

  const currentRows: Array<Record<string, string>> = [];
  for (let i = 0; i < n; i += 1) {
    const row = makeBaselineRow(rngCur);

    if (opts.scenario === 'mean_shift') {
      if (selected.has('customer_age')) {
        const val = Number(row.customer_age) + Math.round(16 * strength);
        row.customer_age = String(Math.min(88, val));
      }
      if (selected.has('annual_income')) {
        row.annual_income = String(Math.round(Number(row.annual_income) + 28000 * strength));
      }
      if (selected.has('credit_score')) {
        row.credit_score = String(Math.max(320, Math.round(Number(row.credit_score) - 85 * strength)));
      }
      if (selected.has('account_tenure_months')) {
        row.account_tenure_months = String(Math.max(1, Math.round(Number(row.account_tenure_months) - 14 * strength)));
      }
      if (selected.has('monthly_spend')) {
        row.monthly_spend = Math.max(20, Number(row.monthly_spend) + 260 * strength).toFixed(2);
      }
      if (selected.has('transactions_per_month')) {
        row.transactions_per_month = String(Math.max(1, Math.round(Number(row.transactions_per_month) + 12 * strength)));
      }
    } else if (opts.scenario === 'variance_shift') {
      const mult = 1 + 2.4 * strength;
      if (selected.has('customer_age')) {
        row.customer_age = String(Math.round(Math.max(18, Math.min(90, 36 + (Number(row.customer_age) - 36) * mult))));
      }
      if (selected.has('annual_income')) {
        row.annual_income = String(Math.round(Math.max(15000, 68000 + (Number(row.annual_income) - 68000) * mult)));
      }
      if (selected.has('credit_score')) {
        row.credit_score = String(Math.round(Math.max(300, Math.min(850, 695 + (Number(row.credit_score) - 695) * mult))));
      }
      if (selected.has('account_tenure_months')) {
        row.account_tenure_months = String(Math.round(Math.max(1, Math.min(180, 28 + (Number(row.account_tenure_months) - 28) * mult))));
      }
      if (selected.has('monthly_spend')) {
        row.monthly_spend = Math.max(10, 420 + (Number(row.monthly_spend) - 420) * mult).toFixed(2);
      }
      if (selected.has('transactions_per_month')) {
        row.transactions_per_month = String(Math.round(Math.max(1, Math.min(120, 18 + (Number(row.transactions_per_month) - 18) * mult))));
      }
    } else if (opts.scenario === 'sudden_change') {
      // Bimodal regime jump starting halfway through the incoming batch
      const isPostRegime = i >= Math.floor(n * 0.35);
      if (isPostRegime) {
        if (selected.has('customer_age')) {
          row.customer_age = String(Math.round(Math.max(18, Math.min(85, randNormal(rngCur, 36 + 22 * strength, 6)))));
        }
        if (selected.has('annual_income')) {
          row.annual_income = String(Math.round(Math.max(18000, randNormal(rngCur, 68000 + 48000 * strength, 14000))));
        }
        if (selected.has('credit_score')) {
          row.credit_score = String(Math.round(Math.max(320, Math.min(850, randNormal(rngCur, 695 - 125 * strength, 42)))));
        }
        if (selected.has('account_tenure_months')) {
          row.account_tenure_months = String(Math.round(Math.max(1, randNormal(rngCur, 8, 4))));
        }
        if (selected.has('monthly_spend')) {
          row.monthly_spend = Math.max(25, randNormal(rngCur, 420 + 480 * strength, 95)).toFixed(2);
        }
        if (selected.has('transactions_per_month')) {
          row.transactions_per_month = String(Math.round(Math.max(1, randNormal(rngCur, 18 + 24 * strength, 5))));
        }
      }
    } else if (opts.scenario === 'categorical_shift') {
      if (selected.has('region')) {
        row.region = pickWeighted(rngCur, [
          { value: 'North', weight: Math.max(0.05, 0.32 - 0.24 * strength) },
          { value: 'South', weight: 0.16 },
          { value: 'East', weight: 0.14 },
          { value: 'West', weight: 0.25 + 0.18 * strength },
          { value: 'International', weight: 0.05 + 0.30 * strength }, // Unseen category
        ]);
      }
      if (selected.has('subscription_tier')) {
        row.subscription_tier = pickWeighted(rngCur, [
          { value: 'Standard', weight: Math.max(0.12, 0.55 - 0.4 * strength) },
          { value: 'Plus', weight: 0.25 },
          { value: 'Enterprise', weight: 0.20 + 0.25 * strength },
          { value: 'Trial', weight: 0.05 + 0.2 * strength },
        ]);
      }
      if (selected.has('payment_method')) {
        row.payment_method = pickWeighted(rngCur, [
          { value: 'Card', weight: Math.max(0.12, 0.52 - 0.36 * strength) },
          { value: 'Bank Transfer', weight: 0.2 },
          { value: 'Digital Wallet', weight: 0.28 + 0.36 * strength },
          { value: 'Crypto Invoice', weight: 0.04 + 0.14 * strength },
        ]);
      }
    }

    currentRows.push(
      applyMissing(rngCur, row, opts.scenario === 'sudden_change' ? missingRate * (1 + strength * 2.5) : missingRate)
    );
  }

  return {
    headers,
    referenceRows,
    currentRows,
    referenceCsv: rowsToCsv(headers, referenceRows),
    currentCsv: rowsToCsv(headers, currentRows),
    scenarioLabel: SCENARIO_LABELS[opts.scenario],
  };
}
