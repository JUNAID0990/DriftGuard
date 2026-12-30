import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  FileText,
  Layers,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from './api/client.ts';
import type {
  AlertRecord,
  AnalysisDetail,
  AnalysisSummary,
  DatasetMetadata,
  DriftThresholds,
  OverviewMetrics,
} from './shared/types.ts';
import { DEFAULT_THRESHOLDS } from './shared/types.ts';
import { OverviewPage } from './components/OverviewPage.tsx';
import { DatasetsPage } from './components/DatasetsPage.tsx';
import { AnalysisPage } from './components/AnalysisPage.tsx';
import { ExplorerPage } from './components/ExplorerPage.tsx';
import { AlertsPage } from './components/AlertsPage.tsx';
import { HistoryPage } from './components/HistoryPage.tsx';
import { ReportsPage } from './components/ReportsPage.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';

type PageId =
  | 'overview'
  | 'datasets'
  | 'analysis'
  | 'explorer'
  | 'alerts'
  | 'history'
  | 'reports'
  | 'settings';

const STORAGE_KEY_THRESHOLDS = 'driftguard_default_thresholds_v1';

const PAGE_LABELS: Record<PageId, string> = {
  overview: 'Overview',
  datasets: 'Datasets',
  analysis: 'Drift Analysis',
  explorer: 'Feature Explorer',
  alerts: 'Alerts',
  history: 'Monitoring History',
  reports: 'Reports',
  settings: 'Settings',
};

function loadSavedThresholds(): DriftThresholds {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_THRESHOLDS);
    if (!raw) return DEFAULT_THRESHOLDS;
    const parsed = JSON.parse(raw) as Partial<DriftThresholds>;
    return { ...DEFAULT_THRESHOLDS, ...parsed };
  } catch {
    return DEFAULT_THRESHOLDS;
  }
}

