import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AllowedWhenReadOnly,
  AllowedWithoutTwoFactor,
} from '../auth/access.decorators';
import { AuthThrottle } from '../auth/auth-throttle.decorator';
import { TokenDto } from '../auth/dto/token.dto';
import type { LoginResponse } from '../auth/types/auth-response.type';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { MyWorkspace, MyWorkspacesService } from './my-workspaces.service';

@ApiTags('account')
@ApiBearerAuth()
@AllowedWhenReadOnly()
@AllowedWithoutTwoFactor()
@Controller('account')
export class MyWorkspacesController {
  constructor(private readonly workspaces: MyWorkspacesService) {}

  @Get('workspaces')
  findAll(): Promise<MyWorkspace[]> {
    return this.workspaces.findAll();
  }

  @AuthThrottle('SIGNUP')
  @Header('Cache-Control', 'no-store')
  @Post('workspaces')
  create(@Body() dto: CreateWorkspaceDto): Promise<LoginResponse> {
    return this.workspaces.create(dto);
  }

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('workspaces/:id/open')
  open(@Param('id', ParseIntPipe) id: number): Promise<LoginResponse> {
    return this.workspaces.open(id);
  }

  @AuthThrottle('LINK')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('invitations/accept')
  join(@Body() { token }: TokenDto): Promise<LoginResponse> {
    return this.workspaces.join(token);
  }
}
