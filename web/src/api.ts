import type {
  CreateKeyResponse,
  DiskInfo,
  DiskVerifyResult,
  LoginResponse,
  Permission,
  PublicApiKey,
  PublicFileEntry,
  PublicUser,
} from './types';

const TOKEN_KEY = 'rexor_token';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (!isFormData && init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...init, headers });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.message === 'string') {
        message = errBody.message;
      } else if (Array.isArray(errBody?.message) && errBody.message.length > 0) {
        message = errBody.message.join(', ');
      } else if (typeof errBody?.error === 'string') {
        message = errBody.error;
      }
    } catch {
      const text = await res.text().catch(() => '');
      if (text) message = text.slice(0, 200);
    }
    throw new ApiError(message, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return undefined as T;
}

export const api = {
  async login(username: string, password: string): Promise<LoginResponse> {
    const data = await request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setToken(data.token);
    return data;
  },

  async logout(): Promise<void> {
    try {
      await request<void>('/api/auth/logout', { method: 'POST' });
    } finally {
      setToken(null);
    }
  },

  async me(): Promise<PublicUser> {
    const data = await request<PublicUser | { user: PublicUser }>('/api/auth/me');
    return 'user' in data ? data.user : data;
  },

  async listDisks(): Promise<DiskInfo[]> {
    const data = await request<DiskInfo[] | { disks: DiskInfo[] }>('/api/disks');
    return Array.isArray(data) ? data : data.disks;
  },

  async createDisk(input: {
    name: string;
    secret: string;
    maxSizeBytes?: number;
  }): Promise<DiskInfo> {
    return request<DiskInfo>('/api/disks', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async unlockDisk(diskId: string, secret: string): Promise<DiskInfo> {
    return request<DiskInfo>(`/api/disks/${encodeURIComponent(diskId)}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ secret }),
    });
  },

  async lockDisk(diskId: string): Promise<DiskInfo> {
    return request<DiskInfo>(`/api/disks/${encodeURIComponent(diskId)}/lock`, {
      method: 'POST',
    });
  },

  async verifyDisk(diskId: string): Promise<DiskVerifyResult> {
    return request<DiskVerifyResult>(`/api/disks/${encodeURIComponent(diskId)}/verify`, {
      method: 'POST',
    });
  },

  async compactDisk(diskId: string): Promise<DiskInfo> {
    return request<DiskInfo>(`/api/disks/${encodeURIComponent(diskId)}/compact`, {
      method: 'POST',
    });
  },

  async deleteDisk(diskId: string): Promise<void> {
    return request<void>(`/api/disks/${encodeURIComponent(diskId)}`, {
      method: 'DELETE',
    });
  },

  async listFiles(diskId: string): Promise<PublicFileEntry[]> {
    const data = await request<PublicFileEntry[] | { files: PublicFileEntry[] }>(
      `/api/disks/${encodeURIComponent(diskId)}/files`,
    );
    return Array.isArray(data) ? data : data.files;
  },

  async uploadFile(diskId: string, file: File, path?: string): Promise<PublicFileEntry> {
    const form = new FormData();
    form.append('file', file);
    if (path && path.trim()) {
      form.append('path', path.trim());
    }
    return request<PublicFileEntry>(`/api/disks/${encodeURIComponent(diskId)}/files`, {
      method: 'POST',
      body: form,
    });
  },

  async downloadFile(diskId: string, entry: PublicFileEntry): Promise<void> {
    const token = getToken();
    const headers = new Headers();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(
      `/api/disks/${encodeURIComponent(diskId)}/files/${encodeURIComponent(entry.id)}`,
      { headers },
    );
    if (!res.ok) {
      let message = `Download failed (${res.status})`;
      try {
        const body = await res.json();
        if (body?.message) message = String(body.message);
      } catch {
        // ignore
      }
      throw new ApiError(message, res.status);
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = entry.name || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  async deleteFile(diskId: string, entryId: string): Promise<void> {
    return request<void>(
      `/api/disks/${encodeURIComponent(diskId)}/files/${encodeURIComponent(entryId)}`,
      { method: 'DELETE' },
    );
  },

  async listKeys(): Promise<PublicApiKey[]> {
    const data = await request<PublicApiKey[] | { keys: PublicApiKey[] }>('/api/keys');
    return Array.isArray(data) ? data : data.keys;
  },

  async createKey(input: {
    name: string;
    diskId: string;
    permissions: Permission[];
    expiresAt?: string;
  }): Promise<CreateKeyResponse> {
    const data = await request<CreateKeyResponse | (PublicApiKey & { key: string })>('/api/keys', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    if ('apiKey' in data) {
      return data;
    }
    const { key, ...apiKey } = data;
    return { key, apiKey };
  },

  async revokeKey(id: string): Promise<void> {
    return request<void>(`/api/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** i;
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2)} ${units[i]}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function shortHash(hash: string, len = 10): string {
  if (!hash) return '—';
  return hash.length > len ? `${hash.slice(0, len)}…` : hash;
}

