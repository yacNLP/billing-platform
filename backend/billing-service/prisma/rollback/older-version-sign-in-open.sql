-- Run BEFORE starting a version older than the memberships. Without it, that
-- version signs nobody in. See "Rollback" in docs/access-and-security.md.
--
-- That version knows one company and one role per user, and nothing of the second
-- factor nor of the closed companies. So it only lets in the users to whom it
-- gives nothing more than the current version:
--
--   * a member of an open company that does not require the second factor: the
--     company opened last, else the first one that fits;
--   * who did not turn on the second factor;
--   * and who can read the figures of the company, which it shows to everybody.
--
-- An admin stays one, everybody else only reads. What it changes is written to
-- the memberships at once, so nothing has to be copied back.
--
-- Can be run again. older-version-sign-in-close.sql undoes it.
BEGIN;

LOCK TABLE "User", "Membership", "Tenant", "TwoFactor" IN SHARE ROW EXCLUSIVE MODE;

DROP TRIGGER IF EXISTS older_version_insert ON "User";
DROP TRIGGER IF EXISTS older_version_join ON "User";
DROP TRIGGER IF EXISTS older_version_password ON "User";
DROP TRIGGER IF EXISTS older_version_role ON "User";
DROP TRIGGER IF EXISTS older_version_delete ON "User";

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "password" text;

CREATE TEMP TABLE admitted ON COMMIT DROP AS
SELECT DISTINCT ON (m."userId") m."userId", m."tenantId"
FROM "Membership" m
JOIN "User" u ON u."id" = m."userId"
JOIN "Tenant" t ON t."id" = m."tenantId"
WHERE t."closedAt" IS NULL
  AND NOT t."requiresTwoFactor"
  AND NOT EXISTS (
    SELECT 1 FROM "TwoFactor" f
    WHERE f."userId" = m."userId" AND f."confirmedAt" IS NOT NULL
  )
  -- See ROLE_PERMISSIONS in src/auth/permissions.ts. A role added later is refused.
  AND (
    m."role"::text IN ('ADMIN', 'BILLING', 'ACCOUNTANT', 'USER')
    OR 'reports.read' = ANY (m."extraPermissions")
  )
ORDER BY m."userId", (m."tenantId" = u."tenantId") DESC, m."id";

-- '!' is the hash of no password.
UPDATE "User" u
SET "password" = CASE WHEN a."userId" IS NULL THEN '!' ELSE u."passwordHash" END,
    "tenantId" = coalesce(a."tenantId", u."tenantId")
FROM "User" x LEFT JOIN admitted a ON a."userId" = x."id"
WHERE x."id" = u."id";

-- For everybody: the list of the team shows it.
UPDATE "User" u
SET "role" = CASE WHEN m."role" = 'ADMIN' THEN 'ADMIN' ELSE 'USER' END::"Role",
    "isOwner" = coalesce(m."isOwner", false)
FROM "User" x
LEFT JOIN "Membership" m ON m."userId" = x."id" AND m."tenantId" = x."tenantId"
WHERE x."id" = u."id";

CREATE OR REPLACE FUNCTION older_version_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."passwordHash" := coalesce(NEW."passwordHash", NEW."password");
  RETURN NEW;
END $$;

