import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedWhenReadOnly, OwnerOnly } from '../auth/access.decorators';
import { AuthThrottle } from '../auth/auth-throttle.decorator';
import { Role } from '../auth/role.enum';
import { Roles } from '../auth/roles.decorator';
import { CloseWorkspaceDto } from './dto/close-workspace.dto';
import { WorkspaceService } from './workspace.service';

@ApiTags('workspace')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@OwnerOnly()
@AllowedWhenReadOnly()
@Controller('workspace')
export class WorkspaceController {
  constructor(private readonly workspaceService: WorkspaceService) {}

  // It checks a password, like a sign in.
  @AuthThrottle('LOGIN')
  @HttpCode(204)
  @Post('close')
  close(@Body() dto: CloseWorkspaceDto): Promise<void> {
    return this.workspaceService.close(dto);
  }
}
