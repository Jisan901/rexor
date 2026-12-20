import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {
  AUTH_TAG_LENGTH,
  DEFAULT_SCRYPT_PARAMS,
  IV_LENGTH,
  decryptBuffer,
  deriveKey,
  encryptBuffer,
  generateId,
  sha256Hex,
} from './crypto';
import {
  DISK_VERSION,
  DiskHeader,
  FOOTER_SIZE,
  HEADER_SIZE,
  KEY_VERIFIER_PLAIN,
  LOCAL_MAGIC,
  decodeFooter,
  decodeHeader,
  encodeFooter,
  encodeHeader,
} from './disk-format';
import {
  DEFAULT_DISK_MAX_SIZE,
  DiskStats,
  DiskVerifyResult,
  FileEntry,
  PublicFileEntry,
} from './types';

const LOCAL_FIXED_HEADER_SIZE = 4 + 2 + IV_LENGTH + AUTH_TAG_LENGTH + 8; // 42 bytes
const INDEX_ENVELOPE_OVERHEAD = IV_LENGTH + AUTH_TAG_LENGTH; // 28 bytes

interface IndexPayload {
  entries: FileEntry[];
}

function writeAllSync(fd: number, buf: Buffer, position: number): void {
  let offset = 0;
  while (offset < buf.length) {
    const written = fs.writeSync(fd, buf, offset, buf.length - offset, position + offset);
    if (written <= 0) {
      throw new Error(`Short write at position ${position + offset}`);
    }
    offset += written;
  }
}

function readExactSync(fd: number, length: number, position: number): Buffer {
  const buf = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const bytesRead = fs.readSync(fd, buf, offset, length - offset, position + offset);
    if (bytesRead <= 0) {
      throw new Error(`Unexpected EOF reading ${length} bytes at position ${position}`);
    }
    offset += bytesRead;
  }
  return buf;
}

function readHeaderSync(fd: number): DiskHeader {
  const buf = readExactSync(fd, HEADER_SIZE, 0);
  return decodeHeader(buf);
}

function writeHeaderSync(fd: number, header: DiskHeader): void {
  writeAllSync(fd, encodeHeader(header), 0);
}

function encodeEncryptedIndex(entries: FileEntry[], key: Buffer): Buffer {
  const json = Buffer.from(JSON.stringify({ entries } satisfies IndexPayload), 'utf8');
  const { iv, authTag, ciphertext } = encryptBuffer(json, key);
  return Buffer.concat([iv, authTag, ciphertext]);
}

function readIndexSync(fd: number, header: DiskHeader, key: Buffer): FileEntry[] {
  if (header.indexLength < INDEX_ENVELOPE_OVERHEAD) {
    throw new Error('Corrupt disk index length');
  }
  const blob = readExactSync(fd, header.indexLength, header.indexOffset);
  const iv = blob.subarray(0, IV_LENGTH);
  const authTag = blob.subarray(IV_LENGTH, INDEX_ENVELOPE_OVERHEAD);
  const ciphertext = blob.subarray(INDEX_ENVELOPE_OVERHEAD);
  const plain = decryptBuffer(ciphertext, key, iv, authTag);
  const parsed = JSON.parse(plain.toString('utf8')) as Partial<IndexPayload>;
  if (!Array.isArray(parsed.entries)) {
    throw new Error('Invalid disk index structure');
  }
  return parsed.entries;
}

function writeIndexAndFooterSync(
  fd: number,
  header: DiskHeader,
  entries: FileEntry[],
  key: Buffer,
  indexOffset: number,
): DiskHeader {
  const indexBlob = encodeEncryptedIndex(entries, key);
  writeAllSync(fd, indexBlob, indexOffset);
  const footer = encodeFooter(indexOffset);
  writeAllSync(fd, footer, indexOffset + indexBlob.length);
  const newFileSize = indexOffset + indexBlob.length + FOOTER_SIZE;
  fs.ftruncateSync(fd, newFileSize);

  const updated: DiskHeader = {
    ...header,
    indexOffset,
    indexLength: indexBlob.length,
    dataEndOffset: indexOffset,
  };
  writeHeaderSync(fd, updated);
  fs.fsyncSync(fd);
  return updated;
}

