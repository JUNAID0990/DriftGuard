import { useEffect, useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Play,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AnalysisDetail,
  DatasetMetadata,
  DriftThresholds,
  FeatureDriftResult,
} from '../shared/types.ts';
import {
  formatDateTime,
  formatPVal,
  formatStat,
  statusDotClass,
  statusLabel,
  statusTextClass,
} from '../utils/format.ts';
import { ChartCanvas } from './ChartCanvas.tsx';

interface AnalysisPageProps {
  datasets: DatasetMetadata[];
  activeAnalysis: AnalysisDetail | null;
  defaultThresholds: DriftThresholds;
  selectedRefId: string;
  selectedCurId: string;
  onSelectRefId: (id: string) => void;
  onSelectCurId: (id: string) => void;
  onRunAnalysis: (thresholds: DriftThresholds) => Promise<void>;
  running: boolean;
  onInspectFeature: (featureName: string) => void;
}

type FeatureFilter = 'all' | 'drift' | 'warning' | 'normal' | 'numerical' | 'categorical';

export function AnalysisPage({
  datasets,
  activeAnalysis,
  defaultThresholds,
  selectedRefId,
  selectedCurId,
  onSelectRefId,
  onSelectCurId,
  onRunAnalysis,
  running,
  onInspectFeature,
}: AnalysisPageProps) {
  const [filter, setFilter] = useState<FeatureFilter>('all');
  const [search, setSearch] = useState('');
  const [showThresholds, setShowThresholds] = useState(false);
  const [thresholds, setThresholds] = useState<DriftThresholds>(defaultThresholds);
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [previewFeatureName, setPreviewFeatureName] = useState<string>('');

  useEffect(() => {
    setThresholds(defaultThresholds);
  }, [defaultThresholds]);

  useEffect(() => {
    if (!activeAnalysis || activeAnalysis.features.length === 0) {
      setPreviewFeatureName('');
      return;
    }
    setPreviewFeatureName((prev) => {
      if (prev && activeAnalysis.features.some((f) => f.featureName === prev)) return prev;
      const firstDrift = activeAnalysis.features.find((f) => f.driftStatus === 'significant');
      return firstDrift?.featureName ?? activeAnalysis.features[0].featureName;
    });
  }, [activeAnalysis]);

  const handleRun = async () => {
    if (
      !Number.isFinite(thresholds.ksAlpha) ||
      thresholds.ksAlpha < 0.001 ||
      thresholds.ksAlpha > 0.25
    ) {
      setThresholdError('KS Alpha must be between 0.001 and 0.25.');
      setShowThresholds(true);
      return;
    }
    if (thresholds.psiCritical < thresholds.psiWarning) {
      setThresholdError('PSI Critical must be greater than or equal to PSI Warning.');
      setShowThresholds(true);
      return;
    }
    if (thresholds.jsdCritical < thresholds.jsdWarning) {
      setThresholdError('JSD Critical must be greater than or equal to JSD Warning.');
      setShowThresholds(true);
      return;
    }
    if (thresholds.numBins < 4 || thresholds.numBins > 20) {
      setThresholdError('Histogram bins must be between 4 and 20.');
      setShowThresholds(true);
      return;
    }
    setThresholdError(null);
    await onRunAnalysis(thresholds);
  };

  const filteredFeatures = useMemo<FeatureDriftResult[]>(() => {
    const list = activeAnalysis?.features ?? [];
    const query = search.trim().toLowerCase();
    return list.filter((f) => {
      if (query && !f.featureName.toLowerCase().includes(query)) return false;
      if (filter === 'drift') return f.driftStatus === 'significant';
      if (filter === 'warning') return f.driftStatus === 'warning' || f.driftStatus === 'error';
      if (filter === 'normal') return f.driftStatus === 'normal';
      if (filter === 'numerical') return f.featureType === 'numerical';
      if (filter === 'categorical') return f.featureType === 'categorical';
      return true;
    });
  }, [activeAnalysis, filter, search]);

  const previewFeature = useMemo<FeatureDriftResult | null>(() => {
    if (!activeAnalysis || activeAnalysis.features.length === 0) return null;
    return (
      activeAnalysis.features.find((f) => f.featureName === previewFeatureName) ??
      filteredFeatures[0] ??
      activeAnalysis.features[0]
    );
  }, [activeAnalysis, previewFeatureName, filteredFeatures]);

  const previewChartConfig = useMemo<ChartConfiguration<'bar'> | null>(() => {
    if (!previewFeature) return null;
    const isNum = previewFeature.featureType === 'numerical';
    const labels = isNum
      ? previewFeature.histogram.map((b) => b.label)
      : previewFeature.categories.slice(0, 8).map((c) => c.category);
    const refData = isNum
      ? previewFeature.histogram.map((b) => b.referencePct)
      : previewFeature.categories.slice(0, 8).map((c) => c.referencePct);
    const curData = isNum
      ? previewFeature.histogram.map((b) => b.currentPct)
      : previewFeature.categories.slice(0, 8).map((c) => c.currentPct);

    if (labels.length === 0) return null;

    const curColor =
      previewFeature.driftStatus === 'significant'
        ? '#EF4444'
        : previewFeature.driftStatus === 'warning'
          ? '#F59E0B'
          : '#8B5CF6';

    return {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Reference (%)',
            data: refData,
            backgroundColor: 'rgba(34, 211, 238, 0.7)',
            borderColor: '#22D3EE',
            borderWidth: 1,
            borderRadius: 2,
          },
          {
            label: 'Current (%)',
            data: curData,
            backgroundColor:
              previewFeature.driftStatus === 'significant'
                ? 'rgba(239, 68, 68, 0.75)'
                : previewFeature.driftStatus === 'warning'
                  ? 'rgba(245, 158, 11, 0.75)'
                  : 'rgba(139, 92, 246, 0.75)',
            borderColor: curColor,
            borderWidth: 1,
            borderRadius: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: {
              boxWidth: 8,
              boxHeight: 8,
              color: '#A3AEC2',
              font: { family: 'Inter, sans-serif', size: 11 },
            },
          },
          tooltip: {
            backgroundColor: '#1A2536',
            titleColor: '#F1F5F9',
            bodyColor: '#A3AEC2',
            borderColor: '#3B4A63',
            borderWidth: 1,
            bodyFont: { family: 'JetBrains Mono, monospace', size: 11 },
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(2)}%`,
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { color: '#263247' },
            ticks: {
              color: '#718096',
              font: { family: 'JetBrains Mono, monospace', size: 9 },
              maxRotation: 35,
            },
          },
          y: {
            beginAtZero: true,
            border: { display: false },
            grid: { color: 'rgba(38, 50, 71, 0.7)' },
            ticks: {
              color: '#718096',
              font: { family: 'JetBrains Mono, monospace', size: 10 },
            },
          },
        },
      },
    };
  }, [previewFeature]);

  const refOptions = useMemo(
    () =>
      [...datasets].sort(
        (a, b) => (a.role === 'reference' ? -1 : 1) - (b.role === 'reference' ? -1 : 1)
      ),
    [datasets]
  );
  const curOptions = useMemo(
    () =>
      [...datasets].sort(
        (a, b) => (a.role === 'current' ? -1 : 1) - (b.role === 'current' ? -1 : 1)
      ),
    [datasets]
  );

  const filterTabs: Array<{ id: FeatureFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'drift', label: 'Drift' },
    { id: 'warning', label: 'Warnings' },
    { id: 'normal', label: 'Normal' },
    { id: 'numerical', label: 'Numerical' },
    { id: 'categorical', label: 'Categorical' },
  ];

  const handleSwapDatasets = () => {
    if (!selectedRefId && !selectedCurId) return;
    const prevRef = selectedRefId;
    onSelectRefId(selectedCurId);
    onSelectCurId(prevRef);
  };

  return (
    <div className="space-y-6">
      {/* Split Dataset Selector & Run Bar */}
      <section className="dg-card rounded-lg p-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-4">
            <label
              htmlFor="ref-dataset-select"
              className="block text-[11px] font-medium uppercase tracking-wider text-[#22D3EE]"
            >
              Reference Baseline
            </label>
            <select
              id="ref-dataset-select"
              value={selectedRefId}
              onChange={(e) => onSelectRefId(e.target.value)}
              className="dg-input mt-1.5 w-full truncate rounded-md py-2 pl-3 pr-8 text-[13px]"
            >
              <option value="">Select reference dataset</option>
              {refOptions.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name} ({ds.rowCount.toLocaleString()} rows)
                </option>
              ))}
            </select>
          </div>

          <div className="hidden justify-center lg:col-span-1 lg:flex">
            <button
              type="button"
              onClick={handleSwapDatasets}
              title="Swap reference and current datasets"
              aria-label="Swap reference and current datasets"
              className="rounded-md border border-[#263247] bg-[#151E2E] p-2 text-[#A3AEC2] transition-colors hover:border-[#3B4A63] hover:text-[#F1F5F9]"
            >
              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="lg:col-span-4">
            <label
              htmlFor="cur-dataset-select"
              className="block text-[11px] font-medium uppercase tracking-wider text-[#8B5CF6]"
            >
              Current Batch
            </label>
            <select
              id="cur-dataset-select"
              value={selectedCurId}
              onChange={(e) => onSelectCurId(e.target.value)}
              className="dg-input mt-1.5 w-full truncate rounded-md py-2 pl-3 pr-8 text-[13px]"
            >
              <option value="">Select current dataset</option>
              {curOptions.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name} ({ds.rowCount.toLocaleString()} rows)
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 lg:col-span-3 lg:justify-end">
            <button
              type="button"
              onClick={() => setShowThresholds((prev) => !prev)}
              aria-expanded={showThresholds}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-2 text-[12px] font-medium transition-colors ${
                showThresholds
                  ? 'border-[#8B5CF6]/60 bg-[#1A2536] text-[#F1F5F9]'
                  : 'border-[#263247] bg-[#151E2E] text-[#A3AEC2] hover:border-[#3B4A63] hover:text-[#F1F5F9]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Thresholds
            </button>
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={running || !selectedRefId || !selectedCurId}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#8B5CF6] px-4 py-2 text-[12px] font-medium text-white shadow-[0_0_20px_rgba(139,92,246,0.28)] transition-colors hover:bg-[#7C3AED] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {running ? 'Running...' : 'Run Analysis'}
            </button>
          </div>
        </div>

        {selectedRefId && selectedRefId === selectedCurId && (
          <p className="mt-3 flex items-center gap-1.5 text-[12px] text-[#F59E0B]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            The same dataset is selected for both Reference and Current (expected KS = 0, PSI = 0).
          </p>
        )}

        {showThresholds && (
          <div className="mt-5 space-y-3 border-t border-[#263247] pt-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-7">
              <div>
                <label htmlFor="th-ks" className="block text-[11px] text-[#A3AEC2]">
                  KS Alpha (α)
                </label>
                <input
                  id="th-ks"
                  type="number"
                  step={0.01}
                  min={0.001}
                  max={0.25}
                  value={thresholds.ksAlpha}
                  onChange={(e) => setThresholds({ ...thresholds, ksAlpha: Number(e.target.value) })}
                  className="dg-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="th-psi-warn" className="block text-[11px] text-[#A3AEC2]">
                  PSI Warning
                </label>
                <input
                  id="th-psi-warn"
                  type="number"
                  step={0.05}
                  min={0.01}
                  max={1}
                  value={thresholds.psiWarning}
                  onChange={(e) =>
                    setThresholds({ ...thresholds, psiWarning: Number(e.target.value) })
                  }
                  className="dg-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="th-psi-crit" className="block text-[11px] text-[#A3AEC2]">
                  PSI Critical
                </label>
                <input
                  id="th-psi-crit"
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={2}
                  value={thresholds.psiCritical}
                  onChange={(e) =>
                    setThresholds({ ...thresholds, psiCritical: Number(e.target.value) })
                  }
                  className="dg-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="th-jsd-warn" className="block text-[11px] text-[#A3AEC2]">
                  JSD Warning
                </label>
                <input
                  id="th-jsd-warn"
                  type="number"
                  step={0.01}
                  min={0.005}
                  max={0.9}
                  value={thresholds.jsdWarning}
                  onChange={(e) =>
                    setThresholds({ ...thresholds, jsdWarning: Number(e.target.value) })
                  }
                  className="dg-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="th-jsd-crit" className="block text-[11px] text-[#A3AEC2]">
                  JSD Critical
                </label>
                <input
                  id="th-jsd-crit"
                  type="number"
                  step={0.01}
                  min={0.01}
                  max={1}
                  value={thresholds.jsdCritical}
                  onChange={(e) =>
                    setThresholds({ ...thresholds, jsdCritical: Number(e.target.value) })
                  }
                  className="dg-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="th-bins" className="block text-[11px] text-[#A3AEC2]">
                  PSI Bins
                </label>
                <input
                  id="th-bins"
                  type="number"
                  step={1}
                  min={4}
                  max={20}
                  value={thresholds.numBins}
                  onChange={(e) =>
                    setThresholds({ ...thresholds, numBins: Math.round(Number(e.target.value)) })
                  }
                  className="dg-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div className="flex flex-col justify-end">
                <label className="flex cursor-pointer items-center gap-2 py-1.5 text-[12px] text-[#A3AEC2]">
                  <input
                    type="checkbox"
                    checked={thresholds.useFdrCorrection}
                    onChange={(e) =>
                      setThresholds({ ...thresholds, useFdrCorrection: e.target.checked })
                    }
                    className="accent-[#8B5CF6]"
                  />
                  <span>BH-FDR</span>
                </label>
              </div>
            </div>
            {thresholdError && (
              <p className="text-[12px] font-medium text-[#EF4444]" role="alert">
                {thresholdError}
              </p>
            )}
          </div>
        )}

        {running && (
          <div className="mt-4">
            <div className="h-1 w-full overflow-hidden rounded-full bg-[#1A2536]">
              <div className="h-full w-2/3 animate-pulse bg-gradient-to-r from-[#22D3EE] to-[#8B5CF6]" />
            </div>
            <p className="mt-1.5 text-[12px] text-[#718096]">
              Running KS two-sample tests, reference-binned PSI, Chi-Square, and Jensen-Shannon divergence...
            </p>
          </div>
        )}
      </section>

      {activeAnalysis ? (
        <>
          {/* Summary Strip */}
          <section className="dg-card rounded-lg p-5">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="min-w-0 max-w-3xl">
                <p className="text-[11px] text-[#718096]">
                  <span className="font-mono text-[#A3AEC2]">{activeAnalysis.id}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{formatDateTime(activeAnalysis.createdAt)}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="text-[#A3AEC2]">
                    {activeAnalysis.referenceDatasetName} vs {activeAnalysis.currentDatasetName}
                  </span>
                </p>
                <h2 className="mt-1.5 flex items-center gap-2 text-[18px] font-semibold text-[#F1F5F9]">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${statusDotClass(
                      activeAnalysis.overallStatus
                    )}`}
                  />
                  <span>Overall Status:</span>
                  <span className={statusTextClass(activeAnalysis.overallStatus)}>
                    {statusLabel(activeAnalysis.overallStatus)}
                  </span>
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#A3AEC2]">
                  {activeAnalysis.summaryText}
                </p>
              </div>

              <div className="flex items-center gap-6 border-t border-[#263247] pt-3 sm:border-t-0 sm:pt-0">
                <div>
                  <p className="text-[11px] text-[#718096]">Significant</p>
                  <p className="font-mono text-[22px] font-semibold tabular-nums text-[#EF4444]">
                    {activeAnalysis.driftedFeaturesCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#718096]">Warnings</p>
                  <p className="font-mono text-[22px] font-semibold tabular-nums text-[#F59E0B]">
                    {activeAnalysis.warningFeaturesCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#718096]">Healthy</p>
                  <p className="font-mono text-[22px] font-semibold tabular-nums text-[#22C55E]">
                    {activeAnalysis.healthyFeaturesCount}
                  </p>
                </div>
                <div className="border-l border-[#263247] pl-5">
                  <p className="text-[11px] text-[#718096]">Mean PSI</p>
                  <p className="font-mono text-[22px] font-semibold tabular-nums text-[#F1F5F9]">
                    {formatStat(activeAnalysis.meanPsi, 3)}
                  </p>
                </div>
              </div>
            </div>

            {(activeAnalysis.schemaChanges.addedColumns.length > 0 ||
              activeAnalysis.schemaChanges.removedColumns.length > 0 ||
              activeAnalysis.schemaChanges.typeMismatches.length > 0) && (
              <div className="mt-4 border-t border-[#263247] pt-3 text-[12px] text-[#F59E0B]">
                <strong className="font-semibold">Schema changes detected:</strong>{' '}
                {activeAnalysis.schemaChanges.addedColumns.length > 0 &&
                  `Added [${activeAnalysis.schemaChanges.addedColumns.join(', ')}] `}
                {activeAnalysis.schemaChanges.removedColumns.length > 0 &&
                  `Removed [${activeAnalysis.schemaChanges.removedColumns.join(', ')}] `}
                {activeAnalysis.schemaChanges.typeMismatches.length > 0 &&
                  `Type mismatches [${activeAnalysis.schemaChanges.typeMismatches
                    .map((m) => `${m.column}: ${m.referenceType}→${m.currentType}`)
                    .join(', ')}]`}
              </div>
            )}
          </section>

          {/* Split Comparison Workspace */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Feature Table */}
            <section className="dg-card flex flex-col rounded-lg xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#263247] px-4 py-3">
                <div className="flex flex-wrap items-center gap-0.5 rounded-md border border-[#263247] bg-[#0C1220] p-0.5">
                  {filterTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilter(tab.id)}
                      className={`whitespace-nowrap rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        filter === tab.id
                          ? 'bg-[#1A2536] text-[#F1F5F9]'
                          : 'text-[#718096] hover:text-[#A3AEC2]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#718096]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter columns..."
                    aria-label="Search features"
                    className="dg-input w-44 rounded-md py-1.5 pl-8 pr-3 text-[12px]"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[11px] font-medium uppercase tracking-wider text-[#718096]">
                      <th className="px-4 py-2.5">Feature</th>
                      <th className="px-3 py-2.5 text-right">KS / χ²</th>
                      <th className="px-3 py-2.5 text-right">
                        {activeAnalysis.thresholds.useFdrCorrection ? 'FDR q' : 'P-value'}
                      </th>
                      <th className="px-3 py-2.5 text-right">PSI / JSD</th>
                      <th className="px-4 py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#263247]/70">
                    {filteredFeatures.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-xs text-[#718096]">
                          No features match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredFeatures.map((f) => {
                        const effectiveP = activeAnalysis.thresholds.useFdrCorrection
                          ? f.adjustedPValue
                          : f.pValue;
                        const isSelected = previewFeature?.featureName === f.featureName;
                        return (
                          <tr
                            key={f.id}
                            onClick={() => setPreviewFeatureName(f.featureName)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[#1A2536] shadow-[inset_2px_0_0_#8B5CF6]'
                                : 'hover:bg-[#151E2E]'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <p className="font-mono text-[13px] font-medium text-[#F1F5F9]">
                                {f.featureName}
                              </p>
                              <p className="text-[11px] capitalize text-[#718096]">
                                {f.featureType}
                                {f.warnings.length > 0 ? ' · data warning' : ''}
                              </p>
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-[12px] tabular-nums text-[#A3AEC2]">
                              {f.featureType === 'numerical'
                                ? formatStat(f.ksStatistic, 3)
                                : f.chiSquareStatistic !== null
                                  ? `χ² ${formatStat(f.chiSquareStatistic, 2)}`
                                  : '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-[12px] tabular-nums text-[#A3AEC2]">
                              {formatPVal(effectiveP)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-[12px] font-medium tabular-nums text-[#F1F5F9]">
                              {f.featureType === 'numerical'
                                ? formatStat(f.psi, 3)
                                : f.jsDivergence !== null
                                  ? formatStat(f.jsDivergence, 4)
                                  : '—'}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <span
                                className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold ${statusTextClass(
                                  f.driftStatus
                                )}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${statusDotClass(
                                    f.driftStatus
                                  )}`}
                                />
                                {statusLabel(f.driftStatus)}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Inline Comparison Preview Panel */}
            <aside className="dg-card flex flex-col rounded-lg p-5 xl:sticky xl:top-24 xl:col-span-5 xl:self-start">
              {previewFeature ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-wider text-[#718096]">
                        Selected Feature · {previewFeature.featureType}
                      </p>
                      <h3 className="mt-1 truncate font-mono text-[17px] font-semibold text-[#F1F5F9]">
                        {previewFeature.featureName}
                      </h3>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 text-[12px] font-semibold ${statusTextClass(
                        previewFeature.driftStatus
                      )}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${statusDotClass(
                          previewFeature.driftStatus
                        )}`}
                      />
                      {statusLabel(previewFeature.driftStatus)}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-2">
                    <div className="rounded-md border border-[#263247] bg-[#0C1220] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wider text-[#718096]">
                        {previewFeature.featureType === 'numerical' ? 'PSI' : 'JSD'}
                      </p>
                      <p className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-[#F1F5F9]">
                        {previewFeature.featureType === 'numerical'
                          ? formatStat(previewFeature.psi, 4)
                          : formatStat(previewFeature.jsDivergence, 4)}
                      </p>
                    </div>
                    <div className="rounded-md border border-[#263247] bg-[#0C1220] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wider text-[#718096]">
                        Missing Δ
                      </p>
                      <p className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-[#F1F5F9]">
                        {previewFeature.missingPctDelta > 0
                          ? `+${previewFeature.missingPctDelta}`
                          : previewFeature.missingPctDelta}
                        %
                      </p>
                    </div>
                  </div>

                  <div className="mt-4">
                    {previewChartConfig ? (
                      <ChartCanvas
                        config={previewChartConfig}
                        heightClass="h-[220px]"
                        ariaLabel={`Distribution comparison for ${previewFeature.featureName}`}
                      />
                    ) : (
                      <div className="flex h-[220px] items-center justify-center rounded-md border border-dashed border-[#263247] bg-[#0C1220] text-xs text-[#718096]">
                        Distribution chart unavailable.
                      </div>
                    )}
                  </div>

                  <p className="mt-4 border-t border-[#263247] pt-3.5 text-[12px] leading-relaxed text-[#A3AEC2]">
                    {previewFeature.explanation}
                  </p>

                  <button
                    type="button"
                    onClick={() => onInspectFeature(previewFeature.featureName)}
                    className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#3B4A63] bg-[#151E2E] px-4 py-2 text-[12px] font-medium text-[#F1F5F9] transition-colors hover:border-[#8B5CF6] hover:bg-[#1A2536]"
                  >
                    Open in Feature Explorer
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : (
                <p className="py-12 text-center text-xs text-[#718096]">
                  Select a feature row to compare distributions.
                </p>
              )}
            </aside>
          </div>
        </>
      ) : (
        <div className="dg-card rounded-lg border-dashed px-6 py-16 text-center">
          <p className="text-base font-medium text-[#F1F5F9]">
            Select two datasets and click Run Analysis
          </p>
          <p className="mt-1 text-sm text-[#718096]">
            Statistical test scores (KS, PSI, Chi-Square, and Jensen-Shannon divergence) will appear here.
          </p>
        </div>
      )}
    </div>
  );
}
