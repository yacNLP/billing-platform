import type {
  Numbering,
  NumberingChoice,
  NumberingPreview,
  UpdateNumberingRequest,
} from "@/features/numbering/types";
import { baseApi } from "@/store/api/base-api";

export const numberingApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["Numbering"] })
  .injectEndpoints({
    endpoints: (build) => ({
      getNumbering: build.query<Numbering, void>({
        query: () => "/numbering",
        providesTags: ["Numbering"],
      }),
      // Writes nothing: a query, although its choice is in a body.
      previewNumbering: build.query<NumberingPreview, NumberingChoice>({
        query: (body) => ({ url: "/numbering/preview", method: "POST", body }),
        keepUnusedDataFor: 0,
      }),
      updateNumbering: build.mutation<Numbering, UpdateNumberingRequest>({
        query: (body) => ({ url: "/numbering", method: "PUT", body }),
        invalidatesTags: ["Numbering"],
      }),
    }),
  });

export const {
  useGetNumberingQuery,
  usePreviewNumberingQuery,
  useUpdateNumberingMutation,
} = numberingApi;
