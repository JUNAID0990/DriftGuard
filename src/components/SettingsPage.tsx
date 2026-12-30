import { useState } from 'react';
import { Check, RotateCcw, Server } from 'lucide-react';
import type { DriftThresholds } from '../shared/types.ts';
import { DEFAULT_THRESHOLDS } from '../shared/types.ts';

interface SettingsPageProps {
  defaultThresholds: DriftThresholds;
  onSaveThresholds: (next: DriftThresholds) => void;
  apiConnected: boolean | null;
  engineLabel: string;
  datasetsCount: number;
  analysesCount: number;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function SettingsPage({
  defaultThresholds,
  onSaveThresholds,
  apiConnected,
  engineLabel,
  datasetsCount,
  analysesCount,
  onNotify,
}: SettingsPageProps) {
  const [draft, setDraft] = useState<DriftThresholds>(defaultThresholds);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const handleSave = () => {
    if (!Number.isFinite(draft.ksAlpha) || draft.ksAlpha < 0.001 || draft.ksAlpha > 0.25) {
      setError('KS Alpha must be between 0.001 and 0.25.');
      return;
    }
    if (!Number.isFinite(draft.chiSquareAlpha) || draft.chiSquareAlpha < 0.001 || draft.chiSquareAlpha > 0.25) {
      setError('Chi-Square Alpha must be between 0.001 and 0.25.');
      return;
    }
    if (draft.psiCritical < draft.psiWarning) {
      setError('PSI Critical must be greater than or equal to PSI Warning.');
      return;
    }
    if (draft.jsdCritical < draft.jsdWarning) {
      setError('JSD Critical must be greater than or equal to JSD Warning.');
      return;
    }
    if (draft.numBins < 4 || draft.numBins > 20) {
      setError('PSI quantile bins must be between 4 and 20.');
      return;
    }
    setError(null);
    onSaveThresholds(draft);
    setSaved(true);
    onNotify('Default monitoring thresholds saved.', 'success');
    window.setTimeout(() => setSaved(false), 1800);
  };

  const handleReset = () => {
    setDraft(DEFAULT_THRESHOLDS);
    setError(null);
    onSaveThresholds(DEFAULT_THRESHOLDS);
    onNotify('Thresholds reset to defaults.', 'success');
  };

  return (
    <div className="space-y-6">
      <section className="dg-card rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263247] pb-5">
          <div>
            <h2 className="text-[17px] font-semibold text-[#F1F5F9]">Default Statistical Thresholds</h2>
            <p className="mt-1 text-[13px] text-[#A3AEC2]">
              Applied automatically when launching new comparisons on the Drift Analysis page.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#263247] bg-[#151E2E] px-3 py-1.5 text-xs font-medium text-[#A3AEC2] transition-colors hover:border-[#3B4A63] hover:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset defaults
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#8B5CF6] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#7C3AED]"
            >
              {saved && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              {saved ? 'Saved' : 'Save defaults'}
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="set-ks-alpha" className="block text-xs font-medium text-[#A3AEC2]">
              KS Test Significance Alpha (α)
            </label>
            <input
              id="set-ks-alpha"
              type="number"
              step={0.01}
              min={0.001}
              max={0.25}
              value={draft.ksAlpha}
              onChange={(e) => setDraft({ ...draft, ksAlpha: Number(e.target.value) })}
              className="dg-input mt-1.5 w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
            />
            <p className="mt-1 text-[11px] text-[#718096]">Default: 0.05 (two-sample KS test)</p>
          </div>

          <div>
            <label htmlFor="set-chi-alpha" className="block text-xs font-medium text-[#A3AEC2]">
              Chi-Square Significance Alpha (α)
            </label>
            <input
              id="set-chi-alpha"
              type="number"
              step={0.01}
              min={0.001}
              max={0.25}
              value={draft.chiSquareAlpha}
              onChange={(e) => setDraft({ ...draft, chiSquareAlpha: Number(e.target.value) })}
              className="dg-input mt-1.5 w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
            />
            <p className="mt-1 text-[11px] text-[#718096]">Default: 0.05 (test of homogeneity)</p>
          </div>

          <div>
            <label htmlFor="set-bins" className="block text-xs font-medium text-[#A3AEC2]">
              Reference Quantile Bins (PSI)
            </label>
            <input
              id="set-bins"
              type="number"
              step={1}
              min={4}
              max={20}
              value={draft.numBins}
              onChange={(e) => setDraft({ ...draft, numBins: Math.round(Number(e.target.value)) })}
              className="dg-input mt-1.5 w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
            />
            <p className="mt-1 text-[11px] text-[#718096]">Range: 4–20 reference-derived bins</p>
          </div>

          <div>
            <label htmlFor="set-psi-warn" className="block text-xs font-medium text-[#A3AEC2]">
              PSI Warning Threshold
            </label>
            <input
              id="set-psi-warn"
              type="number"
              step={0.05}
              min={0.01}
              max={1}
              value={draft.psiWarning}
              onChange={(e) => setDraft({ ...draft, psiWarning: Number(e.target.value) })}
              className="dg-input mt-1.5 w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
            />
            <p className="mt-1 text-[11px] text-[#718096]">Moderate shift threshold (default: 0.10)</p>
          </div>

          <div>
            <label htmlFor="set-psi-crit" className="block text-xs font-medium text-[#A3AEC2]">
              PSI Critical Threshold
            </label>
            <input
              id="set-psi-crit"
              type="number"
              step={0.05}
              min={0.02}
              max={2}
              value={draft.psiCritical}
              onChange={(e) => setDraft({ ...draft, psiCritical: Number(e.target.value) })}
              className="dg-input mt-1.5 w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
            />
            <p className="mt-1 text-[11px] text-[#718096]">Significant shift threshold (default: 0.20)</p>
          </div>

          <div>
            <label htmlFor="set-jsd-warn" className="block text-xs font-medium text-[#A3AEC2]">
              JSD Warning Threshold
            </label>
            <input
              id="set-jsd-warn"
              type="number"
              step={0.01}
              min={0.005}
              max={0.9}
              value={draft.jsdWarning}
              onChange={(e) => setDraft({ ...draft, jsdWarning: Number(e.target.value) })}
              className="dg-input mt-1.5 w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
            />
            <p className="mt-1 text-[11px] text-[#718096]">Base-2 Jensen-Shannon warning (default: 0.05)</p>
          </div>

          <div>
            <label htmlFor="set-jsd-crit" className="block text-xs font-medium text-[#A3AEC2]">
              JSD Critical Threshold
            </label>
            <input
              id="set-jsd-crit"
              type="number"
              step={0.01}
              min={0.01}
              max={1}
              value={draft.jsdCritical}
              onChange={(e) => setDraft({ ...draft, jsdCritical: Number(e.target.value) })}
              className="dg-input mt-1.5 w-full rounded-md px-3 py-2 font-mono text-sm tabular-nums"
            />
            <p className="mt-1 text-[11px] text-[#718096]">Base-2 Jensen-Shannon critical (default: 0.15)</p>
          </div>

          <div className="flex items-center sm:col-span-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-md border border-[#263247] bg-[#151E2E] px-4 py-3 text-xs text-[#F1F5F9]">
              <input
                type="checkbox"
                checked={draft.useFdrCorrection}
                onChange={(e) => setDraft({ ...draft, useFdrCorrection: e.target.checked })}
                className="mt-0.5 accent-[#8B5CF6]"
              />
              <span>
                <span className="block font-medium">Enable Benjamini-Hochberg FDR Correction</span>
                <span className="mt-0.5 block text-[#A3AEC2]">
                  Controls false discovery rate across simultaneous multi-feature hypothesis tests.
                </span>
              </span>
            </label>
          </div>
        </div>

        {error && (
          <p className="mt-4 text-xs font-medium text-[#EF4444]" role="alert">
            {error}
          </p>
        )}
      </section>

      <section className="dg-card rounded-lg p-6">
        <div className="flex items-center gap-2.5 border-b border-[#263247] pb-4">
          <Server className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
          <h2 className="text-[17px] font-semibold text-[#F1F5F9]">Backend &amp; Storage</h2>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-[#718096]">Connection</dt>
            <dd className={`mt-1 font-medium ${apiConnected ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
              {apiConnected === true ? 'Connected' : apiConnected === false ? 'Offline' : 'Checking'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#718096]">Statistical Engine</dt>
            <dd className="mt-1 text-[#F1F5F9]">{engineLabel || 'DriftGuard Engine'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#718096]">Persisted Datasets</dt>
            <dd className="mt-1 font-mono tabular-nums text-[#F1F5F9]">{datasetsCount}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#718096]">Recorded Analyses</dt>
            <dd className="mt-1 font-mono tabular-nums text-[#F1F5F9]">{analysesCount}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
