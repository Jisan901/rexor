export const HEADER_SIZE = 256;
export const HEADER_MAGIC = Buffer.from('REXORFS\0', 'ascii'); // 8 bytes
export const LOCAL_MAGIC = Buffer.from('RXLF', 'ascii'); // 4 bytes
export const FOOTER_MAGIC = Buffer.from('RXEND', 'ascii'); // 5 bytes
export const FOOTER_SIZE = 13; // 5 bytes magic + 8 bytes uint64 LE indexOffset
export const DISK_VERSION = 1;
export const KEY_VERIFIER_PLAIN = Buffer.from('REXOR_OK', 'ascii'); // 8 bytes

export interface DiskHeader {
  version: number;
  flags: number;
  maxSizeBytes: number;
  salt: Buffer; // 32 bytes
  scryptN: number;
  scryptR: number;
  scryptP: number;
  verifierIv: Buffer; // 12 bytes
  verifierAuthTag: Buffer; // 16 bytes
  verifierCiphertext: Buffer; // 8 bytes
  indexOffset: number;
  indexLength: number;
  dataEndOffset: number;
}

export function encodeHeader(h: DiskHeader): Buffer {
  if (h.salt.length !== 32) {
    throw new Error(`Invalid salt length: expected 32, got ${h.salt.length}`);
  }
  if (h.verifierIv.length !== 12) {
    throw new Error(`Invalid verifier IV length: expected 12, got ${h.verifierIv.length}`);
  }
  if (h.verifierAuthTag.length !== 16) {
    throw new Error(`Invalid verifier authTag length: expected 16, got ${h.verifierAuthTag.length}`);
  }
  if (h.verifierCiphertext.length !== 8) {
    throw new Error(
      `Invalid verifier ciphertext length: expected 8, got ${h.verifierCiphertext.length}`,
    );
  }

  const buf = Buffer.alloc(HEADER_SIZE, 0);
  HEADER_MAGIC.copy(buf, 0); // 0..8
  buf.writeUInt16LE(h.version, 8); // 8..10
  buf.writeUInt16LE(h.flags, 10); // 10..12
  buf.writeBigUInt64LE(BigInt(h.maxSizeBytes), 12); // 12..20
  h.salt.copy(buf, 20); // 20..52
  buf.writeUInt32LE(h.scryptN, 52); // 52..56
  buf.writeUInt32LE(h.scryptR, 56); // 56..60
  buf.writeUInt32LE(h.scryptP, 60); // 60..64
  h.verifierIv.copy(buf, 64); // 64..76
  h.verifierAuthTag.copy(buf, 76); // 76..92
  h.verifierCiphertext.copy(buf, 92); // 92..100
  buf.writeBigUInt64LE(BigInt(h.indexOffset), 100); // 100..108
  buf.writeBigUInt64LE(BigInt(h.indexLength), 108); // 108..116
  buf.writeBigUInt64LE(BigInt(h.dataEndOffset), 116); // 116..124
  // 124..256 remain zero-padded
  return buf;
}

export function decodeHeader(buf: Buffer): DiskHeader {
  if (buf.length < HEADER_SIZE) {
    throw new Error(`Invalid header size: expected ${HEADER_SIZE}, got ${buf.length}`);
  }
  if (!buf.subarray(0, 8).equals(HEADER_MAGIC)) {
    throw new Error('Invalid Rexor disk header magic');
  }
  const version = buf.readUInt16LE(8);
  const flags = buf.readUInt16LE(10);
  const maxSizeBytes = Number(buf.readBigUInt64LE(12));
  const salt = Buffer.from(buf.subarray(20, 52));
  const scryptN = buf.readUInt32LE(52);
  const scryptR = buf.readUInt32LE(56);
  const scryptP = buf.readUInt32LE(60);
  const verifierIv = Buffer.from(buf.subarray(64, 76));
  const verifierAuthTag = Buffer.from(buf.subarray(76, 92));
  const verifierCiphertext = Buffer.from(buf.subarray(92, 100));
  const indexOffset = Number(buf.readBigUInt64LE(100));
  const indexLength = Number(buf.readBigUInt64LE(108));
  const dataEndOffset = Number(buf.readBigUInt64LE(116));

  return {
    version,
    flags,
    maxSizeBytes,
    salt,
    scryptN,
    scryptR,
    scryptP,
    verifierIv,
    verifierAuthTag,
    verifierCiphertext,
    indexOffset,
    indexLength,
    dataEndOffset,
  };
}

export function encodeFooter(indexOffset: number): Buffer {
  const buf = Buffer.alloc(FOOTER_SIZE);
  FOOTER_MAGIC.copy(buf, 0);
  buf.writeBigUInt64LE(BigInt(indexOffset), 5);
  return buf;
}

export function decodeFooter(buf: Buffer): { valid: boolean; indexOffset: number } {
  if (buf.length < FOOTER_SIZE) {
    return { valid: false, indexOffset: 0 };
  }
  const slice = buf.length === FOOTER_SIZE ? buf : buf.subarray(buf.length - FOOTER_SIZE);
  const valid = slice.subarray(0, 5).equals(FOOTER_MAGIC);
  const indexOffset = valid ? Number(slice.readBigUInt64LE(5)) : 0;
  return { valid, indexOffset };
}
