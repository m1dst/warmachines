/**
 * `.wmbak` container: AES-256-GCM, key derived with scrypt (N=2^15, r=8, p=1, 16-byte salt).
 *
 * Layout: "WMBAK1\n" | uint32 BE header length | header JSON (UTF-8) | ciphertext | 16-byte tag.
 * The header (format, KDF parameters, salt, IV) is authenticated as GCM additional data, so a
 * tampered header or a wrong passphrase both fail with BACKUP_DECRYPT_FAILED.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

export const MAGIC = Buffer.from('WMBAK1\n', 'utf8');
export const KDF = { name: 'scrypt', N: 2 ** 15, r: 8, p: 1, keyLength: 32 } as const;
export const MIN_PASSPHRASE_LENGTH = 12;

export interface WmbakHeader {
  format: 'wmbak/1';
  cipher: 'aes-256-gcm';
  kdf: { name: 'scrypt'; N: number; r: number; p: number; salt: string };
  iv: string;
  createdAt: string;
}

export class DecryptError extends Error {
  constructor(message = 'Could not decrypt the backup: wrong passphrase or the file is corrupted.') {
    super(message);
    this.name = 'DecryptError';
  }
}

function deriveKey(passphrase: string, salt: Buffer, N: number, r: number, p: number): Buffer {
  return scryptSync(passphrase.normalize('NFC'), salt, KDF.keyLength, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 });
}

export function validatePassphrase(passphrase: string): void {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) throw new Error(`The backup passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
}

export function encryptBackup(plaintext: Buffer, passphrase: string): Buffer {
  validatePassphrase(passphrase);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header: WmbakHeader = {
    format: 'wmbak/1',
    cipher: 'aes-256-gcm',
    kdf: { name: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, salt: salt.toString('base64') },
    iv: iv.toString('base64'),
    createdAt: new Date().toISOString(),
  };
  const headerBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(headerBuf.length);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(passphrase, salt, KDF.N, KDF.r, KDF.p), iv);
  cipher.setAAD(headerBuf);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([MAGIC, len, headerBuf, body, cipher.getAuthTag()]);
}

export function readHeader(data: Buffer): { header: WmbakHeader; headerBuf: Buffer; offset: number } {
  if (data.length < MAGIC.length + 4 || !data.subarray(0, MAGIC.length).equals(MAGIC)) throw new DecryptError('Not a War Machines encrypted backup (.wmbak).');
  const hlen = data.readUInt32BE(MAGIC.length);
  const start = MAGIC.length + 4;
  if (hlen > 4096 || start + hlen + 16 > data.length) throw new DecryptError('Corrupted .wmbak header.');
  const headerBuf = data.subarray(start, start + hlen);
  let header: WmbakHeader;
  try {
    header = JSON.parse(headerBuf.toString('utf8')) as WmbakHeader;
  } catch {
    throw new DecryptError('Corrupted .wmbak header.');
  }
  if (header.format !== 'wmbak/1' || header.cipher !== 'aes-256-gcm' || header.kdf?.name !== 'scrypt') throw new DecryptError('Unsupported .wmbak format.');
  const { N, r, p } = header.kdf;
  if (![N, r, p].every(Number.isInteger) || N < 2 ** 14 || N > 2 ** 20 || r < 1 || r > 32 || p < 1 || p > 16)
    throw new DecryptError('Unsupported .wmbak KDF parameters.');
  return { header, headerBuf, offset: start + hlen };
}

export function decryptBackup(data: Buffer, passphrase: string): Buffer {
  const { header, headerBuf, offset } = readHeader(data);
  const salt = Buffer.from(header.kdf.salt, 'base64');
  const iv = Buffer.from(header.iv, 'base64');
  const tag = data.subarray(data.length - 16);
  const body = data.subarray(offset, data.length - 16);
  try {
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(passphrase, salt, header.kdf.N, header.kdf.r, header.kdf.p), iv);
    decipher.setAAD(headerBuf);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    throw new DecryptError();
  }
}
