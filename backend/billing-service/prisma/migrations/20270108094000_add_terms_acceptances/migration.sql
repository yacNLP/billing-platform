-- Who accepted which version of the terms of service, for which company. Only
-- added: the companies that exist are asked to accept them.
CREATE TABLE "TermsAcceptance" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "userId" INTEGER,
    "acceptedBy" TEXT NOT NULL,
    "version" VARCHAR(40) NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TermsAcceptance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TermsAcceptance_tenantId_version_key" ON "TermsAcceptance"("tenantId", "version");
CREATE INDEX "TermsAcceptance_userId_idx" ON "TermsAcceptance"("userId");

ALTER TABLE "TermsAcceptance" ADD CONSTRAINT "TermsAcceptance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TermsAcceptance" ADD CONSTRAINT "TermsAcceptance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A proof is never rewritten. Only the link to an account that is deleted goes.
CREATE FUNCTION refuse_terms_acceptance_change() RETURNS trigger AS $$
BEGIN
  IF NEW."userId" IS NULL
    AND (NEW."id", NEW."tenantId", NEW."acceptedBy", NEW."version", NEW."acceptedAt")
      = (OLD."id", OLD."tenantId", OLD."acceptedBy", OLD."version", OLD."acceptedAt")
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'An acceptance of the terms never changes';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "TermsAcceptance_never_changes"
BEFORE UPDATE ON "TermsAcceptance"
FOR EACH ROW EXECUTE FUNCTION refuse_terms_acceptance_change();
