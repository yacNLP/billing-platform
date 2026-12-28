import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
  Put,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Requires } from '../auth/requires.decorator';
import { DocumentLookService } from './document-look.service';
import {
  DocumentLookResponseDto,
  PreviewDocumentDto,
  UpdateDocumentLookDto,
} from './dto/document-look.dto';
import { MAX_LOGO_BYTES } from './logo-image';

@ApiTags('tenant-settings')
@ApiBearerAuth()
@Controller('tenant-settings/document-look')
export class DocumentLookController {
  constructor(private readonly look: DocumentLookService) {}

  @Get()
  find(): Promise<DocumentLookResponseDto> {
    return this.look.find();
  }

  @Requires('settings.manage')
  @Put()
  update(
    @Body() body: UpdateDocumentLookDto,
  ): Promise<DocumentLookResponseDto> {
    return this.look.update(body);
  }

  @Get('logo')
  // Only a picture, whatever a browser would like to see in it.
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  @Header('Cache-Control', 'private, no-store')
  async logo(): Promise<StreamableFile> {
    const { content, contentType } = await this.look.readLogo();

    return new StreamableFile(content, {
      type: contentType,
      disposition: 'inline; filename="logo"',
    });
  }

  /** In the field `file` of a form. */
  @Requires('settings.manage')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_LOGO_BYTES, files: 1, fields: 0, parts: 1 },
    }),
  )
  @Put('logo')
  replaceLogo(
    @UploadedFile() file?: { buffer: Buffer },
  ): Promise<DocumentLookResponseDto> {
    if (!file) {
      throw new BadRequestException('Choose a picture to send');
    }

    return this.look.replaceLogo(file.buffer);
  }

  @Requires('settings.manage')
  @Delete('logo')
  removeLogo(): Promise<DocumentLookResponseDto> {
    return this.look.removeLogo();
  }

  /** An example with the current settings: writes nothing, takes no number. */
  @Requires('settings.manage')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Post('preview')
  async preview(@Body() body: PreviewDocumentDto): Promise<StreamableFile> {
    return new StreamableFile(await this.look.preview(body), {
      type: 'application/pdf',
      disposition: 'inline; filename="preview.pdf"',
    });
  }
}
