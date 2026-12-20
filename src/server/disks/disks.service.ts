import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  UnauthorizedException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { generateId } from '../../core/crypto';
import {
  AuthContext,
  DEFAULT_DISK_MAX_SIZE,
  DiskInfo,
  DiskRecord,
  DiskStats,
  DiskVerifyResult,
} from '../../core/types';
import { WorkerPool } from '../../core/worker-pool';
import { ensureRexorDirs, getDisksDir } from '../config';
import { DatabaseService } from '../db/database.service';

@Injectable()
export class DisksService implements OnModuleDestroy {
  private readonly keyVault = new Map<string, Buffer>();
  public readonly pool: WorkerPool;

  constructor(private readonly db: DatabaseService) {
    ensureRexorDirs();
    const workers = Number(process.env.REXOR_WORKERS) || 2;
    this.pool = new WorkerPool(workers);
  }

  async onModuleDestroy(): Promise<void> {
    for (const [, buf] of this.keyVault) {
      buf.fill(0);
    }
    this.keyVault.clear();
    await this.pool.shutdown();
  }

  private getPhysicalBytes(filePath: string): number {
    try {
      return fs.statSync(filePath).size;
    } catch {
      return 0;
    }
  }

  private toDiskInfo(record: DiskRecord): DiskInfo {
    return {
      ...record,
      unlocked: this.keyVault.has(record.id),
      physicalBytes: this.getPhysicalBytes(record.filePath),
    };
  }

  getOwnedDisk(auth: AuthContext, diskId: string): DiskRecord {
    const disk = this.db.getDiskById(diskId);
    if (!disk) {
      throw new NotFoundException(`Disk "${diskId}" not found`);
    }
    if (disk.ownerId !== auth.userId) {
      throw new ForbiddenException(`Access denied to disk "${diskId}"`);
    }
    if (auth.diskId && auth.diskId !== '*' && auth.diskId !== diskId) {
      throw new ForbiddenException(`API key is not scoped to disk "${diskId}"`);
    }
    return disk;
  }

  getUnlockedKey(diskId: string): Buffer {
    const key = this.keyVault.get(diskId);
    if (!key) {
      throw new HttpException(
        `Disk "${diskId}" is locked. Unlock it first via POST /api/disks/${diskId}/unlock or send X-Disk-Secret header`,
        HttpStatus.LOCKED,
      );
    }
    return key;
  }

  tryGetUnlockedKey(diskId: string): Buffer | undefined {
    return this.keyVault.get(diskId);
  }

  isUnlocked(diskId: string): boolean {
    return this.keyVault.has(diskId);
  }

  listDisks(auth: AuthContext): DiskInfo[] {
    let disks = this.db.listDisksByOwner(auth.userId);
    if (auth.diskId && auth.diskId !== '*') {
      disks = disks.filter((d) => d.id === auth.diskId);
    }
    return disks.map((d) => this.toDiskInfo(d));
  }

  async createDisk(
    auth: AuthContext,
    name: string,
    secret: string,
    maxSizeBytes?: number,
  ): Promise<DiskInfo> {
    if (!name || typeof name !== 'string' || !name.trim()) {
      throw new BadRequestException('Disk name is required');
    }
    if (!secret || typeof secret !== 'string' || secret.length < 4) {
      throw new BadRequestException('Disk secret must be at least 4 characters');
    }

    const maxSize =
      typeof maxSizeBytes === 'number' && maxSizeBytes > 0
        ? Math.floor(maxSizeBytes)
        : DEFAULT_DISK_MAX_SIZE;

    const id = generateId('dsk');
    ensureRexorDirs();
    const filePath = path.join(getDisksDir(), `${id}.rxr`);

    const stats: DiskStats = await this.pool.createDisk(filePath, secret, maxSize);
    const { key } = await this.pool.unlockDisk(filePath, secret);

    const now = new Date().toISOString();
    const record: DiskRecord = {
      id,
      name: name.trim(),
      ownerId: auth.userId,
      filePath,
      maxSizeBytes: stats.maxSizeBytes,
      usedBytes: stats.usedBytes,
      fileCount: stats.fileCount,
      createdAt: now,
      updatedAt: now,
    };

    this.db.createDisk(record);
    this.keyVault.set(id, Buffer.from(key));

    return this.toDiskInfo(record);
  }

  async getDisk(
    auth: AuthContext,
    diskId: string,
  ): Promise<DiskInfo & { stats: DiskStats | null }> {
    const disk = this.getOwnedDisk(auth, diskId);
    let stats: DiskStats | null = null;
    try {
      stats = await this.pool.statDisk(disk.filePath);
    } catch {
      stats = null;
    }
    return {
      ...this.toDiskInfo(disk),
      stats,
    };
  }

  async unlockDisk(
    auth: AuthContext,
    diskId: string,
    secret: string,
  ): Promise<DiskInfo> {
    const disk = this.getOwnedDisk(auth, diskId);
    if (!secret || typeof secret !== 'string') {
      throw new BadRequestException('Disk secret is required');
    }

    try {
      const { key, stats } = await this.pool.unlockDisk(disk.filePath, secret);
      const existing = this.keyVault.get(diskId);
      if (existing) {
        existing.fill(0);
      }
      this.keyVault.set(diskId, Buffer.from(key));
      this.db.updateDiskStats(disk.id, stats.usedBytes, stats.fileCount);
      const updated = this.db.getDiskById(disk.id) || disk;
      return this.toDiskInfo(updated);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to unlock disk';
      throw new UnauthorizedException(`Invalid disk secret: ${message}`);
    }
  }

  lockDisk(auth: AuthContext, diskId: string): DiskInfo {
    const disk = this.getOwnedDisk(auth, diskId);
    const existing = this.keyVault.get(diskId);
    if (existing) {
      existing.fill(0);
      this.keyVault.delete(diskId);
    }
    return this.toDiskInfo(disk);
  }

  async verifyDisk(auth: AuthContext, diskId: string): Promise<DiskVerifyResult> {
    const disk = this.getOwnedDisk(auth, diskId);
    const key = this.keyVault.get(diskId);
    return this.pool.verifyDisk(disk.filePath, key);
  }

  async compactDisk(auth: AuthContext, diskId: string): Promise<DiskStats> {
    const disk = this.getOwnedDisk(auth, diskId);
    const key = this.getUnlockedKey(diskId);
    const stats = await this.pool.compactDisk(disk.filePath, key);
    this.db.updateDiskStats(disk.id, stats.usedBytes, stats.fileCount);
    return stats;
  }

  deleteDisk(auth: AuthContext, diskId: string): { deleted: boolean; id: string } {
    const disk = this.getOwnedDisk(auth, diskId);
    const existing = this.keyVault.get(diskId);
    if (existing) {
      existing.fill(0);
      this.keyVault.delete(diskId);
    }
    try {
      if (fs.existsSync(disk.filePath)) {
        fs.unlinkSync(disk.filePath);
      }
    } catch {
      // Ignore unlink error if file already missing
    }
    this.db.deleteDisk(disk.id);
    return { deleted: true, id: disk.id };
  }
}
