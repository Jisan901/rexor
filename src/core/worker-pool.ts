import path from 'path';
import { Worker } from 'worker_threads';
import { DiskHeader } from './disk-format';
import { WorkerOp, WorkerRequest, WorkerResponse } from './disk-worker';
import { DiskStats, DiskVerifyResult, PublicFileEntry } from './types';

interface PendingTask {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

interface WorkerSlot {
  worker: Worker;
  pending: Map<number, PendingTask>;
  busyCount: number;
}

interface SerializedHeader {
  version: number;
  flags: number;
  maxSizeBytes: number;
  salt: string;
  scryptN: number;
  scryptR: number;
  scryptP: number;
  verifierIv: string;
  verifierAuthTag: string;
  verifierCiphertext: string;
  indexOffset: number;
  indexLength: number;
  dataEndOffset: number;
}

export class WorkerPool {
  private readonly size: number;
  private readonly workerPath: string;
  private readonly slots: WorkerSlot[] = [];
  private nextId = 1;
  private shuttingDown = false;

  constructor(size = 2, workerPath = path.join(__dirname, 'disk-worker.js')) {
    this.size = Math.max(1, size);
    this.workerPath = workerPath;
  }

  private createSlot(): WorkerSlot {
    const worker = new Worker(this.workerPath);
    const slot: WorkerSlot = {
      worker,
      pending: new Map(),
      busyCount: 0,
    };

    worker.on('message', (msg: WorkerResponse) => {
      const task = slot.pending.get(msg.id);
      if (!task) {
        return;
      }
      slot.pending.delete(msg.id);
      slot.busyCount = Math.max(0, slot.busyCount - 1);
      if (msg.ok) {
        task.resolve(msg.result);
      } else {
        task.reject(new Error(msg.error || 'Worker operation failed'));
      }
    });

    const handleFailure = (err: Error) => {
      for (const task of slot.pending.values()) {
        task.reject(err);
      }
      slot.pending.clear();
      slot.busyCount = 0;

      const idx = this.slots.indexOf(slot);
      if (idx !== -1) {
        this.slots.splice(idx, 1);
        if (!this.shuttingDown) {
          this.slots.push(this.createSlot());
        }
      }
    };

    worker.on('error', (err) => {
      handleFailure(err instanceof Error ? err : new Error(String(err)));
    });

    worker.on('exit', (code) => {
      if (!this.shuttingDown && code !== 0) {
        handleFailure(new Error(`Disk worker exited unexpectedly with code ${code}`));
      } else {
        const idx = this.slots.indexOf(slot);
        if (idx !== -1) {
          this.slots.splice(idx, 1);
        }
      }
    });

    return slot;
  }

  private acquireSlot(): WorkerSlot {
    if (this.shuttingDown) {
      throw new Error('WorkerPool is shutting down');
    }
    if (this.slots.length < this.size) {
      const idle = this.slots.find((s) => s.busyCount === 0);
      if (idle) {
        return idle;
      }
      const created = this.createSlot();
      this.slots.push(created);
      return created;
    }

    let best = this.slots[0];
    for (let i = 1; i < this.slots.length; i += 1) {
      if (this.slots[i].busyCount < best.busyCount) {
        best = this.slots[i];
      }
    }
    return best;
  }

  private dispatch<T>(op: WorkerOp, args: Record<string, unknown>): Promise<T> {
    const slot = this.acquireSlot();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      slot.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      slot.busyCount += 1;
      const req: WorkerRequest = { id, op, args };
      slot.worker.postMessage(req);
    });
  }

  createDisk(filePath: string, secret: string, maxSizeBytes?: number): Promise<DiskStats> {
    return this.dispatch<DiskStats>('create', { filePath, secret, maxSizeBytes });
  }

  async unlockDisk(
    filePath: string,
    secret: string,
  ): Promise<{ key: Buffer; header: DiskHeader; stats: DiskStats }> {
    const res = await this.dispatch<{
      key: string;
      header: SerializedHeader;
      stats: DiskStats;
    }>('unlock', { filePath, secret });

    return {
      key: Buffer.from(res.key, 'hex'),
      header: {
        ...res.header,
        salt: Buffer.from(res.header.salt, 'hex'),
        verifierIv: Buffer.from(res.header.verifierIv, 'hex'),
        verifierAuthTag: Buffer.from(res.header.verifierAuthTag, 'hex'),
        verifierCiphertext: Buffer.from(res.header.verifierCiphertext, 'hex'),
      },
      stats: res.stats,
    };
  }

  listFiles(filePath: string, key: Buffer): Promise<PublicFileEntry[]> {
    return this.dispatch<PublicFileEntry[]>('list', { filePath, key });
  }

  putFile(
    filePath: string,
    key: Buffer,
    input: { path: string; data: Buffer; mimeType?: string },
  ): Promise<PublicFileEntry> {
    return this.dispatch<PublicFileEntry>('put', { filePath, key, input });
  }

  async getFile(
    filePath: string,
    key: Buffer,
    fileIdOrPath: string,
  ): Promise<{ entry: PublicFileEntry; data: Buffer }> {
    const res = await this.dispatch<{ entry: PublicFileEntry; data: Uint8Array }>('get', {
      filePath,
      key,
      fileIdOrPath,
    });
    return {
      entry: res.entry,
      data: Buffer.from(res.data),
    };
  }

  deleteFile(filePath: string, key: Buffer, fileIdOrPath: string): Promise<boolean> {
    return this.dispatch<boolean>('delete', { filePath, key, fileIdOrPath });
  }

  statDisk(filePath: string): Promise<DiskStats> {
    return this.dispatch<DiskStats>('stat', { filePath });
  }

  verifyDisk(filePath: string, key?: Buffer): Promise<DiskVerifyResult> {
    return this.dispatch<DiskVerifyResult>('verify', { filePath, key });
  }

  compactDisk(filePath: string, key: Buffer): Promise<DiskStats> {
    return this.dispatch<DiskStats>('compact', { filePath, key });
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    const workers = this.slots.splice(0, this.slots.length);
    await Promise.all(
      workers.map(async (slot) => {
        for (const task of slot.pending.values()) {
          task.reject(new Error('WorkerPool shut down'));
        }
        slot.pending.clear();
        await slot.worker.terminate();
      }),
    );
  }
}
