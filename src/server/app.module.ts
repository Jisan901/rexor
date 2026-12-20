import { Controller, Get, Module } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './db/database.module';
import { DisksModule } from './disks/disks.module';
import { FilesModule } from './files/files.module';
import { KeysModule } from './keys/keys.module';

@ApiTags('Health')
@Controller('api/health')
class HealthController {
  @Get()
  @ApiOperation({ summary: 'Server health check' })
  check() {
    return {
      status: 'ok',
      version: '1.0.0',
      uptime: process.uptime(),
    };
  }
}

@Module({
  imports: [DatabaseModule, AuthModule, DisksModule, FilesModule, KeysModule],
  controllers: [HealthController],
})
export class AppModule {}
