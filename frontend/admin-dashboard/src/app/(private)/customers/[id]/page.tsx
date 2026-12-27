import { InvalidId } from "@/components/admin/invalid-id";
import { CustomerDetails } from "@/features/customers/components/customer-details";

type CustomerDetailsPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function CustomerDetailsPage({
  params,
}: CustomerDetailsPageProps) {
  const id = Number((await params).id);

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <InvalidId
        eyebrow="Customers"
        message="Invalid customer id."
        title="Customer details"
      />
    );
  }

  return <CustomerDetails id={id} />;
}
