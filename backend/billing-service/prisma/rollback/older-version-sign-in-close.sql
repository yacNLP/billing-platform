-- Undoes older-version-sign-in-open.sql, once the older version is stopped and
-- before the current one starts. Nothing is lost: what the older version changed
-- is already in the columns and tables of the current one.
BEGIN;

DROP TRIGGER IF EXISTS older_version_insert ON "User";
DROP TRIGGER IF EXISTS older_version_join ON "User";
DROP TRIGGER IF EXISTS older_version_password ON "User";
DROP TRIGGER IF EXISTS older_version_role ON "User";
DROP TRIGGER IF EXISTS older_version_delete ON "User";
DROP FUNCTION IF EXISTS older_version_insert();
DROP FUNCTION IF EXISTS older_version_join();
DROP FUNCTION IF EXISTS older_version_password();
DROP FUNCTION IF EXISTS older_version_role();
DROP FUNCTION IF EXISTS older_version_delete();

-- Only the copy: the passwords are in "passwordHash". Before the migration that
-- renames it, there is no copy, and this changes nothing.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = '"User"'::regclass AND attname = 'passwordHash' AND NOT attisdropped
  ) THEN
    ALTER TABLE "User" DROP COLUMN IF EXISTS "password";
  END IF;
END $$;

COMMIT;
