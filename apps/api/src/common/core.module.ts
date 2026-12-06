import { Global, Module } from '@nestjs/common';
import { CryptoService } from './crypto.service';
import { StorageService } from '../storage/storage.service';

@Global()
@Module({ providers: [CryptoService, StorageService], exports: [CryptoService, StorageService] })
export class CoreModule {}
