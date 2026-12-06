import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { env } from './config/env';

/** Money columns are BigInt. JSON cannot carry BigInt, so amounts cross the API as decimal strings of minor units. */
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function (this: bigint) { return this.toString(); };

/** Shared by main.ts and the e2e tests so both run with identical security middleware. */
export function configureApp(app: INestApplication) {
  (app as any).set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1)); // 1 behind Nginx; 2 for ngrok -> Vite -> API. Needed for correct client IPs and rate limiting
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: env().WEB_ORIGIN, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  app.setGlobalPrefix('api/v1');
  if (env().NODE_ENV !== 'production') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('A-IOT API').setVersion('0.1.0').addBearerAuth().build());
    SwaggerModule.setup('api/docs', app, doc);
  }
}
