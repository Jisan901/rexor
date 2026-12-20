export type Permission = 'read' | 'write' | 'delete' | 'admin';

export type UserRole = 'admin' | 'user';

export interface PublicUser {
  id: string;
  username: string;
  role: UserRole;
  createdAt: string;
}

export interface DiskInfo {
  id: string;
  name: string;
  ownerId: string;
  filePath: string;
  maxSizeBytes: number;
  usedBytes: number;
  fileCount: number;
  unlocked: boolean;
  physicalBytes: number;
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

export interface DiskVerifyResult {
  valid: boolean;
  headerValid: boolean;
  indexValid: boolean;
  footerValid: boolean;
  fileCount: number;
  usedBytes: number;
  error?: string;
}

export interface LoginResponse {
  token: string;
  user: PublicUser;
  expiresAt?: string;
}

export interface CreateKeyResponse {
  key: string;
  apiKey: PublicApiKey;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  detail?: string;
}

export const ALL_PERMISSIONS: Permission[] = ['read', 'write', 'delete', 'admin'];
export const DEFAULT_DISK_MAX_SIZE = 2 * 1024 * 1024 * 1024; // 2 GiB
