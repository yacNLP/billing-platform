import { IsEmail } from 'class-validator';
import { NormalizeEmail } from '../../common/validation/transforms';
import { MemberRightsDto } from './member-rights.dto';

export class CreateInvitationDto extends MemberRightsDto {
  @IsEmail()
  @NormalizeEmail()
  email!: string;
}
