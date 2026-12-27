import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { CustomerImportService } from './customer-import.service';
import { CustomerPrivacyService } from './customer-privacy.service';
import { AnonymizeCustomerDto } from './dto/anonymize-customer.dto';
import { ImportCustomersQueryDto } from './dto/import-customers-query.dto';
import { CustomersService } from './customers.service';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { CustomersQueryDto } from './dto/customers-query.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from 'src/auth/roles.decorator';
import {
  AllowedWhenReadOnly,
  HiddenFromSupport,
} from '../auth/access.decorators';
import { Role } from 'src/auth/role.enum';

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(
    private customersService: CustomersService,
    private readonly customerImport: CustomerImportService,
    private readonly customerPrivacy: CustomerPrivacyService,
  ) {}

  @Get()
  list(@Query() q: CustomersQueryDto) {
    return this.customersService.list(q);
  }

  /** A CSV file of 1 MB at most, in the field "file". */
  @Roles(Role.ADMIN)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 1024 * 1024, files: 1 } }),
  )
  @HttpCode(200)
  @Post('import')
  import(
    @Query() { dryRun }: ImportCustomersQueryDto,
    @UploadedFile() file?: { buffer: Buffer },
  ) {
    if (!file) {
      throw new BadRequestException('A CSV file is required');
    }

    return this.customerImport.import(file.buffer, dryRun === 'true');
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.customersService.get(id);
  }

  @Get(':id/summary')
  getSummary(@Param('id', ParseIntPipe) id: number) {
    return this.customersService.getSummary(id);
  }

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() body: CreateCustomerDto) {
    return this.customersService.create(body);
  }

  @Roles(Role.ADMIN)
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateCustomerDto,
  ) {
    return this.customersService.update(id, body);
  }
  @Roles(Role.ADMIN)
  @HiddenFromSupport()
  @Get(':id/personal-data')
  exportPersonalData(@Param('id', ParseIntPipe) id: number) {
    return this.customerPrivacy.export(id);
  }

  @Roles(Role.ADMIN)
  @HttpCode(200)
  @AllowedWhenReadOnly()
  @Post(':id/anonymize')
  anonymize(
    @Param('id', ParseIntPipe) id: number,
    @Body() { email }: AnonymizeCustomerDto,
  ) {
    return this.customerPrivacy.anonymize(id, email);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  @HttpCode(204) // No content
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.customersService.delete(id);
  }
}
