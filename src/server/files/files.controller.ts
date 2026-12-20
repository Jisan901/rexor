import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  AuthGuard,
  AuthenticatedRequest,
  RequirePermission,
} from '../auth/auth.guard';
import { FilesService } from './files.service';

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB

class UploadJsonDto {
  @ApiProperty({ example: '/docs/hello.txt' })
  path?: string;

  @ApiPropertyOptional({ example: 'SGVsbG8gd29ybGQ=' })
  contentBase64?: string;

  @ApiPropertyOptional({ example: 'text/plain' })
  mimeType?: string;
}

@ApiTags('Files')
@ApiBearerAuth()
@ApiSecurity('api-key')
@UseGuards(AuthGuard)
@Controller('api/disks/:diskId/files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Get()
  @RequirePermission('read')
  @ApiOperation({ summary: 'List all files in an unlocked encrypted disk' })
  list(@Req() req: AuthenticatedRequest, @Param('diskId') diskId: string) {
    return this.filesService.listFiles(req.auth, diskId);
  }

  @Post()
  @RequirePermission('write')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }),
  )
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({ summary: 'Upload and encrypt a file via multipart form-data or JSON base64' })
  @ApiBody({ type: UploadJsonDto })
  upload(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @UploadedFile() file?: Express.Multer.File,
    @Body() body?: UploadJsonDto,
  ) {
    if (file) {
      const targetPath = body?.path || `/${file.originalname}`;
      return this.filesService.uploadFile(req.auth, diskId, {
        path: targetPath,
        data: file.buffer,
        mimeType: body?.mimeType || file.mimetype,
      });
    }

    if (body?.path && typeof body.contentBase64 === 'string') {
      const data = Buffer.from(body.contentBase64, 'base64');
      return this.filesService.uploadFile(req.auth, diskId, {
        path: body.path,
        data,
        mimeType: body.mimeType,
      });
    }

    throw new BadRequestException(
      'Provide a multipart "file" upload or a JSON body with { path, contentBase64 }',
    );
  }

  @Get('download')
  @RequirePermission('read')
  @ApiOperation({ summary: 'Decrypt and download a file by path or id' })
  @ApiQuery({ name: 'path', required: false })
  @ApiQuery({ name: 'id', required: false })
  async download(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @Query('path') filePath: string | undefined,
    @Query('id') fileId: string | undefined,
    @Res() res: Response,
  ) {
    const target = fileId || filePath || '';
    const { entry, data } = await this.filesService.downloadFile(
      req.auth,
      diskId,
      target,
    );
    const filename = (entry.name || 'download').replace(/"/g, '');
    res.setHeader('Content-Type', entry.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(data.length));
    res.send(data);
  }

  @Get('stat')
  @RequirePermission('read')
  @ApiOperation({ summary: 'Return metadata for a single file' })
  @ApiQuery({ name: 'path', required: false })
  @ApiQuery({ name: 'id', required: false })
  stat(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @Query('path') filePath: string | undefined,
    @Query('id') fileId: string | undefined,
  ) {
    const target = fileId || filePath || '';
    return this.filesService.statFile(req.auth, diskId, target);
  }

  @Delete()
  @RequirePermission('delete')
  @ApiOperation({ summary: 'Delete a file by path or id' })
  @ApiQuery({ name: 'path', required: false })
  @ApiQuery({ name: 'id', required: false })
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @Query('path') filePath: string | undefined,
    @Query('id') fileId: string | undefined,
  ) {
    const target = fileId || filePath || '';
    return this.filesService.deleteFile(req.auth, diskId, target);
  }

  @Get(':fileId/download')
  @RequirePermission('read')
  @ApiOperation({ summary: 'Decrypt and download a file by ID' })
  async downloadById(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @Param('fileId') fileId: string,
    @Res() res: Response,
  ) {
    const { entry, data } = await this.filesService.downloadFile(
      req.auth,
      diskId,
      fileId,
    );
    const filename = (entry.name || 'download').replace(/"/g, '');
    res.setHeader('Content-Type', entry.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(data.length));
    res.send(data);
  }

  @Get(':fileId/stat')
  @RequirePermission('read')
  @ApiOperation({ summary: 'Return metadata for a single file by ID' })
  statById(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @Param('fileId') fileId: string,
  ) {
    return this.filesService.statFile(req.auth, diskId, fileId);
  }

  @Get(':fileId')
  @RequirePermission('read')
  @ApiOperation({ summary: 'Decrypt and serve a file by ID (inline by default)' })
  @ApiQuery({ name: 'download', required: false, description: 'Pass 1/true for attachment header' })
  async getById(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @Param('fileId') fileId: string,
    @Query('download') download: string | undefined,
    @Res() res: Response,
  ) {
    const { entry, data } = await this.filesService.downloadFile(
      req.auth,
      diskId,
      fileId,
    );
    const filename = (entry.name || 'download').replace(/"/g, '');
    const disposition =
      download === '1' || download === 'true' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', entry.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
    res.setHeader('Content-Length', String(data.length));
    res.send(data);
  }

  @Delete(':fileId')
  @RequirePermission('delete')
  @ApiOperation({ summary: 'Delete a file by ID' })
  removeById(
    @Req() req: AuthenticatedRequest,
    @Param('diskId') diskId: string,
    @Param('fileId') fileId: string,
  ) {
    return this.filesService.deleteFile(req.auth, diskId, fileId);
  }
}
