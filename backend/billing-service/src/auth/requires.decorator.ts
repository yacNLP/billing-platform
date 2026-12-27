import { SetMetadata } from '@nestjs/common';
import type { Permission } from './permissions';

export const PERMISSION_KEY = 'permission';

/** Reserved to the members who have this permission. */
export const Requires = (permission: Permission) =>
  SetMetadata(PERMISSION_KEY, permission);
