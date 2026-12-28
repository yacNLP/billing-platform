import { readFileSync } from 'node:fs';
import { VatRegime, VatTreatment } from '@prisma/client';
import PDFDocument from 'pdfkit';
import { minorUnitDigits } from '../common/currencies';
import type { Locale } from '../email/email-template';
import type { DocumentSnapshot } from './invoice-snapshot';
import type { InvoiceTotals } from './invoice-tax';

export type DocumentLine = {
  description: string;
  /** Null on a credit note, which credits a part of a line. */
  quantity: number | null;
  unitAmount: number | null;
  /** Taken off the line. The credit notes work on what is left of it. */
  discountAmount: number;
  amount: number;
  vatRate: number | null;
};

export type PrintedLogo = {
  content: Uint8Array;
  width: number;
  height: number;
};

export type PrintedDocument = {
  number: string;
  issuedAt: Date;
  currency: string;
  /** On each page of what is not, or not yet, an invoice. */
  stamp?: 'SAMPLE' | 'DRAFT';
  /** Of the invoice, also for what credits it. */
  periodStart: Date;
  /** The last day billed, not the first one of the next period. */
  periodLastDay: Date;
  snapshot: DocumentSnapshot;
  /** The picture that the snapshot names. */
  logo?: PrintedLogo | null;
  lines: DocumentLine[];
  totals: InvoiceTotals;
} & (
  | {
      kind: 'invoice';
      dueAt: Date;
      /** Without a subscription: its period is the time of the service. */
      isOneOff?: boolean;
    }
  | {
      kind: 'creditNote';
      reason: string;
      invoiceNumber: string;
      invoiceIssuedAt: Date;
    }
);

// Embedded, because the fonts built into PDF readers only know Western Europe.
// These ones also cover the Latin, Greek and Cyrillic alphabets.
const REGULAR = loadFont('DejaVuSans.ttf');
const BOLD = loadFont('DejaVuSans-Bold.ttf');

const MARGIN = 48;
const RIGHT = 547;
const WIDTH = RIGHT - MARGIN;
const BOTTOM = 770;
/** Where the logo fits, on the right of the title. */
const LOGO = { width: 150, height: 64 };
const COLORS = {
  text: '#0f172a',
  muted: '#475569',
  rule: '#cbd5e1',
  stamp: '#b91c1c',
};

