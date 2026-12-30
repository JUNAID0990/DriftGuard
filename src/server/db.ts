import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { parse } from 'csv-parse/sync';
import type {
  AlertRecord,
  AnalysisDetail,
  AnalysisSummary,
  DatasetMetadata,
  DatasetRole,
  DriftThresholds,
  FeatureDriftResult,
  OverviewMetrics,
} from '../shared/types.ts';
import { DEFAULT_THRESHOLDS } from '../shared/types.ts';
import { profileTable, runDriftAnalysis } from './driftEngine.ts';
import { generateSyntheticDatasetPair } from './syntheticGenerator.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'driftguard.sqlite');

let dbInstance: DatabaseSync | null = null;

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDirs();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS datasets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      filename TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('reference', 'current')),
      storage_path TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      row_count INTEGER NOT NULL,
      column_count INTEGER NOT NULL,
      missing_values_total INTEGER NOT NULL,
      missing_pct REAL NOT NULL,
      duplicate_rows INTEGER NOT NULL,
      duplicate_pct REAL NOT NULL,
      is_synthetic INTEGER NOT NULL DEFAULT 0,
      synthetic_scenario TEXT,
      columns_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analyses (
      id TEXT PRIMARY KEY,
      reference_dataset_id TEXT NOT NULL,
      current_dataset_id TEXT NOT NULL,
      reference_dataset_name TEXT NOT NULL,
      current_dataset_name TEXT NOT NULL,
      reference_is_synthetic INTEGER NOT NULL DEFAULT 0,
      current_is_synthetic INTEGER NOT NULL DEFAULT 0,
      overall_status TEXT NOT NULL CHECK(overall_status IN ('healthy', 'warning', 'critical')),
      total_features INTEGER NOT NULL,
      drifted_features_count INTEGER NOT NULL,
      warning_features_count INTEGER NOT NULL,
      healthy_features_count INTEGER NOT NULL,
      error_features_count INTEGER NOT NULL,
      mean_psi REAL,
      mean_jsd REAL,
      schema_changes_json TEXT NOT NULL,
      thresholds_json TEXT NOT NULL,
      summary_text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feature_results (
      id TEXT PRIMARY KEY,
      analysis_id TEXT NOT NULL,
      feature_name TEXT NOT NULL,
      feature_type TEXT NOT NULL,
      ks_statistic REAL,
      p_value REAL,
      adjusted_p_value REAL,
      psi REAL,
      chi_square_statistic REAL,
      degrees_of_freedom INTEGER,
      js_divergence REAL,
      statistically_significant INTEGER NOT NULL DEFAULT 0,
      practical_magnitude TEXT NOT NULL,
      drift_status TEXT NOT NULL,
      reference_missing_pct REAL NOT NULL,
      current_missing_pct REAL NOT NULL,
      missing_pct_delta REAL NOT NULL,
      reference_unique_count INTEGER NOT NULL,
      current_unique_count INTEGER NOT NULL,
      new_categories_json TEXT NOT NULL,
      missing_categories_json TEXT NOT NULL,
      warnings_json TEXT NOT NULL,
      reference_summary_json TEXT,
      current_summary_json TEXT,
      histogram_json TEXT NOT NULL,
      categories_json TEXT NOT NULL,
      explanation TEXT NOT NULL,
      suggested_action TEXT NOT NULL,
      FOREIGN KEY (analysis_id) REFERENCES analyses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      analysis_id TEXT NOT NULL,
      feature_name TEXT NOT NULL,
      feature_type TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('critical', 'warning', 'info')),
      title TEXT NOT NULL,
      status_label TEXT NOT NULL,
      ks_statistic REAL,
      p_value REAL,
      adjusted_p_value REAL,
      psi REAL,
      chi_square_statistic REAL,
      js_divergence REAL,
      message TEXT NOT NULL,
      suggested_action TEXT NOT NULL,
      acknowledged INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (analysis_id) REFERENCES analyses(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_feature_results_analysis ON feature_results(analysis_id);
    CREATE INDEX IF NOT EXISTS idx_alerts_analysis ON alerts(analysis_id);
    CREATE INDEX IF NOT EXISTS idx_analyses_created ON analyses(created_at DESC);
  `);

  dbInstance = db;
  seedInitialDataIfEmpty(db);
  return db;
}

export function resolveSafeUploadPath(fileId: string): string {
  const safeId = fileId.replace(/[^a-zA-Z0-9_-]/g, '');
  const resolved = path.resolve(UPLOAD_DIR, `${safeId}.csv`);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

export function parseCsvBuffer(csvBuffer: Buffer | string): {
  headers: string[];
  rows: Array<Record<string, string>>;
} {
  const text = typeof csvBuffer === 'string' ? csvBuffer : csvBuffer.toString('utf8');
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    throw new Error('CSV file is empty.');
  }

  const records = parse(trimmed, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as Array<Record<string, unknown>>;

  if (records.length === 0) {
    throw new Error('CSV file contains headers only and no data rows.');
  }

  const headerSet = new Set<string>();
  for (const key of Object.keys(records[0])) {
    const clean = key.trim();
    if (clean) headerSet.add(clean);
  }
  const headers = Array.from(headerSet);
  if (headers.length === 0) {
    throw new Error('CSV file contains no valid column headers.');
  }

  const rows: Array<Record<string, string>> = records.map((rec) => {
    const normalized: Record<string, string> = {};
    for (const h of headers) {
      const val = rec[h];
      normalized[h] = val === null || val === undefined ? '' : String(val);
    }
    return normalized;
  });

  return { headers, rows };
}

export function saveDatasetRecord(params: {
  name: string;
  filename: string;
  role: DatasetRole;
  csvContent: string;
  isSynthetic: boolean;
  syntheticScenario?: string | null;
  createdAt?: string;
}): DatasetMetadata {
  const db = getDb();
  const parsed = parseCsvBuffer(params.csvContent);
  const profile = profileTable(parsed.headers, parsed.rows);
  const id = `ds_${crypto.randomBytes(6).toString('hex')}`;
  const storagePath = resolveSafeUploadPath(id);
  const buffer = Buffer.from(params.csvContent, 'utf8');
  fs.writeFileSync(storagePath, buffer);

  const createdAt = params.createdAt ?? new Date().toISOString();
  const safeFilename = path.basename(params.filename).replace(/[^a-zA-Z0-9._-]/g, '_');

  const stmt = db.prepare(`
    INSERT INTO datasets (
      id, name, filename, role, storage_path, file_size_bytes,
      row_count, column_count, missing_values_total, missing_pct,
      duplicate_rows, duplicate_pct, is_synthetic, synthetic_scenario,
      columns_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    id,
    params.name.trim() || safeFilename,
    safeFilename,
    params.role,
    storagePath,
    buffer.byteLength,
    profile.rowCount,
    profile.columns.length,
    profile.missingValuesTotal,
    profile.missingPct,
    profile.duplicateRows,
    profile.duplicatePct,
    params.isSynthetic ? 1 : 0,
    params.syntheticScenario ?? null,
    JSON.stringify(profile.columns),
    createdAt
  );

  return {
    id,
    name: params.name.trim() || safeFilename,
    filename: safeFilename,
    role: params.role,
    fileSizeBytes: buffer.byteLength,
    rowCount: profile.rowCount,
    columnCount: profile.columns.length,
    missingValuesTotal: profile.missingValuesTotal,
    missingPct: profile.missingPct,
    duplicateRows: profile.duplicateRows,
    duplicatePct: profile.duplicatePct,
    isSynthetic: params.isSynthetic,
    syntheticScenario: params.syntheticScenario ?? null,
    columns: profile.columns,
    createdAt,
  };
}

function mapDatasetRow(row: Record<string, unknown>): DatasetMetadata {
  return {
    id: String(row.id),
    name: String(row.name),
    filename: String(row.filename),
    role: String(row.role) as DatasetRole,
    fileSizeBytes: Number(row.file_size_bytes),
    rowCount: Number(row.row_count),
    columnCount: Number(row.column_count),
    missingValuesTotal: Number(row.missing_values_total),
    missingPct: Number(row.missing_pct),
    duplicateRows: Number(row.duplicate_rows),
    duplicatePct: Number(row.duplicate_pct),
    isSynthetic: Boolean(row.is_synthetic),
    syntheticScenario: row.synthetic_scenario ? String(row.synthetic_scenario) : null,
    columns: JSON.parse(String(row.columns_json)),
    createdAt: String(row.created_at),
  };
}

export function listDatasets(): DatasetMetadata[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM datasets ORDER BY created_at DESC')
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapDatasetRow);
}

