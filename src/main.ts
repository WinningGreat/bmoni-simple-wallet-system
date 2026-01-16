import { NestFactory } from '@nestjs/core';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

export async function bootstrap(
  _app?: INestApplication,
  _port?: number,
): Promise<INestApplication> {
  const app = _app || (await NestFactory.create(AppModule));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());

  app.enableCors();

  if (process.env.NODE_ENV !== 'test') {
    const config = new DocumentBuilder()
      .setTitle('Ledger Wallet API')
      .setDescription('Ledger-based wallet and transfer service API')
      .setVersion('1.0')
      .addTag('users', 'User management')
      .addTag('wallets', 'Wallet operations')
      .addTag('transactions', 'Transaction operations')
      .addTag('health', 'Health check')
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);
  }

  const port = _port !== undefined ? _port : Number(process.env.PORT) || 3000;

  if (!_app) {
    await app.listen(port);
    console.log(`Application is running on: http://localhost:${port}`);
    if (process.env.NODE_ENV !== 'test') {
      console.log(`Swagger documentation: http://localhost:${port}/api`);
    }
  }

  return app;
}

if (require.main === module) {
  void bootstrap();
}
