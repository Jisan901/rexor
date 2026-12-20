import type {
  DiskInfo,
  DiskRecord,
  DiskStats,
  DiskVerifyResult,
  Permission,
  PublicApiKey,
  PublicFileEntry,
  PublicUser,
  UserRole,
} from '../core/types';

export type {
  DiskInfo,
  DiskRecord,
  DiskStats,
  DiskVerifyResult,
  Permission,
  PublicApiKey,
  PublicFileEntry,
  PublicUser,
  UserRole,
};

export interface RexorClientOptions {
  baseUrl: string;
  apiKey?: string;
  token?: string;
  diskSecret?: string;
  timeoutMs?: number;
}

export class RexorApiError extends Error {
  public readonly status: number;
  public readonly body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'RexorApiError';
    this.status = status;
    this.body = body;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

function toBase64(data: Uint8Array | Buffer | string): string {
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    if (typeof data === 'string') {
      return Buffer.from(data, 'utf8').toString('base64');
    }
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64');
  }

  const bytes =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function parseFilenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) {
    return fallback;
  }

  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }

  const quotedMatch = header.match(/filename\s*=\s*"([^"]+)"/i);
  if (quotedMatch?.[1]) {
    return quotedMatch[1];
  }

  const plainMatch = header.match(/filename\s*=\s*([^;\r\n]+)/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }

  return fallback;
}

function extractErrorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (typeof record.message === 'string') {
      return record.message;
    }
    if (Array.isArray(record.message) && record.message.every((m) => typeof m === 'string')) {
      return record.message.join('; ');
    }
    if (typeof record.error === 'string') {
      return record.error;
    }
  }
  if (typeof body === 'string' && body.length > 0) {
    return body;
  }
  return fallback;
}

export class RexorClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly token?: string;
  private diskSecret?: string;
  private readonly timeoutMs: number;

  constructor(options: RexorClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.token = options.token;
    this.diskSecret = options.diskSecret;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  public setSecret(secret: string | undefined): this {
    this.diskSecret = secret || undefined;
    return this;
  }

  public withSecret(secret: string | undefined): RexorClient {
    return new RexorClient({
      baseUrl: this.baseUrl,
      apiKey: this.apiKey,
      token: this.token,
      diskSecret: secret || undefined,
      timeoutMs: this.timeoutMs,
    });
  }

  public withApiKey(apiKey: string): RexorClient {
    return new RexorClient({
      baseUrl: this.baseUrl,
      apiKey,
      diskSecret: this.diskSecret,
      timeoutMs: this.timeoutMs,
    });
  }

  public withToken(token: string): RexorClient {
    return new RexorClient({
      baseUrl: this.baseUrl,
      token,
      diskSecret: this.diskSecret,
      timeoutMs: this.timeoutMs,
    });
  }

  public async health(): Promise<{ status: string; version: string; uptime: number }> {
    return this.requestJson('/api/health', { method: 'GET' });
  }

  public async listDisks(): Promise<DiskInfo[]> {
    return this.requestJson('/api/disks', { method: 'GET' });
  }

  public async unlockDisk(diskId: string, secret: string): Promise<DiskInfo> {
    return this.requestJson(`/api/disks/${encodeURIComponent(diskId)}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ secret }),
    });
  }

  public async lockDisk(diskId: string): Promise<{ locked: boolean }> {
    const res = await this.requestJson<{ locked?: boolean; unlocked?: boolean }>(
      `/api/disks/${encodeURIComponent(diskId)}/lock`,
      { method: 'POST' },
    );
    if (typeof res?.locked === 'boolean') {
      return { locked: res.locked };
    }
    if (typeof res?.unlocked === 'boolean') {
      return { locked: !res.unlocked };
    }
    return { locked: true };
  }

  public async listFiles(diskId: string): Promise<PublicFileEntry[]> {
    return this.requestJson(`/api/disks/${encodeURIComponent(diskId)}/files`, {
      method: 'GET',
    });
  }

  public async uploadFile(
    diskId: string,
    filePath: string,
    data: Uint8Array | Buffer | string,
    mimeType?: string,
  ): Promise<PublicFileEntry> {
    const contentBase64 = toBase64(data);
    return this.requestJson(`/api/disks/${encodeURIComponent(diskId)}/files`, {
      method: 'POST',
      body: JSON.stringify({
        path: filePath,
        contentBase64,
        ...(mimeType !== undefined ? { mimeType } : {}),
      }),
    });
  }

  public async downloadFile(
    diskId: string,
    pathOrId: string,
  ): Promise<{ data: Uint8Array; filename: string; contentType: string }> {
    const queryKey = pathOrId.includes('/') ? 'path' : 'id';
    const response = await this.fetchWithTimeout(
      `/api/disks/${encodeURIComponent(diskId)}/files/download?${queryKey}=${encodeURIComponent(pathOrId)}`,
      { method: 'GET' },
    );

    if (!response.ok) {
      await this.throwApiError(response);
    }

    const arrayBuffer = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
    const disposition = response.headers.get('content-disposition');
    const fallbackName = pathOrId.split('/').pop() || pathOrId;
    const filename = parseFilenameFromDisposition(disposition, fallbackName);

    return {
      data: new Uint8Array(arrayBuffer),
      filename,
      contentType,
    };
  }

  public async statFile(diskId: string, pathOrId: string): Promise<PublicFileEntry> {
    const queryKey = pathOrId.includes('/') ? 'path' : 'id';
    return this.requestJson(
      `/api/disks/${encodeURIComponent(diskId)}/files/stat?${queryKey}=${encodeURIComponent(pathOrId)}`,
      { method: 'GET' },
    );
  }

  public async deleteFile(diskId: string, pathOrId: string): Promise<{ deleted: boolean }> {
    const queryKey = pathOrId.includes('/') ? 'path' : 'id';
    return this.requestJson(
      `/api/disks/${encodeURIComponent(diskId)}/files?${queryKey}=${encodeURIComponent(pathOrId)}`,
      { method: 'DELETE' },
    );
  }

  private buildHeaders(hasJsonBody: boolean): Record<string, string> {
    const headers: Record<string, string> = {};
    if (hasJsonBody) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    if (this.apiKey) {
      headers['X-API-Key'] = this.apiKey;
    }
    if (this.diskSecret) {
      headers['X-Disk-Secret'] = this.diskSecret;
    }
    return headers;
  }

  private async fetchWithTimeout(path: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const hasJsonBody = typeof init.body === 'string';

    try {
      return await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          ...this.buildHeaders(hasJsonBody),
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetchWithTimeout(path, init);
    if (!response.ok) {
      await this.throwApiError(response);
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  private async throwApiError(response: Response): Promise<never> {
    const contentType = response.headers.get('content-type') ?? '';
    let body: unknown;
    try {
      if (contentType.includes('application/json')) {
        body = await response.json();
      } else {
        body = await response.text();
      }
    } catch {
      body = null;
    }
    const message = extractErrorMessage(body, `HTTP ${response.status} ${response.statusText}`.trim());
    throw new RexorApiError(message, response.status, body);
  }
}
