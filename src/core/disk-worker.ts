import { parentPort } from 'worker_threads';
import {
  compactDisk,
  createDisk,
  deleteFile,
  getFile,
  listFiles,
  putFile,
  statDisk,
  unlockDisk,
  verifyDisk,
} from './disk-engine';

export type WorkerOp =
  | 'create'
  | 'unlock'
  | 'list'
  | 'put'
  | 'get'
  | 'delete'
  | 'stat'
  | 'verify'
  | 'compact';

export interface WorkerRequest {
  id: number;
  op: WorkerOp;
  args: Record<string, unknown>;
}

export interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

function toBuffer(val: unknown): Buffer {
  if (Buffer.isBuffer(val)) {
    return val;
  }
  if (val instanceof Uint8Array) {
    return Buffer.from(val.buffer, val.byteOffset, val.byteLength);
  }
  if (typeof val === 'string') {
    return Buffer.from(val, 'hex');
  }
  throw new Error('Expected Buffer or Uint8Array');
}

function handleRequest(req: WorkerRequest): unknown {
  const { op, args } = req;
  const filePath = String(args.filePath);

  switch (op) {
    case 'create':
      return createDisk(
        filePath,
        String(args.secret),
        args.maxSizeBytes !== undefined ? Number(args.maxSizeBytes) : undefined,
      );

    case 'unlock': {
      const unlocked = unlockDisk(filePath, String(args.secret));
      return {
        key: unlocked.key.toString('hex'),
        header: {
          ...unlocked.header,
          salt: unlocked.header.salt.toString('hex'),
          verifierIv: unlocked.header.verifierIv.toString('hex'),
          verifierAuthTag: unlocked.header.verifierAuthTag.toString('hex'),
          verifierCiphertext: unlocked.header.verifierCiphertext.toString('hex'),
        },
        stats: unlocked.stats,
      };
    }

    case 'list':
      return listFiles(filePath, toBuffer(args.key));

    case 'put': {
      const input = args.input as { path: string; data: unknown; mimeType?: string };
      return putFile(filePath, toBuffer(args.key), {
        path: input.path,
        data: toBuffer(input.data),
        mimeType: input.mimeType,
      });
    }

    case 'get': {
      const result = getFile(filePath, toBuffer(args.key), String(args.fileIdOrPath));
      return {
        entry: result.entry,
        data: result.data,
      };
    }

    case 'delete':
      return deleteFile(filePath, toBuffer(args.key), String(args.fileIdOrPath));

    case 'stat':
      return statDisk(filePath);

    case 'verify':
      return verifyDisk(filePath, args.key !== undefined ? toBuffer(args.key) : undefined);

    case 'compact':
      return compactDisk(filePath, toBuffer(args.key));

    default:
      throw new Error(`Unknown disk worker operation: ${String(op)}`);
  }
}

if (parentPort) {
  parentPort.on('message', (req: WorkerRequest) => {
    try {
      const result = handleRequest(req);
      const response: WorkerResponse = { id: req.id, ok: true, result };
      parentPort!.postMessage(response);
    } catch (err) {
      const response: WorkerResponse = {
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
      parentPort!.postMessage(response);
    }
  });
}
