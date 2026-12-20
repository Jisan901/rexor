import * as fs from 'fs';
import * as path from 'path';
import { generateId } from '../core/crypto';
import { RexorDatabase } from '../core/sqlite';
import { DEFAULT_DISK_MAX_SIZE, DiskRecord } from '../core/types';
import { WorkerPool } from '../core/worker-pool';
import { ensureRexorDirs, getDbPath, getDisksDir } from '../server/config';

interface DiskRow {
  id: string;
  name: string;
  owner_id: string;
  file_path: string;
  max_size_bytes: number;
  used_bytes: number;
  file_count: number;
  created_at: string;
  updated_at: string;
}

interface UserRow {
  id: string;
  username: string;
  role: string;
}

export function ensureCliSchema(db: RexorDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS disks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      file_path TEXT NOT NULL,
      max_size_bytes INTEGER NOT NULL,
      used_bytes INTEGER NOT NULL,
      file_count INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      key_hash TEXT UNIQUE NOT NULL,
      owner_id TEXT NOT NULL,
      disk_id TEXT NOT NULL,
      permissions TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
}

function mapDisk(row: DiskRow): DiskRecord {
  return {
    id: row.id,
    name: row.name,
    ownerId: row.owner_id,
    filePath: row.file_path,
    maxSizeBytes: Number(row.max_size_bytes),
    usedBytes: Number(row.used_bytes),
    fileCount: Number(row.file_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function parseSizeArg(sizeArg?: string): number {
  if (!sizeArg || !sizeArg.trim()) {
    return DEFAULT_DISK_MAX_SIZE;
  }

  const normalized = sizeArg.trim().toUpperCase();
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*(B|K|KB|KIB|M|MB|MIB|G|GB|GIB|T|TB|TIB)?$/);
  if (!match) {
    throw new Error(`Invalid size format "${sizeArg}". Examples: 2G, 512M, 100M, 1024K`);
  }

  const value = Number.parseFloat(match[1]);
  const unit = match[2] ?? 'B';
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Size must be a positive number: "${sizeArg}"`);
  }

  const multipliers: Record<string, number> = {
    B: 1,
    K: 1024,
    KB: 1024,
    KIB: 1024,
    M: 1024 * 1024,
    MB: 1024 * 1024,
    MIB: 1024 * 1024,
    G: 1024 * 1024 * 1024,
    GB: 1024 * 1024 * 1024,
    GIB: 1024 * 1024 * 1024,
    T: 1024 * 1024 * 1024 * 1024,
    TB: 1024 * 1024 * 1024 * 1024,
    TIB: 1024 * 1024 * 1024 * 1024,
  };

  return Math.floor(value * multipliers[unit]);
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const idx = Math.min(Math.floor(Math.log(Math.abs(bytes)) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

function openCliDb(): RexorDatabase {
  ensureRexorDirs();
  const db = new RexorDatabase(getDbPath());
  ensureCliSchema(db);
  return db;
}

function findDisk(db: RexorDatabase, idOrName: string): DiskRecord {
  const byId = db.get<DiskRow>('SELECT * FROM disks WHERE id = ?', [idOrName]);
  if (byId) {
    return mapDisk(byId);
  }

  const byName = db.all<DiskRow>(
    'SELECT * FROM disks WHERE name = ? ORDER BY created_at DESC',
    [idOrName],
  );
  if (byName.length === 1) {
    return mapDisk(byName[0]);
  }
  if (byName.length > 1) {
    throw new Error(
      `Multiple disks named "${idOrName}". Specify the disk ID instead: ${byName
        .map((d) => d.id)
        .join(', ')}`,
    );
  }

  throw new Error(`Disk "${idOrName}" not found.`);
}

export async function handleDiskCreate(
  name: string,
  secret: string,
  sizeArg?: string,
): Promise<DiskRecord> {
  if (!name || !name.trim()) {
    throw new Error('Disk name is required.');
  }
  if (!secret || secret.length < 4) {
    throw new Error('Disk secret must be at least 4 characters.');
  }

  const maxSizeBytes = parseSizeArg(sizeArg);
  const db = openCliDb();
  const pool = new WorkerPool(1);

  try {
    const adminUser =
      db.get<UserRow>(
        `SELECT id, username, role FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1`,
      ) ?? db.get<UserRow>('SELECT id, username, role FROM users ORDER BY created_at ASC LIMIT 1');

    if (!adminUser) {
      throw new Error(
        'No user found in database. Run "rexor init --user admin --password <pw>" first.',
      );
    }

    const id = generateId('dsk');
    const filePath = path.join(getDisksDir(), `${id}.rxr`);
    const stats = await pool.createDisk(filePath, secret, maxSizeBytes);
    const now = new Date().toISOString();

    const record: DiskRecord = {
      id,
      name: name.trim(),
      ownerId: adminUser.id,
      filePath,
      maxSizeBytes: stats.maxSizeBytes,
      usedBytes: stats.usedBytes,
      fileCount: stats.fileCount,
      createdAt: now,
      updatedAt: now,
    };

    db.run(
      `INSERT INTO disks (id, name, owner_id, file_path, max_size_bytes, used_bytes, file_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.name,
        record.ownerId,
        record.filePath,
        record.maxSizeBytes,
        record.usedBytes,
        record.fileCount,
        record.createdAt,
        record.updatedAt,
      ],
    );

    console.log('');
    console.log('Encrypted disk created');
    console.log(`  ID:       ${record.id}`);
    console.log(`  Name:     ${record.name}`);
    console.log(`  Owner:    ${adminUser.username} (${adminUser.id})`);
    console.log(`  Max Size: ${formatBytes(record.maxSizeBytes)}`);
    console.log(`  Path:     ${record.filePath}`);
    console.log('');

    return record;
  } finally {
    await pool.shutdown();
    db.close();
  }
}