export const LABELS = {
  fr: {
    invoice: 'Facture',
    creditNote: 'Avoir',
    issuedAt: 'Date d’émission',
    dueAt: 'Date d’échéance',
    period: 'Période facturée',
    serviceDate: 'Date de la prestation',
    periodText: (from: string, to: string) => `du ${from} au ${to}`,
    correctedInvoice: 'Facture corrigée',
    invoiceOf: (number: string, date: string) => `${number} du ${date}`,
    reason: 'Motif',
    seller: 'Vendeur',
    buyer: 'Client',
    siren: 'SIREN',
    vatNumber: 'N° TVA',
    taxId: 'N° fiscal',
    capital: (amount: string) => `au capital de ${amount}`,
    register: (city: string, siren: string) => `RCS ${city} ${siren}`,
    description: 'Désignation',
    discount: (amount: string) => `Remise : −${amount}`,
    quantity: 'Qté',
    unitAmount: 'PU HT',
    unitAmountNoVat: 'Prix unitaire',
    vat: 'TVA',
    amount: 'Total HT',
    amountNoVat: 'Montant',
    totalExclTax: 'Total HT',
    taxOn: (rate: string, base: string) => `TVA ${rate} sur ${base}`,
    total: 'Total TTC',
    totalNoVat: 'Total',
    page: (page: number, count: number) => `Page ${page} sur ${count}`,
    stamps: {
      SAMPLE: 'SPÉCIMEN – document d’exemple, sans valeur',
      DRAFT: 'PROVISOIRE – brouillon, ne vaut pas facture',
    },
    operations: {
      SERVICES: 'Nature des opérations : prestations de services.',
      GOODS: 'Nature des opérations : livraisons de biens.',
      MIXED:
        'Nature des opérations : livraisons de biens et prestations de services.',
    },
    exempt: 'TVA non applicable, article 293 B du CGI.',
    reverseCharge: 'Autoliquidation.',
    outsideEu: 'TVA non applicable, article 259-1 du CGI.',
    onDebits: 'Option pour le paiement de la taxe d’après les débits.',
    paymentTerms: (text: string) => `Conditions de paiement\u00a0: ${text}`,
    latePayment:
      'Pas d’escompte pour paiement anticipé. En cas de retard, des pénalités sont dues au taux de la Banque centrale européenne majoré de 10 points, ainsi qu’une indemnité forfaitaire de 40 € pour frais de recouvrement.',
    // The same, as the separate mentions of an electronic invoice.
    transfer: (number: string, iban: string, bic: string | null) =>
      `Règlement par virement, avec la référence ${number} : IBAN ${iban}${bic ? `, BIC ${bic}` : ''}.`,
    noDiscount: 'Pas d’escompte pour paiement anticipé.',
    latePenalties:
      'En cas de retard, des pénalités sont dues au taux de la Banque centrale européenne majoré de 10 points.',
    recoveryCharge:
      'En cas de retard, une indemnité forfaitaire de 40 € est due pour frais de recouvrement.',
  },
  en: {
    invoice: 'Invoice',
    creditNote: 'Credit note',
    issuedAt: 'Issue date',
    dueAt: 'Due date',
    period: 'Billing period',
    serviceDate: 'Date of the service',
    periodText: (from: string, to: string) => `${from} to ${to}`,
    correctedInvoice: 'Corrected invoice',
    invoiceOf: (number: string, date: string) => `${number} of ${date}`,
    reason: 'Reason',
    seller: 'Seller',
    buyer: 'Customer',
    siren: 'SIREN',
    vatNumber: 'VAT number',
    taxId: 'Tax ID',
    capital: (amount: string) => `with a share capital of ${amount}`,
    register: (city: string, siren: string) => `RCS ${city} ${siren}`,
    description: 'Description',
    discount: (amount: string) => `Discount: −${amount}`,
    quantity: 'Qty',
    unitAmount: 'Unit price',
    unitAmountNoVat: 'Unit price',
    vat: 'VAT',
    amount: 'Excl. VAT',
    amountNoVat: 'Amount',
    totalExclTax: 'Total excl. VAT',
    taxOn: (rate: string, base: string) => `VAT ${rate} on ${base}`,
    total: 'Total incl. VAT',
    totalNoVat: 'Total',
    page: (page: number, count: number) => `Page ${page} of ${count}`,
    stamps: {
      SAMPLE: 'SPECIMEN – example document, without value',
      DRAFT: 'PROVISIONAL – draft, not an invoice',
    },
    operations: {
      SERVICES: 'Type of operations: services.',
      GOODS: 'Type of operations: goods.',
      MIXED: 'Type of operations: goods and services.',
    },
    exempt: 'VAT not applicable, article 293 B of the French tax code (CGI).',
    reverseCharge: 'Reverse charge.',
    outsideEu:
      'VAT not applicable, article 259-1 of the French tax code (CGI).',
    onDebits: 'VAT payable on issue of the invoice.',
    paymentTerms: (text: string) => `Payment terms: ${text}`,
    latePayment:
      'No discount for early payment. Late payments bear interest at the rate of the European Central Bank plus 10 points, and a fixed recovery charge of €40.',
    transfer: (number: string, iban: string, bic: string | null) =>
      `Payment by bank transfer, quoting ${number}: IBAN ${iban}${bic ? `, BIC ${bic}` : ''}.`,
    noDiscount: 'No discount for early payment.',
    latePenalties:
      'Late payments bear interest at the rate of the European Central Bank plus 10 points.',
    recoveryCharge: 'Late payments bear a fixed recovery charge of €40.',
  },
} satisfies Record<Locale, unknown>;

