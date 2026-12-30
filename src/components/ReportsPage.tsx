import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api } from '../api/client.ts';
import type { AnalysisSummary, GeneratedReport } from '../shared/types.ts';
import { formatDateTime, formatPVal, formatStat, statusLabel, statusTextClass } from '../utils/format.ts';

interface ReportsPageProps {
  history: AnalysisSummary[];
  initialAnalysisId: string;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function ReportsPage({ history, initialAnalysisId, onNotify }: ReportsPageProps) {
  const [selectedId, setSelectedId] = useState(initialAnalysisId || history[0]?.id || '');
  const [report, setReport] = useState<GeneratedReport | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialAnalysisId) {
      setSelectedId(initialAnalysisId);
    } else if (!selectedId && history[0]?.id) {
      setSelectedId(history[0].id);
    }
  }, [initialAnalysisId, history, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setReport(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .getReport(selectedId)
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((err) => {
        if (!cancelled) {
          onNotify(err instanceof Error ? err.message : 'Failed to load report.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, onNotify]);

  if (history.length === 0) {
    return (
      <div className="dg-card rounded-lg border-dashed px-6 py-16 text-center">
        <p className="text-base font-medium text-[#F1F5F9]">No reports available</p>
        <p className="mt-1 text-sm text-[#718096]">
          Complete a drift analysis first to generate downloadable CSV, JSON, and printable HTML reports.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <section className="no-print dg-card flex flex-wrap items-end justify-between gap-4 rounded-lg p-5">
        <div className="w-full min-w-0 flex-1 sm:max-w-lg">
          <label
            htmlFor="report-analysis-select"
            className="block text-[11px] font-medium uppercase tracking-wider text-[#A3AEC2]"
          >
            Select Analysis Run
          </label>
          <select
            id="report-analysis-select"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="dg-input mt-1.5 w-full truncate rounded-md py-2 pl-3 pr-8 text-[13px]"
          >
            {history.map((h) => (
              <option key={h.id} value={h.id}>
                {h.id} — {h.currentDatasetName} ({statusLabel(h.overallStatus)})
              </option>
            ))}
          </select>
        </div>

        {selectedId && (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={api.getReportDownloadUrl(selectedId, 'csv')}
              download
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#263247] bg-[#151E2E] px-3.5 py-2 text-[12px] font-medium text-[#F1F5F9] transition-colors hover:border-[#3B4A63] hover:bg-[#1A2536]"
            >
              <Download className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              CSV
            </a>
            <a
              href={api.getReportDownloadUrl(selectedId, 'json')}
              download
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#263247] bg-[#151E2E] px-3.5 py-2 text-[12px] font-medium text-[#F1F5F9] transition-colors hover:border-[#3B4A63] hover:bg-[#1A2536]"
            >
              <Download className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              JSON
            </a>
            <a
              href={api.getReportDownloadUrl(selectedId, 'html')}
              download
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#8B5CF6] px-3.5 py-2 text-[12px] font-medium text-white transition-colors hover:bg-[#7C3AED]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              HTML Report
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#3B4A63] bg-[#1A2536] px-3.5 py-2 text-[12px] font-medium text-[#F1F5F9] transition-colors hover:border-[#22D3EE]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
          </div>
        )}
      </section>

      {/* Report Document Preview */}
      {loading && !report ? (
        <div className="dg-card h-96 animate-pulse rounded-lg" />
      ) : report ? (
        <article className="dg-card space-y-6 rounded-lg p-6 md:p-8 print:border-0 print:bg-white print:p-0 print:text-slate-900">
          <header className="border-b border-[#263247] pb-5 print:border-slate-200">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#22D3EE] print:text-slate-500">
              DriftGuard AI · Automated Drift Report
            </p>
            <h2 className="mt-1 text-[24px] font-semibold tracking-tight text-[#F1F5F9] print:text-slate-900">
              {report.analysis.currentDatasetName}
            </h2>
            <p className="mt-1.5 text-[12px] text-[#718096] print:text-slate-600">
              Analysis ID:{' '}
              <span className="font-mono text-[#A3AEC2] print:text-slate-800">
                {report.analysis.id}
              </span>
              <span aria-hidden="true"> · </span>
              Generated {formatDateTime(report.generatedAt)}
              <span aria-hidden="true"> · </span>
              Status:{' '}
              <span className={`font-semibold ${statusTextClass(report.analysis.overallStatus)}`}>
                {statusLabel(report.analysis.overallStatus)}
              </span>
            </p>
          </header>

          {/* Dataset Metadata */}
          <section>
            <h3 className="mb-3 text-[14px] font-semibold text-[#F1F5F9] print:text-slate-900">
              Dataset Metadata
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[11px] uppercase tracking-wider text-[#718096] print:border-slate-200 print:bg-slate-100 print:text-slate-600">
                    <th className="px-3 py-2 font-medium">Role</th>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 text-right font-medium">Rows</th>
                    <th className="px-3 py-2 text-right font-medium">Cols</th>
                    <th className="px-3 py-2 text-right font-medium">Missing %</th>
                    <th className="px-3 py-2 text-right font-medium">Duplicates %</th>
                    <th className="px-3 py-2 font-medium">Origin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#263247]/70 print:divide-slate-200">
                  <tr>
                    <td className="px-3 py-2.5 font-medium text-[#22D3EE] print:text-slate-900">
                      Reference
                    </td>
                    <td className="px-3 py-2.5 text-[#F1F5F9] print:text-slate-800">
                      {report.referenceDataset?.name ?? report.analysis.referenceDatasetName}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                      {report.referenceDataset?.rowCount.toLocaleString() ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                      {report.referenceDataset?.columnCount ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                      {report.referenceDataset ? `${report.referenceDataset.missingPct}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                      {report.referenceDataset ? `${report.referenceDataset.duplicatePct}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-[#718096] print:text-slate-600">
                      {report.referenceDataset?.isSynthetic ? 'Synthetic' : 'Uploaded CSV'}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-medium text-[#8B5CF6] print:text-slate-900">
                      Current
                    </td>
                    <td className="px-3 py-2.5 text-[#F1F5F9] print:text-slate-800">
                      {report.currentDataset?.name ?? report.analysis.currentDatasetName}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                      {report.currentDataset?.rowCount.toLocaleString() ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                      {report.currentDataset?.columnCount ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                      {report.currentDataset ? `${report.currentDataset.missingPct}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                      {report.currentDataset ? `${report.currentDataset.duplicatePct}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-[#718096] print:text-slate-600">
                      {report.currentDataset?.isSynthetic ? 'Synthetic' : 'Uploaded CSV'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Findings & Actions */}
          <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="rounded-md border border-[#263247] bg-[#0C1220] p-4 print:border-slate-200 print:bg-slate-50">
              <h3 className="mb-2 text-[13px] font-semibold text-[#F1F5F9] print:text-slate-900">
                Overall Findings
              </h3>
              <ul className="list-disc space-y-1.5 pl-4 text-[13px] text-[#A3AEC2] print:text-slate-700">
                {report.overallFindings.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-md border border-[#263247] bg-[#0C1220] p-4 print:border-slate-200 print:bg-slate-50">
              <h3 className="mb-2 text-[13px] font-semibold text-[#F1F5F9] print:text-slate-900">
                Suggested Actions
              </h3>
              <ul className="list-disc space-y-1.5 pl-4 text-[13px] text-[#A3AEC2] print:text-slate-700">
                {report.suggestedActions.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </section>

          {/* Feature Statistical Results */}
          <section>
            <h3 className="mb-3 text-[14px] font-semibold text-[#F1F5F9] print:text-slate-900">
              Feature-Level Statistical Results
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[11px] uppercase tracking-wider text-[#718096] print:border-slate-200 print:bg-slate-100 print:text-slate-600">
                    <th className="px-3 py-2 font-medium">Feature</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    <th className="px-3 py-2 text-right font-medium">KS Stat</th>
                    <th className="px-3 py-2 text-right font-medium">Chi-Sq</th>
                    <th className="px-3 py-2 text-right font-medium">P-Value</th>
                    <th className="px-3 py-2 text-right font-medium">FDR q</th>
                    <th className="px-3 py-2 text-right font-medium">PSI</th>
                    <th className="px-3 py-2 text-right font-medium">JSD</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#263247]/70 print:divide-slate-200">
                  {report.features.map((f) => (
                    <tr key={f.id}>
                      <td className="px-3 py-2 font-mono font-medium text-[#F1F5F9] print:text-slate-900">
                        {f.featureName}
                      </td>
                      <td className="px-3 py-2 capitalize text-[#718096] print:text-slate-600">
                        {f.featureType}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                        {formatStat(f.ksStatistic, 4)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                        {formatStat(f.chiSquareStatistic, 2)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                        {formatPVal(f.pValue)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#A3AEC2] print:text-slate-800">
                        {formatPVal(f.adjustedPValue)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#F1F5F9] print:text-slate-900">
                        {formatStat(f.psi, 4)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#F1F5F9] print:text-slate-900">
                        {formatStat(f.jsDivergence, 4)}
                      </td>
                      <td className={`px-3 py-2 font-semibold ${statusTextClass(f.driftStatus)}`}>
                        {statusLabel(f.driftStatus)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <footer className="border-t border-[#263247] pt-4 text-[11px] text-[#718096] print:border-slate-200 print:text-slate-600">
            Thresholds applied: KS α = {report.analysis.thresholds.ksAlpha}, PSI warning ={' '}
            {report.analysis.thresholds.psiWarning} / critical ={' '}
            {report.analysis.thresholds.psiCritical}, Chi-Square α ={' '}
            {report.analysis.thresholds.chiSquareAlpha}, JSD warning ={' '}
            {report.analysis.thresholds.jsdWarning} / critical ={' '}
            {report.analysis.thresholds.jsdCritical}, Benjamini-Hochberg FDR ={' '}
            {report.analysis.thresholds.useFdrCorrection ? 'Enabled' : 'Disabled'}.
          </footer>
        </article>
      ) : null}
    </div>
  );
}
