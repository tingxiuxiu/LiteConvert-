export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatDuration(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return '--:--';
  const total = Math.round(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm.padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

export function formatEta(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '';
  if (seconds <= 0) return '即将完成';
  if (seconds < 60) return `剩余 ${Math.ceil(seconds)} 秒`;
  const m = Math.floor(seconds / 60);
  const s = Math.ceil(seconds % 60);
  return `剩余 ${m} 分 ${s} 秒`;
}

export function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export const STATUS_META = {
  queued: { label: '排队中', tone: 'muted', icon: 'clock' },
  converting: { label: '转换中', tone: 'accent', icon: 'loader' },
  completed: { label: '已完成', tone: 'success', icon: 'check-circle' },
  failed: { label: '失败', tone: 'danger', icon: 'alert-circle' },
  cancelled: { label: '已取消', tone: 'warning', icon: 'x-circle' },
  skipped: { label: '已跳过', tone: 'muted', icon: 'minus-circle' }
};

export function getFormatDef(formatsState, id) {
  if (!formatsState) return null;
  return [...(formatsState.audio || []), ...(formatsState.video || [])].find((f) => f.id === id) || null;
}

export function defaultOptionsFor(formatDef) {
  if (!formatDef || !formatDef.quality) return {};
  const q = formatDef.quality;
  if (q.type === 'bitrate') return { bitrate: q.default };
  if (q.type === 'video') return { resolution: q.defaultResolution, level: q.defaultLevel };
  if (q.type === 'gif') return { width: q.defaultWidth, fps: q.defaultFps };
  return {};
}
