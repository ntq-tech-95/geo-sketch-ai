import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, 'licenses.json');
const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));

const licensee = process.argv[2] || 'Khách hàng NTQ TECH';
const expiresAt = process.argv[3] || '2028-12-31';
const maxDevices = Number(process.argv[4] || 2);

const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
const sig = crypto
  .createHmac('sha256', db.secret)
  .update(`${rawCode}:${expiresAt}`)
  .digest('hex')
  .slice(0, 6)
  .toUpperCase();

const key = `NTQ-${rawCode}-${sig}`;
db.keys.push({
  key,
  licensee,
  tier: 'PRO',
  maxDevices,
  devices: [],
  expiresAt,
});

fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf8');
console.log(`Đã tạo License Key NTQ TECH: ${key} (Chủ sở hữu: ${licensee}, Hạn: ${expiresAt}, Tối đa ${maxDevices} thiết bị)`);