export function handleDiskList(): DiskRecord[] {
  const db = openCliDb();
  try {
    const rows = db.all<DiskRow>('SELECT * FROM disks ORDER BY created_at DESC');
    const disks = rows.map(mapDisk);

    if (disks.length === 0) {
      console.log('No disks found. Create one with: rexor disk create <name> --secret <secret>');
      return [];
    }

    console.log('');
    console.log(`Found ${disks.length} disk${disks.length === 1 ? '' : 's'}:`);
    console.log('');
    for (const disk of disks) {
      let physicalBytes = 0;
      try {
        physicalBytes = fs.statSync(disk.filePath).size;
      } catch {
        physicalBytes = 0;
      }
      console.log(`  ${disk.name} (${disk.id})`);
      console.log(
        `    Size: ${formatBytes(disk.usedBytes)} / ${formatBytes(disk.maxSizeBytes)} (physical: ${formatBytes(physicalBytes)}) | Files: ${disk.fileCount}`,
      );
      console.log(`    Path: ${disk.filePath}`);
    }
    console.log('');

    return disks;
  } finally {
    db.close();
  }
}

export async function handleDiskInfo(idOrName: string): Promise<void> {
  const db = openCliDb();
  const pool = new WorkerPool(1);

  try {
    const disk = findDisk(db, idOrName);
    const stats = await pool.statDisk(disk.filePath);

    console.log('');
    console.log(`Disk: ${disk.name}`);
    console.log(`  ID:            ${disk.id}`);
    console.log(`  Path:          ${disk.filePath}`);
    console.log(`  Version:       ${stats.version}`);
    console.log(`  Max Size:      ${formatBytes(stats.maxSizeBytes)}`);
    console.log(`  Used Bytes:    ${formatBytes(stats.usedBytes)}`);
    console.log(`  Physical Size: ${formatBytes(stats.physicalBytes)}`);
    console.log(`  File Count:    ${stats.fileCount}`);
    console.log(`  Index Offset:  ${stats.indexOffset}`);
    console.log(`  Index Length:  ${stats.indexLength}`);
    console.log(`  Data End:      ${stats.dataEndOffset}`);
    console.log(`  Created At:    ${disk.createdAt}`);
    console.log(`  Updated At:    ${disk.updatedAt}`);
    console.log('');
  } finally {
    await pool.shutdown();
    db.close();
  }
}

