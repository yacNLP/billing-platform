import { InvalidId } from "@/components/admin/invalid-id";
import { SubscriptionDetails } from "@/features/subscriptions/components/subscription-details";

type SubscriptionDetailsPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function SubscriptionDetailsPage({
  params,
}: SubscriptionDetailsPageProps) {
  const id = Number((await params).id);

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <InvalidId
        eyebrow="Subscriptions"
        message="Invalid subscription id."
        title="Subscription details"
      />
    );
  }

  return <SubscriptionDetails id={id} />;
}
