import { baseApi } from "@/store/api/base-api";

import type {
  CreateInvitationRequest,
  Invitation,
  SentInvitation,
  TeamMember,
  UpdateTeamMemberRoleRequest,
} from "@/features/team/types";

export const teamApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Account", "Invitations", "TeamMembers", "WorkspacePlan"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getTeamMembers: build.query<TeamMember[], void>({
        query: () => ({
          url: "/team/members",
        }),
        providesTags: [{ type: "TeamMembers", id: "LIST" }],
      }),
      getInvitations: build.query<Invitation[], void>({
        query: () => "/team/invitations",
        providesTags: ["Invitations"],
      }),
      createInvitation: build.mutation<SentInvitation, CreateInvitationRequest>(
        {
          query: (body) => ({
            url: "/team/invitations",
            method: "POST",
            body,
          }),
          invalidatesTags: ["Invitations"],
        },
      ),
      resendInvitation: build.mutation<SentInvitation, number>({
        query: (id) => ({
          url: `/team/invitations/${id}/resend`,
          method: "POST",
        }),
        invalidatesTags: ["Invitations"],
      }),
      revokeInvitation: build.mutation<void, number>({
        query: (id) => ({
          url: `/team/invitations/${id}`,
          method: "DELETE",
        }),
        invalidatesTags: ["Invitations"],
      }),
      updateTeamMemberRole: build.mutation<
        TeamMember,
        UpdateTeamMemberRoleRequest
      >({
        query: ({ id, role }) => ({
          url: `/team/members/${id}/role`,
          method: "PATCH",
          body: { role },
        }),
        invalidatesTags: (_result, _error, { id }) => [
          { type: "TeamMembers", id: "LIST" },
          { type: "TeamMembers", id },
        ],
      }),
      transferOwnership: build.mutation<
        void,
        { id: number; currentPassword: string }
      >({
        query: ({ id, currentPassword }) => ({
          url: `/team/members/${id}/ownership`,
          method: "POST",
          body: { currentPassword },
        }),
        invalidatesTags: ["Account", "TeamMembers", "WorkspacePlan"],
      }),
      deleteTeamMember: build.mutation<void, number>({
        query: (id) => ({
          url: `/team/members/${id}`,
          method: "DELETE",
        }),
        invalidatesTags: (_result, _error, id) => [
          { type: "TeamMembers", id: "LIST" },
          { type: "TeamMembers", id },
        ],
      }),
    }),
  });

export const {
  useCreateInvitationMutation,
  useDeleteTeamMemberMutation,
  useGetInvitationsQuery,
  useGetTeamMembersQuery,
  useResendInvitationMutation,
  useRevokeInvitationMutation,
  useTransferOwnershipMutation,
  useUpdateTeamMemberRoleMutation,
} = teamApi;
