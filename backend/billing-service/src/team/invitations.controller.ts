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
import { Requires } from '../auth/requires.decorator';
import { CreateInvitationDto } from './dto/create-invitation.dto';
import {
  InvitationResponse,
  InvitationsService,
  SentInvitationResponse,
} from './invitations.service';

@ApiTags('team')
@ApiBearerAuth()
@Requires('team.manage')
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
