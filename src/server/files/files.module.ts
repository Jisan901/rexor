import { Module } from '@nestjs/common';
import { DisksModule } from '../disks/disks.module';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';

@Module({
  imports: [DisksModule],
  controllers: [FilesController],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesModule {}
