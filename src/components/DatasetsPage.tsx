import { useRef, useState, type DragEvent } from 'react';
import { Eye, FlaskConical, Trash2, UploadCloud, X } from 'lucide-react';
import { api } from '../api/client.ts';
import type { DatasetMetadata, DatasetRole, DriftScenario } from '../shared/types.ts';
import { formatBytes, formatDateTime } from '../utils/format.ts';

interface DatasetsPageProps {
  datasets: DatasetMetadata[];
  onRefresh: () => Promise<void>;
  onPairReady: (refId: string, curId: string) => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

const SYNTHETIC_FEATURES = [
  { id: 'customer_age', label: 'Customer Age', type: 'numerical' },
  { id: 'annual_income', label: 'Annual Income', type: 'numerical' },
  { id: 'credit_score', label: 'Credit Score', type: 'numerical' },
  { id: 'account_tenure_months', label: 'Account Tenure', type: 'numerical' },
  { id: 'monthly_spend', label: 'Monthly Spend', type: 'numerical' },
  { id: 'transactions_per_month', label: 'Transactions / Mo', type: 'numerical' },
  { id: 'region', label: 'Region', type: 'categorical' },
  { id: 'subscription_tier', label: 'Subscription Tier', type: 'categorical' },
  { id: 'payment_method', label: 'Payment Method', type: 'categorical' },
];

const SCENARIOS: Array<{ value: DriftScenario; label: string; desc: string }> = [
  { value: 'none', label: 'No Drift', desc: 'Draws current batch from the same baseline distribution.' },
  { value: 'mean_shift', label: 'Mean Shift', desc: 'Offsets selected numerical feature centers upward or downward.' },
  { value: 'variance_shift', label: 'Variance Shift', desc: 'Widens dispersion around baseline means.' },
  { value: 'sudden_change', label: 'Sudden Distribution Change', desc: 'Injects an abrupt regime shift and higher missingness mid-batch.' },
  { value: 'categorical_shift', label: 'Categorical Distribution Change', desc: 'Rebalances segment weights and adds unseen categories.' },
];

function UploadDropzone({
  role,
  title,
  description,
  onUploaded,
  onNotify,
}: {
  role: DatasetRole;
  title: string;
  description: string;
  onUploaded: (ds: DatasetMetadata) => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customName, setCustomName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastUploaded, setLastUploaded] = useState<DatasetMetadata | null>(null);

  const acceptFile = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Only .csv files are accepted.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File exceeds 10 MB upload limit.');
      return;
    }
    setSelectedFile(file);
    if (!customName) {
      setCustomName(file.name.replace(/\.csv$/i, '').replace(/[_-]+/g, ' '));
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    acceptFile(e.dataTransfer.files?.[0]);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setUploading(true);
    setError(null);
    setProgress(25);
    const timer = window.setInterval(() => {
      setProgress((p) => (p < 85 ? p + 15 : p));
    }, 120);

    try {
      const ds = await api.uploadDataset(role, selectedFile, customName);
      setProgress(100);
      setLastUploaded(ds);
      setSelectedFile(null);
      setCustomName('');
      onUploaded(ds);
      onNotify(
        `Uploaded ${role} dataset "${ds.name}" (${ds.rowCount.toLocaleString()} rows).`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setError(msg);
      onNotify(msg, 'error');
      setProgress(0);
    } finally {
      window.clearInterval(timer);
      setUploading(false);
    }
  };

  const accentText = role === 'reference' ? 'text-[#22D3EE]' : 'text-[#8B5CF6]';
  const dragBorder =
    role === 'reference'
      ? 'border-[#22D3EE] bg-[#22D3EE]/5'
      : 'border-[#8B5CF6] bg-[#8B5CF6]/5';

  return (
    <section className="dg-card rounded-lg p-5">
      <div className="mb-3.5">
        <p className={`text-[11px] font-medium uppercase tracking-wider ${accentText}`}>
          {role === 'reference' ? 'Baseline Snapshot' : 'Incoming Batch'}
        </p>
        <h2 className="mt-0.5 text-[16px] font-semibold text-[#F1F5F9]">{title}</h2>
        <p className="mt-0.5 text-[12px] text-[#718096]">{description}</p>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center rounded-md border border-dashed px-4 py-7 text-center transition-colors ${
          dragging
            ? dragBorder
            : 'border-[#263247] bg-[#0C1220] hover:border-[#3B4A63]'
        }`}
      >
        <UploadCloud
          className={`h-7 w-7 ${dragging ? accentText : 'text-[#718096]'}`}
          aria-hidden="true"
        />
        <p className="mt-2.5 text-[13px] font-medium text-[#F1F5F9]">
          {selectedFile ? selectedFile.name : 'Drag and drop a CSV file here'}
        </p>
        <p className="mt-1 text-[12px] text-[#718096]">
          {selectedFile
            ? `${formatBytes(selectedFile.size)} · Ready to upload`
            : 'CSV up to 10 MB with column header row'}
        </p>

        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          aria-label={`Choose ${role} CSV file`}
          onChange={(e) => acceptFile(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="mt-3.5 rounded-md border border-[#3B4A63] bg-[#151E2E] px-3.5 py-1.5 text-[12px] font-medium text-[#F1F5F9] transition-colors hover:border-[#8B5CF6] hover:bg-[#1A2536]"
        >
          Browse CSV file
        </button>
      </div>

      {selectedFile && (
        <div className="mt-4 space-y-3 border-t border-[#263247] pt-4">
          <div>
            <label htmlFor={`name-${role}`} className="block text-[12px] font-medium text-[#A3AEC2]">
              Dataset label
            </label>
            <input
              id={`name-${role}`}
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g., Production Batch April"
              className="dg-input mt-1 w-full rounded-md px-3 py-1.5 text-[13px]"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setError(null);
                setProgress(0);
                if (inputRef.current) inputRef.current.value = '';
              }}
              className="text-[12px] font-medium text-[#718096] hover:text-[#F1F5F9]"
            >
              Clear selection
            </button>
            <button
              type="button"
              onClick={handleUpload}
              disabled={uploading}
              className="rounded-md bg-[#8B5CF6] px-4 py-2 text-[12px] font-medium text-white transition-colors hover:bg-[#7C3AED] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploading ? 'Uploading...' : `Upload ${role === 'reference' ? 'Reference' : 'Current'}`}
            </button>
          </div>
        </div>
      )}

      {uploading && (
        <div className="mt-3">
          <div className="h-1 w-full overflow-hidden rounded-full bg-[#1A2536]">
            <div
              className="h-full bg-gradient-to-r from-[#22D3EE] to-[#8B5CF6] transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-[#718096]">
            Validating schema and profiling CSV columns...
          </p>
        </div>
      )}

      {error && (
        <p className="mt-3 text-[12px] font-medium text-[#EF4444]" role="alert">
          {error}
        </p>
      )}

      {lastUploaded && !uploading && (
        <div className="mt-3.5 border-t border-[#263247] pt-3 text-[12px] text-[#A3AEC2]">
          <span className="font-semibold text-[#22C55E]">Uploaded</span>
          <span aria-hidden="true"> · </span>
          <span className="text-[#F1F5F9]">{lastUploaded.name}</span>
          <span aria-hidden="true"> · </span>
          <span className="font-mono tabular-nums">{lastUploaded.rowCount.toLocaleString()} rows</span>
          <span aria-hidden="true"> · </span>
          <span className="font-mono tabular-nums">{lastUploaded.columnCount} cols</span>
          <span aria-hidden="true"> · </span>
          <span className="font-mono tabular-nums">{lastUploaded.missingPct}% null</span>
        </div>
      )}
    </section>
  );
}

export function DatasetsPage({ datasets, onRefresh, onPairReady, onNotify }: DatasetsPageProps) {
  const [scenario, setScenario] = useState<DriftScenario>('mean_shift');
  const [strength, setStrength] = useState(0.75);
  const [sampleSize, setSampleSize] = useState(500);
  const [targetFeatures, setTargetFeatures] = useState<string[]>([
    'customer_age',
    'monthly_spend',
    'credit_score',
  ]);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [previewDataset, setPreviewDataset] = useState<
    (DatasetMetadata & { previewRows: Array<Record<string, string>> }) | null
  >(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const toggleFeature = (id: string) => {
    setTargetFeatures((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleGenerate = async () => {
    if (scenario !== 'none' && targetFeatures.length === 0) {
      setGenError('Select at least one feature to modify.');
      return;
    }
    setGenError(null);
    setGenerating(true);
    try {
      const result = await api.generateSynthetic({
        scenario,
        sampleSize,
        strength,
        targetFeatures,
      });
      await onRefresh();
      onPairReady(result.referenceDataset.id, result.currentDataset.id);
      onNotify(
        `Generated synthetic "${result.scenarioLabel}" dataset pair. Ready for drift analysis.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Synthetic generation failed.';
      setGenError(msg);
      onNotify(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleInspect = async (id: string) => {
    setPreviewLoading(true);
    try {
      const detail = await api.getDataset(id);
      setPreviewDataset(detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load dataset preview.', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDelete = async (ds: DatasetMetadata) => {
    if (deletingId) return;
    setDeletingId(ds.id);
    try {
      await api.deleteDataset(ds.id);
      if (previewDataset?.id === ds.id) setPreviewDataset(null);
      await onRefresh();
      onNotify(`Deleted dataset "${ds.name}".`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete dataset.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Dual CSV Upload Zones */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <UploadDropzone
          role="reference"
          title="Reference Dataset"
          description="Historical baseline distribution used as the benchmark for drift testing."
          onUploaded={() => void onRefresh()}
          onNotify={onNotify}
        />
        <UploadDropzone
          role="current"
          title="Current Dataset"
          description="Incoming production batch compared against the selected reference baseline."
          onUploaded={() => void onRefresh()}
          onNotify={onNotify}
        />
      </div>

      {/* Synthetic Data Generator */}
      <section className="dg-card rounded-lg p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-[#263247] pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-[#F1F5F9]">
              <FlaskConical className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
              Synthetic Drift Data Generator
            </h2>
            <p className="mt-0.5 text-[12px] text-[#718096]">
              Generate deterministic paired Reference and Current CSV datasets labeled as Synthetic for repeatable testing.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="whitespace-nowrap rounded-md border border-[#3B4A63] bg-[#1A2536] px-4 py-2 text-[12px] font-medium text-[#F1F5F9] transition-colors hover:border-[#8B5CF6] hover:bg-[#8B5CF6] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {generating ? 'Generating pair...' : 'Generate Sample Pair'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div>
            <label htmlFor="synth-scenario" className="block text-[12px] font-medium text-[#A3AEC2]">
              Drift Scenario
            </label>
            <select
              id="synth-scenario"
              value={scenario}
              onChange={(e) => {
                const next = e.target.value as DriftScenario;
                setScenario(next);
                if (next === 'categorical_shift') {
                  setTargetFeatures(['region', 'subscription_tier', 'payment_method']);
                } else if (
                  next !== 'none' &&
                  targetFeatures.every((f) => ['region', 'subscription_tier', 'payment_method'].includes(f))
                ) {
                  setTargetFeatures(['customer_age', 'monthly_spend', 'credit_score']);
                }
              }}
              className="dg-input mt-1.5 w-full rounded-md px-3 py-2 text-[13px]"
            >
              {SCENARIOS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[12px] text-[#718096]">
              {SCENARIOS.find((s) => s.value === scenario)?.desc}
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-[12px]">
                <label htmlFor="synth-strength" className="font-medium text-[#A3AEC2]">
                  Drift Strength
                </label>
                <span className="font-mono font-semibold tabular-nums text-[#22D3EE]">
                  {Math.round(strength * 100)}%
                </span>
              </div>
              <input
                id="synth-strength"
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={strength}
                disabled={scenario === 'none'}
                onChange={(e) => setStrength(Number(e.target.value))}
                className="mt-2 w-full accent-[#8B5CF6] disabled:opacity-40"
              />
            </div>

            <div>
              <label htmlFor="synth-size" className="block text-[12px] font-medium text-[#A3AEC2]">
                Sample Size (rows per dataset)
              </label>
              <select
                id="synth-size"
                value={sampleSize}
                onChange={(e) => setSampleSize(Number(e.target.value))}
                className="dg-input mt-1.5 w-full rounded-md px-3 py-2 text-[13px]"
              >
                <option value={250}>250 rows</option>
                <option value={500}>500 rows</option>
                <option value={1000}>1,000 rows</option>
                <option value={2000}>2,000 rows</option>
              </select>
            </div>
          </div>

          <div>
            <p className="text-[12px] font-medium text-[#A3AEC2]">Target Features to Modify</p>
            <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {SYNTHETIC_FEATURES.map((feat) => {
                const checked = targetFeatures.includes(feat.id);
                const disabledByType =
                  (scenario === 'categorical_shift' && feat.type !== 'categorical') ||
                  ((scenario === 'mean_shift' ||
                    scenario === 'variance_shift' ||
                    scenario === 'sudden_change') &&
                    feat.type !== 'numerical');
                return (
                  <label
                    key={feat.id}
                    className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[12px] transition-colors ${
                      disabledByType
                        ? 'cursor-not-allowed border-[#263247]/50 bg-[#0C1220]/50 text-[#718096]/60'
                        : checked
                          ? 'cursor-pointer border-[#8B5CF6]/50 bg-[#8B5CF6]/10 text-[#F1F5F9]'
                          : 'cursor-pointer border-[#263247] bg-[#0C1220] text-[#A3AEC2] hover:border-[#3B4A63]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabledByType || scenario === 'none'}
                      onChange={() => toggleFeature(feat.id)}
                      className="accent-[#8B5CF6]"
                    />
                    <span className="truncate">{feat.label}</span>
                  </label>
                );
              })}
            </div>
            {genError && (
              <p className="mt-2 text-[12px] font-medium text-[#EF4444]" role="alert">
                {genError}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Dataset Inventory Table */}
      <section className="dg-card rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#263247] px-5 py-4">
          <div>
            <h2 className="text-[16px] font-semibold text-[#F1F5F9]">Stored Datasets</h2>
            <p className="mt-0.5 text-[12px] text-[#718096]">
              {datasets.length} snapshot{datasets.length === 1 ? '' : 's'} persisted in SQLite
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[11px] font-medium uppercase tracking-wider text-[#718096]">
                <th className="px-5 py-3">Dataset Name</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3 text-right">Rows</th>
                <th className="px-4 py-3 text-right">Cols</th>
                <th className="px-4 py-3 text-right">Missing</th>
                <th className="px-4 py-3 text-right">Duplicates</th>
                <th className="px-4 py-3 text-right">Size</th>
                <th className="px-4 py-3">Uploaded</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#263247]/70">
              {datasets.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-10 text-center text-sm text-[#718096]">
                    No datasets stored yet. Upload a CSV or generate a synthetic pair above.
                  </td>
                </tr>
              ) : (
                datasets.map((ds) => (
                  <tr key={ds.id} className="transition-colors hover:bg-[#151E2E]">
                    <td className="px-5 py-3">
                      <p className="font-medium text-[#F1F5F9]">{ds.name}</p>
                      <p className="text-[11px] text-[#718096]">
                        <span className="font-mono">{ds.filename}</span>
                        {ds.isSynthetic && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#22D3EE]">Synthetic</span>
                          </>
                        )}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[12px] font-medium capitalize ${
                          ds.role === 'reference' ? 'text-[#22D3EE]' : 'text-[#8B5CF6]'
                        }`}
                      >
                        {ds.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[12px] tabular-nums text-[#F1F5F9]">
                      {ds.rowCount.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[12px] tabular-nums text-[#A3AEC2]">
                      {ds.columnCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[12px] tabular-nums text-[#A3AEC2]">
                      {ds.missingValuesTotal}{' '}
                      <span className="text-[#718096]">({ds.missingPct.toFixed(1)}%)</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[12px] tabular-nums text-[#A3AEC2]">
                      {ds.duplicateRows}{' '}
                      <span className="text-[#718096]">({ds.duplicatePct.toFixed(1)}%)</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[12px] tabular-nums text-[#718096]">
                      {formatBytes(ds.fileSizeBytes)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-[#718096]">
                      {formatDateTime(ds.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleInspect(ds.id)}
                          aria-label={`Inspect dataset ${ds.name}`}
                          className="rounded-md p-1.5 text-[#718096] transition-colors hover:bg-[#1A2536] hover:text-[#22D3EE]"
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === ds.id}
                          onClick={() => void handleDelete(ds)}
                          aria-label={`Delete dataset ${ds.name}`}
                          className="rounded-md p-1.5 text-[#718096] transition-colors hover:bg-[#EF4444]/10 hover:text-[#EF4444] disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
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

      {/* Dataset Metadata & Preview Panel */}
      {(previewLoading || previewDataset) && (
        <section className="dg-card rounded-lg p-5">
          <div className="mb-4 flex items-start justify-between gap-4 border-b border-[#263247] pb-3.5">
            <div>
              <h3 className="text-[16px] font-semibold text-[#F1F5F9]">
                {previewLoading ? 'Loading dataset preview...' : previewDataset?.name}
              </h3>
              {previewDataset && (
                <p className="mt-0.5 text-[12px] text-[#718096]">
                  <span className="font-mono text-[#A3AEC2]">
                    {previewDataset.rowCount.toLocaleString()}
                  </span>{' '}
                  rows ·{' '}
                  <span className="font-mono text-[#A3AEC2]">{previewDataset.columnCount}</span>{' '}
                  columns ·{' '}
                  <span className="font-mono text-[#A3AEC2]">{previewDataset.missingPct}%</span>{' '}
                  missing ·{' '}
                  <span className="font-mono text-[#A3AEC2]">{previewDataset.duplicateRows}</span>{' '}
                  duplicates
                  {previewDataset.isSynthetic ? ' · Synthetic dataset' : ''}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPreviewDataset(null)}
              aria-label="Close preview"
              className="rounded-md border border-[#263247] bg-[#151E2E] p-1.5 text-[#718096] hover:border-[#3B4A63] hover:text-[#F1F5F9]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {previewDataset && !previewLoading && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#263247] bg-[#0C1220]/70 text-[#A3AEC2]">
                    {previewDataset.columns.map((col) => (
                      <th key={col.name} className="px-3 py-2.5 font-medium">
                        <div className="font-mono text-[#F1F5F9]">{col.name}</div>
                        <div className="mt-0.5 text-[10px] font-normal text-[#718096]">
                          <span
                            className={
                              col.inferredType === 'numerical' ? 'text-[#22D3EE]' : 'text-[#8B5CF6]'
                            }
                          >
                            {col.inferredType}
                          </span>{' '}
                          · {col.missingPct}% null
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#263247]/60 font-mono tabular-nums">
                  {previewDataset.previewRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#151E2E]/60">
                      {previewDataset.columns.map((col) => (
                        <td key={col.name} className="whitespace-nowrap px-3 py-2 text-[#A3AEC2]">
                          {row[col.name] || <span className="italic text-[#718096]/60">null</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
