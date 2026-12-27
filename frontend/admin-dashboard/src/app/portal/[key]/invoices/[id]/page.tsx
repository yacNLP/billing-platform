import { PortalInvoicePage } from "@/features/portal/components/portal-invoice";

export default async function PortalInvoiceRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return <PortalInvoicePage id={Number(id)} />;
}
