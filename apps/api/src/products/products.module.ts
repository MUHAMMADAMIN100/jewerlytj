import { Module } from '@nestjs/common';
import { PhotosController } from './photos.controller';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  controllers: [ProductsController, PhotosController],
  providers: [ProductsService],
  exports: [ProductsService],
})
export class ProductsModule {}
