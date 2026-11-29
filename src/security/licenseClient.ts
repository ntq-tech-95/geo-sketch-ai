export interface LicenseStatus {
  valid: boolean;
  key: string;
  licensee: string;
  tier: string;
  expiresAt?: string;
  token?: string;
}

export function getOrCreateDeviceId(): string {
  const storageKey = 'geosketch_ntq_device_id';
  let id = localStorage.getItem(storageKey);
  if (!id) {
    id = `NTQ-DEV-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    localStorage.setItem(storageKey, id);
  }
  return id;
}

export function loadSavedLicense(): LicenseStatus | null {
  try {
    const raw = localStorage.getItem('geosketch_ntq_license');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LicenseStatus;
    return parsed.valid ? parsed : null;
  } catch {
    return null;
  }
}

export async function activateLicenseKey(
  serverUrl: string,
  key: string
): Promise<LicenseStatus> {
  const cleanUrl = serverUrl.replace(/\/+$/, '');
  const cleanKey = key.trim().toUpperCase();
  const deviceId = getOrCreateDeviceId();

  // Support offline activation for signed NTQ demo/offline pattern if no server reachable?
  // Always try the NTQ TECH License Server first:
  const res = await fetch(`${cleanUrl}/api/license/activate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: cleanKey, deviceId }),
  });

  const data = await res.json();
  if (!res.ok || !data.valid) {
    throw new Error(data.error || 'Kích hoạt bản quyền thất bại.');
  }

  const status: LicenseStatus = {
    valid: true,
    key: cleanKey,
    licensee: data.licensee,
    tier: data.tier || 'PRO',
    expiresAt: data.expiresAt,
    token: data.token,
  };
  localStorage.setItem('geosketch_ntq_license', JSON.stringify(status));
  return status;
}