export function getDatasetById(id: string): DatasetMetadata | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM datasets WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapDatasetRow(row) : null;
}

export function loadDatasetTable(id: string) {
  const db = getDb();
  const row = db
    .prepare('SELECT storage_path FROM datasets WHERE id = ?')
    .get(id) as { storage_path: string } | undefined;
  if (!row) return null;
  const resolved = path.resolve(row.storage_path);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Unauthorized file access');
  }
  if (!fs.existsSync(resolved)) {
    throw new Error('Stored CSV file missing on disk');
  }
  const content = fs.readFileSync(resolved, 'utf8');
  const parsed = parseCsvBuffer(content);
  return {
    table: profileTable(parsed.headers, parsed.rows),
    previewRows: parsed.rows.slice(0, 8),
  };
}

export function deleteDatasetById(id: string): boolean {
  const db = getDb();
  const row = db
    .prepare('SELECT storage_path FROM datasets WHERE id = ?')
    .get(id) as { storage_path: string } | undefined;
  if (!row) return false;
  db.prepare('DELETE FROM datasets WHERE id = ?').run(id);
  const resolved = path.resolve(row.storage_path);
  if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
  return true;
}

function mapAnalysisSummary(row: Record<string, unknown>): AnalysisSummary {
  return {
    id: String(row.id),
    referenceDatasetId: String(row.reference_dataset_id),
    currentDatasetId: String(row.current_dataset_id),
    referenceDatasetName: String(row.reference_dataset_name),
    currentDatasetName: String(row.current_dataset_name),
    referenceIsSynthetic: Boolean(row.reference_is_synthetic),
    currentIsSynthetic: Boolean(row.current_is_synthetic),
    overallStatus: String(row.overall_status) as AnalysisSummary['overallStatus'],
    totalFeatures: Number(row.total_features),
    driftedFeaturesCount: Number(row.drifted_features_count),
    warningFeaturesCount: Number(row.warning_features_count),
    healthyFeaturesCount: Number(row.healthy_features_count),
    errorFeaturesCount: Number(row.error_features_count),
    meanPsi: row.mean_psi === null ? null : Number(row.mean_psi),
    meanJsd: row.mean_jsd === null ? null : Number(row.mean_jsd),
    schemaChanges: JSON.parse(String(row.schema_changes_json)),
    thresholds: JSON.parse(String(row.thresholds_json)),
    summaryText: String(row.summary_text),
    createdAt: String(row.created_at),
  };
}

