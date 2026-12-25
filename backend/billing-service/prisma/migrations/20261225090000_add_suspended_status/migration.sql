-- In its own migration: PostgreSQL cannot use a new enum value in the
-- transaction that adds it. No existing row is changed.
ALTER TYPE "SubscriptionStatus" ADD VALUE 'SUSPENDED';
