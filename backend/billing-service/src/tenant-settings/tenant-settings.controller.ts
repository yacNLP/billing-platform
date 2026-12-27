import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Requires } from '../auth/requires.decorator';
import { TenantSettingsResponseDto } from './dto/tenant-settings-response.dto';
import { UpdateTenantSettingsDto } from './dto/update-tenant-settings.dto';
import { TenantSettingsService } from './tenant-settings.service';

@ApiTags('tenant-settings')
@ApiBearerAuth()
@Controller('tenant-settings')
export class TenantSettingsController {
  constructor(private readonly tenantSettingsService: TenantSettingsService) {}
  @Get()
  findCurrent(): Promise<TenantSettingsResponseDto> {
    return this.tenantSettingsService.findCurrentTenantSettings();
  }

  @Requires('settings.manage')
  @Put()
  updateCurrent(
    @Body() body: UpdateTenantSettingsDto,
  ): Promise<TenantSettingsResponseDto> {
    return this.tenantSettingsService.upsertCurrentTenantSettings(body);
  }
}
