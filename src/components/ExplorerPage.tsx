import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { ArrowUpDown, Search } from 'lucide-react';
import type { AnalysisDetail, FeatureDriftResult } from '../shared/types.ts';
import {
  formatPVal,
  formatStat,
  statusDotClass,
  statusLabel,
  statusTextClass,
} from '../utils/format.ts';
import { ChartCanvas } from './ChartCanvas.tsx';

interface ExplorerPageProps {
  activeAnalysis: AnalysisDetail | null;
  selectedFeatureName: string;
  onSelectFeature: (name: string) => void;
}

type TypeFilter = 'all' | 'numerical' | 'categorical' | 'significant' | 'warning' | 'normal';
type SortMode = 'score' | 'pvalue' | 'name';

function scoreValue(f: FeatureDriftResult): number {
  return f.featureType === 'numerical' ? f.psi ?? -1 : f.jsDivergence ?? -1;
}

function formatPExpr(label: string, val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return `${label} = —`;
  if (val < 0.0001) return `${label} < 0.0001`;
  return `${label} = ${val.toFixed(4)}`;
}

export function ExplorerPage({
  activeAnalysis,
  selectedFeatureName,
  onSelectFeature,
}: ExplorerPageProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [sortBy, setSortBy] = useState<SortMode>('score');

  const featureList = useMemo(() => {
    const items = activeAnalysis?.features ?? [];
    const q = search.trim().toLowerCase();
    const filtered = items.filter((f) => {
      if (q && !f.featureName.toLowerCase().includes(q)) return false;
      if (filter === 'numerical') return f.featureType === 'numerical';
      if (filter === 'categorical') return f.featureType === 'categorical';
      if (filter === 'significant') return f.driftStatus === 'significant';
      if (filter === 'warning') return f.driftStatus === 'warning' || f.driftStatus === 'error';
      if (filter === 'normal') return f.driftStatus === 'normal';
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name') return a.featureName.localeCompare(b.featureName);
      if (sortBy === 'pvalue') {
        const pa = a.adjustedPValue ?? a.pValue ?? 99;
        const pb = b.adjustedPValue ?? b.pValue ?? 99;
        return pa - pb;
      }
      return scoreValue(b) - scoreValue(a);
    });
  }, [activeAnalysis, search, filter, sortBy]);

  const feature = useMemo<FeatureDriftResult | null>(() => {
    if (!activeAnalysis || activeAnalysis.features.length === 0) return null;
    return (
      activeAnalysis.features.find((f) => f.featureName === selectedFeatureName) ??
      featureList[0] ??
      activeAnalysis.features[0]
    );
  }, [activeAnalysis, selectedFeatureName, featureList]);

  const chartConfig = useMemo<ChartConfiguration<'bar'> | null>(() => {
    if (!feature) return null;
    const isNum = feature.featureType === 'numerical';
    const labels = isNum
      ? feature.histogram.map((b) => b.label)
      : feature.categories.slice(0, 12).map((c) => c.category);
    const refData = isNum
      ? feature.histogram.map((b) => b.referencePct)
      : feature.categories.slice(0, 12).map((c) => c.referencePct);
    const curData = isNum
      ? feature.histogram.map((b) => b.currentPct)
      : feature.categories.slice(0, 12).map((c) => c.currentPct);

    if (labels.length === 0) return null;

    const curBg =
      feature.driftStatus === 'significant'
        ? 'rgba(239, 68, 68, 0.72)'
        : feature.driftStatus === 'warning'
          ? 'rgba(245, 158, 11, 0.72)'
          : 'rgba(139, 92, 246, 0.72)';
    const curBorder =
      feature.driftStatus === 'significant'
        ? '#EF4444'
        : feature.driftStatus === 'warning'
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
            backgroundColor: 'rgba(34, 211, 238, 0.68)',
            borderColor: '#22D3EE',
            borderWidth: 1,
            borderRadius: 2,
          },
          {
            label: 'Current (%)',
            data: curData,
            backgroundColor: curBg,
            borderColor: curBorder,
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
            padding: 10,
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
              font: { family: isNum ? 'JetBrains Mono, monospace' : 'Inter, sans-serif', size: 10 },
              maxRotation: 35,
            },
          },
          y: {
            beginAtZero: true,
            title: {
              display: true,
              text: 'Share of records (%)',
              color: '#718096',
              font: { family: 'Inter, sans-serif', size: 11 },
            },
            border: { display: false },
            grid: { color: 'rgba(38, 50, 71, 0.7)' },
            ticks: {
              color: '#718096',
              font: { family: 'JetBrains Mono, monospace', size: 11 },
            },
          },
        },
      },
    };
  }, [feature]);

  if (!activeAnalysis || !feature) {
    return (
      <div className="dg-card rounded-lg border-dashed px-6 py-16 text-center">
        <p className="text-base font-medium text-[#F1F5F9]">No analysis selected</p>
        <p className="mt-1 text-sm text-[#718096]">
          Run a drift analysis or open a previous run from Monitoring History to explore feature distributions.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left Feature Directory */}
      <aside className="dg-card flex flex-col rounded-lg xl:sticky xl:top-24 xl:col-span-4 xl:max-h-[calc(100vh-120px)]">
        <div className="space-y-3 border-b border-[#263247] p-4">
          <div>
            <p className="text-[11px] text-[#718096]">
              Run <span className="font-mono text-[#A3AEC2]">{activeAnalysis.id}</span>
            </p>
            <p className="mt-0.5 truncate text-[13px] font-medium text-[#F1F5F9]">
              {activeAnalysis.referenceDatasetName} → {activeAnalysis.currentDatasetName}
            </p>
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
              placeholder="Search feature name..."
              aria-label="Search feature name"
              className="dg-input w-full rounded-md py-1.5 pl-8 pr-3 text-[12px]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter features"
              value={filter}
              onChange={(e) => setFilter(e.target.value as TypeFilter)}
              className="dg-input rounded-md px-2.5 py-1.5 text-[12px]"
            >
              <option value="all">All ({activeAnalysis.features.length})</option>
              <option value="significant">Drift Detected</option>
              <option value="warning">Warnings / Error</option>
              <option value="normal">Normal</option>
              <option value="numerical">Numerical</option>
              <option value="categorical">Categorical</option>
            </select>

            <div className="relative flex items-center">
              <ArrowUpDown
                className="pointer-events-none absolute left-2.5 h-3 w-3 text-[#718096]"
                aria-hidden="true"
              />
              <select
                aria-label="Sort features"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortMode)}
                className="dg-input w-full rounded-md py-1.5 pl-7 pr-2 text-[12px]"
              >
                <option value="score">Drift score</option>
                <option value="pvalue">Lowest p-val</option>
                <option value="name">Name (A–Z)</option>
              </select>
            </div>
          </div>
        </div>

        <div className="max-h-[380px] flex-1 divide-y divide-[#263247]/60 overflow-y-auto xl:max-h-none">
          {featureList.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-[#718096]">
              No features match your filter.
            </p>
          ) : (
            featureList.map((f) => {
              const active = f.featureName === feature.featureName;
              const metricLabel = f.featureType === 'numerical' ? 'PSI' : 'JSD';
              const metricVal =
                f.featureType === 'numerical'
                  ? formatStat(f.psi, 3)
                  : formatStat(f.jsDivergence, 4);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFeature(f.featureName)}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                    active
                      ? 'bg-[#1A2536] shadow-[inset_2px_0_0_#8B5CF6]'
                      : 'hover:bg-[#151E2E]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate font-mono text-[13px] font-medium text-[#F1F5F9]">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass(
                          f.driftStatus
                        )}`}
                      />
                      <span className="truncate">{f.featureName}</span>
                    </p>
                    <p className="mt-0.5 pl-3.5 text-[11px] capitalize text-[#718096]">
                      {f.featureType} · {statusLabel(f.driftStatus)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-[12px] font-semibold tabular-nums text-[#F1F5F9]">
                      {metricVal}
                    </p>
                    <p className="text-[10px] uppercase tracking-wider text-[#718096]">
                      {metricLabel}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Detail Panel */}
      <div className="space-y-6 xl:col-span-8">
        {/* Header & Key Stats */}
        <section className="dg-card rounded-lg p-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263247] pb-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider text-[#718096]">
                <span
                  className={
                    feature.featureType === 'numerical' ? 'text-[#22D3EE]' : 'text-[#8B5CF6]'
                  }
                >
                  {feature.featureType}
                </span>
                <span aria-hidden="true">·</span>
                <span>Practical magnitude: {feature.practicalMagnitude === 'none' ? 'Negligible' : feature.practicalMagnitude}</span>
              </div>
              <h2 className="mt-1 font-mono text-[22px] font-semibold text-[#F1F5F9]">
                {feature.featureName}
              </h2>
            </div>

            <span
              className={`inline-flex items-center gap-2 text-[13px] font-semibold ${statusTextClass(
                feature.driftStatus
              )}`}
            >
              <span className={`h-2 w-2 rounded-full ${statusDotClass(feature.driftStatus)}`} />
              {statusLabel(feature.driftStatus)}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-md border border-[#263247] bg-[#0C1220] p-3.5">
              <p className="text-[11px] text-[#718096]">
                {feature.featureType === 'numerical' ? 'KS Statistic' : 'Chi-Square (χ²)'}
              </p>
              <p className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[#F1F5F9]">
                {feature.featureType === 'numerical'
                  ? formatStat(feature.ksStatistic, 4)
                  : formatStat(feature.chiSquareStatistic, 2)}
              </p>
              <p className="mt-1 text-[11px] text-[#718096]">
                {feature.featureType === 'numerical'
                  ? 'Max ECDF separation'
                  : `df = ${feature.degreesOfFreedom ?? '—'}`}
              </p>
            </div>

            <div className="rounded-md border border-[#263247] bg-[#0C1220] p-3.5">
              <p className="text-[11px] text-[#718096]">Raw P-Value</p>
              <p className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[#F1F5F9]">
                {formatPVal(feature.pValue)}
              </p>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-[#718096]">
                {formatPExpr('FDR q', feature.adjustedPValue)}
              </p>
            </div>

            <div className="rounded-md border border-[#263247] bg-[#0C1220] p-3.5">
              <p className="text-[11px] text-[#718096]">
                {feature.featureType === 'numerical' ? 'PSI Score' : 'Jensen-Shannon Div.'}
              </p>
              <p className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[#F1F5F9]">
                {feature.featureType === 'numerical'
                  ? formatStat(feature.psi, 4)
                  : formatStat(feature.jsDivergence, 4)}
              </p>
              <p className="mt-1 text-[11px] text-[#718096]">
                {feature.statisticallySignificant ? 'Statistically significant' : 'Not significant'}
              </p>
            </div>

            <div className="rounded-md border border-[#263247] bg-[#0C1220] p-3.5">
              <p className="text-[11px] text-[#718096]">Missing Value Shift</p>
              <p className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[#F1F5F9]">
                {feature.missingPctDelta > 0
                  ? `+${feature.missingPctDelta}`
                  : feature.missingPctDelta}
                %
              </p>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-[#718096]">
                {feature.referenceMissingPct}% → {feature.currentMissingPct}%
              </p>
            </div>
          </div>
        </section>

        {/* Distribution Comparison Chart */}
        <section className="dg-card rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-[16px] font-semibold text-[#F1F5F9]">
              {feature.featureType === 'numerical'
                ? 'Reference vs. Current Distribution Histogram'
                : 'Reference vs. Current Category Distribution'}
            </h3>
            <p className="mt-0.5 text-[12px] text-[#718096]">
              {feature.featureType === 'numerical'
                ? 'Quantile bins derived strictly from the reference dataset for unbiased PSI comparison.'
                : 'Union of observed categories across both datasets, flagging unseen or missing values.'}
            </p>
          </div>
          {chartConfig ? (
            <ChartCanvas
              config={chartConfig}
              heightClass="h-[290px]"
              ariaLabel={`Distribution chart comparing reference and current datasets for ${feature.featureName}`}
            />
          ) : (
            <div className="flex h-[260px] items-center justify-center rounded-md border border-dashed border-[#263247] bg-[#0C1220] text-sm text-[#718096]">
              Distribution chart unavailable for this column.
            </div>
          )}
        </section>

        {/* Explanation & Missing Value Comparison */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="dg-card space-y-4 rounded-lg p-5">
            <div>
              <h3 className="text-[15px] font-semibold text-[#F1F5F9]">Interpretation</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#A3AEC2]">
                {feature.explanation}
              </p>
            </div>
            <div className="border-t border-[#263247] pt-3.5">
              <h4 className="text-[12px] font-semibold text-[#F1F5F9]">Suggested Action</h4>
              <p className="mt-1 text-[13px] leading-relaxed text-[#A3AEC2]">
                {feature.suggestedAction}
              </p>
            </div>
            {feature.warnings.length > 0 && (
              <div className="border-t border-[#263247] pt-3.5">
                <h4 className="text-[12px] font-semibold text-[#F59E0B]">Data Quality Notes</h4>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12px] text-[#A3AEC2]">
                  {feature.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="dg-card space-y-4 rounded-lg p-5">
            <h3 className="text-[15px] font-semibold text-[#F1F5F9]">
              Missingness &amp; Cardinality
            </h3>

            <div className="space-y-3 text-[12px]">
              <div>
                <div className="flex justify-between">
                  <span className="text-[#A3AEC2]">Reference missing rate</span>
                  <span className="font-mono tabular-nums text-[#22D3EE]">
                    {feature.referenceMissingPct.toFixed(2)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1A2536]">
                  <div
                    className="h-full rounded-full bg-[#22D3EE]"
                    style={{ width: `${Math.min(100, feature.referenceMissingPct)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between">
                  <span className="text-[#A3AEC2]">Current missing rate</span>
                  <span className="font-mono tabular-nums text-[#8B5CF6]">
                    {feature.currentMissingPct.toFixed(2)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1A2536]">
                  <div
                    className="h-full rounded-full bg-[#8B5CF6]"
                    style={{ width: `${Math.min(100, feature.currentMissingPct)}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-[#263247] pt-3.5 text-[12px]">
              <div>
                <p className="text-[#718096]">Ref unique values</p>
                <p className="mt-0.5 font-mono text-[16px] font-semibold tabular-nums text-[#F1F5F9]">
                  {feature.referenceUniqueCount.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[#718096]">Cur unique values</p>
                <p className="mt-0.5 font-mono text-[16px] font-semibold tabular-nums text-[#F1F5F9]">
                  {feature.currentUniqueCount.toLocaleString()}
                </p>
              </div>
            </div>

            {(feature.newCategories.length > 0 || feature.missingCategories.length > 0) && (
              <div className="space-y-1 border-t border-[#263247] pt-3 text-[12px]">
                {feature.newCategories.length > 0 && (
                  <p className="text-[#EF4444]">
                    New categories: <span className="font-mono">{feature.newCategories.join(', ')}</span>
                  </p>
                )}
                {feature.missingCategories.length > 0 && (
                  <p className="text-[#F59E0B]">
                    Missing categories:{' '}
                    <span className="font-mono">{feature.missingCategories.join(', ')}</span>
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Descriptive Statistics (Numerical) */}
        {feature.featureType === 'numerical' &&
          feature.referenceSummary &&
          feature.currentSummary && (
            <section className="dg-card rounded-lg">
              <div className="border-b border-[#263247] px-5 py-3.5">
                <h3 className="text-[15px] font-semibold text-[#F1F5F9]">
                  Descriptive Statistics Comparison
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[580px] text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[11px] uppercase tracking-wider text-[#718096]">
                      <th className="px-5 py-2.5">Dataset</th>
                      <th className="px-3 py-2.5 text-right">Mean</th>
                      <th className="px-3 py-2.5 text-right">Std Dev</th>
                      <th className="px-3 py-2.5 text-right">Min</th>
                      <th className="px-3 py-2.5 text-right">25%</th>
                      <th className="px-3 py-2.5 text-right">Median</th>
                      <th className="px-3 py-2.5 text-right">75%</th>
                      <th className="px-5 py-2.5 text-right">Max</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#263247]/70 font-mono tabular-nums text-[#A3AEC2]">
                    <tr>
                      <td className="px-5 py-3 font-sans text-[13px] font-medium text-[#22D3EE]">
                        Reference
                      </td>
                      <td className="px-3 py-3 text-right">{formatStat(feature.referenceSummary.mean, 2)}</td>
                      <td className="px-3 py-3 text-right">{formatStat(feature.referenceSummary.std, 2)}</td>
                      <td className="px-3 py-3 text-right">{formatStat(feature.referenceSummary.min, 2)}</td>
                      <td className="px-3 py-3 text-right">{formatStat(feature.referenceSummary.q25, 2)}</td>
                      <td className="px-3 py-3 text-right">{formatStat(feature.referenceSummary.median, 2)}</td>
                      <td className="px-3 py-3 text-right">{formatStat(feature.referenceSummary.q75, 2)}</td>
                      <td className="px-5 py-3 text-right">{formatStat(feature.referenceSummary.max, 2)}</td>
                    </tr>
                    <tr>
                      <td className="px-5 py-3 font-sans text-[13px] font-medium text-[#8B5CF6]">
                        Current
                      </td>
                      <td className="px-3 py-3 text-right text-[#F1F5F9]">
                        {formatStat(feature.currentSummary.mean, 2)}
                      </td>
                      <td className="px-3 py-3 text-right text-[#F1F5F9]">
                        {formatStat(feature.currentSummary.std, 2)}
                      </td>
                      <td className="px-3 py-3 text-right text-[#F1F5F9]">
                        {formatStat(feature.currentSummary.min, 2)}
                      </td>
                      <td className="px-3 py-3 text-right text-[#F1F5F9]">
                        {formatStat(feature.currentSummary.q25, 2)}
                      </td>
                      <td className="px-3 py-3 text-right text-[#F1F5F9]">
                        {formatStat(feature.currentSummary.median, 2)}
                      </td>
                      <td className="px-3 py-3 text-right text-[#F1F5F9]">
                        {formatStat(feature.currentSummary.q75, 2)}
                      </td>
                      <td className="px-5 py-3 text-right text-[#F1F5F9]">
                        {formatStat(feature.currentSummary.max, 2)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          )}

        {/* PSI Bin Contributions */}
        {feature.featureType === 'numerical' && feature.histogram.length > 0 && (
          <section className="dg-card rounded-lg">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#263247] px-5 py-3.5">
              <h3 className="text-[15px] font-semibold text-[#F1F5F9]">
                Reference-Binned PSI Contributions
              </h3>
              <span className="font-mono text-[12px] tabular-nums text-[#22D3EE]">
                Total PSI = {formatStat(feature.psi, 4)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[11px] uppercase tracking-wider text-[#718096]">
                    <th className="px-5 py-2.5">Quantile Bin</th>
                    <th className="px-4 py-2.5 text-right">Reference (%)</th>
                    <th className="px-4 py-2.5 text-right">Current (%)</th>
                    <th className="px-5 py-2.5 text-right">PSI Contribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#263247]/70 font-mono tabular-nums">
                  {feature.histogram.map((b, i) => (
                    <tr key={i} className="hover:bg-[#151E2E]/60">
                      <td className="px-5 py-2.5 text-[#F1F5F9]">{b.label}</td>
                      <td className="px-4 py-2.5 text-right text-[#A3AEC2]">
                        {b.referenceCount} ({b.referencePct.toFixed(1)}%)
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#A3AEC2]">
                        {b.currentCount} ({b.currentPct.toFixed(1)}%)
                      </td>
                      <td className="px-5 py-2.5 text-right font-semibold text-[#F1F5F9]">
                        {b.psiContribution.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Category Breakdown */}
        {feature.featureType === 'categorical' && feature.categories.length > 0 && (
          <section className="dg-card rounded-lg">
            <div className="border-b border-[#263247] px-5 py-3.5">
              <h3 className="text-[15px] font-semibold text-[#F1F5F9]">
                Category Frequency Breakdown
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[11px] uppercase tracking-wider text-[#718096]">
                    <th className="px-5 py-2.5">Category</th>
                    <th className="px-4 py-2.5 text-right">Reference (%)</th>
                    <th className="px-4 py-2.5 text-right">Current (%)</th>
                    <th className="px-5 py-2.5">Presence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#263247]/70">
                  {feature.categories.map((c) => (
                    <tr key={c.category} className="hover:bg-[#151E2E]/60">
                      <td className="px-5 py-2.5 font-medium text-[#F1F5F9]">{c.category}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2]">
                        {c.referenceCount} ({c.referencePct.toFixed(1)}%)
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2]">
                        {c.currentCount} ({c.currentPct.toFixed(1)}%)
                      </td>
                      <td className="px-5 py-2.5 text-[12px]">
                        {c.isNewInCurrent ? (
                          <span className="font-semibold text-[#EF4444]">New in current</span>
                        ) : c.isMissingInCurrent ? (
                          <span className="font-semibold text-[#F59E0B]">Missing in current</span>
                        ) : (
                          <span className="text-[#718096]">Present in both</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
