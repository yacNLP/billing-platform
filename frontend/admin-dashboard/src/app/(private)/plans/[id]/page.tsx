import { InvalidId } from "@/components/admin/invalid-id";
import { PlanDetails } from "@/features/plans/components/plan-details";

type PlanDetailsPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function PlanDetailsPage({
  params,
}: PlanDetailsPageProps) {
  const id = Number((await params).id);

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <InvalidId
        eyebrow="Plans"
        message="Invalid plan id."
        title="Plan details"
      />
    );
  }

  return <PlanDetails id={id} />;
}
