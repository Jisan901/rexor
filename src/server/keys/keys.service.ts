import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { generateApiKey, generateId } from '../../core/crypto';
import {
  ALL_PERMISSIONS,
  ApiKeyRecord,
  AuthContext,
  Permission,
  PublicApiKey,
} from '../../core/types';
import { DatabaseService } from '../db/database.service';

@Injectable()
export class KeysService {
  constructor(private readonly db: DatabaseService) {}

  private toPublicApiKey(record: ApiKeyRecord): PublicApiKey {
    return {
      id: record.id,
      name: record.name,
      prefix: record.prefix,
      diskId: record.diskId,
      permissions: record.permissions,
      expiresAt: record.expiresAt,
      revokedAt: record.revokedAt,
      lastUsedAt: record.lastUsedAt,
      createdAt: record.createdAt,
    };
  }

  listKeys(auth: AuthContext): PublicApiKey[] {
    return this.db
      .listApiKeysByOwner(auth.userId)
      .map((record) => this.toPublicApiKey(record));
  }

  createKey(
    auth: AuthContext,
    dto: {
      name: string;
      diskId: string;
      permissions: Permission[];
      expiresAt?: string | null;
    },
  ): { key: string; apiKey: PublicApiKey } {
    if (auth.type !== 'session' && !auth.permissions.includes('admin')) {
      throw new ForbiddenException('Session or admin permission required to create API keys');
    }
    if (!dto.name || typeof dto.name !== 'string' || !dto.name.trim()) {
      throw new BadRequestException('API key name is required');
    }
    const diskId = dto.diskId || '*';
    if (diskId !== '*') {
      const disk = this.db.getDiskById(diskId);
      if (!disk || disk.ownerId !== auth.userId) {
        throw new NotFoundException(`Disk "${diskId}" not found`);
      }
    }

    const perms = Array.isArray(dto.permissions) ? dto.permissions : [];
    const validPerms = perms.filter((p): p is Permission =>
      ALL_PERMISSIONS.includes(p),
    );
    if (validPerms.length === 0) {
      throw new BadRequestException(
        `At least one valid permission is required (${ALL_PERMISSIONS.join(', ')})`,
      );
    }

    const uniquePerms = Array.from(new Set(validPerms));
    const { raw, prefix, hash } = generateApiKey();
    const record: ApiKeyRecord = {
      id: generateId('key'),
      name: dto.name.trim(),
      prefix,
      keyHash: hash,
      ownerId: auth.userId,
      diskId,
      permissions: uniquePerms,
      expiresAt: dto.expiresAt || null,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
    };

    this.db.createApiKey(record);
    return {
      key: raw,
      apiKey: this.toPublicApiKey(record),
    };
  }

  revokeKey(auth: AuthContext, id: string): { revoked: boolean; id: string } {
    if (auth.type !== 'session' && !auth.permissions.includes('admin')) {
      throw new ForbiddenException('Session or admin permission required to revoke API keys');
    }
    const ok = this.db.revokeApiKey(id, auth.userId);
    if (!ok) {
      throw new NotFoundException(`API key "${id}" not found`);
    }
    return { revoked: true, id };
  }
}
