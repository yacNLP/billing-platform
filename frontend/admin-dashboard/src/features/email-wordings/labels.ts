import type { WordingKind } from "@/features/email-wordings/types";
import type { MessageKey } from "@/i18n/create-i18n";

export const KIND_LABELS: Record<WordingKind, MessageKey> = {
  invoice: "Email of an invoice",
  reminder_before_due: "Reminder before the due date",
  reminder_after_due: "Reminder after the due date",
  signature: "Signature of the emails",
};

const VARIABLE_LABELS: Record<string, MessageKey> = {
  customerName: "Name of the customer",
  companyName: "Name of your company",
  invoiceNumber: "Number of the invoice",
  amountDue: "Amount that remains to pay",
  invoiceTotal: "Total of the invoice",
  issueDate: "Date of issue",
  dueDate: "Due date",
};

export const variableLabel = (name: string): MessageKey =>
  VARIABLE_LABELS[name] ?? "Value";
