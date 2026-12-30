import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Database,
  Minus,
  PlusCircle,
  ShieldCheck,
} from 'lucide-react';
import type { AnalysisDetail, FeatureDriftResult, OverviewMetrics } from '../shared/types.ts';
import {
  formatDateTime,
  formatShortDate,
  formatStat,
  statusDotClass,
  statusLabel,
  statusTextClass,
} from '../utils/format.ts';
import { ChartCanvas } from './ChartCanvas.tsx';

interface OverviewPageProps {
  metrics: OverviewMetrics | null;
  activeAnalysis: AnalysisDetail | null;
  periodRuns: 'all' | '7' | '3';
  loading: boolean;
  onNavigate: (
    page: 'datasets' | 'analysis' | 'alerts' | 'history' | 'reports',
    analysisId?: string
  ) => void;
  onInspectFeature: (featureName: string) => void;
}

function featureRankScore(f: FeatureDriftResult): number {
  if (f.featureType === 'numerical') return f.psi ?? 0;
  // Scale JSD [0, 1] onto comparable visual bar scale against PSI warning/critical
  return f.jsDivergence ?? 0;
}

function featureRankDisplay(f: FeatureDriftResult): { metric: string; value: string; ratio: number } {
  if (f.featureType === 'numerical') {
    const val = f.psi ?? 0;
    return {
      metric: 'PSI',
      value: formatStat(f.psi, 3),
      ratio: Math.min(100, Math.max(2, (val / 0.35) * 100)),
    };
  }
  const val = f.jsDivergence ?? 0;
  return {
    metric: 'JSD',
    value: formatStat(f.jsDivergence, 4),
    ratio: Math.min(100, Math.max(2, (val / 0.3) * 100)),
  };
}