export function renderDocument(document: PrintedDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const labels = LABELS[document.snapshot.locale];
    const pdf = new PDFDocument({
      size: 'A4',
      margin: MARGIN,
      bufferPages: true,
      lang: document.snapshot.locale,
      displayTitle: true,
      info: {
        Title: `${labels[document.kind]} ${document.number}`,
        Author: document.snapshot.seller.name,
      },
    });
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    pdf.registerFont('regular', REGULAR);
    pdf.registerFont('bold', BOLD);
    new DocumentWriter(pdf, document).write();
    pdf.end();
  });
}

type Column = { label: string; x: number; width: number; right?: boolean };

class DocumentWriter {
  private readonly labels: (typeof LABELS)[Locale];
  private readonly snapshot: DocumentSnapshot;
  private readonly hasVat: boolean;
  private readonly accent: string;

  constructor(
    private readonly pdf: PDFKit.PDFDocument,
    private readonly document: PrintedDocument,
  ) {
    this.snapshot = document.snapshot;
    this.labels = LABELS[this.snapshot.locale];
    this.hasVat = document.totals.amountTax !== null;
    this.accent = this.snapshot.look?.accentColor ?? COLORS.text;
  }

  write(): void {
    this.writeTitle();
    this.writeParties();
    this.writeLines();
    this.writeTotals();
    this.writeTerms();
    this.writeBankAccount();
    this.writeMentions();
    this.writePageNumbers();
    this.writeStamp();
  }

  private writeTitle(): void {
    const { document, labels, pdf } = this;
    const facts: [string, string][] =
      document.kind === 'invoice'
        ? [
            [labels.issuedAt, this.date(document.issuedAt)],
            [labels.dueAt, this.date(document.dueAt)],
            this.periodOf(document),
          ]
        : [
            [labels.issuedAt, this.date(document.issuedAt)],
            [
              labels.correctedInvoice,
              labels.invoiceOf(
                document.invoiceNumber,
                this.date(document.invoiceIssuedAt),
              ),
            ],
            [labels.reason, document.reason],
          ];

    const { logo } = document;
    const width = logo ? WIDTH - LOGO.width - 20 : WIDTH;
    const labelWidth = logo ? 100 : 120;

    if (logo) {
      // A small picture would be blurred if it was enlarged.
      const scale = Math.min(
        1,
        LOGO.width / logo.width,
        LOGO.height / logo.height,
      );
      pdf.image(Buffer.from(logo.content), RIGHT - logo.width * scale, MARGIN, {
        width: logo.width * scale,
        height: logo.height * scale,
      });
    }

    this.text(labels[document.kind], MARGIN, MARGIN, {
      size: 20,
      bold: true,
      accent: true,
      width,
    });
    this.text(document.number, MARGIN, pdf.y + 2, { size: 11, width });
    pdf.y += 12;

    for (const [label, value] of facts) {
      const y = pdf.y;
      this.text(label, MARGIN, y, { size: 9, muted: true, width: labelWidth });
      this.text(value, MARGIN + labelWidth + 5, y, {
        size: 9,
        width: width - labelWidth - 5,
      });
      pdf.y += 3;
    }

    if (logo) {
      pdf.y = Math.max(pdf.y, MARGIN + LOGO.height);
    }
  }

  private periodOf(
    document: PrintedDocument & { kind: 'invoice' },
  ): [string, string] {
    const { labels } = this;
    const from = this.date(document.periodStart);
    const to = this.date(document.periodLastDay);

    return [
      document.isOneOff ? labels.serviceDate : labels.period,
      from === to ? from : labels.periodText(from, to),
    ];
  }

