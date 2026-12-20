import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthContext, DiskRecord, DiskStats, PublicFileEntry } from '../../core/types';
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

  /**
   * Resolves the disk encryption key for a single request.
   * - If the disk is already unlocked in RAM, reuses the cached key.
   * - If locked and `diskSecret` is provided, derives an ephemeral key,
   *   executes `fn`, and zeroes the key buffer immediately in `finally`.
   * - Otherwise throws 423 Locked.
   */
  private async withDiskKey<T>(
    auth: AuthContext,
    diskId: string,
    diskSecret: string | undefined,
    fn: (disk: DiskRecord, key: Buffer) => Promise<T>,
  ): Promise<T> {
    const disk = this.disksService.getOwnedDisk(auth, diskId);
    const cachedKey = this.disksService.tryGetUnlockedKey(diskId);
    if (cachedKey) {
      return fn(disk, cachedKey);
    }

    if (!diskSecret) {
      // Throws standard 423 Locked with hint
      this.disksService.getUnlockedKey(diskId);
    }

    let ephemeralKey: Buffer;
    try {
      const unlocked = await this.disksService.pool.unlockDisk(
        disk.filePath,
        diskSecret as string,
      );
      ephemeralKey = unlocked.key;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid disk secret';
      throw new UnauthorizedException(message);
    }

    try {
      return await fn(disk, ephemeralKey);
    } finally {
      ephemeralKey.fill(0);
    }
  }

  async listFiles(
    auth: AuthContext,
    diskId: string,
    diskSecret?: string,
  ): Promise<PublicFileEntry[]> {
    return this.withDiskKey(auth, diskId, diskSecret, (disk, key) =>
      this.disksService.pool.listFiles(disk.filePath, key),
    );
  }

  async uploadFile(
    auth: AuthContext,
    diskId: string,
    opts: { path: string; data: Buffer; mimeType?: string },
    diskSecret?: string,
  ): Promise<PublicFileEntry> {
    if (!opts.path || typeof opts.path !== 'string') {
      throw new BadRequestException('File path is required');
    }
    if (!opts.data || !Buffer.isBuffer(opts.data)) {
      throw new BadRequestException('File data is required');
    }

    return this.withDiskKey(auth, diskId, diskSecret, async (disk, key) => {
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
    });
  }

  async downloadFile(
    auth: AuthContext,
    diskId: string,
    fileIdOrPath: string,
    diskSecret?: string,
  ): Promise<{ entry: PublicFileEntry; data: Buffer }> {
    if (!fileIdOrPath) {
      throw new BadRequestException('Query parameter "path" or "id" is required');
    }

    return this.withDiskKey(auth, diskId, diskSecret, async (disk, key) => {
      const result = await this.disksService.pool.getFile(
        disk.filePath,
        key,
        fileIdOrPath,
      );

      if (!result) {
        throw new NotFoundException(`File "${fileIdOrPath}" not found`);
      }

      return result as { entry: PublicFileEntry; data: Buffer };
    });
  }

  async statFile(
    auth: AuthContext,
    diskId: string,
    fileIdOrPath: string,
    diskSecret?: string,
  ): Promise<PublicFileEntry> {
    if (!fileIdOrPath) {
      throw new BadRequestException('Query parameter "path" or "id" is required');
    }

    return this.withDiskKey(auth, diskId, diskSecret, async (disk, key) => {
      const files = await this.disksService.pool.listFiles(disk.filePath, key);
      const normalized = fileIdOrPath.startsWith('/') ? fileIdOrPath : `/${fileIdOrPath}`;
      const match = files.find(
        (f) => f.id === fileIdOrPath || f.path === fileIdOrPath || f.path === normalized,
      );

      if (!match) {
        throw new NotFoundException(`File "${fileIdOrPath}" not found`);
      }

      return match;
    });
  }

  async deleteFile(
    auth: AuthContext,
    diskId: string,
    fileIdOrPath: string,
    diskSecret?: string,
  ): Promise<{ deleted: boolean; file: string }> {
    if (!fileIdOrPath) {
      throw new BadRequestException('Query parameter "path" or "id" is required');
    }

    return this.withDiskKey(auth, diskId, diskSecret, async (disk, key) => {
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
    });
  }
}
