export type AuditLogAction =
  | "customer.created"
  | "customer.updated"
  | "customer.deleted"
  | "customer.imported"
  | "customer.anonymized"
  | "customer.data_exported"
  | "product.created"
  | "product.updated"
  | "product.deleted"
  | "plan.created"
  | "plan.updated"
  | "plan.deleted"
  | "subscription.created"
  | "subscription.canceled"
  | "subscription.kept"
  | "subscription.cancellation_undone"
  | "subscription.past_due"
  | "subscription.reactivated"
  | "subscription.suspended"
  | "subscription.resumed"
  | "subscription.expired"
  | "subscription.changed"
  | "subscription.change_scheduled"
  | "subscription.change_canceled"
  | "subscription.discount_set"
  | "subscription.discount_ended"
  | "invoice.created"
  | "invoice.marked_paid"
  | "invoice.voided"
  | "invoice.marked_overdue"
  | "invoice.email_sent"
  | "invoice.regularized"
  | "payment.created"
  | "payment.canceled"
  | "credit_note.created"
  | "payment_account.connected"
  | "payment_account.disconnected"
  | "invoice.payment_link_renewed"
  | "customer.auto_pay_accepted"
  | "customer.auto_pay_stopped"
  | "customer.portal_access_sent"
  | "customer.portal_access_removed"
  | "customer.portal_opened"
  | "payment.dispute_opened"
  | "payment.dispute_closed"
  | "refund.created"
  | "refund.canceled"
  | "e_invoicing.connected"
  | "e_invoicing.updated"
  | "e_invoicing.disconnected"
  | "e_invoicing.document_sent"
  | "admin_job.run"
  | "tenant_settings.updated"
  | "numbering.changed"
  | "email_wording.updated"
  | "email_wording.reset"
  | "accounting.settings_updated"
  | "accounting.exported"
  | "workspace.data_exported"
  | "workspace.closed"
  | "workspace.reopened"
  | "workspace.owner_changed"
  | "workspace.plan_changed"
  | "support.access_granted"
  | "support.access_revoked"
  | "support.session_started"
  | "support.session_ended"
  | "team.invitation_sent"
  | "team.invitation_accepted"
  | "team.invitation_revoked"
  | "team.member_created"
  | "team.member_role_updated"
  | "team.member_deleted"
  | "demo.sample_data_loaded"
  | "workspace.terms_accepted"
  | "workspace.created"
  | "workspace.entered"
  | "workspace.security_updated"
  | "auth.signed_in"
  | "auth.two_factor_enabled"
  | "auth.two_factor_disabled"
  | "auth.two_factor_blocked"
  | "auth.recovery_codes_renewed"
  | "auth.recovery_code_used"
  | "auth.email_verified"
  | "auth.email_changed"
  | "auth.password_changed"
  | "auth.sessions_revoked"
  | "auth.password_reset_requested"
  | "auth.password_reset_completed";

export type AuditLogEntityType =
  | "customer"
  | "product"
  | "plan"
  | "subscription"
  | "invoice"
  | "payment"
  | "credit_note"
  | "refund"
  | "e_invoicing"
  | "numbering_series"
  | "admin_job"
  | "tenant_settings"
  | "workspace"
  | "team_member"
  | "demo"
  | "auth";

export type AuditLog = {
  id: number;
  action: string;
  entityType: string;
  entityId: number | null;
  metadata: unknown;
  /** Nobody for what the server or a customer did. */
  actor: { name: string | null; email: string } | null;
  createdAt: string;
};

export type AuditLogsQueryParams = {
  page?: number;
  pageSize?: number;
  action?: string;
  entityType?: string;
  entityId?: number;
  /** A part of the name or the email of the author. */
  actor?: string;
  from?: string;
  /** Not included. */
  to?: string;
};

export type AuditLogsListResponse = {
  data: AuditLog[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