  private writeParties(): void {
    const { seller, buyer } = this.snapshot;
    const top = this.pdf.y + 18;
    const width = WIDTH / 2 - 12;
    const legalForm = [
      seller.legalForm,
      seller.shareCapital && this.labels.capital(seller.shareCapital),
    ]
      .filter(Boolean)
      .join(' ');
    const register =
      seller.registerCity && seller.siren
        ? this.labels.register(seller.registerCity, seller.siren)
        : null;

    this.writeParty(this.labels.seller, MARGIN, top, width, [
      seller.name,
      legalForm,
      ...this.addressOf(seller),
      seller.siren && `${this.labels.siren} ${seller.siren}`,
      register,
      seller.vatNumber && `${this.labels.vatNumber} ${seller.vatNumber}`,
      seller.taxId && `${this.labels.taxId} ${seller.taxId}`,
      seller.email,
      seller.phone,
    ]);
    const sellerBottom = this.pdf.y;

    this.writeParty(this.labels.buyer, MARGIN + width + 24, top, width, [
      buyer.name,
      ...this.addressOf(buyer),
      buyer.siren && `${this.labels.siren} ${buyer.siren}`,
      buyer.vatNumber && `${this.labels.vatNumber} ${buyer.vatNumber}`,
      buyer.email,
    ]);
    this.pdf.y = Math.max(sellerBottom, this.pdf.y) + 22;
  }

  private writeParty(
    title: string,
    x: number,
    y: number,
    width: number,
    [name, ...details]: (string | null)[],
  ): void {
    this.text(title, x, y, { size: 8, muted: true, width });
    this.text(name ?? '', x, this.pdf.y + 3, { size: 10, bold: true, width });

    for (const detail of details.filter(Boolean)) {
      this.text(detail!, x, this.pdf.y + 1, { size: 9, width });
    }
  }

  private addressOf(party: DocumentSnapshot['buyer']): (string | null)[] {
    return [
      party.addressLine1,
      party.addressLine2,
      [party.postalCode, party.city].filter(Boolean).join(' '),
      this.countryName(party.country),
    ];
  }

  private writeLines(): void {
    const columns = this.columns();
    this.writeTableHeader(columns);

    for (const line of this.document.lines) {
      const description = line.discountAmount
        ? `${line.description}\n${this.labels.discount(this.money(line.discountAmount))}`
        : line.description;
      const cells = [
        description,
        ...(this.document.kind === 'invoice'
          ? [
              line.quantity === null ? '' : this.number(line.quantity),
              line.unitAmount === null ? '' : this.money(line.unitAmount),
            ]
          : []),
        ...(this.hasVat ? [this.rate(line.vatRate ?? 0)] : []),
        this.money(line.amount),
      ];
      const height =
        this.pdf
          .font('regular')
          .fontSize(9)
          .heightOfString(description, { width: columns[0].width }) + 10;

      if (this.pdf.y + height > BOTTOM) {
        this.pdf.addPage();
        this.writeTableHeader(columns);
      }

      const y = this.pdf.y;
      cells.forEach((cell, index) => {
        const { x, width, right } = columns[index];
        this.text(cell, x, y + 5, { size: 9, width, right });
      });
      this.pdf.y = y + height;
      this.rule();
    }
  }

  private columns(): Column[] {
    const { labels } = this;
    const numbers: [string, number][] = [
      ...(this.document.kind === 'invoice'
        ? ([
            [labels.quantity, 50],
            [this.hasVat ? labels.unitAmount : labels.unitAmountNoVat, 85],
          ] as [string, number][])
        : []),
      ...(this.hasVat ? ([[labels.vat, 50]] as [string, number][]) : []),
      [this.hasVat ? labels.amount : labels.amountNoVat, 90],
    ];
    let x = RIGHT - numbers.reduce((sum, [, width]) => sum + width, 0);

    return [
      { label: labels.description, x: MARGIN, width: x - MARGIN - 8 },
      ...numbers.map(([label, width]) => {
        const column = { label, x, width, right: true };
        x += width;
        return column;
      }),
    ];
  }

  private writeTableHeader(columns: Column[]): void {
    const y = this.pdf.y;

    for (const { label, x, width, right } of columns) {
      this.text(label, x, y, { size: 8, muted: true, width, right });
    }

    this.pdf.y = y + 15;
    this.rule(this.snapshot.look?.accentColor ?? undefined);
  }

