import { Suspense } from "react";

import { AcceptInvitation } from "@/features/auth/components/accept-invitation";

export default function AcceptInvitationPage() {
  return (
    <Suspense>
      <AcceptInvitation />
    </Suspense>
  );
}