function toPublicEntry(entry: FileEntry): PublicFileEntry {
  return {
    id: entry.id,
    path: entry.path,
    name: entry.name,
    size: entry.size,
    encryptedSize: entry.encryptedSize,
    mimeType: entry.mimeType,
    sha256: entry.sha256,
    compressed: entry.compressed,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

export function normalizeDiskPath(inputPath: string): string {
  const replaced = inputPath.replace(/\\/g, '/').trim();
  const segments = replaced.split('/').filter((s) => s.length > 0 && s !== '.');
  const resolved: string[] = [];
  for (const seg of segments) {
    if (seg === '..') {
      resolved.pop();
    } else {
      resolved.push(seg);
    }
  }
  if (resolved.length === 0) {
    throw new Error(`Invalid file path: "${inputPath}"`);
  }
  return `/${resolved.join('/')}`;
}

function findEntryIndex(entries: FileEntry[], fileIdOrPath: string): number {
  const byId = entries.findIndex((e) => e.id === fileIdOrPath);
  if (byId !== -1) {
    return byId;
  }
  let normalized: string;
  try {
    normalized = normalizeDiskPath(fileIdOrPath);
  } catch {
    return -1;
  }
  return entries.findIndex((e) => e.path === normalized);
}

function sumUsedBytes(entries: FileEntry[]): number {
  return entries.reduce((sum, e) => sum + e.size, 0);
}

function buildLocalRecord(
  entryId: string,
  iv: Buffer,
  authTag: Buffer,
  ciphertext: Buffer,
): Buffer {
  const idBuf = Buffer.from(entryId, 'utf8');
  if (idBuf.length > 65535) {
    throw new Error('Entry ID too long for local record');
  }
  const head = Buffer.alloc(LOCAL_FIXED_HEADER_SIZE);
  LOCAL_MAGIC.copy(head, 0);
  head.writeUInt16LE(idBuf.length, 4);
  iv.copy(head, 6);
  authTag.copy(head, 6 + IV_LENGTH);
  head.writeBigUInt64LE(BigInt(ciphertext.length), 6 + IV_LENGTH + AUTH_TAG_LENGTH);
  return Buffer.concat([head, idBuf, ciphertext]);
}

function buildStats(header: DiskHeader, physicalBytes: number, entries?: FileEntry[]): DiskStats {
  return {
    maxSizeBytes: header.maxSizeBytes,
    usedBytes: entries ? sumUsedBytes(entries) : 0,
    physicalBytes,
    fileCount: entries ? entries.length : 0,
    indexOffset: header.indexOffset,
    indexLength: header.indexLength,
    dataEndOffset: header.dataEndOffset,
    version: header.version,
  };
}

export function createDisk(
  filePath: string,
  secret: string,
  maxSizeBytes: number = DEFAULT_DISK_MAX_SIZE,
): DiskStats {
  if (!secret || secret.length === 0) {
    throw new Error('Disk secret cannot be empty');
  }
  if (maxSizeBytes <= HEADER_SIZE + FOOTER_SIZE) {
    throw new Error('maxSizeBytes must be larger than header and footer overhead');
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  const salt = crypto.randomBytes(32);
  const key = deriveKey(secret, salt, DEFAULT_SCRYPT_PARAMS);
  const verifier = encryptBuffer(KEY_VERIFIER_PLAIN, key);

  const initialHeader: DiskHeader = {
    version: DISK_VERSION,
    flags: 0,
    maxSizeBytes,
    salt,
    scryptN: DEFAULT_SCRYPT_PARAMS.N,
    scryptR: DEFAULT_SCRYPT_PARAMS.r,
    scryptP: DEFAULT_SCRYPT_PARAMS.p,
    verifierIv: verifier.iv,
    verifierAuthTag: verifier.authTag,
    verifierCiphertext: verifier.ciphertext,
    indexOffset: HEADER_SIZE,
    indexLength: 0,
    dataEndOffset: HEADER_SIZE,
  };

  const fd = fs.openSync(filePath, 'w+');
  try {
    const updated = writeIndexAndFooterSync(fd, initialHeader, [], key, HEADER_SIZE);
    const stat = fs.fstatSync(fd);
    return buildStats(updated, stat.size, []);
  } finally {
    fs.closeSync(fd);
  }
}

export function unlockDisk(
  filePath: string,
  secret: string,
): { key: Buffer; header: DiskHeader; stats: DiskStats } {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = readHeaderSync(fd);
    if (header.version !== DISK_VERSION) {
      throw new Error(`Unsupported Rexor disk version: ${header.version}`);
    }
    const key = deriveKey(secret, header.salt, {
      N: header.scryptN,
      r: header.scryptR,
      p: header.scryptP,
    });
    try {
      const plain = decryptBuffer(
        header.verifierCiphertext,
        key,
        header.verifierIv,
        header.verifierAuthTag,
      );
      if (!plain.equals(KEY_VERIFIER_PLAIN)) {
        throw new Error('Verifier mismatch');
      }
    } catch {
      throw new Error('Invalid disk secret: unable to unlock Rexor disk');
    }
    const entries = readIndexSync(fd, header, key);
    const stat = fs.fstatSync(fd);
    return {
      key,
      header,
      stats: buildStats(header, stat.size, entries),
    };
  } finally {
    fs.closeSync(fd);
  }
}

export function listFiles(filePath: string, key: Buffer): PublicFileEntry[] {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = readHeaderSync(fd);
    const entries = readIndexSync(fd, header, key);
    return entries.map(toPublicEntry);
  } finally {
    fs.closeSync(fd);
  }
}

export function putFile(
  filePath: string,
  key: Buffer,
  input: { path: string; data: Buffer; mimeType?: string },
): PublicFileEntry {
  const normalizedPath = normalizeDiskPath(input.path);
  const name = path.posix.basename(normalizedPath);
  const data = Buffer.isBuffer(input.data) ? input.data : Buffer.from(input.data);
  const digest = sha256Hex(data);
  const now = new Date().toISOString();

  const fd = fs.openSync(filePath, 'r+');
  try {
    const header = readHeaderSync(fd);
    const entries = readIndexSync(fd, header, key);

    const existingIdx = entries.findIndex((e) => e.path === normalizedPath);
    const existingSize = existingIdx !== -1 ? entries[existingIdx].size : 0;
    const projectedUsed = sumUsedBytes(entries) - existingSize + data.length;
    if (projectedUsed > header.maxSizeBytes) {
      throw new Error(
        `Disk quota exceeded: ${projectedUsed} bytes exceeds maxSizeBytes (${header.maxSizeBytes})`,
      );
    }

    let payload = data;
    let compressed = false;
    if (data.length > 64) {
      const deflated = zlib.deflateSync(data, { level: zlib.constants.Z_DEFAULT_COMPRESSION });
      if (deflated.length < data.length) {
        payload = deflated;
        compressed = true;
      }
    }

    const entryId = existingIdx !== -1 ? entries[existingIdx].id : generateId('file');
    const createdAt = existingIdx !== -1 ? entries[existingIdx].createdAt : now;
    const { iv, authTag, ciphertext } = encryptBuffer(payload, key);
    const record = buildLocalRecord(entryId, iv, authTag, ciphertext);

    const offset = header.dataEndOffset;
    writeAllSync(fd, record, offset);

    const entry: FileEntry = {
      id: entryId,
      path: normalizedPath,
      name,
      size: data.length,
      encryptedSize: ciphertext.length,
      mimeType: input.mimeType || 'application/octet-stream',
      sha256: digest,
      offset,
      length: record.length,
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex'),
      compressed,
      createdAt,
      updatedAt: now,
    };

    if (existingIdx !== -1) {
      entries[existingIdx] = entry;
    } else {
      entries.push(entry);
    }

    writeIndexAndFooterSync(fd, header, entries, key, offset + record.length);
    return toPublicEntry(entry);
  } finally {
    fs.closeSync(fd);
  }
}

export function getFile(
  filePath: string,
  key: Buffer,
  fileIdOrPath: string,
): { entry: PublicFileEntry; data: Buffer } {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = readHeaderSync(fd);
    const entries = readIndexSync(fd, header, key);
    const idx = findEntryIndex(entries, fileIdOrPath);
    if (idx === -1) {
      throw new Error(`File not found on disk: ${fileIdOrPath}`);
    }
    const entry = entries[idx];
    const record = readExactSync(fd, entry.length, entry.offset);
    if (!record.subarray(0, 4).equals(LOCAL_MAGIC)) {
      throw new Error(`Corrupt local record magic for file ${entry.id}`);
    }
    const idLen = record.readUInt16LE(4);
    const iv = record.subarray(6, 6 + IV_LENGTH);
    const authTag = record.subarray(6 + IV_LENGTH, 6 + IV_LENGTH + AUTH_TAG_LENGTH);
    const payloadLen = Number(record.readBigUInt64LE(6 + IV_LENGTH + AUTH_TAG_LENGTH));
    const idStart = LOCAL_FIXED_HEADER_SIZE;
    const recordId = record.subarray(idStart, idStart + idLen).toString('utf8');
    if (recordId !== entry.id) {
      throw new Error(`Local record ID mismatch: expected ${entry.id}, got ${recordId}`);
    }
    const ciphertextStart = idStart + idLen;
    const ciphertext = record.subarray(ciphertextStart, ciphertextStart + payloadLen);

    const decrypted = decryptBuffer(ciphertext, key, iv, authTag);
    const plain = entry.compressed ? zlib.inflateSync(decrypted) : decrypted;

    if (sha256Hex(plain) !== entry.sha256) {
      throw new Error(`SHA-256 integrity check failed for file ${entry.path}`);
    }

    return {
      entry: toPublicEntry(entry),
      data: plain,
    };
  } finally {
    fs.closeSync(fd);
  }
}