  private writeTotals(): void {
    const { labels } = this;
    const { totals } = this.document;
    const rows: [string, number][] =
      totals.amountExclTax === null
        ? []
        : [
            [labels.totalExclTax, totals.amountExclTax],
            ...totals.groups.map(
              ({ vatRate, amount, tax }): [string, number] => [
                labels.taxOn(this.rate(vatRate), this.money(amount)),
                tax,
              ],
            ),
          ];

    this.keepTogether((rows.length + 1) * 18 + 20);
    this.pdf.y += 10;

    for (const [label, amount] of rows) {
      this.writeTotal(label, amount, false);
    }

    this.writeTotal(
      this.hasVat ? labels.total : labels.totalNoVat,
      totals.amount,
      true,
    );
  }

  private writeTotal(label: string, amount: number, bold: boolean): void {
    const y = this.pdf.y;
    const size = bold ? 11 : 9;
    this.text(label, 250, y, {
      size,
      bold,
      muted: !bold,
      accent: bold,
      width: 195,
      right: true,
    });
    this.text(this.money(amount), 445, y, {
      size,
      bold,
      accent: bold,
      width: 102,
      right: true,
    });
    this.pdf.y = y + 18;
  }

  private writeTerms(): void {
    const { document, pdf, snapshot } = this;

    if (document.kind !== 'invoice' || !snapshot.terms) {
      return;
    }

    pdf.y += 14;
    this.keepTogether(
      pdf
        .font('regular')
        .fontSize(9)
        .heightOfString(snapshot.terms, { width: WIDTH }),
    );
    this.text(snapshot.terms, MARGIN, pdf.y, { size: 9 });
  }

  private writeBankAccount(): void {
    const { document, labels, snapshot } = this;

    if (document.kind !== 'invoice' || !snapshot.bankAccount) {
      return;
    }

    const { iban, bic } = snapshot.bankAccount;
    const text = labels.transfer(
      document.number,
      iban.replace(/(.{4})(?=.)/g, '$1 '),
      bic,
    );
    this.pdf.y += 14;
    this.keepTogether(
      this.pdf.font('regular').fontSize(9).heightOfString(text, {
        width: WIDTH,
      }),
    );
    this.text(text, MARGIN, this.pdf.y, { size: 9 });
  }

  private writeMentions(): void {
    const { labels, snapshot, document } = this;
    const isInvoice = document.kind === 'invoice';
    const mentions = [
      isInvoice &&
        snapshot.look?.paymentTerms &&
        labels.paymentTerms(snapshot.look.paymentTerms),
      labels.operations[snapshot.operationCategory],
      ...(this.hasVat ? this.vatMentions() : []),
      ...(isInvoice ? this.latePaymentMentions() : []),
      snapshot.look?.note,
      isInvoice && snapshot.footer,
    ].filter((mention) => typeof mention === 'string');

    this.pdf.y += 16;

    for (const mention of mentions) {
      const height = this.pdf
        .font('regular')
        .fontSize(8)
        .heightOfString(mention, { width: WIDTH });
      this.keepTogether(height + 5);
      this.text(mention, MARGIN, this.pdf.y, { size: 8, muted: true });
      this.pdf.y += 5;
    }
  }

  /** The law asks for these ones: a text of the company adds to them. */
  private latePaymentMentions(): string[] {
    const { labels, snapshot } = this;
    const terms = snapshot.latePaymentTerms;

    if (!terms) {
      return [labels.latePayment];
    }

    // An older document stays as it was issued.
    return !snapshot.look || /\b40\b/.test(terms)
      ? [terms]
      : [terms, labels.recoveryCharge];
  }

