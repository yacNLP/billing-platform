import { PartialType } from '@nestjs/mapped-types';
import { CreateProductDto } from './create-product.dto';

export class UpdateProductDto extends PartialType(CreateProductDto, {
  // null is not a missing value: required columns must reject it.
  skipNullProperties: false,
}) {}
