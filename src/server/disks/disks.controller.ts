import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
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
import {
  AuthGuard,
  AuthenticatedRequest,
  RequirePermission,
} from '../auth/auth.guard';
import { DisksService } from './disks.service';

class CreateDiskDto {
  @ApiProperty({ example: 'backups' })
  name!: string;

  @ApiProperty({ example: 'super-secret-passphrase' })
  secret!: string;

  @ApiPropertyOptional({ example: 2147483648, description: 'Max size in bytes (default 2 GiB)' })
  maxSizeBytes?: number;
}

class UnlockDiskDto {
  @ApiProperty({ example: 'super-secret-passphrase' })
  secret!: string;
}

@ApiTags('Disks')
@ApiBearerAuth()
@ApiSecurity('api-key')
@UseGuards(AuthGuard)
@Controller('api/disks')
export class DisksController {
  constructor(private readonly disksService: DisksService) {}

  @Get()
  @RequirePermission('read')
  @ApiOperation({ summary: 'List encrypted disks accessible to the caller' })
  list(@Req() req: AuthenticatedRequest) {
    return this.disksService.listDisks(req.auth);
  }

  @Post()
  @RequirePermission('admin')
  @ApiOperation({ summary: 'Create a new encrypted binary disk and unlock it in memory' })
  @ApiBody({ type: CreateDiskDto })
  create(@Req() req: AuthenticatedRequest, @Body() body: CreateDiskDto) {
    return this.disksService.createDisk(
      req.auth,
      body?.name,
      body?.secret,
      body?.maxSizeBytes,
    );
  }

  @Get(':diskId')
  @RequirePermission('read')
  @ApiOperation({ summary: 'Get disk metadata and binary container stats' })
  getOne(@Req() req: AuthenticatedRequest, @Param('diskId') diskId: string) {
    return this.disksService.getDisk(req.auth, diskId);
  }

  @Post(':diskId/unlock')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('read')
  @ApiOperation({ summary: 'Unlock a disk in memory with its secret passphrase' })
  @ApiBody({ type: UnlockDiskDto })
  unlock(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @Body() body: UnlockDiskDto,
  ) {
    return this.disksService.unlockDisk(req.auth, diskId, body?.secret);
  }

  @Post(':diskId/lock')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('write')
  @ApiOperation({ summary: 'Zero the disk key in memory and lock the disk' })
  lock(@Req() req: AuthenticatedRequest, @Param('diskId') diskId: string) {
    return this.disksService.lockDisk(req.auth, diskId);
  }

  @Post(':diskId/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('read')
  @ApiOperation({ summary: 'Verify header, footer, and encrypted index integrity' })
  verify(@Req() req: AuthenticatedRequest, @Param('diskId') diskId: string) {
    return this.disksService.verifyDisk(req.auth, diskId);
  }

  @Post(':diskId/compact')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('admin')
  @ApiOperation({ summary: 'Compact the disk container to reclaim deleted space' })
  compact(@Req() req: AuthenticatedRequest, @Param('diskId') diskId: string) {
    return this.disksService.compactDisk(req.auth, diskId);
  }

  @Delete(':diskId')
  @RequirePermission('admin')
  @ApiOperation({ summary: 'Lock and permanently delete an encrypted disk' })
  remove(@Req() req: AuthenticatedRequest, @Param('diskId') diskId: string) {
    return this.disksService.deleteDisk(req.auth, diskId);
  }
}
