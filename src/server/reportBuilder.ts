import type { AnalysisDetail, GeneratedReport } from '../shared/types.ts';

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(raw: unknown): string {
  const s = String(raw ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildJsonReport(detail: AnalysisDetail): GeneratedReport {
  const drifted = detail.features.filter((f) => f.driftStatus === 'significant');
  const warnings = detail.features.filter((f) => f.driftStatus === 'warning');
  const errors = detail.features.filter((f) => f.driftStatus === 'error');

  const overallFindings: string[] = [
    detail.summaryText,
    `Overall monitoring status classified as ${detail.overallStatus.toUpperCase()}.`,
  ];

  if (detail.meanPsi !== null) {
    overallFindings.push(
      `Average numerical Population Stability Index (PSI) across evaluated features: ${detail.meanPsi.toFixed(4)}.`
    );
  }
  if (detail.meanJsd !== null) {
    overallFindings.push(
      `Average categorical Jensen-Shannon divergence (JSD): ${detail.meanJsd.toFixed(4)}.`
    );
  }
  if (drifted.length > 0) {
    overallFindings.push(
      `Significant drift detected in: ${drifted.map((f) => f.featureName).join(', ')}.`
    );
  }
  if (detail.schemaChanges.addedColumns.length > 0 || detail.schemaChanges.removedColumns.length > 0) {
    overallFindings.push(
      `Schema changes observed — added: ${detail.schemaChanges.addedColumns.join(', ') || 'none'}; removed: ${detail.schemaChanges.removedColumns.join(', ') || 'none'}.`
    );
  }

  const suggestedActions: string[] = [];
  if (drifted.length > 0) {
    suggestedActions.push(
      `Prioritize root-cause analysis on ${drifted.map((f) => f.featureName).join(', ')} to separate data pipeline bugs from genuine population shifts.`
    );
    suggestedActions.push(
      'Evaluate downstream model accuracy on labeled holdout data and schedule recalibration or retraining if performance degraded.'
    );
  }
  if (warnings.length > 0) {
    suggestedActions.push(
      `Track ${warnings.map((f) => f.featureName).join(', ')} over the next batch window for sustained divergence.`
    );
  }
  if (errors.length > 0) {
    suggestedActions.push(
      `Resolve missing/incompatible column issues on ${errors.map((f) => f.featureName).join(', ')} inside upstream ingestion.`
    );
  }
  if (suggestedActions.length === 0) {
    suggestedActions.push(
      'No remediation needed. Continue automated drift checks on future production batches.'
    );
  }

  const { features, alerts, referenceDataset, currentDataset, ...analysis } = detail;

  return {
    generatedAt: new Date().toISOString(),
    analysis,
    referenceDataset,
    currentDataset,
    features,
    alerts,
    overallFindings,
    suggestedActions,
  };
}

export function buildCsvReport(report: GeneratedReport): string {
  const headers = [
    'feature_name',
    'feature_type',
    'drift_status',
    'practical_magnitude',
    'statistically_significant',
    'ks_statistic',
    'chi_square_statistic',
    'p_value',
    'adjusted_p_value',
    'psi',
    'js_divergence',
    'reference_missing_pct',
    'current_missing_pct',
    'new_categories',
    'explanation',
  ];

  const lines = [headers.join(',')];
  for (const f of report.features) {
    lines.push(
      [
        f.featureName,
        f.featureType,
        f.driftStatus,
        f.practicalMagnitude,
        f.statisticallySignificant ? 'true' : 'false',
        f.ksStatistic ?? '',
        f.chiSquareStatistic ?? '',
        f.pValue ?? '',
        f.adjustedPValue ?? '',
        f.psi ?? '',
        f.jsDivergence ?? '',
        f.referenceMissingPct,
        f.currentMissingPct,
        f.newCategories.join('; '),
        f.explanation,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n') + '\n';
}

export function buildHtmlReport(report: GeneratedReport): string {
  const { analysis, referenceDataset, currentDataset, features, overallFindings, suggestedActions } = report;

  const featureRowsHtml = features
    .map(
      (f) => `
      <tr>
        <td><strong>${escapeHtml(f.featureName)}</strong></td>
        <td>${escapeHtml(f.featureType)}</td>
        <td class="num">${f.ksStatistic !== null ? f.ksStatistic.toFixed(4) : '—'}</td>
        <td class="num">${f.chiSquareStatistic !== null ? f.chiSquareStatistic.toFixed(2) : '—'}</td>
        <td class="num">${f.pValue !== null ? (f.pValue < 0.0001 ? '< 0.0001' : f.pValue.toFixed(4)) : '—'}</td>
        <td class="num">${f.adjustedPValue !== null ? (f.adjustedPValue < 0.0001 ? '< 0.0001' : f.adjustedPValue.toFixed(4)) : '—'}</td>
        <td class="num">${f.psi !== null ? f.psi.toFixed(4) : '—'}</td>
        <td class="num">${f.jsDivergence !== null ? f.jsDivergence.toFixed(4) : '—'}</td>
        <td class="status-${escapeHtml(f.driftStatus)}">${escapeHtml(f.driftStatus.toUpperCase())}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>DriftGuard AI Report — ${escapeHtml(analysis.id)}</title>
  <style>
    body { font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; margin: 40px; line-height: 1.5; background: #ffffff; }
    h1 { font-size: 24px; margin: 0 0 6px; color: #090d16; letter-spacing: -0.02em; }
    h2 { font-size: 15px; margin: 28px 0 10px; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; color: #1e293b; }
    .meta { color: #64748b; font-size: 13px; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 18px 0; }
    .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; background: #f8fafc; }
    .card .label { font-size: 12px; color: #64748b; }
    .card .val { font-size: 22px; font-weight: 700; margin-top: 4px; font-family: ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 9px 8px; text-align: left; }
    th { background: #f1f5f9; font-weight: 600; color: #334155; }
    .num { text-align: right; font-family: ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .status-significant { color: #dc2626; font-weight: 700; }
    .status-warning { color: #d97706; font-weight: 700; }
    .status-normal { color: #16a34a; font-weight: 700; }
    .status-error { color: #64748b; font-weight: 700; }
    ul { padding-left: 20px; font-size: 13px; color: #334155; }
    .foot { margin-top: 32px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 12px; }
  </style>
</head>
<body>
  <h1>DriftGuard AI — Data Drift Analysis Report</h1>
  <div class="meta">
    Analysis ID: ${escapeHtml(analysis.id)} · Generated: ${escapeHtml(new Date(report.generatedAt).toLocaleString())} · Overall Status: <strong>${escapeHtml(analysis.overallStatus.toUpperCase())}</strong>
  </div>

  <div class="grid">
    <div class="card"><div class="label">Total Features</div><div class="val">${analysis.totalFeatures}</div></div>
    <div class="card"><div class="label">Significant Drift</div><div class="val" style="color:#dc2626">${analysis.driftedFeaturesCount}</div></div>
    <div class="card"><div class="label">Warnings</div><div class="val" style="color:#d97706">${analysis.warningFeaturesCount}</div></div>
    <div class="card"><div class="label">Healthy Features</div><div class="val" style="color:#16a34a">${analysis.healthyFeaturesCount}</div></div>
  </div>

  <h2>Dataset Metadata</h2>
  <table>
    <thead><tr><th>Role</th><th>Name</th><th>Rows</th><th>Columns</th><th>Missing %</th><th>Duplicates %</th><th>Origin</th></tr></thead>
    <tbody>
      <tr>
        <td>Reference</td>
        <td>${escapeHtml(referenceDataset?.name ?? analysis.referenceDatasetName)}</td>
        <td class="num">${referenceDataset?.rowCount ?? '—'}</td>
        <td class="num">${referenceDataset?.columnCount ?? '—'}</td>
        <td class="num">${referenceDataset ? `${referenceDataset.missingPct}%` : '—'}</td>
        <td class="num">${referenceDataset ? `${referenceDataset.duplicatePct}%` : '—'}</td>
        <td>${referenceDataset?.isSynthetic ? 'Synthetic' : 'Uploaded CSV'}</td>
      </tr>
      <tr>
        <td>Current</td>
        <td>${escapeHtml(currentDataset?.name ?? analysis.currentDatasetName)}</td>
        <td class="num">${currentDataset?.rowCount ?? '—'}</td>
        <td class="num">${currentDataset?.columnCount ?? '—'}</td>
        <td class="num">${currentDataset ? `${currentDataset.missingPct}%` : '—'}</td>
        <td class="num">${currentDataset ? `${currentDataset.duplicatePct}%` : '—'}</td>
        <td>${currentDataset?.isSynthetic ? 'Synthetic' : 'Uploaded CSV'}</td>
      </tr>
    </tbody>
  </table>

  <h2>Overall Findings</h2>
  <ul>${overallFindings.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>

  <h2>Feature-Level Statistical Results</h2>
  <table>
    <thead>
      <tr>
        <th>Feature</th>
        <th>Type</th>
        <th class="num">KS Stat</th>
        <th class="num">Chi-Square</th>
        <th class="num">P-Value</th>
        <th class="num">FDR q-Value</th>
        <th class="num">PSI</th>
        <th class="num">JSD</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>${featureRowsHtml}</tbody>
  </table>

  <h2>Suggested Actions</h2>
  <ul>${suggestedActions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>

  <div class="foot">
    Thresholds: KS α=${analysis.thresholds.ksAlpha}, PSI warning=${analysis.thresholds.psiWarning} / critical=${analysis.thresholds.psiCritical}, Chi-Square α=${analysis.thresholds.chiSquareAlpha}, JSD warning=${analysis.thresholds.jsdWarning} / critical=${analysis.thresholds.jsdCritical}, Benjamini-Hochberg FDR=${analysis.thresholds.useFdrCorrection ? 'Enabled' : 'Disabled'}.
  </div>
</body>
</html>`;
}
