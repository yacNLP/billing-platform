import { InvalidId } from "@/components/admin/invalid-id";
import { PlatformWorkspace } from "@/features/platform/components/platform-workspace";

export default async function PlatformWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = Number((await params).id);

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <InvalidId
        eyebrow="Internal administration"
        message="This company does not exist."
        title="Company"
      />
    );
  }

  return <PlatformWorkspace id={id} />;
}
