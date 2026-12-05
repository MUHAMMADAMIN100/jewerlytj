import { Controller, Get, Header, Param, ParseUUIDPipe, StreamableFile } from '@nestjs/common';
import { Public } from '../common/auth.decorators';
import { ProductsService } from './products.service';

/**
 * Фото товаров для тегов <img>.
 *
 * Открыты без входа: браузер не приложит к картинке токен, а фото витрины
 * ничего не раскрывает. Адрес — идентификатор фото, который меняется при
 * каждой замене, поэтому ответ кэшируется навсегда.
 */
@Public()
@Controller('photos')
export class PhotosController {
  constructor(private readonly products: ProductsService) {}

  @Get(':id')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  async full(@Param('id', ParseUUIDPipe) id: string) {
    return new StreamableFile(await this.products.photo(id, 'full'), { type: 'image/jpeg' });
  }

  @Get(':id/thumb')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  async thumb(@Param('id', ParseUUIDPipe) id: string) {
    return new StreamableFile(await this.products.photo(id, 'thumb'), { type: 'image/jpeg' });
  }
}
