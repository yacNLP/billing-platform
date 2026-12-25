import { PartialType } from '@nestjs/mapped-types';
import { CreatePlanDto } from './create-plan.dto';

export class UpdatePlanDto extends PartialType(CreatePlanDto, {
  // null is not a missing value: required columns must reject it.
  skipNullProperties: false,
}) {}
