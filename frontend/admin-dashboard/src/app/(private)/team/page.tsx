"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { AccessRequired } from "@/components/admin/access-required";
import { useToast } from "@/components/admin/toast-provider";
import { useCan } from "@/features/auth/use-can";
import { EditAccessForm } from "@/features/team/components/edit-access-form";
import { InvitationLink } from "@/features/team/components/invitation-link";
import { InvitationsList } from "@/features/team/components/invitations-list";
import { InviteMemberForm } from "@/features/team/components/invite-member-form";
import { TeamMembersList } from "@/features/team/components/team-members-list";
import { TransferOwnershipForm } from "@/features/team/components/transfer-ownership-form";
import type { SentInvitation, TeamMember } from "@/features/team/types";

export default function TeamPage() {
  const { t } = useI18n();
  const [drawer, setDrawer] = useState<"invite" | SentInvitation | null>(null);
  const [editedMember, setEditedMember] = useState<TeamMember | null>(null);
  const [nextOwner, setNextOwner] = useState<TeamMember | null>(null);
  const { showToast } = useToast();
  const can = useCan();

  if (!can("team.manage")) {
    return <AccessRequired eyebrow={t("Workspace")} />;
  }

  function handleSent(invitation: SentInvitation) {
    if (invitation.link) {
      setDrawer(invitation);
      return;
    }

    setDrawer(null);
    showToast(t("Invitation sent to {email}.", { email: invitation.email }));
  }

  return (
    <>
      <TeamMembersList
        onEditAccess={setEditedMember}
        onTransfer={setNextOwner}
        action={
          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
            onClick={() => setDrawer("invite")}
            type="button"
          >
            {t("Invite a member")}
          </button>
        }
      />
      <InvitationsList onSent={handleSent} />

      <AdminDrawer
        description={t(
          "They choose their own password. The invitation is valid for 7 days.",
        )}
        isOpen={drawer !== null}
        onClose={() => setDrawer(null)}
        title={t("Invite a member")}
      >
        {drawer === "invite" ? (
          <InviteMemberForm onInvited={handleSent} />
        ) : drawer ? (
          <InvitationLink invitation={drawer} />
        ) : null}
      </AdminDrawer>

      <AdminDrawer
        description={t(
          "It applies at once, wherever this person is signed in.",
        )}
        isOpen={editedMember !== null}
        onClose={() => setEditedMember(null)}
        title={t("Change the access")}
      >
        {editedMember ? (
          <EditAccessForm
            member={editedMember}
            onSaved={(message) => {
              setEditedMember(null);
              showToast(message);
            }}
          />
        ) : null}
      </AdminDrawer>

      <AdminDrawer
        isOpen={nextOwner !== null}
        onClose={() => setNextOwner(null)}
        title={t("Transfer the ownership")}
      >
        {nextOwner ? (
          <TransferOwnershipForm
            member={nextOwner}
            onTransferred={(message) => {
              setNextOwner(null);
              showToast(message);
            }}
          />
        ) : null}
      </AdminDrawer>
    </>
  );
}
