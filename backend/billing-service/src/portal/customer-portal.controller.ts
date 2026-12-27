import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedWhenReadOnly } from '../auth/access.decorators';
import { Role } from '../auth/role.enum';
import { Roles } from '../auth/roles.decorator';
import {
  CustomerPortalAccess,
  CustomerPortalService,
  SentPortalLink,
} from './customer-portal.service';

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers/:id/portal-access')
export class CustomerPortalController {
  constructor(private readonly customerPortal: CustomerPortalService) {}

  @Get()
  get(@Param('id', ParseIntPipe) id: number): Promise<CustomerPortalAccess> {
    return this.customerPortal.getAccess(id);
  }

  @Roles(Role.ADMIN)
  @HttpCode(200)
  @Post()
  sendLink(@Param('id', ParseIntPipe) id: number): Promise<SentPortalLink> {
    return this.customerPortal.sendLink(id);
  }

  @Roles(Role.ADMIN)
  @AllowedWhenReadOnly()
  @HttpCode(204)
  @Delete()
  remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.customerPortal.remove(id);
  }
}
