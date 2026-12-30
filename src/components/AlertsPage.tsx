import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import type { AlertRecord, AnalysisSummary } from '../shared/types.ts';
import { formatDateTime, formatPVal, formatStat } from '../utils/format.ts';

interface AlertsPageProps {
  alerts: AlertRecord[];
  history: AnalysisSummary[];
  loading: boolean;
  onAcknowledge: (alertId: string, acknowledged: boolean) => Promise<void>;
  onOpenAnalysis: (analysisId: string, featureName?: string) => void;
}

type SeverityFilter = 'all' | 'critical' | 'warning' | 'info';
type ReadFilter = 'all' | 'unread' | 'read';

export function AlertsPage({
  alerts,
  history,
  loading,
  onAcknowledge,
  onOpenAnalysis,
}: AlertsPageProps) {
  const [filter, setFilter] = useState<SeverityFilter>('all');
  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const analysisNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of history) {
      map.set(h.id, h.currentDatasetName);
    }
    return map;
  }, [history]);

  const visible = alerts.filter((a) => {
    if (filter !== 'all' && a.severity !== filter) return false;
    if (readFilter === 'unread' && a.acknowledged) return false;
    if (readFilter === 'read' && !a.acknowledged) return false;
    return true;
  });

  const counts = {
    all: alerts.length,
    critical: alerts.filter((a) => a.severity === 'critical').length,
    warning: alerts.filter((a) => a.severity === 'warning').length,
    info: alerts.filter((a) => a.severity === 'info').length,
  };

  const unreadCount = alerts.filter((a) => !a.acknowledged).length;

  const handleToggleAck = async (alert: AlertRecord) => {
    setBusyId(alert.id);
    try {
      await onAcknowledge(alert.id, !alert.acknowledged);
    } finally {
      setBusyId(null);
    }
  };

  const severityLabel = (s: AlertRecord['severity']) => {
    if (s === 'critical') return 'Critical';
    if (s === 'warning') return 'Warning';
    return 'Informational';
  };

  const severityTextClass = (s: AlertRecord['severity']) => {
    if (s === 'critical') return 'text-[#EF4444]';
    if (s === 'warning') return 'text-[#F59E0B]';
    return 'text-[#22D3EE]';
  };

  const severityBorderAccent = (s: AlertRecord['severity']) => {
    if (s === 'critical') return 'border-l-[#EF4444]';
    if (s === 'warning') return 'border-l-[#F59E0B]';
    return 'border-l-[#22D3EE]';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-0.5 rounded-md border border-[#263247] bg-[#0C1220] p-0.5">
            {(['all', 'critical', 'warning', 'info'] as SeverityFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`whitespace-nowrap rounded px-3 py-1.5 text-[12px] font-medium capitalize transition-colors ${
                  filter === key
                    ? 'bg-[#1A2536] text-[#F1F5F9]'
                    : 'text-[#718096] hover:text-[#A3AEC2]'
                }`}
              >
                {key === 'info' ? 'Info' : key}{' '}
                <span className="font-mono text-[11px] tabular-nums opacity-80">
                  ({counts[key]})
                </span>
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by read status"
            value={readFilter}
            onChange={(e) => setReadFilter(e.target.value as ReadFilter)}
            className="dg-input rounded-md px-2.5 py-1.5 text-[12px]"
          >
            <option value="all">All states</option>
            <option value="unread">Unread ({unreadCount})</option>
            <option value="read">Acknowledged ({alerts.length - unreadCount})</option>
          </select>
        </div>

        <p className="text-[12px] text-[#718096]">
          <span className="font-mono font-medium tabular-nums text-[#F1F5F9]">{unreadCount}</span>{' '}
          unread alert{unreadCount === 1 ? '' : 's'}
        </p>
      </div>

      {loading && alerts.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="dg-card h-32 animate-pulse rounded-lg" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="dg-card rounded-lg border-dashed px-6 py-16 text-center">
          <p className="text-base font-medium text-[#F1F5F9]">No alerts match this filter</p>
          <p className="mt-1 text-sm text-[#718096]">
            Alerts are recorded automatically whenever statistical drift, data quality errors, or schema changes are detected.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((alert) => {
            const datasetName = analysisNameMap.get(alert.analysisId);
            return (
              <article
                key={alert.id}
                className={`dg-card rounded-lg border-l-2 p-5 transition-opacity ${severityBorderAccent(
                  alert.severity
                )} ${alert.acknowledged ? 'opacity-65' : ''}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#718096]">
                      {!alert.acknowledged && (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-[#8B5CF6]"
                          title="Unread"
                          aria-label="Unread"
                        />
                      )}
                      <span className={`font-semibold ${severityTextClass(alert.severity)}`}>
                        {severityLabel(alert.severity)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[#A3AEC2]">{alert.statusLabel}</span>
                      {datasetName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#A3AEC2]">{datasetName}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatDateTime(alert.createdAt)}
                      </span>
                      {alert.acknowledged && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-[#22C55E]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Read
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="mt-1.5 text-[15px] font-semibold text-[#F1F5F9]">
                      {alert.title}
                    </h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-[#A3AEC2]">
                      {alert.message}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === alert.id}
                      onClick={() => void handleToggleAck(alert)}
                      className="whitespace-nowrap rounded-md border border-[#263247] bg-[#151E2E] px-3 py-1.5 text-[12px] font-medium text-[#A3AEC2] transition-colors hover:border-[#3B4A63] hover:text-[#F1F5F9] disabled:opacity-50"
                    >
                      {alert.acknowledged ? 'Mark unread' : 'Acknowledge'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenAnalysis(
                          alert.analysisId,
                          alert.featureType !== 'schema' ? alert.featureName : undefined
                        )
                      }
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[#8B5CF6] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#7C3AED]"
                    >
                      Inspect
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#263247] pt-3.5 md:grid-cols-2">
                  <div className="flex flex-wrap gap-x-5 gap-y-2 text-[12px]">
                    <div>
                      <span className="text-[#718096]">Feature: </span>
                      <span className="font-mono font-medium text-[#F1F5F9]">
                        {alert.featureName}
                      </span>
                    </div>
                    {alert.ksStatistic !== null && (
                      <div>
                        <span className="text-[#718096]">KS: </span>
                        <span className="font-mono font-semibold tabular-nums text-[#F1F5F9]">
                          {formatStat(alert.ksStatistic, 3)}
                        </span>
                      </div>
                    )}
                    {alert.chiSquareStatistic !== null && (
                      <div>
                        <span className="text-[#718096]">χ²: </span>
                        <span className="font-mono font-semibold tabular-nums text-[#F1F5F9]">
                          {formatStat(alert.chiSquareStatistic, 2)}
                        </span>
                      </div>
                    )}
                    {alert.pValue !== null && (
                      <div>
                        <span className="text-[#718096]">p{alert.pValue < 0.0001 ? ' ' : ' = '}</span>
                        <span className="font-mono font-semibold tabular-nums text-[#F1F5F9]">
                          {formatPVal(alert.pValue)}
                        </span>
                      </div>
                    )}
                    {alert.psi !== null && (
                      <div>
                        <span className="text-[#718096]">PSI: </span>
                        <span className="font-mono font-semibold tabular-nums text-[#F1F5F9]">
                          {formatStat(alert.psi, 3)}
                        </span>
                      </div>
                    )}
                    {alert.jsDivergence !== null && (
                      <div>
                        <span className="text-[#718096]">JSD: </span>
                        <span className="font-mono font-semibold tabular-nums text-[#F1F5F9]">
                          {formatStat(alert.jsDivergence, 4)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="text-[12px] text-[#A3AEC2]">
                    <span className="font-medium text-[#F1F5F9]">Action: </span>
                    {alert.suggestedAction}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
