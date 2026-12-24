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
- CI for backend (lint, build, tests) and frontend (lint, build)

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

- run the frontend browser tests in CI
- server-side search in the customer, plan and invoice selects, which load 100 items at most
- add clearer demo credentials documentation
- add smoke test checklist
- improve error normalization
- add confirmation UX for destructive/admin actions if missing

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
