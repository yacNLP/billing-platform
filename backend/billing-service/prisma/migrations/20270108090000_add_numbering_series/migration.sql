-- CreateEnum
CREATE TYPE "NumberedDocument" AS ENUM ('INVOICE', 'CREDIT_NOTE');

-- CreateTable
CREATE TABLE "NumberingSeries" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "kind" "NumberedDocument" NOT NULL,
    "prefix" VARCHAR(20) NOT NULL,
    "hasYear" BOOLEAN NOT NULL,
    "digits" INTEGER NOT NULL,
    "firstNumber" INTEGER NOT NULL,
    "year" INTEGER,
    "lastNumber" INTEGER NOT NULL,
    "lastIssuedAt" TIMESTAMP(3),
    "reason" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NumberingSeries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NumberingSeries_digits_check" CHECK ("digits" BETWEEN 3 AND 9),
    CONSTRAINT "NumberingSeries_numbers_check" CHECK ("firstNumber" >= 1 AND "lastNumber" >= 0),
    CONSTRAINT "NumberingSeries_year_check" CHECK ("hasYear" = ("year" IS NOT NULL))
);

-- CreateIndex
CREATE INDEX "NumberingSeries_tenantId_kind_id_idx" ON "NumberingSeries"("tenantId", "kind", "id");

-- AddForeignKey
ALTER TABLE "NumberingSeries" ADD CONSTRAINT "NumberingSeries_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A number is never given twice: a series keeps its format, and only goes up.
CREATE FUNCTION refuse_numbering_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A numbering series only goes up (%)', OLD."id"
    USING ERRCODE = 'integrity_constraint_violation';
END $$;

CREATE TRIGGER numbering_series_only_goes_up BEFORE UPDATE ON "NumberingSeries"
FOR EACH ROW WHEN (
  (OLD."tenantId", OLD."kind", OLD."prefix", OLD."hasYear", OLD."digits", OLD."firstNumber")
    IS DISTINCT FROM
  (NEW."tenantId", NEW."kind", NEW."prefix", NEW."hasYear", NEW."digits", NEW."firstNumber")
  OR NEW."lastIssuedAt" IS NULL
  OR coalesce(NEW."year", 0) < coalesce(OLD."year", 0)
  OR (
    NEW."year" IS NOT DISTINCT FROM OLD."year"
    AND NEW."lastNumber" <= OLD."lastNumber"
  )
) EXECUTE FUNCTION refuse_numbering_change();
