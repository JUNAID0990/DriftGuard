import { ArrowRight, FileText } from 'lucide-react';
import type { AnalysisSummary } from '../shared/types.ts';
import {
  formatDateTime,
  formatStat,
  statusDotClass,
  statusLabel,
  statusTextClass,
} from '../utils/format.ts';

interface HistoryPageProps {
  history: AnalysisSummary[];
  loading: boolean;
  onOpenAnalysis: (analysisId: string) => void;
  onOpenReport: (analysisId: string) => void;
}

export function HistoryPage({
  history,
  loading,
  onOpenAnalysis,
  onOpenReport,
}: HistoryPageProps) {
  return (
    <section className="dg-card rounded-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#263247] px-5 py-4">
        <div>
          <h2 className="text-[16px] font-semibold text-[#F1F5F9]">Monitoring Timeline</h2>
          <p className="mt-0.5 text-[12px] text-[#718096]">
            All persisted statistical drift evaluations stored in SQLite
          </p>
        </div>
        <p className="font-mono text-[12px] tabular-nums text-[#718096]">
          {history.length} run{history.length === 1 ? '' : 's'}
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[11px] font-medium uppercase tracking-wider text-[#718096]">
              <th className="px-5 py-3">Analysis ID</th>
              <th className="px-4 py-3">Reference Dataset</th>
              <th className="px-4 py-3">Current Dataset</th>
              <th className="px-4 py-3 text-right">Drifted / Total</th>
              <th className="px-4 py-3 text-right">Mean PSI</th>
              <th className="px-4 py-3 text-right">Mean JSD</th>
              <th className="px-4 py-3">Recorded At</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#263247]/70">
            {loading && history.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-5 py-10 text-center text-sm text-[#718096]">
                  Loading monitoring history...
                </td>
              </tr>
            ) : history.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-5 py-10 text-center text-sm text-[#718096]">
                  No completed analyses yet.
                </td>
              </tr>
            ) : (
              history.map((item) => (
                <tr key={item.id} className="transition-colors hover:bg-[#151E2E]">
                  <td className="px-5 py-3 font-mono text-[12px] font-medium text-[#A3AEC2]">
                    {item.id}
                  </td>
                  <td className="px-4 py-3">
                    <p className="max-w-[190px] truncate text-[#F1F5F9]">
                      {item.referenceDatasetName}
                    </p>
                    {item.referenceIsSynthetic && (
                      <span className="text-[11px] text-[#22D3EE]">Synthetic</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <p className="max-w-[190px] truncate text-[#F1F5F9]">
                      {item.currentDatasetName}
                    </p>
                    {item.currentIsSynthetic && (
                      <span className="text-[11px] text-[#8B5CF6]">Synthetic</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[12px] tabular-nums text-[#A3AEC2]">
                    <span
                      className={
                        item.driftedFeaturesCount > 0 ? 'font-semibold text-[#EF4444]' : 'text-[#F1F5F9]'
                      }
                    >
                      {item.driftedFeaturesCount}
                    </span>{' '}
                    / {item.totalFeatures}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[12px] tabular-nums text-[#F1F5F9]">
                    {formatStat(item.meanPsi, 4)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[12px] tabular-nums text-[#A3AEC2]">
                    {formatStat(item.meanJsd, 4)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-[#718096]">
                    {formatDateTime(item.createdAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[12px] font-semibold ${statusTextClass(
                        item.overallStatus
                      )}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${statusDotClass(item.overallStatus)}`}
                      />
                      {statusLabel(item.overallStatus)}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenReport(item.id)}
                        className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium text-[#A3AEC2] transition-colors hover:text-[#F1F5F9]"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        Report
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAnalysis(item.id)}
                        className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium text-[#22D3EE] transition-colors hover:text-[#67E8F9]"
                      >
                        Open
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
