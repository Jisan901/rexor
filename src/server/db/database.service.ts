import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { RexorDatabase } from '../../core/sqlite';
import {
  ApiKeyRecord,
  DiskRecord,
  Permission,
  SessionRecord,
  UserRecord,
  UserRole,
} from '../../core/types';
import { ensureRexorDirs, getDbPath } from '../config';

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  role: string;
  created_at: string;
  updated_at: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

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

interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  key_hash: string;
  owner_id: string;
  disk_id: string;
  permissions: string;
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly db: RexorDatabase;

  constructor() {
    ensureRexorDirs();
    this.db = new RexorDatabase(getDbPath());
    this.initSchema();
  }

  onModuleDestroy(): void {
    this.db.close();
  }

  private initSchema(): void {
    this.db.exec(`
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

  // --- Mapping helpers ---

  private mapUser(row: UserRow): UserRecord {
    return {
      id: row.id,
      username: row.username,
      passwordHash: row.password_hash,
      role: row.role as UserRole,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapSession(row: SessionRow): SessionRecord {
    return {
      id: row.id,
      userId: row.user_id,
      tokenHash: row.token_hash,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    };
  }

  private mapDisk(row: DiskRow): DiskRecord {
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

  private mapApiKey(row: ApiKeyRow): ApiKeyRecord {
    return {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      keyHash: row.key_hash,
      ownerId: row.owner_id,
      diskId: row.disk_id,
      permissions: JSON.parse(row.permissions) as Permission[],
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
    };
  }

  // --- Users ---

  createUser(user: UserRecord): UserRecord {
    this.db.run(
      `INSERT INTO users (id, username, password_hash, role, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [user.id, user.username, user.passwordHash, user.role, user.createdAt, user.updatedAt],
    );
    return user;
  }

  getUserById(id: string): UserRecord | undefined {
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    return row ? this.mapUser(row) : undefined;
  }

  getUserByUsername(username: string): UserRecord | undefined {
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE username = ?', [username]);
    return row ? this.mapUser(row) : undefined;
  }

  listUsers(): UserRecord[] {
    return this.db
      .all<UserRow>('SELECT * FROM users ORDER BY created_at ASC')
      .map((r) => this.mapUser(r));
  }

  // --- Sessions ---

  createSession(session: SessionRecord): SessionRecord {
    this.db.run(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [session.id, session.userId, session.tokenHash, session.expiresAt, session.createdAt],
    );
    return session;
  }

  getSessionByTokenHash(tokenHash: string): SessionRecord | undefined {
    const row = this.db.get<SessionRow>('SELECT * FROM sessions WHERE token_hash = ?', [tokenHash]);
    return row ? this.mapSession(row) : undefined;
  }

  deleteSessionByTokenHash(tokenHash: string): void {
    this.db.run('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
  }

  deleteExpiredSessions(nowIso: string): void {
    this.db.run('DELETE FROM sessions WHERE expires_at <= ?', [nowIso]);
  }

  // --- Disks ---

  createDisk(disk: DiskRecord): DiskRecord {
    this.db.run(
      `INSERT INTO disks (id, name, owner_id, file_path, max_size_bytes, used_bytes, file_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        disk.id,
        disk.name,
        disk.ownerId,
        disk.filePath,
        disk.maxSizeBytes,
        disk.usedBytes,
        disk.fileCount,
        disk.createdAt,
        disk.updatedAt,
      ],
    );
    return disk;
  }

  getDiskById(id: string): DiskRecord | undefined {
    const row = this.db.get<DiskRow>('SELECT * FROM disks WHERE id = ?', [id]);
    return row ? this.mapDisk(row) : undefined;
  }

  listDisksByOwner(ownerId: string): DiskRecord[] {
    return this.db
      .all<DiskRow>('SELECT * FROM disks WHERE owner_id = ? ORDER BY created_at DESC', [ownerId])
      .map((r) => this.mapDisk(r));
  }

  updateDiskStats(id: string, usedBytes: number, fileCount: number): void {
    this.db.run(
      'UPDATE disks SET used_bytes = ?, file_count = ?, updated_at = ? WHERE id = ?',
      [usedBytes, fileCount, new Date().toISOString(), id],
    );
  }

  deleteDisk(id: string): void {
    this.db.run('DELETE FROM disks WHERE id = ?', [id]);
  }

  // --- API Keys ---

  createApiKey(apiKey: ApiKeyRecord): ApiKeyRecord {
    this.db.run(
      `INSERT INTO api_keys (id, name, prefix, key_hash, owner_id, disk_id, permissions, expires_at, revoked_at, last_used_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        apiKey.id,
        apiKey.name,
        apiKey.prefix,
        apiKey.keyHash,
        apiKey.ownerId,
        apiKey.diskId,
        JSON.stringify(apiKey.permissions),
        apiKey.expiresAt,
        apiKey.revokedAt,
        apiKey.lastUsedAt,
        apiKey.createdAt,
      ],
    );
    return apiKey;
  }

  getApiKeyByHash(keyHash: string): ApiKeyRecord | undefined {
    const row = this.db.get<ApiKeyRow>('SELECT * FROM api_keys WHERE key_hash = ?', [keyHash]);
    return row ? this.mapApiKey(row) : undefined;
  }

  getApiKeyById(id: string): ApiKeyRecord | undefined {
    const row = this.db.get<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ?', [id]);
    return row ? this.mapApiKey(row) : undefined;
  }

  listApiKeysByOwner(ownerId: string): ApiKeyRecord[] {
    return this.db
      .all<ApiKeyRow>('SELECT * FROM api_keys WHERE owner_id = ? ORDER BY created_at DESC', [ownerId])
      .map((r) => this.mapApiKey(r));
  }

  updateApiKeyLastUsed(id: string, isoTime: string): void {
    this.db.run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', [isoTime, id]);
  }

  revokeApiKey(id: string, ownerId: string): boolean {
    const existing = this.getApiKeyById(id);
    if (!existing || existing.ownerId !== ownerId) {
      return false;
    }
    this.db.run('UPDATE api_keys SET revoked_at = ? WHERE id = ?', [new Date().toISOString(), id]);
    return true;
  }
}
