import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import type { Readable } from 'stream';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import * as path from 'path';
import { env } from '../config/env';

export type FileGroup = 'document' | 'image' | 'video';

/** File types are verified by magic bytes, never by the client-supplied MIME type or extension. */
const SIGNATURES: { mime: string; ext: string; group: FileGroup; test: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', ext: 'pdf', group: 'document', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/jpeg', ext: 'jpg', group: 'image', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', group: 'image', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/webp', ext: 'webp', group: 'image', test: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { mime: 'video/mp4', ext: 'mp4', group: 'video', test: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' },
];

export interface StoredFile { storageKey: string; mimeType: string; sizeBytes: number; sha256: string; scanStatus: string }

export function detectFileType(buf: Buffer) { return SIGNATURES.find((s) => s.test(buf)); }

/** Documents and images are capped at MAX_UPLOAD_MB; video gets 5x that. */
export const videoLimitBytes = () => env().MAX_UPLOAD_MB * 5 * 1024 * 1024;

/**
 * Private file storage, in one of two places (STORAGE_DRIVER):
 *  - local: a folder on this machine's disk. Fine on your own PC. On free cloud servers the disk is erased on every restart.
 *  - s3:    a private S3-compatible bucket (Backblaze B2, Cloudflare R2, Supabase Storage, AWS S3). Survives restarts.
 * Either way, files are never public: they are only returned through authorised API routes (uploads are buffered in memory).
 *
 * Malware scanning: no scanner is wired in yet, so files are recorded as NOT_SCANNED.
 * Integrate ClamAV (clamd INSTREAM) in `scan()` before enabling uploads in production.
 */
@Injectable()
export class StorageService {
  private readonly log = new Logger('Storage');
  private root = path.resolve(env().UPLOAD_DIR);
  private s3?: S3Client;

  private useS3() { return env().STORAGE_DRIVER === 's3'; }

  private client(): S3Client {
    if (!this.s3) {
      const e = env();
      this.s3 = new S3Client({
        region: e.S3_REGION, endpoint: e.S3_ENDPOINT,
        forcePathStyle: !!e.S3_ENDPOINT,   // custom endpoints (B2, R2, Supabase) expect bucket-in-path addressing
        credentials: { accessKeyId: e.S3_ACCESS_KEY_ID!, secretAccessKey: e.S3_SECRET_ACCESS_KEY! },
      });
    }
    return this.s3;
  }

  async save(folder: string, file: Express.Multer.File, allowed: FileGroup[] = ['document', 'image']): Promise<StoredFile> {
    const type = detectFileType(file.buffer);
    if (!type || !allowed.includes(type.group)) {
      const what = allowed.includes('video') ? 'a PDF, JPG, PNG, WebP or MP4 video' : 'a PDF, JPG or PNG';
      throw new BadRequestException(`Unsupported file. Upload ${what}.`);
    }
    const limit = type.group === 'video' ? videoLimitBytes() : env().MAX_UPLOAD_MB * 1024 * 1024;
    if (file.size > limit) throw new BadRequestException(`That file is too large. The limit for this type is ${Math.round(limit / 1048576)} MB.`);
    const scanStatus = await this.scan(file.buffer);
    const storageKey = `${folder}/${randomUUID()}.${type.ext}`;
    if (this.useS3()) {
      await this.client().send(new PutObjectCommand({ Bucket: env().S3_BUCKET, Key: storageKey, Body: file.buffer, ContentType: type.mime }));
    } else {
      const full = this.resolve(storageKey);
      await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
      await fs.writeFile(full, file.buffer, { mode: 0o600 });
    }
    return { storageKey, mimeType: type.mime, sizeBytes: file.size, sha256: createHash('sha256').update(file.buffer).digest('hex'), scanStatus };
  }

  async stream(storageKey: string): Promise<Readable> {
    if (this.useS3()) {
      try {
        const out = await this.client().send(new GetObjectCommand({ Bucket: env().S3_BUCKET, Key: storageKey }));
        if (!out.Body) throw new NotFoundException('File not found');
        return out.Body as Readable;
      } catch (err) {
        if (err instanceof NotFoundException) throw err;
        const code = (err as { name?: string }).name;
        if (code === 'NoSuchKey' || code === 'NotFound') throw new NotFoundException('File not found');
        this.log.error(`Could not read ${storageKey} from storage: ${(err as Error).message}`);
        throw err;
      }
    }
    const full = this.resolve(storageKey);
    try { await fs.access(full); } catch { throw new NotFoundException('File not found'); }
    return createReadStream(full);
  }

  private async scan(_buf: Buffer): Promise<string> {
    this.log.warn('No malware scanner configured - file stored as NOT_SCANNED');
    return 'NOT_SCANNED';
  }

  /** Guards against path traversal: the resolved path must remain inside the upload root. */
  private resolve(key: string): string {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new BadRequestException('Invalid file path');
    return full;
  }
}