function mapFeatureRow(row: Record<string, unknown>): FeatureDriftResult {
  return {
    id: String(row.id),
    analysisId: String(row.analysis_id),
    featureName: String(row.feature_name),
    featureType: String(row.feature_type) as FeatureDriftResult['featureType'],
    ksStatistic: row.ks_statistic === null ? null : Number(row.ks_statistic),
    pValue: row.p_value === null ? null : Number(row.p_value),
    adjustedPValue: row.adjusted_p_value === null ? null : Number(row.adjusted_p_value),
    psi: row.psi === null ? null : Number(row.psi),
    chiSquareStatistic: row.chi_square_statistic === null ? null : Number(row.chi_square_statistic),
    degreesOfFreedom: row.degrees_of_freedom === null ? null : Number(row.degrees_of_freedom),
    jsDivergence: row.js_divergence === null ? null : Number(row.js_divergence),
    statisticallySignificant: Boolean(row.statistically_significant),
    practicalMagnitude: String(row.practical_magnitude) as FeatureDriftResult['practicalMagnitude'],
    driftStatus: String(row.drift_status) as FeatureDriftResult['driftStatus'],
    referenceMissingPct: Number(row.reference_missing_pct),
    currentMissingPct: Number(row.current_missing_pct),
    missingPctDelta: Number(row.missing_pct_delta),
    referenceUniqueCount: Number(row.reference_unique_count),
    currentUniqueCount: Number(row.current_unique_count),
    newCategories: JSON.parse(String(row.new_categories_json)),
    missingCategories: JSON.parse(String(row.missing_categories_json)),
    warnings: JSON.parse(String(row.warnings_json)),
    referenceSummary: row.reference_summary_json ? JSON.parse(String(row.reference_summary_json)) : null,
    currentSummary: row.current_summary_json ? JSON.parse(String(row.current_summary_json)) : null,
    histogram: JSON.parse(String(row.histogram_json)),
    categories: JSON.parse(String(row.categories_json)),
    explanation: String(row.explanation),
    suggestedAction: String(row.suggested_action),
  };
}

