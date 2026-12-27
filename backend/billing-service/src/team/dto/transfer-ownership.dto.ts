import { IsString, MaxLength } from 'class-validator';

export class TransferOwnershipDto {
  @IsString()
  @MaxLength(1000)
  currentPassword!: string;
}
