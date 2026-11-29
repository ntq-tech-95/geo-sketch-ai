/**
 * NTQ TECH — Persistent License Store for GeoSketch AI Server
 *
 * - Automatically uses Upstash Redis REST API (zero npm dependencies, free tier 500k cmds/mo)
 *   when UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set.
 * - Falls back seamlessly to local JSON file (LICENSES_FILE) when Upstash env vars are not set.
 */
import fs from 'node:fs';
import path from 'node:path';

export function createLicenseStore(options) {
  const {
    defaultFile,
    licensesFile,
    env = process.env,
    fetchImpl = fetch,
  } = options;

  const upstashUrl = String(env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const upstashToken = String(env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  const redisKey = String(env.UPSTASH_LICENSES_KEY || 'geosketch:licenses:v1').trim();
  const useUpstash = Boolean(upstashUrl && upstashToken);

  // Ensure custom local LICENSES_FILE (e.g. Render Disk) exists
  if (licensesFile !== defaultFile && !fs.existsSync(licensesFile)) {
    fs.mkdirSync(path.dirname(licensesFile), { recursive: true });
    fs.copyFileSync(defaultFile, licensesFile);
  }

  function applySecretOverride(db) {
    if (env.LICENSE_SECRET && env.LICENSE_SECRET.trim()) {
      db.secret = env.LICENSE_SECRET.trim();
    }
    return db;
  }

  function readLocalFile() {
    const src = fs.existsSync(licensesFile) ? licensesFile : defaultFile;
    return applySecretOverride(JSON.parse(fs.readFileSync(src, 'utf8')));
  }

  function writeLocalFile(db) {
    try {
      fs.writeFileSync(licensesFile, JSON.stringify(db, null, 2), 'utf8');
    } catch {
      // Ignore read-only local FS errors when Upstash is primary
    }
  }

  async function upstashCommand(cmdArray) {
    const res = await fetchImpl(upstashUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${upstashToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(cmdArray),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Upstash Redis lỗi (${res.status}): ${txt.slice(0, 180)}`);
    }
    return res.json();
  }

  async function loadDb() {
    if (!useUpstash) {
      return readLocalFile();
    }
    try {
      const data = await upstashCommand(['GET', redisKey]);
      if (typeof data?.result === 'string' && data.result.trim()) {
        return applySecretOverride(JSON.parse(data.result));
      }
      // First boot on empty Redis -> seed from bundled licenses.json
      const seed = readLocalFile();
      await upstashCommand(['SET', redisKey, JSON.stringify(seed)]);
      return seed;
    } catch (err) {
      console.warn('[NTQ LicenseStore] Không đọc được Upstash Redis, tạm fallback file cục bộ:', err instanceof Error ? err.message : err);
      return readLocalFile();
    }
  }

  async function saveDb(db) {
    writeLocalFile(db);
    if (useUpstash) {
      await upstashCommand(['SET', redisKey, JSON.stringify(db)]);
    }
  }

  function getStorageMode() {
    return useUpstash ? 'upstash-redis' : 'local-file';
  }

  return {
    loadDb,
    saveDb,
    getStorageMode,
  };
}
