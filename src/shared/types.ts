export type DatasetRole = 'reference' | 'current';

export type FeatureType = 'numerical' | 'categorical';

export type DriftStatus = 'normal' | 'warning' | 'significant' | 'error';

export type OverallStatus = 'healthy' | 'warning' | 'critical';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export type DriftScenario =
  | 'none'
  | 'mean_shift'
  | 'variance_shift'
  | 'sudden_change'
  | 'categorical_shift';

export interface ColumnProfile {
  name: string;
  inferredType: FeatureType;
  nonNullCount: number;
  missingCount: number;
  missingPct: number;
  uniqueCount: number;
  isConstant: boolean;
  isEmpty: boolean;
  sampleValues: string[];
  mean?: number | null;
  std?: number | null;
  min?: number | null;
  max?: number | null;
  median?: number | null;
}

export interface DatasetMetadata {
  id: string;
  name: string;
  filename: string;
  role: DatasetRole;
  fileSizeBytes: number;
  rowCount: number;
  columnCount: number;
  missingValuesTotal: number;
  missingPct: number;
  duplicateRows: number;
  duplicatePct: number;
  isSynthetic: boolean;
  syntheticScenario: string | null;
  columns: ColumnProfile[];
  createdAt: string;
}

export interface DriftThresholds {
  ksAlpha: number;
  psiWarning: number;
  psiCritical: number;
  chiSquareAlpha: number;
  jsdWarning: number;
  jsdCritical: number;
  useFdrCorrection: boolean;
  numBins: number;
}

export const DEFAULT_THRESHOLDS: DriftThresholds = {
  ksAlpha: 0.05,
  psiWarning: 0.1,
  psiCritical: 0.2,
  chiSquareAlpha: 0.05,
  jsdWarning: 0.05,
  jsdCritical: 0.15,
  useFdrCorrection: true,
  numBins: 10,
};

export interface HistogramBin {
  label: string;
  lowerBound: number | null;
  upperBound: number | null;
  referenceCount: number;
  currentCount: number;
  referencePct: number;
  currentPct: number;
  psiContribution: number;
}

export interface CategoryDistributionItem {
  category: string;
  referenceCount: number;
  currentCount: number;
  referencePct: number;
  currentPct: number;
  isNewInCurrent: boolean;
  isMissingInCurrent: boolean;
}

export interface FeatureNumericSummary {
  mean: number | null;
  std: number | null;
  min: number | null;
  max: number | null;
  median: number | null;
  q25: number | null;
  q75: number | null;
}

export interface FeatureDriftResult {
  id: string;
  analysisId: string;
  featureName: string;
  featureType: FeatureType;
  ksStatistic: number | null;
  pValue: number | null;
  adjustedPValue: number | null;
  psi: number | null;
  chiSquareStatistic: number | null;
  degreesOfFreedom: number | null;
  jsDivergence: number | null;
  statisticallySignificant: boolean;
  practicalMagnitude: 'none' | 'moderate' | 'significant';
  driftStatus: DriftStatus;
  referenceMissingPct: number;
  currentMissingPct: number;
  missingPctDelta: number;
  referenceUniqueCount: number;
  currentUniqueCount: number;
  newCategories: string[];
  missingCategories: string[];
  warnings: string[];
  referenceSummary: FeatureNumericSummary | null;
  currentSummary: FeatureNumericSummary | null;
  histogram: HistogramBin[];
  categories: CategoryDistributionItem[];
  explanation: string;
  suggestedAction: string;
}

export interface SchemaChanges {
  addedColumns: string[];
  removedColumns: string[];
  typeMismatches: Array<{
    column: string;
    referenceType: FeatureType;
    currentType: FeatureType;
  }>;
  commonColumnsCount: number;
}

export interface AlertRecord {
  id: string;
  analysisId: string;
  featureName: string;
  featureType: FeatureType | 'schema';
  severity: AlertSeverity;
  title: string;
  statusLabel: string;
  ksStatistic: number | null;
  pValue: number | null;
  adjustedPValue: number | null;
  psi: number | null;
  chiSquareStatistic: number | null;
  jsDivergence: number | null;
  message: string;
  suggestedAction: string;
  acknowledged: boolean;
  createdAt: string;
}

export interface AnalysisSummary {
  id: string;
  referenceDatasetId: string;
  currentDatasetId: string;
  referenceDatasetName: string;
  currentDatasetName: string;
  referenceIsSynthetic: boolean;
  currentIsSynthetic: boolean;
  overallStatus: OverallStatus;
  totalFeatures: number;
  driftedFeaturesCount: number;
  warningFeaturesCount: number;
  healthyFeaturesCount: number;
  errorFeaturesCount: number;
  meanPsi: number | null;
  meanJsd: number | null;
  schemaChanges: SchemaChanges;
  thresholds: DriftThresholds;
  summaryText: string;
  createdAt: string;
}

export interface AnalysisDetail extends AnalysisSummary {
  features: FeatureDriftResult[];
  alerts: AlertRecord[];
  referenceDataset: DatasetMetadata | null;
  currentDataset: DatasetMetadata | null;
}

export interface OverviewMetrics {
  totalAnalyses: number;
  totalDatasets: number;
  totalMonitoredFeatures: number;
  driftedFeatures: number;
  warningFeatures: number;
  healthyFeatures: number;
  openAlerts: number;
  criticalAlerts: number;
  systemHealthStatus: OverallStatus | 'no_data';
  systemHealthScore: number | null;
  latestAnalysis: AnalysisSummary | null;
  historyTimeline: Array<{
    id: string;
    label: string;
    date: string;
    driftedCount: number;
    warningCount: number;
    healthyCount: number;
    overallStatus: OverallStatus;
    meanPsi: number;
  }>;
  featureDistribution: {
    healthy: number;
    warning: number;
    significant: number;
    error: number;
  };
  recentActivity: Array<{
    id: string;
    type: 'analysis' | 'dataset' | 'alert';
    title: string;
    detail: string;
    status: string;
    timestamp: string;
  }>;
}

export interface GeneratedReport {
  generatedAt: string;
  analysis: AnalysisSummary;
  referenceDataset: DatasetMetadata | null;
  currentDataset: DatasetMetadata | null;
  features: FeatureDriftResult[];
  alerts: AlertRecord[];
  overallFindings: string[];
  suggestedActions: string[];
}
