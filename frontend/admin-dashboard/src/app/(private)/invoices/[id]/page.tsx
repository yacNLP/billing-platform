import { InvalidId } from "@/components/admin/invalid-id";
import { InvoiceDetails } from "@/features/invoices/components/invoice-details";

type InvoiceDetailsPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function InvoiceDetailsPage({
  params,
}: InvoiceDetailsPageProps) {
  const id = Number((await params).id);

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <InvalidId
        eyebrow="Invoices"
        message="Invalid invoice id."
        title="Invoice details"
      />
    );
  }

  return <InvoiceDetails id={id} />;
}
