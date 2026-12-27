import {
  Body,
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
import { CreateInvitationDto } from './dto/create-invitation.dto';
import {
  InvitationResponse,
  InvitationsService,
  SentInvitationResponse,
} from './invitations.service';

@ApiTags('team')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('team/invitations')
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get()
  findAll(): Promise<InvitationResponse[]> {
    return this.invitationsService.findAll();
  }

  @Post()
  create(@Body() dto: CreateInvitationDto): Promise<SentInvitationResponse> {
    return this.invitationsService.create(dto);
  }

  @HttpCode(200)
  @Post(':id/resend')
  resend(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SentInvitationResponse> {
    return this.invitationsService.resend(id);
  }

  @HttpCode(204)
  @AllowedWhenReadOnly()
  @Delete(':id')
  revoke(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.invitationsService.revoke(id);
  }
}
