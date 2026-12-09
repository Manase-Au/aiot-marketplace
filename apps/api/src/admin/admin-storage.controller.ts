import { Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/decorators';
import { StorageService } from '../storage/storage.service';

@ApiTags('admin')
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/storage')
export class AdminStorageController {
  constructor(private readonly storage: StorageService) {}

  @Post('b2-test')
  async testB2Upload() {
    const buffer = Buffer.from(
      '%PDF-1.4\nA-IOT Backblaze B2 diagnostic test.\n%%EOF',
    );

    const file = {
      fieldname: 'file',
      originalname: 'aiot-b2-diagnostic.pdf',
      encoding: '7bit',
      mimetype: 'application/pdf',
      size: buffer.length,
      buffer,
    } as Express.Multer.File;

    const result = await this.storage.save(
      'diagnostics',
      file,
      ['document'],
    );

    return {
      message: 'B2 diagnostic upload successful',
      storageKey: result.storageKey,
      sizeBytes: result.sizeBytes,
      mimeType: result.mimeType,
    };
  }
}