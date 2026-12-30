import type {
  AlertRecord,
  AnalysisDetail,
  AnalysisSummary,
  DatasetMetadata,
  DatasetRole,
  DriftScenario,
  DriftThresholds,
  GeneratedReport,
  OverviewMetrics,
} from '../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) errMsg = body.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(errMsg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () =>
    requestJson<{
      status: string;
      engine: string;
      database: string;
      datasetsCount: number;
      analysesCount: number;
      timestamp: string;
    }>('/api/health'),

  overview: () => requestJson<OverviewMetrics>('/api/overview'),

  listDatasets: () => requestJson<DatasetMetadata[]>('/api/datasets'),

  getDataset: (id: string) =>
    requestJson<DatasetMetadata & { previewRows: Array<Record<string, string>> }>(
      `/api/datasets/${encodeURIComponent(id)}`
    ),

  deleteDataset: (id: string) =>
    requestJson<{ deleted: boolean; id: string }>(`/api/datasets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  uploadDataset: (role: DatasetRole, file: File, name?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    if (name?.trim()) formData.append('name', name.trim());
    return requestJson<DatasetMetadata>(`/api/datasets/${role}`, {
      method: 'POST',
      body: formData,
    });
  },

  generateSynthetic: (payload: {
    scenario: DriftScenario;
    sampleSize: number;
    strength: number;
    targetFeatures: string[];
    missingRate?: number;
    labelPrefix?: string;
  }) =>
    requestJson<{
      scenario: DriftScenario;
      scenarioLabel: string;
      referenceDataset: DatasetMetadata;
      currentDataset: DatasetMetadata;
    }>('/api/datasets/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  runAnalysis: (payload: {
    reference_dataset_id: string;
    current_dataset_id: string;
    thresholds?: Partial<DriftThresholds>;
  }) =>
    requestJson<AnalysisDetail>('/api/analysis/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getAnalysis: (analysisId: string) =>
    requestJson<AnalysisDetail>(`/api/analysis/${encodeURIComponent(analysisId)}`),

  listAlerts: (severity?: string, analysisId?: string) => {
    const params = new URLSearchParams();
    if (severity && severity !== 'all') params.set('severity', severity);
    if (analysisId) params.set('analysis_id', analysisId);
    const qs = params.toString();
    return requestJson<AlertRecord[]>(`/api/alerts${qs ? `?${qs}` : ''}`);
  },

  acknowledgeAlert: (alertId: string, acknowledged: boolean) =>
    requestJson<AlertRecord>(`/api/alerts/${encodeURIComponent(alertId)}/acknowledge`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acknowledged }),
    }),

  listHistory: () => requestJson<AnalysisSummary[]>('/api/history'),

  getHistoryDetail: (analysisId: string) =>
    requestJson<AnalysisDetail>(`/api/history/${encodeURIComponent(analysisId)}`),

  getReport: (analysisId: string) =>
    requestJson<GeneratedReport>(`/api/reports/${encodeURIComponent(analysisId)}`),

  getReportDownloadUrl: (analysisId: string, format: 'json' | 'csv' | 'html') => {
    const base = `/api/reports/${encodeURIComponent(analysisId)}`;
    return format === 'json' ? `${base}?download=1` : `${base}?format=${format}`;
  },
};
