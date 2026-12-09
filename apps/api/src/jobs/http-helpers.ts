
import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import type { Readable } from 'stream';

/** Protected files are always sent as downloads with sniffing disabled and no caching. */
export function sendFile(
  res: Response,
  att: { id: string; mimeType: string },
  stream: Readable,
): StreamableFile {
  res.set({
    'Content-Type': att.mimeType,
    'Content-Disposition': `attachment; filename="file-${att.id}"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  });

  return new StreamableFile(stream);
}
