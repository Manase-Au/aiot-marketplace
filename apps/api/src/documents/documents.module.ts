import { Controller, Get, Module, Param, ParseUUIDPipe, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Res } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { JobsModule } from '../jobs/jobs.module';
import { InvoicesService } from './invoices.service';

function pdfResponse(res: Response, file: { filename: string; pdf: Buffer }) {
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${file.filename}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
  return new StreamableFile(file.pdf);
}

@ApiTags('documents')
@Controller()
export class DocumentsController {
  constructor(private invoices: InvoicesService) {}

  @Roles('CLIENT', 'ADMIN', 'SUPER_ADMIN') @Get('jobs/:id/invoice.pdf')
  async invoice(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) { return pdfResponse(res, await this.invoices.invoicePdf(id, u)); }

  @Roles('CLIENT', 'ADMIN', 'SUPER_ADMIN') @Get('payments/:id/receipt.pdf')
  async receipt(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) { return pdfResponse(res, await this.invoices.receiptPdf(id, u)); }
}

@Module({ imports: [JobsModule], controllers: [DocumentsController], providers: [InvoicesService] })
export class DocumentsModule {}
