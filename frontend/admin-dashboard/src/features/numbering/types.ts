export type NumberedDocument = "INVOICE" | "CREDIT_NOTE";

export type CurrentNumbering = {
  prefix: string;
  hasYear: boolean;
  digits: number;
  isDefault: boolean;
  isUsed: boolean;
  lastNumber: string | null;
  nextNumber: string;
};

export type Numbering = {
  invoices: CurrentNumbering;
  creditNotes: CurrentNumbering;
  history: {
    kind: NumberedDocument;
    firstNumber: string;
    lastNumber: string | null;
    reason: string | null;
    startedAt: string;
    isCurrent: boolean;
  }[];
};

export type NumberingChoice = {
  kind: NumberedDocument;
  prefix: string;
  hasYear: boolean;
  digits: number;
  startNumber: number;
};

export type NumberingPreview = {
  nextNumbers: string[];
  nextYearNumber: string | null;
  lastNumber: string | null;
  needsReason: boolean;
  confirmation: string;
};

export type UpdateNumberingRequest = NumberingChoice & {
  confirmation: string;
  reason?: string;
};
