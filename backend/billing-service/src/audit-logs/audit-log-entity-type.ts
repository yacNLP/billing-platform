export const AuditLogEntityType = {
  Customer: 'customer',
  Product: 'product',
  Plan: 'plan',
  Subscription: 'subscription',
  Invoice: 'invoice',
  Payment: 'payment',
  CreditNote: 'credit_note',
  Refund: 'refund',
  EInvoicing: 'e_invoicing',
  AdminJob: 'admin_job',
  TenantSettings: 'tenant_settings',
  NumberingSeries: 'numbering_series',
  Workspace: 'workspace',
  TeamMember: 'team_member',
  Invitation: 'invitation',
  Demo: 'demo',
  Auth: 'auth',
} as const;

export type AuditLogEntityType =
  (typeof AuditLogEntityType)[keyof typeof AuditLogEntityType];
