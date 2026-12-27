import { InvalidId } from "@/components/admin/invalid-id";
import { PaymentDetails } from "@/features/payments/components/payment-details";

type PaymentDetailsPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function PaymentDetailsPage({
  params,
}: PaymentDetailsPageProps) {
  const id = Number((await params).id);

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <InvalidId
        eyebrow="Payments"
        message="Invalid payment id."
        title="Payment details"
      />
    );
  }

  return <PaymentDetails id={id} />;
}