  private vatMentions(): string[] {
    const { labels, snapshot } = this;

    if (snapshot.vatRegime === VatRegime.EXEMPT) {
      return [labels.exempt];
    }

    if (snapshot.vatTreatment === VatTreatment.REVERSE_CHARGE) {
      return [labels.reverseCharge];
    }

    if (snapshot.vatTreatment === VatTreatment.OUTSIDE_EU) {
      return [labels.outsideEu];
    }

    return snapshot.isVatOnDebits ? [labels.onDebits] : [];
  }

  private writePageNumbers(): void {
    const { start, count } = this.pdf.bufferedPageRange();

    for (let page = start; page < start + count; page += 1) {
      this.pdf.switchToPage(page);
      // Below the margin, where a text would otherwise open a new page.
      this.pdf.page.margins.bottom = 0;
      this.text(
        `${this.document.number} · ${this.labels.page(page + 1, count)}`,
        MARGIN,
        802,
        { size: 8, muted: true, right: true },
      );
    }
  }

  private writeStamp(): void {
    const { document, labels, pdf } = this;

    if (!document.stamp) {
      return;
    }

    const text = labels.stamps[document.stamp];
    const [word] = text.split(' ');
    const { start, count } = pdf.bufferedPageRange();

    for (let page = start; page < start + count; page += 1) {
      pdf.switchToPage(page);
      pdf
        .rect(MARGIN, 18, WIDTH, 18)
        .fill(COLORS.stamp)
        .font('bold')
        .fontSize(9)
        .fillColor('#ffffff')
        .text(text, MARGIN, 22, { width: WIDTH, align: 'center' });
      pdf.save();
      pdf.rotate(-50, { origin: [297, 421] });
      pdf
        .font('bold')
        .fontSize(76)
        .fillOpacity(0.08)
        .fillColor(COLORS.stamp)
        .text(word, -150, 375, { width: 895, align: 'center' });
      pdf.restore();
    }
  }

  private keepTogether(height: number): void {
    if (this.pdf.y + height > BOTTOM) {
      this.pdf.addPage();
    }
  }

  private text(
    value: string,
    x: number,
    y: number,
    options: {
      size: number;
      bold?: boolean;
      muted?: boolean;
      accent?: boolean;
      right?: boolean;
      width?: number;
    },
  ): void {
    this.pdf
      .font(options.bold ? 'bold' : 'regular')
      .fontSize(options.size)
      .fillColor(
        options.muted
          ? COLORS.muted
          : options.accent
            ? this.accent
            : COLORS.text,
      )
      .text(value, x, y, {
        width: options.width ?? WIDTH,
        align: options.right ? 'right' : 'left',
      });
  }

  private rule(color = COLORS.rule): void {
    this.pdf
      .strokeColor(color)
      .lineWidth(0.5)
      .moveTo(MARGIN, this.pdf.y)
      .lineTo(RIGHT, this.pdf.y)
      .stroke();
  }

  private date(date: Date): string {
    const text = new Intl.DateTimeFormat(this.intlLocale(), {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(date);

    return this.snapshot.locale === 'fr' ? text.replace(/^1 /, '1er ') : text;
  }

  private money(amount: number): string {
    const { currency } = this.document;
    const digits = minorUnitDigits(currency);

    return new Intl.NumberFormat(this.intlLocale(), {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount / 10 ** digits);
  }

  private number(value: number): string {
    return new Intl.NumberFormat(this.intlLocale()).format(value);
  }

  private rate(basisPoints: number): string {
    return new Intl.NumberFormat(this.intlLocale(), {
      style: 'percent',
      maximumFractionDigits: 2,
    }).format(basisPoints / 10_000);
  }

  private countryName(country: string | null): string | null {
    return country && /^[A-Z]{2}$/.test(country)
      ? (new Intl.DisplayNames(this.intlLocale(), { type: 'region' }).of(
          country,
        ) ?? country)
      : country;
  }

  private intlLocale(): string {
    return this.snapshot.locale === 'en' ? 'en-GB' : 'fr-FR';
  }
}

function loadFont(name: string): Buffer {
  return readFileSync(require.resolve(`dejavu-fonts-ttf/ttf/${name}`));
}
