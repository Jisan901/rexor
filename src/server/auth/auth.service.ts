import { Injectable, UnauthorizedException } from '@nestjs/common';
import {
  generateId,
  generateToken,
  sha256Hex,
  verifyPassword,
} from '../../core/crypto';
import {
  ALL_PERMISSIONS,
  AuthContext,
  Permission,
  PublicUser,
} from '../../core/types';
import { DatabaseService } from '../db/database.service';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

@Injectable()
export class AuthService {
  constructor(private readonly db: DatabaseService) {}

  login(
    username: string,
    password: string,
  ): { token: string; expiresAt: string; user: PublicUser } {
    if (!username || !password) {
      throw new UnauthorizedException('Username and password are required');
    }

    const user = this.db.getUserByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new UnauthorizedException('Invalid username or password');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    const token = generateToken(32);
    const tokenHash = sha256Hex(token);

    this.db.deleteExpiredSessions(now.toISOString());
    this.db.createSession({
      id: generateId('ses'),
      userId: user.id,
      tokenHash,
      expiresAt,
      createdAt: now.toISOString(),
    });

    return {
      token,
      expiresAt,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        createdAt: user.createdAt,
      },
    };
  }

  logout(token: string): void {
    if (!token) return;
    const tokenHash = sha256Hex(token);
    this.db.deleteSessionByTokenHash(tokenHash);
  }

  resolveSession(token: string): AuthContext | null {
    if (!token) return null;
    const tokenHash = sha256Hex(token);
    const session = this.db.getSessionByTokenHash(tokenHash);
    if (!session) return null;

    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      this.db.deleteSessionByTokenHash(tokenHash);
      return null;
    }

    const user = this.db.getUserById(session.userId);
    if (!user) return null;

    return {
      type: 'session',
      userId: user.id,
      username: user.username,
      role: user.role,
      diskId: '*',
      permissions: [...ALL_PERMISSIONS],
    };
  }

  resolveApiKey(rawKey: string): AuthContext | null {
    if (!rawKey) return null;
    const keyHash = sha256Hex(rawKey);
    const apiKey = this.db.getApiKeyByHash(keyHash);
    if (!apiKey) return null;
    if (apiKey.revokedAt) return null;
    if (apiKey.expiresAt && new Date(apiKey.expiresAt).getTime() <= Date.now()) {
      return null;
    }

    const user = this.db.getUserById(apiKey.ownerId);
    if (!user) return null;

    this.db.updateApiKeyLastUsed(apiKey.id, new Date().toISOString());

    return {
      type: 'api_key',
      userId: user.id,
      username: user.username,
      role: user.role,
      diskId: apiKey.diskId,
      permissions: apiKey.permissions,
      apiKeyId: apiKey.id,
    };
  }

  hasPermission(ctx: AuthContext, required: Permission, diskId?: string): boolean {
    if (diskId && ctx.diskId && ctx.diskId !== '*' && ctx.diskId !== diskId) {
      return false;
    }
    if (ctx.type === 'session') {
      return true;
    }
    if (ctx.permissions.includes('admin')) {
      return true;
    }
    return ctx.permissions.includes(required);
  }
}
