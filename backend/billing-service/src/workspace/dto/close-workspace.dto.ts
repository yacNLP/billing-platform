import { IsString } from 'class-validator';

export class CloseWorkspaceDto {
  @IsString()
  currentPassword!: string;

  /** The name of the company, typed again. */
  @IsString()
  companyName!: string;
}
