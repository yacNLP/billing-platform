# Roadmap — RevenueOps Backend

This roadmap reflects the current state of the backend and the next pragmatic steps.

## Completed

Core platform:

- modular NestJS backend
- Prisma + PostgreSQL
- Docker Compose local environment
- JWT authentication
- five roles with granular permissions, several companies for one account, and two-factor authentication: see [access-and-security.md](access-and-security.md)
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
- automatic invoice emails and reminders
- customer import, CSV exports, export and closing of a workspace
- team, tenant settings, onboarding
- audit logs
- revenue action center
- analytics
- online payments on the Stripe account of the company
- electronic invoices in the format of the French reform, and their exchange with a platform that has the standard API (simulated only)
- offers, trials and limits of RevenueOps, internal administration and support visits

Frontend integration:

- backend consumed by the admin dashboard
- paginated/filterable list contracts used by frontend
- dashboard in French and English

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

Online payments and the subscriptions to RevenueOps use Stripe. They were only tested against a simulator: see [online-payments.md](online-payments.md) and [selling-revenueops.md](selling-revenueops.md).

The roles and what each one can do are in [access-and-security.md](access-and-security.md). The customers of a company have their own pages: see [customer-portal.md](customer-portal.md).

## Short-Term Engineering Improvements

High-value next improvements:

- add clearer demo credentials documentation
- add smoke test checklist
- improve error normalization
- add confirmation UX for destructive/admin actions if missing

## Known Limits Of The Billing

- a payment settles one invoice: an excess is given back, and cannot be moved to another invoice
- quantities are whole numbers, and a subscription has one discount at a time
- a subscription changes plan within its product only: another product is another subscription
- the amounts of several currencies are never converted: the analytics show one currency at a time, and the accounting export only the one of the company
- invoices marked as paid by hand by an earlier version have no payment row. They count in the collected revenue, not in the number of payments

## Before Enabling The Scheduled Jobs

- rehearse the migrations on a copy of the production database
- check the action center of each tenant, and settle its replaced subscriptions and catch-ups
- run the jobs by hand once, after a dry run

## Product Next Steps

Potential product improvements:

- coupon codes that a customer enters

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
