"use client";

import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { StatePanel } from "@/components/admin/state-panel";
import { useToast } from "@/components/admin/toast-provider";
import { selectIsAdmin } from "@/features/auth/selectors";
import { InvitationLink } from "@/features/team/components/invitation-link";
import { InvitationsList } from "@/features/team/components/invitations-list";
import { InviteMemberForm } from "@/features/team/components/invite-member-form";
import { TeamMembersList } from "@/features/team/components/team-members-list";
import type { SentInvitation } from "@/features/team/types";
import { useAppSelector } from "@/store/hooks";

export default function TeamPage() {
  const [drawer, setDrawer] = useState<"invite" | SentInvitation | null>(null);
  const { showToast } = useToast();
  const isAdmin = useAppSelector(selectIsAdmin);

  if (!isAdmin) {
    return (
      <StatePanel
        eyebrow="Workspace"
        title="Admin access required"
        message="Team management is available to workspace admins only."
      />
    );
  }

  function handleSent(invitation: SentInvitation) {
    if (invitation.link) {
      setDrawer(invitation);
      return;
    }

    setDrawer(null);
    showToast(`Invitation sent to ${invitation.email}.`);
  }

  return (
    <>
      <TeamMembersList
        action={
          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
            onClick={() => setDrawer("invite")}
            type="button"
          >
            Invite a member
          </button>
        }
      />
      <InvitationsList onSent={handleSent} />

      <AdminDrawer
        description="They choose their own password. The invitation is valid for 7 days."
        isOpen={drawer !== null}
        onClose={() => setDrawer(null)}
        title="Invite a member"
      >
        {drawer === "invite" ? (
          <InviteMemberForm onInvited={handleSent} />
        ) : drawer ? (
          <InvitationLink invitation={drawer} />
        ) : null}
      </AdminDrawer>
    </>
  );
}
