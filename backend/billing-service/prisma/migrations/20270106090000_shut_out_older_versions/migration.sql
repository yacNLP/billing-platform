-- The versions before the memberships only know "User"."role", as it was when the
-- memberships were created, and neither the closed companies nor the second
-- factor. Started again on this database, they gave back what was taken away.
--
-- They read "password" at each sign-in, so without it they sign nobody in.
-- prisma/rollback/older-version-sign-in-open.sql lets in, on purpose, those who
-- get nothing more than here.
ALTER TABLE "User" RENAME COLUMN "password" TO "passwordHash";
