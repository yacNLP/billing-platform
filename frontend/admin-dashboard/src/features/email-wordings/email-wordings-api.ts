import { baseApi } from "@/store/api/base-api";

import type {
  EmailPreview,
  EmailWordings,
  WordingKey,
  WordingText,
} from "@/features/email-wordings/types";

const urlOf = ({ kind, locale }: WordingKey) =>
  `/email-wordings/${kind}/${locale}`;

export const emailWordingsApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["EmailWordings"] })
  .injectEndpoints({
    endpoints: (build) => ({
      getEmailWordings: build.query<EmailWordings, void>({
        query: () => ({ url: "/email-wordings" }),
        providesTags: ["EmailWordings"],
      }),
      saveEmailWording: build.mutation<void, WordingKey & WordingText>({
        query: ({ subject, text, ...key }) => ({
          url: urlOf(key),
          method: "PUT",
          body: { subject, text },
        }),
        invalidatesTags: ["EmailWordings"],
      }),
      resetEmailWording: build.mutation<void, WordingKey>({
        query: (key) => ({ url: urlOf(key), method: "DELETE" }),
        invalidatesTags: ["EmailWordings"],
      }),
      previewEmailWording: build.mutation<
        EmailPreview,
        WordingKey & WordingText
      >({
        query: ({ subject, text, ...key }) => ({
          url: `${urlOf(key)}/preview`,
          method: "POST",
          body: { subject, text },
        }),
      }),
    }),
  });

export const {
  useGetEmailWordingsQuery,
  usePreviewEmailWordingMutation,
  useResetEmailWordingMutation,
  useSaveEmailWordingMutation,
} = emailWordingsApi;
