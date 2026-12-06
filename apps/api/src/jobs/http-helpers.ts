import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import type { ReadStream } from 'fs';

/** Protected files are always sent as downloads with sniffing disabled and no caching. */
export function sendFile(res: Response, att: { id: string; mimeType: string }, stream: ReadStream): StreamableFile {
  res.set({ 'Content-Type': att.mimeType, 'Content-Disposition': `attachment; filename="file-${att.id}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
  return new StreamableFile(stream);
}
