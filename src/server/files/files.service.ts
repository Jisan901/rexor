import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthContext, DiskStats, PublicFileEntry } from '../../core/types';
import { DatabaseService } from '../db/database.service';
import { DisksService } from '../disks/disks.service';

@Injectable()
export class FilesService {
  constructor(
    private readonly disksService: DisksService,
    private readonly db: DatabaseService,
  ) {}

  private async syncStats(diskId: string, filePath: string): Promise<DiskStats> {
    const stats = await this.disksService.pool.statDisk(filePath);
    this.db.updateDiskStats(diskId, stats.usedBytes, stats.fileCount);
    return stats;
  }

  async listFiles(auth: AuthContext, diskId: string): Promise<PublicFileEntry[]> {
    const disk = this.disksService.getOwnedDisk(auth, diskId);
    const key = this.disksService.getUnlockedKey(diskId);
    return this.disksService.pool.listFiles(disk.filePath, key);
  }

  async uploadFile(
    auth: AuthContext,
    diskId: string,
    opts: { path: string; data: Buffer; mimeType?: string },
  ): Promise<PublicFileEntry> {
    const disk = this.disksService.getOwnedDisk(auth, diskId);
    const key = this.disksService.getUnlockedKey(diskId);

    if (!opts.path || typeof opts.path !== 'string') {
      throw new BadRequestException('File path is required');
    }
    if (!opts.data || !Buffer.isBuffer(opts.data)) {
      throw new BadRequestException('File data is required');
    }

    const normalizedPath = opts.path.startsWith('/') ? opts.path : `/${opts.path}`;
    const result = await this.disksService.pool.putFile(disk.filePath, key, {
      path: normalizedPath,
      data: opts.data,
      mimeType: opts.mimeType,
    });

    await this.syncStats(disk.id, disk.filePath);

    if (result && typeof result === 'object' && 'entry' in result) {
      return (result as { entry: PublicFileEntry }).entry;
    }
    return result as PublicFileEntry;
  }

  async downloadFile(
    auth: AuthContext,
    diskId: string,
    fileIdOrPath: string,
  ): Promise<{ entry: PublicFileEntry; data: Buffer }> {
    const disk = this.disksService.getOwnedDisk(auth, diskId);
    const key = this.disksService.getUnlockedKey(diskId);

    if (!fileIdOrPath) {
      throw new BadRequestException('Query parameter "path" or "id" is required');
    }

    const result = await this.disksService.pool.getFile(
      disk.filePath,
      key,
      fileIdOrPath,
    );

    if (!result) {
      throw new NotFoundException(`File "${fileIdOrPath}" not found`);
    }

    return result as { entry: PublicFileEntry; data: Buffer };
  }

  async statFile(
    auth: AuthContext,
    diskId: string,
    fileIdOrPath: string,
  ): Promise<PublicFileEntry> {
    const disk = this.disksService.getOwnedDisk(auth, diskId);
    const key = this.disksService.getUnlockedKey(diskId);

    if (!fileIdOrPath) {
      throw new BadRequestException('Query parameter "path" or "id" is required');
    }

    const files = await this.disksService.pool.listFiles(disk.filePath, key);
    const normalized = fileIdOrPath.startsWith('/') ? fileIdOrPath : `/${fileIdOrPath}`;
    const match = files.find(
      (f) => f.id === fileIdOrPath || f.path === fileIdOrPath || f.path === normalized,
    );

    if (!match) {
      throw new NotFoundException(`File "${fileIdOrPath}" not found`);
    }

    return match;
  }

  async deleteFile(
    auth: AuthContext,
    diskId: string,
    fileIdOrPath: string,
  ): Promise<{ deleted: boolean; file: string }> {
    const disk = this.disksService.getOwnedDisk(auth, diskId);
    const key = this.disksService.getUnlockedKey(diskId);

    if (!fileIdOrPath) {
      throw new BadRequestException('Query parameter "path" or "id" is required');
    }

    const deleted = await this.disksService.pool.deleteFile(
      disk.filePath,
      key,
      fileIdOrPath,
    );

    if (!deleted) {
      throw new NotFoundException(`File "${fileIdOrPath}" not found`);
    }

    await this.syncStats(disk.id, disk.filePath);
    return { deleted: true, file: fileIdOrPath };
  }
}
