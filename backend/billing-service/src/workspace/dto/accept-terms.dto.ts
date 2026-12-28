import { IsCurrentTerms } from '../../terms/terms';

export class AcceptTermsDto {
  @IsCurrentTerms()
  version!: string;
}
