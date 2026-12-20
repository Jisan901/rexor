import { Module } from '@nestjs/common';
import { DisksController } from './disks.controller';
import { DisksService } from './disks.service';

@Module({
  controllers: [DisksController],
  providers: [DisksService],
  exports: [DisksService],
})
export class DisksModule {}