export function deleteFile(filePath: string, key: Buffer, fileIdOrPath: string): boolean {
  const fd = fs.openSync(filePath, 'r+');
  try {
    const header = readHeaderSync(fd);
    const entries = readIndexSync(fd, header, key);
    const idx = findEntryIndex(entries, fileIdOrPath);
    if (idx === -1) {
      return false;
    }
    entries.splice(idx, 1);
    writeIndexAndFooterSync(fd, header, entries, key, header.dataEndOffset);
    return true;
  } finally {
    fs.closeSync(fd);
  }
}

export function statDisk(filePath: string): DiskStats {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = readHeaderSync(fd);
    const stat = fs.fstatSync(fd);
    return buildStats(header, stat.size);
  } finally {
    fs.closeSync(fd);
  }
}

export function verifyDisk(filePath: string, key?: Buffer): DiskVerifyResult {
  const result: DiskVerifyResult = {
    valid: false,
    headerValid: false,
    indexValid: false,
    footerValid: false,
    fileCount: 0,
    usedBytes: 0,
  };

  let fd: number;
  try {
    fd = fs.openSync(filePath, 'r');
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    return result;
  }

  try {
    const stat = fs.fstatSync(fd);
    if (stat.size < HEADER_SIZE + FOOTER_SIZE) {
      result.error = 'File is too small to be a valid Rexor disk';
      return result;
    }

    let header: DiskHeader;
    try {
      header = readHeaderSync(fd);
      result.headerValid = header.version === DISK_VERSION;
      if (!result.headerValid) {
        result.error = `Unsupported disk version: ${header.version}`;
        return result;
      }
    } catch (err) {
      result.error = err instanceof Error ? err.message : String(err);
      return result;
    }

    const footerBuf = readExactSync(fd, FOOTER_SIZE, stat.size - FOOTER_SIZE);
    const footer = decodeFooter(footerBuf);
    result.footerValid = footer.valid && footer.indexOffset === header.indexOffset;
    if (!result.footerValid) {
      result.error = 'Invalid footer marker or index offset mismatch';
      return result;
    }

    if (key) {
      try {
        const entries = readIndexSync(fd, header, key);
        result.indexValid = true;
        result.fileCount = entries.length;
        result.usedBytes = sumUsedBytes(entries);
      } catch (err) {
        result.error = err instanceof Error ? err.message : String(err);
        return result;
      }
    } else {
      result.indexValid =
        header.indexLength >= INDEX_ENVELOPE_OVERHEAD &&
        header.indexOffset + header.indexLength + FOOTER_SIZE === stat.size;
    }

    result.valid = result.headerValid && result.footerValid && result.indexValid;
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    return result;
  } finally {
    fs.closeSync(fd);
  }
}