export default function App() {
  const [page, setPage] = useState<PageId>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspace, setWorkspace] = useState('Production ML');
  const [periodRuns, setPeriodRuns] = useState<'all' | '7' | '3'>('all');

  const [apiConnected, setApiConnected] = useState<boolean | null>(null);
  const [engineLabel, setEngineLabel] = useState('');
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [datasets, setDatasets] = useState<DatasetMetadata[]>([]);
  const [history, setHistory] = useState<AnalysisSummary[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [activeAnalysis, setActiveAnalysis] = useState<AnalysisDetail | null>(null);
  const [defaultThresholds, setDefaultThresholds] = useState<DriftThresholds>(loadSavedThresholds);

  const [selectedRefId, setSelectedRefId] = useState('');
  const [selectedCurId, setSelectedCurId] = useState('');
  const [selectedFeatureName, setSelectedFeatureName] = useState('');
  const [reportAnalysisId, setReportAnalysisId] = useState('');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [runningAnalysis, setRunningAnalysis] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const profileRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
      if (workspaceRef.current && !workspaceRef.current.contains(e.target as Node)) {
        setWorkspaceOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const loadAll = useCallback(
    async (preferredAnalysisId?: string, showSpinner = false) => {
      if (showSpinner) setRefreshing(true);
      try {
        const [health, ov, ds, hist, al] = await Promise.all([
          api.health(),
          api.overview(),
          api.listDatasets(),
          api.listHistory(),
          api.listAlerts(),
        ]);
        setApiConnected(true);
        setEngineLabel(health.engine);
        setOverview(ov);
        setDatasets(ds);
        setHistory(hist);
        setAlerts(al);

        setSelectedRefId((prev) => {
          if (prev && ds.some((d) => d.id === prev)) return prev;
          return ds.find((d) => d.role === 'reference')?.id ?? ds[0]?.id ?? '';
        });
        setSelectedCurId((prev) => {
          if (prev && ds.some((d) => d.id === prev)) return prev;
          return ds.find((d) => d.role === 'current')?.id ?? ds[1]?.id ?? ds[0]?.id ?? '';
        });

        const targetId = preferredAnalysisId ?? hist[0]?.id;
        if (targetId) {
          const detail = await api.getAnalysis(targetId);
          setActiveAnalysis(detail);
          setReportAnalysisId((prev) => prev || detail.id);
          setSelectedFeatureName((prev) =>
            detail.features.some((f) => f.featureName === prev)
              ? prev
              : detail.features[0]?.featureName ?? ''
          );
        } else {
          setActiveAnalysis(null);
        }
      } catch (err) {
        setApiConnected(false);
        notify(err instanceof Error ? err.message : 'Unable to reach DriftGuard API.', 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveDefaultThresholds = useCallback((next: DriftThresholds) => {
    setDefaultThresholds(next);
    try {
      window.localStorage.setItem(STORAGE_KEY_THRESHOLDS, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const openAnalysisById = useCallback(
    async (analysisId: string, featureName?: string, targetPage: PageId = 'analysis') => {
      try {
        const detail = await api.getAnalysis(analysisId);
        setActiveAnalysis(detail);
        setReportAnalysisId(detail.id);
        setSelectedFeatureName(featureName ?? detail.features[0]?.featureName ?? '');
        setPage(featureName ? 'explorer' : targetPage);
        setMobileMenuOpen(false);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not load analysis details.', 'error');
      }
    },
    [notify]
  );

  const handleRunAnalysis = useCallback(
    async (thresholds: DriftThresholds) => {
      if (!selectedRefId || !selectedCurId) {
        notify('Select both a reference and a current dataset.', 'error');
        return;
      }
      setRunningAnalysis(true);
      try {
        const detail = await api.runAnalysis({
          reference_dataset_id: selectedRefId,
          current_dataset_id: selectedCurId,
          thresholds,
        });
        setActiveAnalysis(detail);
        setReportAnalysisId(detail.id);
        setSelectedFeatureName(detail.features[0]?.featureName ?? '');
        await loadAll(detail.id);
        notify(
          `Analysis completed: ${detail.driftedFeaturesCount} drifted, ${detail.warningFeaturesCount} warning of ${detail.totalFeatures} features.`,
          'success'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Drift analysis failed.', 'error');
      } finally {
        setRunningAnalysis(false);
      }
    },
    [loadAll, notify, selectedCurId, selectedRefId]
  );

  const handleAcknowledgeAlert = useCallback(
    async (alertId: string, acknowledged: boolean) => {
      try {
        const updated = await api.acknowledgeAlert(alertId, acknowledged);
        setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        const ov = await api.overview();
        setOverview(ov);
        notify(acknowledged ? 'Alert marked as read.' : 'Alert reopened.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to update alert.', 'error');
      }
    },
    [notify]
  );

  const openAlertsCount = alerts.filter((a) => !a.acknowledged).length;

  const navItems: Array<{
    id: PageId;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'datasets', label: 'Datasets', icon: Database },
    { id: 'analysis', label: 'Drift Analysis', icon: Activity },
    { id: 'explorer', label: 'Feature Explorer', icon: BarChart3 },
    { id: 'alerts', label: 'Alerts', icon: Bell, count: openAlertsCount },
    { id: 'history', label: 'Monitoring History', icon: Clock },
    { id: 'reports', label: 'Reports', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const renderSidebar = (isMobile = false) => {
    const collapsed = isMobile ? false : sidebarCollapsed;
    return (
      <div className="flex h-full flex-col border-r border-[#263247] bg-[#0C1220] text-[#A3AEC2]">
        {/* Brand */}
        <div
          className={`flex items-center border-b border-[#263247] px-4 py-4 ${
            collapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#8B5CF6] to-[#3B82F6] text-white shadow-[0_0_16px_rgba(139,92,246,0.35)]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-[#F1F5F9]">
                  DriftGuard AI
                </p>
                <p className="truncate text-[11px] text-[#718096]">Data Observability</p>
              </div>
            )}
          </div>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="rounded-md p-1 text-[#718096] hover:bg-[#151E2E] hover:text-[#F1F5F9]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            !collapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="Collapse sidebar"
                className="rounded-md p-1 text-[#718096] transition-colors hover:bg-[#151E2E] hover:text-[#F1F5F9]"
              >
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              </button>
            )
          )}
        </div>

        {/* Workspace Selector */}
        {!collapsed && (
          <div className="relative border-b border-[#263247] px-3 py-3" ref={isMobile ? undefined : workspaceRef}>
            <button
              type="button"
              onClick={() => setWorkspaceOpen((o) => !o)}
              aria-expanded={workspaceOpen}
              className="flex w-full items-center justify-between rounded-md border border-[#263247] bg-[#111827] px-2.5 py-2 text-left text-xs transition-colors hover:border-[#3B4A63]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Layers className="h-3.5 w-3.5 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                <span className="truncate font-medium text-[#F1F5F9]">{workspace}</span>
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#718096]" aria-hidden="true" />
            </button>
            {workspaceOpen && (
              <div className="absolute left-3 right-3 top-[calc(100%-4px)] z-30 rounded-md border border-[#263247] bg-[#1A2536] py-1 shadow-xl">
                {['Production ML', 'Staging Pipelines', 'Academic Demo'].map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setWorkspace(name);
                      setWorkspaceOpen(false);
                      notify(`Workspace switched to ${name}.`, 'success');
                    }}
                    className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs transition-colors hover:bg-[#263247]/60 ${
                      workspace === name ? 'text-[#F1F5F9]' : 'text-[#A3AEC2]'
                    }`}
                  >
                    <span>{name}</span>
                    {workspace === name && <span className="h-1.5 w-1.5 rounded-full bg-[#8B5CF6]" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Navigation Links */}
        <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
          {!isMobile && collapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              className="mb-2 flex w-full items-center justify-center rounded-md py-2 text-[#718096] transition-colors hover:bg-[#151E2E] hover:text-[#F1F5F9]"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          {navItems.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed ? item.label : undefined}
                onClick={() => {
                  setPage(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`group relative flex w-full items-center rounded-md px-2.5 py-2 text-[13px] font-medium transition-all duration-150 ${
                  collapsed ? 'justify-center' : 'justify-between'
                } ${
                  active
                    ? 'bg-[#1A2536] text-[#F1F5F9] shadow-[inset_0_0_0_1px_rgba(139,92,246,0.35)]'
                    : 'text-[#A3AEC2] hover:bg-[#151E2E] hover:text-[#F1F5F9]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      active ? 'text-[#8B5CF6]' : 'text-[#718096] group-hover:text-[#A3AEC2]'
                    }`}
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                </span>
                {!collapsed && typeof item.count === 'number' && item.count > 0 && (
                  <span className="font-mono text-[11px] font-medium tabular-nums text-[#F59E0B]">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* User Profile Footer */}
        <div className="border-t border-[#263247] px-3 py-3">
          <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#3B4A63] bg-[#151E2E] text-xs font-semibold text-[#22D3EE]">
              ML
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-[#F1F5F9]">MLOps Team</p>
                <p className="truncate text-[11px] text-[#718096]">
                  {apiConnected === true
                    ? 'API Connected'
                    : apiConnected === false
                      ? 'API Offline'
                      : 'Connecting...'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="dg-canvas-bg flex min-h-screen text-[#F1F5F9]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 lg:sticky lg:top-0 lg:block lg:h-screen ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-64 shadow-2xl">{renderSidebar(true)}</aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-[#263247] bg-[#0C1220]/90 px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-[#263247] bg-[#111827] p-2 text-[#A3AEC2] hover:border-[#3B4A63] hover:text-[#F1F5F9] lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <div className="hidden items-center gap-1.5 text-[11px] text-[#718096] sm:flex">
                <span>DriftGuard AI</span>
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
                <span>{workspace}</span>
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
                <span className="text-[#A3AEC2]">{PAGE_LABELS[page]}</span>
              </div>
              <h1 className="truncate text-lg font-semibold tracking-tight text-[#F1F5F9] sm:text-[26px] sm:leading-tight">
                {PAGE_LABELS[page]}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {page === 'overview' && (
              <select
                aria-label="Analysis period"
                value={periodRuns}
                onChange={(e) => setPeriodRuns(e.target.value as 'all' | '7' | '3')}
                className="dg-input hidden rounded-md px-2.5 py-1.5 text-xs text-[#F1F5F9] md:block"
              >
                <option value="all">All runs</option>
                <option value="7">Last 7 runs</option>
                <option value="3">Last 3 runs</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => void loadAll(activeAnalysis?.id, true)}
              disabled={refreshing}
              aria-label="Refresh data"
              title="Refresh from backend"
              className="rounded-md border border-[#263247] bg-[#111827] p-2 text-[#A3AEC2] transition-colors hover:border-[#3B4A63] hover:text-[#F1F5F9] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => setPage('alerts')}
              aria-label={`Open alerts (${openAlertsCount} unread)`}
              className="relative rounded-md border border-[#263247] bg-[#111827] p-2 text-[#A3AEC2] transition-colors hover:border-[#3B4A63] hover:text-[#F1F5F9]"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {openAlertsCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
              )}
            </button>

            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((p) => !p)}
                aria-expanded={profileOpen}
                aria-label="Open profile menu"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[#3B4A63] bg-[#151E2E] text-xs font-semibold text-[#22D3EE] transition-colors hover:border-[#8B5CF6]"
              >
                ML
              </button>
              {profileOpen && (
                <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-52 rounded-md border border-[#263247] bg-[#1A2536] py-1 shadow-2xl">
                  <div className="border-b border-[#263247] px-3 py-2">
                    <p className="text-xs font-medium text-[#F1F5F9]">MLOps Team</p>
                    <p className="truncate text-[11px] text-[#718096]">{workspace}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPage('settings');
                      setProfileOpen(false);
                    }}
                    className="block w-full px-3 py-1.5 text-left text-xs text-[#A3AEC2] hover:bg-[#263247]/60 hover:text-[#F1F5F9]"
                  >
                    Monitoring Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPage('reports');
                      setProfileOpen(false);
                    }}
                    className="block w-full px-3 py-1.5 text-left text-xs text-[#A3AEC2] hover:bg-[#263247]/60 hover:text-[#F1F5F9]"
                  >
                    Export Reports
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPage('history');
                      setProfileOpen(false);
                    }}
                    className="block w-full px-3 py-1.5 text-left text-xs text-[#A3AEC2] hover:bg-[#263247]/60 hover:text-[#F1F5F9]"
                  >
                    Monitoring History
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {apiConnected === false && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]"
            >
              <span>Unable to connect to the DriftGuard API server. Verify the backend is running.</span>
              <button
                type="button"
                onClick={() => void loadAll(activeAnalysis?.id, true)}
                className="rounded-md border border-[#EF4444]/50 bg-[#1A2536] px-3 py-1 text-xs font-medium text-[#F1F5F9] hover:border-[#EF4444]"
              >
                Retry connection
              </button>
            </div>
          )}

          {page === 'overview' && (
            <OverviewPage
              metrics={overview}
              activeAnalysis={activeAnalysis}
              periodRuns={periodRuns}
              loading={loading}
              onNavigate={(target, analysisId) => {
                if (analysisId) {
                  void openAnalysisById(
                    analysisId,
                    undefined,
                    target === 'reports' ? 'reports' : 'analysis'
                  );
                } else {
                  setPage(target);
                }
              }}
              onInspectFeature={(featureName) => {
                setSelectedFeatureName(featureName);
                setPage('explorer');
              }}
            />
          )}

          {page === 'datasets' && (
            <DatasetsPage
              datasets={datasets}
              onRefresh={async () => {
                await loadAll(activeAnalysis?.id);
              }}
              onPairReady={(refId, curId) => {
                setSelectedRefId(refId);
                setSelectedCurId(curId);
                setPage('analysis');
              }}
              onNotify={notify}
            />
          )}

          {page === 'analysis' && (
            <AnalysisPage
              datasets={datasets}
              activeAnalysis={activeAnalysis}
              defaultThresholds={defaultThresholds}
              selectedRefId={selectedRefId}
              selectedCurId={selectedCurId}
              onSelectRefId={setSelectedRefId}
              onSelectCurId={setSelectedCurId}
              onRunAnalysis={handleRunAnalysis}
              running={runningAnalysis}
              onInspectFeature={(featureName) => {
                setSelectedFeatureName(featureName);
                setPage('explorer');
              }}
            />
          )}

          {page === 'explorer' && (
            <ExplorerPage
              activeAnalysis={activeAnalysis}
              selectedFeatureName={selectedFeatureName}
              onSelectFeature={setSelectedFeatureName}
            />
          )}

          {page === 'alerts' && (
            <AlertsPage
              alerts={alerts}
              history={history}
              loading={loading}
              onAcknowledge={handleAcknowledgeAlert}
              onOpenAnalysis={(analysisId, featureName) => {
                void openAnalysisById(analysisId, featureName);
              }}
            />
          )}

          {page === 'history' && (
            <HistoryPage
              history={history}
              loading={loading}
              onOpenAnalysis={(analysisId) => void openAnalysisById(analysisId, undefined, 'analysis')}
              onOpenReport={(analysisId) => {
                setReportAnalysisId(analysisId);
                setPage('reports');
              }}
            />
          )}

          {page === 'reports' && (
            <ReportsPage
              history={history}
              initialAnalysisId={reportAnalysisId}
              onNotify={notify}
            />
          )}

          {page === 'settings' && (
            <SettingsPage
              defaultThresholds={defaultThresholds}
              onSaveThresholds={handleSaveDefaultThresholds}
              apiConnected={apiConnected}
              engineLabel={engineLabel}
              datasetsCount={datasets.length}
              analysesCount={history.length}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-3 rounded-lg border px-4 py-3 text-[13px] shadow-2xl ${
            toast.type === 'error'
              ? 'border-[#EF4444]/40 bg-[#1A2536] text-[#FCA5A5]'
              : 'border-[#3B4A63] bg-[#1A2536] text-[#F1F5F9]'
          }`}
        >
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-[#718096] hover:text-[#F1F5F9]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
