
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  InternalServerErrorException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import { Readable } from 'stream';
import * as path from 'path';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { env } from '../config/env';

export type FileGroup = 'document' | 'image' | 'video';

const SIGNATURES: {
  mime: string;
  ext: string;
  group: FileGroup;
  test: (b: Buffer) => boolean;
}[] = [
  {
    mime: 'application/pdf',
    ext: 'pdf',
    group: 'document',
    test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  },
  {
    mime: 'image/jpeg',
    ext: 'jpg',
    group: 'image',
    test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: 'image/png',
    ext: 'png',
    group: 'image',
    test: (b) =>
      b.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    group: 'image',
    test: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
  {
    mime: 'video/mp4',
    ext: 'mp4',
    group: 'video',
    test: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp',
  },
];

export interface StoredFile {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  scanStatus: string;
}

export function detectFileType(buf: Buffer) {
  return SIGNATURES.find((s) => s.test(buf));
}

export const videoLimitBytes = () =>
  env().MAX_UPLOAD_MB * 5 * 1024 * 1024;

@Injectable()
export class StorageService {
  private readonly log = new Logger('Storage');
  private readonly root = path.resolve(env().UPLOAD_DIR);
  private readonly s3: S3Client | null;
  private readonly bucket: string | undefined;

  constructor() {
    const config = env();

    const values = [
      config.B2_ENDPOINT,
      config.B2_REGION,
      config.B2_BUCKET,
      config.B2_KEY_ID,
      config.B2_APPLICATION_KEY,
    ];

    const configured = values.every(Boolean);

    if (values.some(Boolean) && !configured) {
      throw new Error(
        'Backblaze configuration is incomplete. Configure all five B2 environment variables.',
      );
    }

    if (!configured && config.NODE_ENV === 'production') {
      throw new Error(
        'Backblaze B2 must be configured in production.',
      );
    }

    this.bucket = config.B2_BUCKET;

    this.s3 = configured
      ? new S3Client({
          endpoint: config.B2_ENDPOINT,
          region: config.B2_REGION,
          forcePathStyle: true,
          requestChecksumCalculation: 'WHEN_REQUIRED',
          responseChecksumValidation: 'WHEN_REQUIRED',
          credentials: {
            accessKeyId: config.B2_KEY_ID!,
            secretAccessKey: config.B2_APPLICATION_KEY!,
          },
        })
      : null;

    if (this.s3) {
      this.log.log(
        `Backblaze B2 storage initialized. Bucket: ${this.bucket}`,
      );
    } else {
      this.log.warn('Using local filesystem storage.');
    }
  }

  async save(
    folder: string,
    file: Express.Multer.File,
    allowed: FileGroup[] = ['document', 'image'],
  ): Promise<StoredFile> {
    if (!file || !Buffer.isBuffer(file.buffer)) {
      throw new BadRequestException(
        'Uploaded file data is missing or invalid.',
      );
    }

    const buffer = file.buffer;
    const actualSize = buffer.length;

    if (actualSize === 0) {
      throw new BadRequestException('The uploaded file is empty.');
    }

    const type = detectFileType(buffer);

    if (!type || !allowed.includes(type.group)) {
      const what = allowed.includes('video')
        ? 'a PDF, JPG, PNG, WebP or MP4 video'
        : 'a PDF, JPG or PNG';

      throw new BadRequestException(
        `Unsupported file. Upload ${what}.`,
      );
    }

    const limit =
      type.group === 'video'
        ? videoLimitBytes()
        : env().MAX_UPLOAD_MB * 1024 * 1024;

    if (actualSize > limit) {
      throw new BadRequestException(
        `That file is too large. The limit for this type is ${Math.round(
          limit / 1048576,
        )} MB.`,
      );
    }

    const scanStatus = await this.scan(buffer);

    const objectKey = `${folder}/${randomUUID()}.${type.ext}`;

    if (!this.s3 || !this.bucket) {
      const full = this.resolve(objectKey);

      await fs.mkdir(path.dirname(full), {
        recursive: true,
        mode: 0o700,
      });

      await fs.writeFile(full, buffer, {
        mode: 0o600,
      });
    } else {
      try {
        this.log.log(
          `B2 upload starting: key=${objectKey}, file.size=${file.size}, buffer.length=${actualSize}, isBuffer=${Buffer.isBuffer(buffer)}`,
        );

        await this.s3.send(
          new PutObjectCommand({
            Bucket: this.bucket,
            Key: objectKey,
            Body: buffer,
            ContentLength: actualSize,
            ContentType: type.mime,
          }),
        );

        this.log.log(
          `B2 upload successful: key=${objectKey}, size=${actualSize}`,
        );
      } catch (error) {
        const err = error as {
          name?: string;
          message?: string;
          Code?: string;
          $metadata?: {
            httpStatusCode?: number;
            requestId?: string;
            extendedRequestId?: string;
          };
        };

        this.log.error(
          `Backblaze upload failed: ${err.name ?? 'UnknownError'} - ${
            err.message ?? 'No error message'
          }`,
        );

        this.log.error(
          `B2 error details: HTTP=${err.$metadata?.httpStatusCode ?? 'unknown'}, requestId=${err.$metadata?.requestId ?? 'unknown'}, extendedRequestId=${err.$metadata?.extendedRequestId ?? 'unknown'}`,
        );

        throw new InternalServerErrorException(
          'File upload failed. Please try again.',
        );
      }
    }

    return {
      storageKey: this.s3
        ? `b2:${objectKey}`
        : objectKey,
      mimeType: type.mime,
      sizeBytes: actualSize,
      sha256: createHash('sha256')
        .update(buffer)
        .digest('hex'),
      scanStatus,
    };
  }

  async stream(storageKey: string) {
    if (storageKey.startsWith('b2:')) {
      if (!this.s3 || !this.bucket) {
        throw new InternalServerErrorException(
          'Backblaze storage is not configured.',
        );
      }

      const objectKey = storageKey.slice(3);

      try {
        const result = await this.s3.send(
          new GetObjectCommand({
            Bucket: this.bucket,
            Key: objectKey,
          }),
        );

        if (!result.Body) {
          throw new NotFoundException('File not found');
        }

        return Readable.from(
          result.Body as AsyncIterable<Uint8Array>,
        );
      } catch (error) {
        if (
          error instanceof NotFoundException ||
          (error as { name?: string })?.name === 'NoSuchKey' ||
          (error as {
            $metadata?: { httpStatusCode?: number };
          })?.$metadata?.httpStatusCode === 404
        ) {
          throw new NotFoundException('File not found');
        }

        this.log.error(
          'Backblaze download failed',
          error,
        );

        throw new InternalServerErrorException(
          'Could not retrieve the file.',
        );
      }
    }

    // Legacy records: files saved on the old local filesystem.
    const full = this.resolve(storageKey);

    try {
      await fs.access(full);
    } catch {
      throw new NotFoundException('File not found');
    }

    return createReadStream(full);
  }

  private async scan(_buf: Buffer): Promise<string> {
    this.log.warn(
      'No malware scanner configured - file stored as NOT_SCANNED',
    );

    return 'NOT_SCANNED';
  }

  private resolve(key: string): string {
    const full = path.resolve(this.root, key);

    if (!full.startsWith(this.root + path.sep)) {
      throw new BadRequestException('Invalid file path');
    }

    return full;
  }
}