export function compactDisk(filePath: string, key: Buffer): DiskStats {
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.compact.${process.pid}.${Date.now()}.tmp`);

  const srcFd = fs.openSync(filePath, 'r');
  let dstFd: number | null = null;

  try {
    const header = readHeaderSync(srcFd);
    const entries = readIndexSync(srcFd, header, key);

    dstFd = fs.openSync(tmpPath, 'w+');
    let writeOffset = HEADER_SIZE;
    const newEntries: FileEntry[] = [];

    for (const entry of entries) {
      const record = readExactSync(srcFd, entry.length, entry.offset);
      if (!record.subarray(0, 4).equals(LOCAL_MAGIC)) {
        throw new Error(`Corrupt local record magic during compaction for ${entry.id}`);
      }
      writeAllSync(dstFd, record, writeOffset);
      newEntries.push({
        ...entry,
        offset: writeOffset,
      });
      writeOffset += record.length;
    }

    const updatedHeader = writeIndexAndFooterSync(dstFd, header, newEntries, key, writeOffset);
    const dstStat = fs.fstatSync(dstFd);
    fs.closeSync(dstFd);
    dstFd = null;
    fs.closeSync(srcFd);

    fs.renameSync(tmpPath, filePath);
    return buildStats(updatedHeader, dstStat.size, newEntries);
  } catch (err) {
    if (dstFd !== null) {
      try {
        fs.closeSync(dstFd);
      } catch {
        // Ignore close errors during cleanup
      }
    }
    try {
      fs.closeSync(srcFd);
    } catch {
      // Ignore close errors during cleanup
    }
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore unlink errors during cleanup
    }
    throw err;
  }
}
