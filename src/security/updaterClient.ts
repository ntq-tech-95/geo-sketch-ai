export const CURRENT_APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

export interface UpdateCheckResult {
  state: 'up-to-date' | 'available' | 'downloading' | 'downloaded' | 'error';
  currentVersion: string;
  latestVersion: string;
  releaseNotes?: string;
  publishedAt?: string;
  downloadUrl?: string;
  isDesktopElectron: boolean;
  percent?: number;
  message: string;
}

export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export async function checkForAppUpdate(
  proxyUrl: string,
  desktopFeedUrl?: string
): Promise<UpdateCheckResult> {
  const isElectron = Boolean(window.geoSketchDesktop?.isElectron);

  // 1. If packaged Electron app, try native electron-updater first
  if (isElectron && window.geoSketchDesktop?.checkForUpdates) {
    const res = await window.geoSketchDesktop.checkForUpdates(desktopFeedUrl);
    if (res.ok) {
      const current = res.currentVersion || CURRENT_APP_VERSION;
      const info = (res.updateInfo ?? {}) as { version?: string; releaseNotes?: string };
      const latest = info.version || current;
      const cmp = compareVersions(latest, current);
      if (cmp > 0) {
        return {
          state: 'available',
          currentVersion: current,
          latestVersion: latest,
          releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : undefined,
          isDesktopElectron: true,
          message: `Đã có phiên bản mới v${latest} từ NTQ TECH!`,
        };
      }
      return {
        state: 'up-to-date',
        currentVersion: current,
        latestVersion: latest,
        isDesktopElectron: true,
        message: `Bạn đang dùng phiên bản mới nhất (v${current}).`,
      };
    }
  }

  // 2. Check NTQ TECH server /api/version, or fallback to local public/version.json
  const urlsToTry: string[] = [];
  if (proxyUrl.trim()) {
    urlsToTry.push(`${proxyUrl.trim().replace(/\/+$/, '')}/api/version`);
  }
  urlsToTry.push('./version.json');

  for (const url of urlsToTry) {
    try {
      const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) continue;
      const data = await res.json();
      const latest = String(data.latestVersion || CURRENT_APP_VERSION);
      const cmp = compareVersions(latest, CURRENT_APP_VERSION);
      const platform = window.geoSketchDesktop?.platform;
      const dlUrl =
        platform === 'darwin'
          ? data.downloadUrlMac || data.downloadUrlWin
          : data.downloadUrlWin || data.downloadUrlMac;

      if (cmp > 0) {
        return {
          state: 'available',
          currentVersion: CURRENT_APP_VERSION,
          latestVersion: latest,
          releaseNotes: data.releaseNotes,
          publishedAt: data.publishedAt,
          downloadUrl: dlUrl || undefined,
          isDesktopElectron: isElectron,
          message: `Đã có phiên bản mới v${latest} từ NTQ TECH!`,
        };
      }
      return {
        state: 'up-to-date',
        currentVersion: CURRENT_APP_VERSION,
        latestVersion: latest,
        releaseNotes: data.releaseNotes,
        publishedAt: data.publishedAt,
        isDesktopElectron: isElectron,
        message: `Bạn đang dùng phiên bản mới nhất (v${CURRENT_APP_VERSION}).`,
      };
    } catch {
      // Try next source
    }
  }

  return {
    state: 'error',
    currentVersion: CURRENT_APP_VERSION,
    latestVersion: CURRENT_APP_VERSION,
    isDesktopElectron: isElectron,
    message: 'Không kết nối được máy chủ cập nhật. Hãy kiểm tra mạng hoặc URL Server NTQ TECH.',
  };
}
