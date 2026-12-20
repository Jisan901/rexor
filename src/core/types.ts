export type Permission = 'read' | 'write' | 'delete' | 'admin';

export type UserRole = 'admin' | 'user';

export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  username: string;
  role: UserRole;
  createdAt: string;
}

export interface DiskRecord {
  id: string;
  name: string;
  ownerId: string;
  filePath: string;
  maxSizeBytes: number;
  usedBytes: number;
  fileCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DiskInfo extends DiskRecord {
  unlocked: boolean;
  physicalBytes: number;
}

export interface FileEntry {
  id: string;
  path: string;
  name: string;
  size: number;
  encryptedSize: number;
  mimeType: string;
  sha256: string;
  offset: number;
  length: number;
  iv: string;
  authTag: string;
  compressed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicFileEntry {
  id: string;
  path: string;
  name: string;
  size: number;
  encryptedSize: number;
  mimeType: string;
  sha256: string;
  compressed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  keyHash: string;
  ownerId: string;
  diskId: string; // specific disk ID or '*' for all disks owned by user
  permissions: Permission[];
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface PublicApiKey {
  id: string;
  name: string;
  prefix: string;
  diskId: string;
  permissions: Permission[];
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
}

export interface AuthContext {
  type: 'session' | 'api_key';
  userId: string;
  username: string;
  role: UserRole;
  diskId?: string; // '*' or specific disk ID when api_key
  permissions: Permission[];
  apiKeyId?: string;
}

export interface DiskStats {
  maxSizeBytes: number;
  usedBytes: number;
  physicalBytes: number;
  fileCount: number;
  indexOffset: number;
  indexLength: number;
  dataEndOffset: number;
  version: number;
}

export interface DiskVerifyResult {
  valid: boolean;
  headerValid: boolean;
  indexValid: boolean;
  footerValid: boolean;
  fileCount: number;
  usedBytes: number;
  error?: string;
}

export const DEFAULT_DISK_MAX_SIZE = 2 * 1024 * 1024 * 1024; // 2 GiB
export const ALL_PERMISSIONS: Permission[] = ['read', 'write', 'delete', 'admin'];

