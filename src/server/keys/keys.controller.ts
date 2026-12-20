import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Permission } from '../../core/types';
import {
  AuthGuard,
  AuthenticatedRequest,
  RequirePermission,
} from '../auth/auth.guard';
import { KeysService } from './keys.service';

class CreateApiKeyDto {
  @ApiProperty({ example: 'ci-backup-bot' })
  name!: string;

  @ApiProperty({ example: '*', description: 'Specific disk ID or "*" for all user disks' })
  diskId!: string;

  @ApiProperty({ example: ['read', 'write'], isArray: true })
  permissions!: Permission[];

  @ApiPropertyOptional({ example: '2027-01-01T00:00:00.000Z' })
  expiresAt?: string | null;
}

@ApiTags('API Keys')
@ApiBearerAuth()
@ApiSecurity('api-key')
@UseGuards(AuthGuard)
@Controller('api/keys')
export class KeysController {
  constructor(private readonly keysService: KeysService) {}

  @Get()
  @RequirePermission('admin')
  @ApiOperation({ summary: 'List all API keys owned by the caller (hashes never returned)' })
  list(@Req() req: AuthenticatedRequest) {
    return this.keysService.listKeys(req.auth);
  }

  @Post()
  @RequirePermission('admin')
  @ApiOperation({ summary: 'Create a scoped RBAC API key (raw key returned once)' })
  @ApiBody({ type: CreateApiKeyDto })
  create(@Req() req: AuthenticatedRequest, @Body() body: CreateApiKeyDto) {
    return this.keysService.createKey(req.auth, {
      name: body?.name,
      diskId: body?.diskId,
      permissions: body?.permissions,
      expiresAt: body?.expiresAt,
    });
  }

  @Delete(':id')
  @RequirePermission('admin')
  @ApiOperation({ summary: 'Revoke an API key by ID' })
  revoke(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.keysService.revokeKey(req.auth, id);
  }
}
