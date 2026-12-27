import { SetMetadata } from '@nestjs/common';

export const OWNER_ONLY_KEY = 'ownerOnly';
export const STAFF_ONLY_KEY = 'staffOnly';
export const ALLOWED_WHEN_READ_ONLY_KEY = 'allowedWhenReadOnly';
export const ALLOWED_IN_SUPPORT_KEY = 'allowedInSupport';
export const HIDDEN_FROM_SUPPORT_KEY = 'hiddenFromSupport';

/** For the owner of the workspace. */
export const OwnerOnly = () => SetMetadata(OWNER_ONLY_KEY, true);

/** For the people who work at RevenueOps. */
export const StaffOnly = () => SetMetadata(STAFF_ONLY_KEY, true);

/**
 * A change that stays possible when the plan of the workspace has ended: to pay,
 * to leave, to protect the workspace, or to respect the rights of a person.
 */
export const AllowedWhenReadOnly = () =>
  SetMetadata(ALLOWED_WHEN_READ_ONLY_KEY, true);

/** A change that the staff can make while it reads a workspace. */
export const AllowedInSupport = () => SetMetadata(ALLOWED_IN_SUPPORT_KEY, true);

/** What the staff cannot read, even when the company let it in. */
export const HiddenFromSupport = () =>
  SetMetadata(HIDDEN_FROM_SUPPORT_KEY, true);