-- A new member, or the first one of a new company.
CREATE OR REPLACE FUNCTION older_version_join() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "Membership" ("tenantId", "userId", "role", "isOwner")
  VALUES (NEW."tenantId", NEW."id", NEW."role", NEW."role" = 'ADMIN' AND NOT EXISTS (
    SELECT 1 FROM "Membership" m WHERE m."tenantId" = NEW."tenantId"
  ));
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION older_version_password() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."password" IS DISTINCT FROM OLD."password" THEN
    IF OLD."password" IS NULL OR OLD."password" = '!' THEN
      RAISE EXCEPTION 'older version: this account cannot sign in'
      USING ERRCODE = 'check_violation';
    END IF;
    NEW."passwordHash" := NEW."password";
    -- Ends the sessions of the current version, as it does itself.
    NEW."tokenVersion" := OLD."tokenVersion" + 1;
  ELSIF NEW."passwordHash" <> OLD."passwordHash" THEN
    -- Changed by the current version: the older one has to be let in again.
    NEW."password" := '!';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION older_version_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Membership" m
    WHERE m."userId" = NEW."id" AND m."tenantId" = NEW."tenantId" AND m."isOwner"
  ) THEN
    RAISE EXCEPTION 'older version: the owner of a company stays an admin'
    USING ERRCODE = 'check_violation';
  END IF;

  UPDATE "Membership" SET "role" = NEW."role", "extraPermissions" = '{}'
  WHERE "userId" = NEW."id" AND "tenantId" = NEW."tenantId";
  RETURN NULL;
END $$;

-- It deletes the account, where the current version only ends the membership.
CREATE OR REPLACE FUNCTION older_version_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = OLD."id" AND m."isOwner")
    OR (SELECT count(*) FROM "Membership" m WHERE m."userId" = OLD."id") > 1
  THEN
    RAISE EXCEPTION 'older version: this user owns a company, or belongs to several'
    USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER older_version_insert BEFORE INSERT ON "User"
FOR EACH ROW WHEN (NEW."password" IS NOT NULL) EXECUTE FUNCTION older_version_insert();

CREATE TRIGGER older_version_join AFTER INSERT ON "User"
FOR EACH ROW WHEN (NEW."password" IS NOT NULL) EXECUTE FUNCTION older_version_join();

CREATE TRIGGER older_version_password BEFORE UPDATE ON "User"
FOR EACH ROW WHEN ((OLD."password", OLD."passwordHash")
  IS DISTINCT FROM (NEW."password", NEW."passwordHash"))
EXECUTE FUNCTION older_version_password();

CREATE TRIGGER older_version_role AFTER UPDATE OF "role" ON "User"
FOR EACH ROW WHEN (OLD."role" IS DISTINCT FROM NEW."role")
EXECUTE FUNCTION older_version_role();

CREATE TRIGGER older_version_delete BEFORE DELETE ON "User"
FOR EACH ROW EXECUTE FUNCTION older_version_delete();

\echo '== Users by situation. Ids and totals only'
SELECT
  CASE
    WHEN u."password" <> '!' THEN '-- can sign in'
    WHEN EXISTS (SELECT 1 FROM "TwoFactor" f
      WHERE f."userId" = u."id" AND f."confirmedAt" IS NOT NULL)
      THEN 'two-factor authentication turned on'
    WHEN NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u."id")
      THEN 'no company any more'
    WHEN NOT EXISTS (SELECT 1 FROM "Membership" m JOIN "Tenant" t ON t."id" = m."tenantId"
      WHERE m."userId" = u."id" AND t."closedAt" IS NULL)
      THEN 'closed company'
    WHEN NOT EXISTS (SELECT 1 FROM "Membership" m JOIN "Tenant" t ON t."id" = m."tenantId"
      WHERE m."userId" = u."id" AND t."closedAt" IS NULL AND NOT t."requiresTwoFactor")
      THEN 'company that requires two-factor authentication'
    ELSE 'role that sees less than that version shows'
  END AS "situation",
  count(*) AS "users"
FROM "User" u GROUP BY 1 ORDER BY 1;

\echo '== Open companies that no admin can use meanwhile'
SELECT t."id" AS "tenantId",
  (SELECT count(*) FROM "User" u
   WHERE u."tenantId" = t."id" AND u."password" <> '!') AS "users who can sign in"
FROM "Tenant" t
WHERE t."closedAt" IS NULL AND NOT EXISTS (
  SELECT 1 FROM "User" u
  WHERE u."tenantId" = t."id" AND u."role" = 'ADMIN' AND u."password" <> '!'
)
ORDER BY t."id";

COMMIT;
