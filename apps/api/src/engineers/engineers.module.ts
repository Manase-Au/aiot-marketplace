import { Module } from '@nestjs/common';
import { EngineersController } from './engineers.controller';

@Module({ controllers: [EngineersController] })
export class EngineersModule {}