export async function handleDiskVerify(idOrName: string, secret?: string): Promise<boolean> {
  const db = openCliDb();
  const pool = new WorkerPool(1);

  try {
    const disk = findDisk(db, idOrName);
    let key: Buffer | undefined;

    if (secret) {
      const unlocked = await pool.unlockDisk(disk.filePath, secret);
      key = Buffer.from(unlocked.key);
    }

    try {
      const result = await pool.verifyDisk(disk.filePath, key);

      console.log('');
      console.log(`Integrity Verification: ${disk.name} (${disk.id})`);
      console.log(`  Overall: ${result.valid ? 'VALID' : 'INVALID'}`);
      console.log(`  Header:  ${result.headerValid ? 'OK' : 'FAILED'}`);
      console.log(`  Index:   ${result.indexValid ? 'OK' : 'FAILED'}`);
      console.log(`  Footer:  ${result.footerValid ? 'OK' : 'FAILED'}`);
      console.log(`  Files:   ${result.fileCount}`);
      console.log(`  Used:    ${formatBytes(result.usedBytes)}`);
      if (result.error) {
        console.log(`  Error:   ${result.error}`);
      }
      console.log('');

      return result.valid;
    } finally {
      if (key) {
        key.fill(0);
      }
    }
  } finally {
    await pool.shutdown();
    db.close();
  }
}


export async function handleDecryptExtract(
  rxrPath: string,
  secret: string,
  outDirArg?: string,
): Promise<void> {
  const resolvedRxr = path.resolve(rxrPath);
  if (!fs.existsSync(resolvedRxr)) {
    throw new Error(`File not found: ${resolvedRxr}`);
  }
  if (!fs.statSync(resolvedRxr).isFile()) {
    throw new Error(`Path is not a file: ${resolvedRxr}`);
  }

  const baseName = path.basename(resolvedRxr, path.extname(resolvedRxr)) || 'extracted';
  const outDir = path.resolve(outDirArg || path.join(process.cwd(), baseName));

  const pool = new WorkerPool(1);
  let key: Buffer | undefined;
  try {
    const unlocked = await pool.unlockDisk(resolvedRxr, secret);
    key = Buffer.from(unlocked.key);

    const files = await pool.listFiles(resolvedRxr, key);
    fs.mkdirSync(outDir, { recursive: true });

    console.log('');
    console.log(
      `Extracting ${files.length} file${files.length === 1 ? '' : 's'} from ${resolvedRxr}`,
    );
    console.log(`  Output: ${outDir}`);
    console.log('');

    let totalBytes = 0;
    let extractedCount = 0;
    for (const entry of files) {
      // Prevent path traversal from crafted archive paths
      const relPath = entry.path.replace(/^[/\\]+/, '');
      const targetPath = path.resolve(outDir, relPath);
      if (targetPath !== outDir && !targetPath.startsWith(outDir + path.sep)) {
        throw new Error(`Unsafe archive path rejected: ${entry.path}`);
      }

      const fileResult = await pool.getFile(resolvedRxr, key, entry.id);
      if (!fileResult) {
        console.log(`  ! Skipped missing entry: ${entry.path}`);
        continue;
      }

      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, fileResult.data);
      totalBytes += fileResult.data.length;
      extractedCount += 1;
      console.log(`  ✓ ${relPath} (${formatBytes(fileResult.data.length)})`);
    }

    console.log('');
    console.log(
      `Done: extracted ${extractedCount} file${extractedCount === 1 ? '' : 's'} (${formatBytes(totalBytes)}) to ${outDir}`,
    );
    console.log('');
  } finally {
    if (key) {
      key.fill(0);
    }
    await pool.shutdown();
  }
}
