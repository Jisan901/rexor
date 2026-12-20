import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthContext, Permission } from '../../core/types';
import { AuthService } from './auth.service';

export const REQUIRED_PERMISSION_KEY = 'rexor:required_permission';

export const RequirePermission = (permission: Permission) =>
  SetMetadata(REQUIRED_PERMISSION_KEY, permission);

export interface AuthenticatedRequest extends Request {
  auth: AuthContext;
  rawToken?: string;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.headers.authorization;
    const xApiKey = req.headers['x-api-key'];

    let authContext: AuthContext | null = null;
    let rawToken: string | undefined;

    if (typeof authHeader === 'string' && authHeader.length > 0) {
      const [scheme, ...rest] = authHeader.split(' ');
      const token = rest.join(' ').trim();
      if (scheme.toLowerCase() === 'bearer' && token) {
        authContext = this.authService.resolveSession(token);
        rawToken = token;
      } else if (scheme.toLowerCase() === 'apikey' && token) {
        authContext = this.authService.resolveApiKey(token);
      }
    } else if (typeof xApiKey === 'string' && xApiKey.trim().length > 0) {
      authContext = this.authService.resolveApiKey(xApiKey.trim());
    }

    if (!authContext) {
      throw new UnauthorizedException('Authentication required');
    }

    const requiredPermission = this.reflector.getAllAndOverride<Permission | undefined>(
      REQUIRED_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    const diskIdParam = typeof req.params?.diskId === 'string' ? req.params.diskId : undefined;

    if (requiredPermission) {
      if (!this.authService.hasPermission(authContext, requiredPermission, diskIdParam)) {
        throw new ForbiddenException(
          `Missing required permission "${requiredPermission}"${diskIdParam ? ` for disk "${diskIdParam}"` : ''}`,
        );
      }
    } else if (
      diskIdParam &&
      authContext.diskId &&
      authContext.diskId !== '*' &&
      authContext.diskId !== diskIdParam
    ) {
      throw new ForbiddenException(`API key is not scoped to disk "${diskIdParam}"`);
    }

    req.auth = authContext;
    req.rawToken = rawToken;
    return true;
  }
}
