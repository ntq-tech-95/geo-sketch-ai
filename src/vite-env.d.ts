/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface DesktopUpdateStatusPayload {
  state: 'checking' | 'available' | 'up-to-date' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  releaseNotes?: string;
  message: string;
}

interface Window {
  geoSketchDesktop?: {
    platform: string;
    isElectron: boolean;
    openExternal?: (url: string) => Promise<boolean>;
    aiPost?: (req: {
      url: string;
      headers: Record<string, string>;
      body: string;
    }) => Promise<{ ok: boolean; status: number; text: string }>;
    checkForUpdates: (feedUrl?: string) => Promise<{
      ok: boolean;
      devMode?: boolean;
      currentVersion?: string;
      updateInfo?: { version?: string; releaseNotes?: string } | null;
      error?: string;
    }>;
    downloadUpdate: () => Promise<{ ok: boolean; error?: string }>;
    installUpdate: () => void;
    onUpdateStatus: (cb: (payload: DesktopUpdateStatusPayload) => void) => () => void;
  };
}
