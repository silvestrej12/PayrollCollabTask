import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    if (!process.env.DATABASE_URL) {
      this.logger.error(
        'Missing DATABASE_URL in apps/api/.env. Copy apps/api/.env.example to apps/api/.env and fill in [DB-PASSWORD].',
      );
    }

    try {
      await this.$connect();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        message.includes('ENOTFOUND') ||
        message.includes('tenant/user') ||
        message.includes('Environment variable not found: DATABASE_URL')
      ) {
        this.logger.error(
          'Database connection failed. Your local apps/api/.env may be missing or pointing to an old Supabase project. Compare apps/api/.env against apps/api/.env.example and update DATABASE_URL / DIRECT_URL.',
        );
      }
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