function mapAlertRow(row: Record<string, unknown>): AlertRecord {
  return {
    id: String(row.id),
    analysisId: String(row.analysis_id),
    featureName: String(row.feature_name),
    featureType: String(row.feature_type) as AlertRecord['featureType'],
    severity: String(row.severity) as AlertRecord['severity'],
    title: String(row.title),
    statusLabel: String(row.status_label),
    ksStatistic: row.ks_statistic === null ? null : Number(row.ks_statistic),
    pValue: row.p_value === null ? null : Number(row.p_value),
    adjustedPValue: row.adjusted_p_value === null ? null : Number(row.adjusted_p_value),
    psi: row.psi === null ? null : Number(row.psi),
    chiSquareStatistic: row.chi_square_statistic === null ? null : Number(row.chi_square_statistic),
    jsDivergence: row.js_divergence === null ? null : Number(row.js_divergence),
    message: String(row.message),
    suggestedAction: String(row.suggested_action),
    acknowledged: Boolean(row.acknowledged),
    createdAt: String(row.created_at),
  };
}

export function executeAndPersistAnalysis(
  referenceDatasetId: string,
  currentDatasetId: string,
  customThresholds?: Partial<DriftThresholds>,
  createdAtOverride?: string
): AnalysisDetail {
  const db = getDb();
  const refMeta = getDatasetById(referenceDatasetId);
  const curMeta = getDatasetById(currentDatasetId);
  if (!refMeta) throw new Error('Reference dataset not found.');
  if (!curMeta) throw new Error('Current dataset not found.');

  const refLoaded = loadDatasetTable(referenceDatasetId);
  const curLoaded = loadDatasetTable(currentDatasetId);
  if (!refLoaded || !curLoaded) throw new Error('Unable to load dataset CSV contents.');

  const thresholds: DriftThresholds = { ...DEFAULT_THRESHOLDS, ...customThresholds };
  const analysisId = `anl_${crypto.randomBytes(5).toString('hex')}`;
  const createdAt = createdAtOverride ?? new Date().toISOString();

  const result = runDriftAnalysis(analysisId, refLoaded.table, curLoaded.table, thresholds);

  const driftedCount = result.features.filter((f) => f.driftStatus === 'significant').length;
  const warningCount = result.features.filter((f) => f.driftStatus === 'warning').length;
  const healthyCount = result.features.filter((f) => f.driftStatus === 'normal').length;
  const errorCount = result.features.filter((f) => f.driftStatus === 'error').length;

  const insertAnalysis = db.prepare(`
    INSERT INTO analyses (
      id, reference_dataset_id, current_dataset_id,
      reference_dataset_name, current_dataset_name,
      reference_is_synthetic, current_is_synthetic,
      overall_status, total_features, drifted_features_count,
      warning_features_count, healthy_features_count, error_features_count,
      mean_psi, mean_jsd, schema_changes_json, thresholds_json,
      summary_text, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertFeature = db.prepare(`
    INSERT INTO feature_results (
      id, analysis_id, feature_name, feature_type,
      ks_statistic, p_value, adjusted_p_value, psi,
      chi_square_statistic, degrees_of_freedom, js_divergence,
      statistically_significant, practical_magnitude, drift_status,
      reference_missing_pct, current_missing_pct, missing_pct_delta,
      reference_unique_count, current_unique_count,
      new_categories_json, missing_categories_json, warnings_json,
      reference_summary_json, current_summary_json,
      histogram_json, categories_json, explanation, suggested_action
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertAlert = db.prepare(`
    INSERT INTO alerts (
      id, analysis_id, feature_name, feature_type, severity,
      title, status_label, ks_statistic, p_value, adjusted_p_value,
      psi, chi_square_statistic, js_divergence,
      message, suggested_action, acknowledged, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const alerts: AlertRecord[] = [];

  db.exec('BEGIN');
  try {
    insertAnalysis.run(
      analysisId,
      refMeta.id,
      curMeta.id,
      refMeta.name,
      curMeta.name,
      refMeta.isSynthetic ? 1 : 0,
      curMeta.isSynthetic ? 1 : 0,
      result.overallStatus,
      result.features.length,
      driftedCount,
      warningCount,
      healthyCount,
      errorCount,
      result.meanPsi,
      result.meanJsd,
      JSON.stringify(result.schemaChanges),
      JSON.stringify(thresholds),
      result.summaryText,
      createdAt
    );

    for (const f of result.features) {
      insertFeature.run(
        f.id,
        analysisId,
        f.featureName,
        f.featureType,
        f.ksStatistic,
        f.pValue,
        f.adjustedPValue,
        f.psi,
        f.chiSquareStatistic,
        f.degreesOfFreedom,
        f.jsDivergence,
        f.statisticallySignificant ? 1 : 0,
        f.practicalMagnitude,
        f.driftStatus,
        f.referenceMissingPct,
        f.currentMissingPct,
        f.missingPctDelta,
        f.referenceUniqueCount,
        f.currentUniqueCount,
        JSON.stringify(f.newCategories),
        JSON.stringify(f.missingCategories),
        JSON.stringify(f.warnings),
        f.referenceSummary ? JSON.stringify(f.referenceSummary) : null,
        f.currentSummary ? JSON.stringify(f.currentSummary) : null,
        JSON.stringify(f.histogram),
        JSON.stringify(f.categories),
        f.explanation,
        f.suggestedAction
      );

      if (f.driftStatus === 'significant' || f.driftStatus === 'warning' || f.driftStatus === 'error') {
        const alertId = `alt_${crypto.randomBytes(5).toString('hex')}`;
        const severity =
          f.driftStatus === 'significant'
            ? 'critical'
            : f.driftStatus === 'error'
              ? 'warning'
              : f.practicalMagnitude === 'none'
                ? 'info'
                : 'warning';
        const title =
          f.driftStatus === 'significant'
            ? `Data Drift Detected: ${f.featureName}`
            : f.driftStatus === 'error'
              ? `Data Quality Error: ${f.featureName}`
              : f.practicalMagnitude === 'none'
                ? `Minor Statistical Shift: ${f.featureName}`
                : `Moderate Drift Warning: ${f.featureName}`;
        const statusLabel =
          f.driftStatus === 'significant'
            ? 'Significant Drift'
            : f.driftStatus === 'error'
              ? 'Test Skipped'
              : f.practicalMagnitude === 'none'
                ? 'Low Practical Shift'
                : 'Moderate Drift';

        insertAlert.run(
          alertId,
          analysisId,
          f.featureName,
          f.featureType,
          severity,
          title,
          statusLabel,
          f.ksStatistic,
          f.pValue,
          f.adjustedPValue,
          f.psi,
          f.chiSquareStatistic,
          f.jsDivergence,
          f.explanation,
          f.suggestedAction,
          0,
          createdAt
        );

        alerts.push({
          id: alertId,
          analysisId,
          featureName: f.featureName,
          featureType: f.featureType,
          severity,
          title,
          statusLabel,
          ksStatistic: f.ksStatistic,
          pValue: f.pValue,
          adjustedPValue: f.adjustedPValue,
          psi: f.psi,
          chiSquareStatistic: f.chiSquareStatistic,
          jsDivergence: f.jsDivergence,
          message: f.explanation,
          suggestedAction: f.suggestedAction,
          acknowledged: false,
          createdAt,
        });
      }
    }

    // Schema change alert if columns added/removed
    if (result.schemaChanges.removedColumns.length > 0 || result.schemaChanges.addedColumns.length > 0) {
      const alertId = `alt_${crypto.randomBytes(5).toString('hex')}`;
      const severity = result.schemaChanges.removedColumns.length > 0 ? 'critical' : 'info';
      const parts: string[] = [];
      if (result.schemaChanges.removedColumns.length > 0) {
        parts.push(`removed: ${result.schemaChanges.removedColumns.join(', ')}`);
      }
      if (result.schemaChanges.addedColumns.length > 0) {
        parts.push(`added: ${result.schemaChanges.addedColumns.join(', ')}`);
      }
      const message = `Schema divergence detected between reference and current datasets (${parts.join('; ')}).`;
      const action = 'Confirm schema migration with data engineering and update downstream feature pipelines.';
      insertAlert.run(
        alertId,
        analysisId,
        'Schema',
        'schema',
        severity,
        'Schema Change Detected',
        result.schemaChanges.removedColumns.length > 0 ? 'Breaking Change' : 'New Columns',
        null,
        null,
        null,
        null,
        null,
        null,
        message,
        action,
        0,
        createdAt
      );
      alerts.push({
        id: alertId,
        analysisId,
        featureName: 'Schema',
        featureType: 'schema',
        severity,
        title: 'Schema Change Detected',
        statusLabel: result.schemaChanges.removedColumns.length > 0 ? 'Breaking Change' : 'New Columns',
        ksStatistic: null,
        pValue: null,
        adjustedPValue: null,
        psi: null,
        chiSquareStatistic: null,
        jsDivergence: null,
        message,
        suggestedAction: action,
        acknowledged: false,
        createdAt,
      });
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getAnalysisDetail(analysisId)!;
}

export function listAnalyses(): AnalysisSummary[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM analyses ORDER BY created_at DESC')
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapAnalysisSummary);
}

export function getAnalysisDetail(id: string): AnalysisDetail | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM analyses WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const summary = mapAnalysisSummary(row);

  const featureRows = db
    .prepare('SELECT * FROM feature_results WHERE analysis_id = ?')
    .all(id) as Array<Record<string, unknown>>;
  const alertRows = db
    .prepare('SELECT * FROM alerts WHERE analysis_id = ? ORDER BY CASE severity WHEN \'critical\' THEN 0 WHEN \'warning\' THEN 1 ELSE 2 END, created_at DESC')
    .all(id) as Array<Record<string, unknown>>;

  return {
    ...summary,
    features: featureRows.map(mapFeatureRow),
    alerts: alertRows.map(mapAlertRow),
    referenceDataset: getDatasetById(summary.referenceDatasetId),
    currentDataset: getDatasetById(summary.currentDatasetId),
  };
}

export function listAlerts(severityFilter?: string, analysisId?: string): AlertRecord[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: Array<string> = [];

  if (severityFilter && ['critical', 'warning', 'info'].includes(severityFilter)) {
    clauses.push('severity = ?');
    params.push(severityFilter);
  }
  if (analysisId) {
    clauses.push('analysis_id = ?');
    params.push(analysisId);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT * FROM alerts ${where} ORDER BY acknowledged ASC, CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, created_at DESC`
    )
    .all(...params) as Array<Record<string, unknown>>;
  return rows.map(mapAlertRow);
}

export function setAlertAcknowledged(id: string, acknowledged: boolean): AlertRecord | null {
  const db = getDb();
  const res = db
    .prepare('UPDATE alerts SET acknowledged = ? WHERE id = ?')
    .run(acknowledged ? 1 : 0, id);
  if (res.changes === 0) return null;
  const row = db
    .prepare('SELECT * FROM alerts WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapAlertRow(row) : null;
}

export function getOverviewMetrics(): OverviewMetrics {
  const analyses = listAnalyses();
  const datasets = listDatasets();
  const allAlerts = listAlerts();

  const latest = analyses[0] ?? null;
  const openAlerts = allAlerts.filter((a) => !a.acknowledged);
  const criticalAlerts = openAlerts.filter((a) => a.severity === 'critical');

  const totalMonitoredFeatures = latest ? latest.totalFeatures : 0;
  const driftedFeatures = latest ? latest.driftedFeaturesCount : 0;
  const warningFeatures = latest ? latest.warningFeaturesCount : 0;
  const healthyFeatures = latest ? latest.healthyFeaturesCount : 0;
  const errorFeatures = latest ? latest.errorFeaturesCount : 0;

  let systemHealthScore: number | null = null;
  if (latest && latest.totalFeatures > 0) {
    const weighted =
      healthyFeatures * 1 +
      warningFeatures * 0.55 +
      errorFeatures * 0.35;
    systemHealthScore = Math.round((weighted / latest.totalFeatures) * 100);
  }

  const historyTimeline = [...analyses]
    .reverse()
    .slice(-12)
    .map((a, idx) => ({
      id: a.id,
      label: `Run ${idx + 1}`,
      date: a.createdAt,
      driftedCount: a.driftedFeaturesCount,
      warningCount: a.warningFeaturesCount,
      healthyCount: a.healthyFeaturesCount,
      overallStatus: a.overallStatus,
      meanPsi: a.meanPsi ?? 0,
    }));

  const recentActivity: OverviewMetrics['recentActivity'] = [];
  for (const a of analyses.slice(0, 4)) {
    recentActivity.push({
      id: `act_${a.id}`,
      type: 'analysis',
      title: `Analyzed ${a.currentDatasetName}`,
      detail: `${a.driftedFeaturesCount} significant, ${a.warningFeaturesCount} warning of ${a.totalFeatures} features`,
      status: a.overallStatus,
      timestamp: a.createdAt,
    });
  }
  for (const d of datasets.slice(0, 3)) {
    recentActivity.push({
      id: `act_${d.id}`,
      type: 'dataset',
      title: `Uploaded ${d.role} dataset: ${d.name}`,
      detail: `${d.rowCount.toLocaleString()} rows · ${d.columnCount} columns${d.isSynthetic ? ' · Synthetic' : ''}`,
      status: 'uploaded',
      timestamp: d.createdAt,
    });
  }
  recentActivity.sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));

  return {
    totalAnalyses: analyses.length,
    totalDatasets: datasets.length,
    totalMonitoredFeatures,
    driftedFeatures,
    warningFeatures,
    healthyFeatures,
    openAlerts: openAlerts.length,
    criticalAlerts: criticalAlerts.length,
    systemHealthStatus: latest ? latest.overallStatus : 'no_data',
    systemHealthScore,
    latestAnalysis: latest,
    historyTimeline,
    featureDistribution: {
      healthy: healthyFeatures,
      warning: warningFeatures,
      significant: driftedFeatures,
      error: errorFeatures,
    },
    recentActivity: recentActivity.slice(0, 7),
  };
}

function seedInitialDataIfEmpty(db: DatabaseSync): void {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM datasets').get() as { c: number };
  if (countRow.c > 0) return;

  // Generate 3 deterministic synthetic pairs representing a realistic monitoring timeline
  // Every statistical score is computed for real by runDriftAnalysis().
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const stablePair = generateSyntheticDatasetPair({
    scenario: 'none',
    sampleSize: 450,
    strength: 0.2,
    targetFeatures: ['customer_age', 'monthly_spend'],
    seed: 10101,
  });

  const catPair = generateSyntheticDatasetPair({
    scenario: 'categorical_shift',
    sampleSize: 450,
    strength: 0.65,
    targetFeatures: ['region', 'payment_method'],
    seed: 20202,
  });

  const meanPair = generateSyntheticDatasetPair({
    scenario: 'mean_shift',
    sampleSize: 450,
    strength: 0.85,
    targetFeatures: ['customer_age', 'monthly_spend', 'credit_score'],
    seed: 30303,
  });

  const refMeta = saveDatasetRecord({
    name: 'Baseline Customer Cohort Q1',
    filename: 'customer_reference_q1.csv',
    role: 'reference',
    csvContent: meanPair.referenceCsv,
    isSynthetic: true,
    syntheticScenario: 'Baseline Reference',
    createdAt: new Date(now - 6 * dayMs).toISOString(),
  });

  const curStable = saveDatasetRecord({
    name: 'Weekly Batch W1 (Stable)',
    filename: 'customer_batch_w1_stable.csv',
    role: 'current',
    csvContent: stablePair.currentCsv,
    isSynthetic: true,
    syntheticScenario: 'No Drift (Stable Baseline)',
    createdAt: new Date(now - 4 * dayMs).toISOString(),
  });

  const curCat = saveDatasetRecord({
    name: 'Weekly Batch W2 (Segment Shift)',
    filename: 'customer_batch_w2_categorical.csv',
    role: 'current',
    csvContent: catPair.currentCsv,
    isSynthetic: true,
    syntheticScenario: 'Categorical Distribution Change',
    createdAt: new Date(now - 2 * dayMs).toISOString(),
  });

  const curMean = saveDatasetRecord({
    name: 'Weekly Batch W3 (Mean Shift)',
    filename: 'customer_batch_w3_mean_shift.csv',
    role: 'current',
    csvContent: meanPair.currentCsv,
    isSynthetic: true,
    syntheticScenario: 'Mean Shift',
    createdAt: new Date(now - 4 * 60 * 60 * 1000).toISOString(),
  });

  executeAndPersistAnalysis(
    refMeta.id,
    curStable.id,
    DEFAULT_THRESHOLDS,
    new Date(now - 4 * dayMs + 60000).toISOString()
  );
  executeAndPersistAnalysis(
    refMeta.id,
    curCat.id,
    DEFAULT_THRESHOLDS,
    new Date(now - 2 * dayMs + 60000).toISOString()
  );
  executeAndPersistAnalysis(
    refMeta.id,
    curMean.id,
    DEFAULT_THRESHOLDS,
    new Date(now - 3 * 60 * 60 * 1000).toISOString()
  );
}
