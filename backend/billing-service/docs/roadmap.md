# Roadmap — RevenueOps Backend

This roadmap reflects the current state of the backend and the next pragmatic steps.

## Completed

Core platform:

- modular NestJS backend
- Prisma + PostgreSQL
- Docker Compose local environment
- JWT authentication
- ADMIN / USER roles
- tenant-scoped data isolation
- global validation
- Swagger / OpenAPI at `/docs`

Business domains:

- customers
- products
- plans
- subscriptions
- invoices
- payments
- billing jobs, manual or scheduled
- free trials
- suspensions and resumptions, confirmed by an admin
- invoice PDF and email
- team, tenant settings, onboarding
- audit logs
- revenue action center
- analytics

Frontend integration:

- backend consumed by the admin dashboard
- paginated/filterable list contracts used by frontend

Quality:

- e2e tests for core modules
- multi-tenant isolation tests
- CI for backend (lint, build, tests), frontend (lint, build), and browser tests of both together

## Current Version

The current version is a functional RevenueOps Platform backend.

It supports:

- creating customer/product/plan records
- creating one active subscription per customer
- generating initial invoices
- recording payments
- marking invoices paid/void/overdue
- running the billing jobs, manually or on a schedule
- computing billing analytics

Payment provider fields are stored as metadata only. There is no real Stripe integration yet.

The `USER` role exists for authorization and tenant-scoped access, but there is no customer/user portal implemented yet. The current frontend is an admin dashboard.

## Short-Term Engineering Improvements

High-value next improvements:

- server-side search in the customer, plan and invoice selects, which load 100 items at most
- add clearer demo credentials documentation
- add smoke test checklist
- improve error normalization
- add confirmation UX for destructive/admin actions if missing

## Decided, In A Separate Pull Request

- one live subscription (`ACTIVE`, `PAST_DUE`, or `SUSPENDED`) per tenant, customer, and product. Today it is one `ACTIVE` subscription per customer. Needs an inventory of the existing duplicates before any database constraint
- a configurable delay for the suspension decision, 15 days for now

## Known Limits Of The Billing

- partial payments are refused: a payment has to match the amount due
- a refund made outside RevenueOps is recorded as a decision with a note, without an amount, so the collected revenue is not reduced. Needs credit notes
- the analytics add up amounts without converting currencies. The dashboard says so when there are several
- the totals of a customer page cover the last 100 invoices
- the audit entries of payments and of invoice changes are written after the change, not in its transaction, except for suspensions, regularizations, and status changes
- invoices marked as paid by hand have no payment row, so payment counts and collected revenue can differ

## Before Enabling The Scheduled Jobs

- rehearse the migrations on a copy of the production database
- check the action center of each tenant, and settle its replaced subscriptions and catch-ups
- run the jobs by hand once, after a dry run

## Product Next Steps

Potential product improvements:

- customer/user portal for viewing subscriptions, invoices, and payments
- email reminders for overdue invoices
- real payment provider integration
- webhook handling
- refunds, credit notes, and proration
- coupons or discounts
- tax/VAT handling
- richer revenue analytics

## DevOps Next Steps

Potential delivery improvements:

- Docker image publishing
- production-like Docker Compose profile
- environment validation
- deployment documentation
- structured logs and monitoring
- metrics endpoint

## Explicit Non-Goals For Now

Not part of the current version:

- microservices
- real Stripe integration
- webhooks
- full accounting system
- marketplace flows
- advanced revenue forecasting

## Architecture Direction

The project should stay a modular monolith until domain complexity justifies extraction.

Possible future extraction candidates:

- payment integration
- notification service
- analytics service
- billing job runner

For now, keeping one backend is the correct tradeoff.