export function OverviewPage({
  metrics,
  activeAnalysis,
  periodRuns,
  loading,
  onNavigate,
  onInspectFeature,
}: OverviewPageProps) {
  const [trendMode, setTrendMode] = useState<'counts' | 'psi'>('counts');

  const filteredTimeline = useMemo(() => {
    const all = metrics?.historyTimeline ?? [];
    if (periodRuns === '7') return all.slice(-7);
    if (periodRuns === '3') return all.slice(-3);
    return all;
  }, [metrics, periodRuns]);

  const driftDelta = useMemo(() => {
    const all = metrics?.historyTimeline ?? [];
    if (all.length < 2) return null;
    const prev = all[all.length - 2].driftedCount;
    const curr = all[all.length - 1].driftedCount;
    return curr - prev;
  }, [metrics]);

  const psiDelta = useMemo(() => {
    const all = metrics?.historyTimeline ?? [];
    if (all.length < 2) return null;
    const prev = all[all.length - 2].meanPsi;
    const curr = all[all.length - 1].meanPsi;
    if (!Number.isFinite(prev) || !Number.isFinite(curr)) return null;
    return curr - prev;
  }, [metrics]);

  const trendBarConfig = useMemo<ChartConfiguration<'bar'>>(() => {
    return {
      type: 'bar',
      data: {
        labels: filteredTimeline.map(
          (item) => `${item.label} · ${formatShortDate(item.date)}`
        ),
        datasets: [
          {
            label: 'Drift Detected',
            data: filteredTimeline.map((i) => i.driftedCount),
            backgroundColor: '#EF4444',
            hoverBackgroundColor: '#F87171',
            borderRadius: 3,
            maxBarThickness: 40,
          },
          {
            label: 'Warning',
            data: filteredTimeline.map((i) => i.warningCount),
            backgroundColor: '#F59E0B',
            hoverBackgroundColor: '#FBBF24',
            borderRadius: 3,
            maxBarThickness: 40,
          },
          {
            label: 'Healthy',
            data: filteredTimeline.map((i) => i.healthyCount),
            backgroundColor: '#22C55E',
            hoverBackgroundColor: '#4ADE80',
            borderRadius: 3,
            maxBarThickness: 40,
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
              usePointStyle: true,
              pointStyle: 'rectRounded',
              color: '#A3AEC2',
              font: { family: 'Inter, sans-serif', size: 11 },
              padding: 14,
            },
          },
          tooltip: {
            mode: 'index',
            intersect: false,
            backgroundColor: '#1A2536',
            titleColor: '#F1F5F9',
            bodyColor: '#A3AEC2',
            borderColor: '#3B4A63',
            borderWidth: 1,
            padding: 10,
            titleFont: { family: 'Inter, sans-serif', size: 12, weight: 'bold' },
            bodyFont: { family: 'JetBrains Mono, monospace', size: 11 },
          },
        },
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            border: { color: '#263247' },
            ticks: {
              color: '#718096',
              font: { family: 'Inter, sans-serif', size: 11 },
              maxRotation: 0,
              autoSkip: true,
            },
          },
          y: {
            stacked: true,
            beginAtZero: true,
            border: { display: false },
            ticks: {
              stepSize: 1,
              color: '#718096',
              font: { family: 'JetBrains Mono, monospace', size: 11 },
            },
            grid: { color: 'rgba(38, 50, 71, 0.7)' },
          },
        },
      },
    };
  }, [filteredTimeline]);

  const trendPsiConfig = useMemo<ChartConfiguration<'line'>>(() => {
    return {
      type: 'line',
      data: {
        labels: filteredTimeline.map(
          (item) => `${item.label} · ${formatShortDate(item.date)}`
        ),
        datasets: [
          {
            label: 'Mean PSI',
            data: filteredTimeline.map((i) => Number(i.meanPsi.toFixed(4))),
            borderColor: '#22D3EE',
            backgroundColor: 'rgba(34, 211, 238, 0.12)',
            pointBackgroundColor: '#0C1220',
            pointBorderColor: '#22D3EE',
            pointBorderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6,
            borderWidth: 2,
            fill: true,
            tension: 0.3,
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
              usePointStyle: true,
              pointStyle: 'circle',
              color: '#A3AEC2',
              font: { family: 'Inter, sans-serif', size: 11 },
              padding: 14,
            },
          },
          tooltip: {
            backgroundColor: '#1A2536',
            titleColor: '#F1F5F9',
            bodyColor: '#22D3EE',
            borderColor: '#3B4A63',
            borderWidth: 1,
            padding: 10,
            titleFont: { family: 'Inter, sans-serif', size: 12, weight: 'bold' },
            bodyFont: { family: 'JetBrains Mono, monospace', size: 11 },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { color: '#263247' },
            ticks: {
              color: '#718096',
              font: { family: 'Inter, sans-serif', size: 11 },
            },
          },
          y: {
            beginAtZero: true,
            border: { display: false },
            ticks: {
              color: '#718096',
              font: { family: 'JetBrains Mono, monospace', size: 11 },
            },
            grid: { color: 'rgba(38, 50, 71, 0.7)' },
          },
        },
      },
    };
  }, [filteredTimeline]);

  const distributionConfig = useMemo<ChartConfiguration<'doughnut'>>(() => {
    const dist = metrics?.featureDistribution ?? {
      healthy: 0,
      warning: 0,
      significant: 0,
      error: 0,
    };
    const total = dist.healthy + dist.warning + dist.significant + dist.error;
    return {
      type: 'doughnut',
      data: {
        labels: ['Healthy', 'Warning', 'Drift Detected', 'Data Error'],
        datasets: [
          {
            data: total > 0 ? [dist.healthy, dist.warning, dist.significant, dist.error] : [1],
            backgroundColor:
              total > 0 ? ['#22C55E', '#F59E0B', '#EF4444', '#718096'] : ['#1A2536'],
            borderWidth: 2,
            borderColor: '#111827',
            hoverOffset: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '72%',
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            enabled: total > 0,
            backgroundColor: '#1A2536',
            titleColor: '#F1F5F9',
            bodyColor: '#A3AEC2',
            borderColor: '#3B4A63',
            borderWidth: 1,
            padding: 10,
            bodyFont: { family: 'JetBrains Mono, monospace', size: 11 },
          },
        },
      },
    };
  }, [metrics]);

  const rankedFeatures = useMemo(() => {
    if (!activeAnalysis?.features) return [];
    return [...activeAnalysis.features]
      .sort((a, b) => {
        const statusOrder = { significant: 3, warning: 2, error: 1, normal: 0 };
        const diff = statusOrder[b.driftStatus] - statusOrder[a.driftStatus];
        if (diff !== 0) return diff;
        return featureRankScore(b) - featureRankScore(a);
      })
      .slice(0, 7);
  }, [activeAnalysis]);

  if (loading && !metrics) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="dg-card h-28 animate-pulse rounded-lg" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="dg-card h-80 animate-pulse rounded-lg xl:col-span-8" />
          <div className="dg-card h-80 animate-pulse rounded-lg xl:col-span-4" />
        </div>
      </div>
    );
  }

  const latest = metrics?.latestAnalysis ?? null;
  const dist = metrics?.featureDistribution ?? { healthy: 0, warning: 0, significant: 0, error: 0 };
  const distTotal = dist.healthy + dist.warning + dist.significant + dist.error;

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('datasets')}
          className="dg-card dg-card-interactive group rounded-lg p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#A3AEC2]">Total Datasets</span>
            <Database
              className="h-4 w-4 text-[#718096] transition-colors group-hover:text-[#22D3EE]"
              aria-hidden="true"
            />
          </div>
          <p className="mt-3 font-mono text-[32px] font-semibold leading-none tracking-tight tabular-nums text-[#F1F5F9]">
            {metrics?.totalDatasets ?? 0}
          </p>
          <p className="mt-2.5 text-[12px] text-[#718096]">
            Reference &amp; current CSV snapshots
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="dg-card dg-card-interactive group rounded-lg p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#A3AEC2]">Analyses Performed</span>
            <Activity
              className="h-4 w-4 text-[#718096] transition-colors group-hover:text-[#8B5CF6]"
              aria-hidden="true"
            />
          </div>
          <p className="mt-3 font-mono text-[32px] font-semibold leading-none tracking-tight tabular-nums text-[#F1F5F9]">
            {metrics?.totalAnalyses ?? 0}
          </p>
          <div className="mt-2.5 flex items-center gap-1.5 text-[12px] text-[#718096]">
            {psiDelta !== null ? (
              <>
                {psiDelta > 0 ? (
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#EF4444]" aria-hidden="true" />
                ) : psiDelta < 0 ? (
                  <ArrowDownRight className="h-3.5 w-3.5 text-[#22C55E]" aria-hidden="true" />
                ) : (
                  <Minus className="h-3.5 w-3.5 text-[#718096]" aria-hidden="true" />
                )}
                <span className="font-mono tabular-nums text-[#A3AEC2]">
                  {psiDelta > 0 ? '+' : ''}
                  {psiDelta.toFixed(3)}
                </span>
                <span>mean PSI vs prior run</span>
              </>
            ) : (
              <span>{metrics?.totalMonitoredFeatures ?? 0} features in latest run</span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('analysis')}
          className="dg-card dg-card-interactive group rounded-lg p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#A3AEC2]">Drifted Features</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                (metrics?.driftedFeatures ?? 0) > 0 ? 'text-[#EF4444]' : 'text-[#718096]'
              }`}
              aria-hidden="true"
            />
          </div>
          <p
            className={`mt-3 font-mono text-[32px] font-semibold leading-none tracking-tight tabular-nums ${
              (metrics?.driftedFeatures ?? 0) > 0 ? 'text-[#EF4444]' : 'text-[#F1F5F9]'
            }`}
          >
            {metrics?.driftedFeatures ?? 0}
          </p>
          <div className="mt-2.5 flex items-center gap-1.5 text-[12px] text-[#718096]">
            {driftDelta !== null ? (
              <>
                {driftDelta > 0 ? (
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#EF4444]" aria-hidden="true" />
                ) : driftDelta < 0 ? (
                  <ArrowDownRight className="h-3.5 w-3.5 text-[#22C55E]" aria-hidden="true" />
                ) : (
                  <Minus className="h-3.5 w-3.5 text-[#718096]" aria-hidden="true" />
                )}
                <span className="font-mono tabular-nums text-[#A3AEC2]">
                  {driftDelta > 0 ? `+${driftDelta}` : driftDelta}
                </span>
                <span>vs previous run · {metrics?.warningFeatures ?? 0} warn</span>
              </>
            ) : (
              <span>{metrics?.warningFeatures ?? 0} warnings in latest run</span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('alerts')}
          className="dg-card dg-card-interactive group rounded-lg p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#A3AEC2]">Active Alerts</span>
            <Bell
              className={`h-4 w-4 ${
                (metrics?.criticalAlerts ?? 0) > 0
                  ? 'text-[#F59E0B]'
                  : 'text-[#718096] group-hover:text-[#F59E0B]'
              }`}
              aria-hidden="true"
            />
          </div>
          <p className="mt-3 font-mono text-[32px] font-semibold leading-none tracking-tight tabular-nums text-[#F1F5F9]">
            {metrics?.openAlerts ?? 0}
          </p>
          <p className="mt-2.5 text-[12px] text-[#718096]">
            <span
              className={
                (metrics?.criticalAlerts ?? 0) > 0
                  ? 'font-mono tabular-nums text-[#EF4444]'
                  : 'font-mono tabular-nums text-[#A3AEC2]'
              }
            >
              {metrics?.criticalAlerts ?? 0}
            </span>{' '}
            critical unacknowledged
          </p>
        </button>
      </div>

      {/* Primary Visualization Row */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="dg-card rounded-lg p-5 xl:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold tracking-tight text-[#F1F5F9]">
                Drift Monitoring Trend
              </h2>
              <p className="mt-0.5 text-[12px] text-[#718096]">
                {trendMode === 'counts'
                  ? 'Feature classifications per statistical evaluation run'
                  : 'Average Population Stability Index (PSI) across numerical features'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="inline-flex rounded-md border border-[#263247] bg-[#0C1220] p-0.5">
                <button
                  type="button"
                  onClick={() => setTrendMode('counts')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    trendMode === 'counts'
                      ? 'bg-[#1A2536] text-[#F1F5F9]'
                      : 'text-[#718096] hover:text-[#A3AEC2]'
                  }`}
                >
                  Counts
                </button>
                <button
                  type="button"
                  onClick={() => setTrendMode('psi')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    trendMode === 'psi'
                      ? 'bg-[#1A2536] text-[#F1F5F9]'
                      : 'text-[#718096] hover:text-[#A3AEC2]'
                  }`}
                >
                  Mean PSI
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium text-[#22D3EE] transition-colors hover:text-[#67E8F9]"
              >
                History
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {filteredTimeline.length > 0 ? (
            trendMode === 'counts' ? (
              <ChartCanvas
                config={trendBarConfig}
                heightClass="h-[270px]"
                ariaLabel="Stacked bar chart of feature drift statuses over analysis runs"
              />
            ) : (
              <ChartCanvas
                config={trendPsiConfig}
                heightClass="h-[270px]"
                ariaLabel="Line chart showing mean PSI trend over analysis runs"
              />
            )
          ) : (
            <div className="flex h-[270px] flex-col items-center justify-center rounded-md border border-dashed border-[#263247] bg-[#0C1220] px-6 text-center">
              <p className="text-sm font-medium text-[#F1F5F9]">No analysis history yet</p>
              <p className="mt-1 max-w-sm text-xs text-[#718096]">
                Upload reference and current CSV datasets or generate a synthetic pair to start monitoring.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('datasets')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#8B5CF6] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#7C3AED]"
              >
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Add datasets
              </button>
            </div>
          )}
        </section>

        <section className="dg-card flex flex-col rounded-lg p-5 xl:col-span-4">
          <div className="mb-3">
            <h2 className="text-[16px] font-semibold tracking-tight text-[#F1F5F9]">
              Drift Distribution
            </h2>
            <p className="mt-0.5 text-[12px] text-[#718096]">
              Latest evaluation breakdown across columns
            </p>
          </div>

          <div className="relative mx-auto my-2 flex h-[196px] w-full max-w-[220px] items-center justify-center">
            <ChartCanvas
              config={distributionConfig}
              heightClass="h-[196px]"
              ariaLabel="Doughnut chart showing healthy, warning, drifted, and error features"
            />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-mono text-[26px] font-semibold leading-none tabular-nums text-[#F1F5F9]">
                {distTotal > 0 ? metrics?.systemHealthScore ?? 0 : '—'}
                {distTotal > 0 && <span className="text-sm text-[#718096]">%</span>}
              </span>
              <span className="mt-1 text-[11px] text-[#718096]">Health Score</span>
            </div>
          </div>

          <div className="mt-auto grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#263247] pt-3.5 text-[12px]">
            {[
              { label: 'Healthy', count: dist.healthy, color: 'bg-[#22C55E]' },
              { label: 'Warning', count: dist.warning, color: 'bg-[#F59E0B]' },
              { label: 'Drift Detected', count: dist.significant, color: 'bg-[#EF4444]' },
              { label: 'Data Error', count: dist.error, color: 'bg-[#718096]' },
            ].map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 text-[#A3AEC2]">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${item.color}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="font-mono font-medium tabular-nums text-[#F1F5F9]">
                  {item.count}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Bottom Analytical Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Feature Drift Ranking */}
        <section className="dg-card rounded-lg xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#263247] px-5 py-4">
            <div>
              <h2 className="text-[16px] font-semibold tracking-tight text-[#F1F5F9]">
                Feature Drift Ranking
              </h2>
              <p className="mt-0.5 text-[12px] text-[#718096]">
                {activeAnalysis
                  ? `Highest-shift columns in ${activeAnalysis.currentDatasetName}`
                  : 'Run an analysis to rank feature stability'}
              </p>
            </div>
            {activeAnalysis && (
              <button
                type="button"
                onClick={() => onNavigate('analysis', activeAnalysis.id)}
                className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium text-[#22D3EE] transition-colors hover:text-[#67E8F9]"
              >
                Full table
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {rankedFeatures.length > 0 ? (
            <div className="divide-y divide-[#263247]/70">
              {rankedFeatures.map((f) => {
                const display = featureRankDisplay(f);
                const barColor =
                  f.driftStatus === 'significant'
                    ? 'bg-[#EF4444]'
                    : f.driftStatus === 'warning'
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#22C55E]';
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onInspectFeature(f.featureName)}
                    className="grid w-full grid-cols-12 items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-[#151E2E]"
                  >
                    <div className="col-span-5 min-w-0">
                      <p className="truncate font-mono text-[13px] font-medium text-[#F1F5F9]">
                        {f.featureName}
                      </p>
                      <p className="mt-0.5 text-[11px] capitalize text-[#718096]">
                        {f.featureType} · {statusLabel(f.driftStatus)}
                      </p>
                    </div>
                    <div className="col-span-4">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1A2536]">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${display.ratio}%` }}
                        />
                      </div>
                    </div>
                    <div className="col-span-3 text-right">
                      <p className="font-mono text-[12px] font-semibold tabular-nums text-[#F1F5F9]">
                        {display.value}
                      </p>
                      <p className="text-[10px] uppercase tracking-wider text-[#718096]">
                        {display.metric}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="px-5 py-12 text-center text-sm text-[#718096]">
              No feature evaluations available yet.
            </div>
          )}
        </section>

        {/* System Health + Recent Activity */}
        <div className="flex flex-col gap-6 xl:col-span-5">
          <section className="dg-card rounded-lg p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#263247] bg-[#151E2E]">
                  <ShieldCheck
                    className={`h-4 w-4 ${statusTextClass(
                      metrics?.systemHealthStatus ?? 'no_data'
                    )}`}
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-[#F1F5F9]">System Health</h2>
                  <p className={`text-[12px] font-medium ${statusTextClass(metrics?.systemHealthStatus ?? 'no_data')}`}>
                    {statusLabel(metrics?.systemHealthStatus ?? 'no_data')}
                  </p>
                </div>
              </div>
              {latest && (
                <button
                  type="button"
                  onClick={() => onNavigate('reports', latest.id)}
                  className="whitespace-nowrap rounded-md border border-[#263247] bg-[#151E2E] px-2.5 py-1 text-[11px] font-medium text-[#A3AEC2] transition-colors hover:border-[#3B4A63] hover:text-[#F1F5F9]"
                >
                  View report
                </button>
              )}
            </div>

            {latest ? (
              <div className="mt-4 space-y-3 border-t border-[#263247] pt-3.5 text-[12px]">
                <div className="grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] text-[#718096]">Reference</p>
                    <p
                      title={latest.referenceDatasetName}
                      className="mt-0.5 truncate font-medium text-[#F1F5F9]"
                    >
                      {latest.referenceDatasetName}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-[#718096]">Current</p>
                    <p
                      title={latest.currentDatasetName}
                      className="mt-0.5 truncate font-medium text-[#F1F5F9]"
                    >
                      {latest.currentDatasetName}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3 border-t border-[#263247]/70 pt-3">
                  <div>
                    <p className="text-[11px] text-[#718096]">Mean PSI</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#F1F5F9]">
                      {formatStat(latest.meanPsi, 4)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#718096]">Mean JSD</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#F1F5F9]">
                      {formatStat(latest.meanJsd, 4)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#718096]">FDR</p>
                    <p className="mt-0.5 font-medium text-[#F1F5F9]">
                      {latest.thresholds.useFdrCorrection ? 'BH Active' : 'Off'}
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-[#718096]">
                  Latest run <span className="font-mono text-[#A3AEC2]">{latest.id}</span> ·{' '}
                  {formatDateTime(latest.createdAt)}
                </p>
              </div>
            ) : (
              <p className="mt-4 border-t border-[#263247] pt-3 text-xs text-[#718096]">
                Run your first drift analysis to compute system health.
              </p>
            )}
          </section>

          <section className="dg-card flex-1 rounded-lg p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-[#F1F5F9]">Recent Activity</h2>
              <button
                type="button"
                onClick={() => onNavigate('alerts')}
                className="whitespace-nowrap text-[12px] font-medium text-[#22D3EE] transition-colors hover:text-[#67E8F9]"
              >
                Alerts
              </button>
            </div>

            {metrics && metrics.recentActivity.length > 0 ? (
              <ul className="divide-y divide-[#263247]/70">
                {metrics.recentActivity.slice(0, 5).map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                          item.status === 'uploaded' ? 'bg-[#3B82F6]' : statusDotClass(item.status)
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-[#F1F5F9]">
                          {item.title}
                        </p>
                        <p className="truncate text-[11px] text-[#718096]">{item.detail}</p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#718096]">
                      {formatShortDate(item.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-xs text-[#718096]">No monitoring activity yet.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
