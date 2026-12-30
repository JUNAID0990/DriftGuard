export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatStat(val: number | null | undefined, digits = 3): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(digits);
}

export function formatPVal(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  if (val < 0.0001) return '< 0.0001';
  return val.toFixed(4);
}

export function statusTextClass(status: string): string {
  switch (status) {
    case 'critical':
    case 'significant':
      return 'text-[#EF4444]';
    case 'warning':
      return 'text-[#F59E0B]';
    case 'healthy':
    case 'normal':
      return 'text-[#22C55E]';
    default:
      return 'text-[#A3AEC2]';
  }
}

export function statusDotClass(status: string): string {
  switch (status) {
    case 'critical':
    case 'significant':
      return 'bg-[#EF4444]';
    case 'warning':
      return 'bg-[#F59E0B]';
    case 'healthy':
    case 'normal':
      return 'bg-[#22C55E]';
    default:
      return 'bg-[#718096]';
  }
}

export function statusLabel(status: string): string {
  switch (status) {
    case 'critical':
      return 'Critical Drift';
    case 'significant':
      return 'Drift Detected';
    case 'warning':
      return 'Warning';
    case 'healthy':
      return 'Healthy';
    case 'normal':
      return 'Normal';
    case 'error':
      return 'Data Error';
    default:
      return 'No Data';
  }
}
