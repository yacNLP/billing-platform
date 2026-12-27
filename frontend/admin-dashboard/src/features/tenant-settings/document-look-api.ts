import { baseApi } from "@/store/api/base-api";
import { readFile, type DownloadedFile } from "@/store/api/file-response";

const URL = "/tenant-settings/document-look";

export type DocumentLookTexts = {
  accentColor: string | null;
  paymentTermsText: string | null;
  documentNote: string | null;
};

export type DocumentLook = DocumentLookTexts & {
  logo: { sha256: string; width: number; height: number } | null;
};

const documentLookApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["DocumentLook"] })
  .injectEndpoints({
    endpoints: (build) => ({
      getDocumentLook: build.query<DocumentLook, void>({
        query: () => URL,
        providesTags: ["DocumentLook"],
      }),
      updateDocumentLook: build.mutation<DocumentLook, DocumentLookTexts>({
        query: (body) => ({ url: URL, method: "PUT", body }),
        invalidatesTags: ["DocumentLook"],
      }),
      /** Not cached: the caller revokes the address of the picture. */
      readLogo: build.mutation<DownloadedFile, void>({
        query: () => ({ url: `${URL}/logo`, responseHandler: readFile }),
      }),
      replaceLogo: build.mutation<DocumentLook, File>({
        query: (file) => {
          const body = new FormData();
          body.append("file", file);

          return { url: `${URL}/logo`, method: "PUT", body };
        },
        invalidatesTags: ["DocumentLook"],
      }),
      removeLogo: build.mutation<DocumentLook, void>({
        query: () => ({ url: `${URL}/logo`, method: "DELETE" }),
        invalidatesTags: ["DocumentLook"],
      }),
      previewDocument: build.mutation<
        DownloadedFile,
        DocumentLookTexts & { locale: "en" | "fr" }
      >({
        query: (body) => ({
          url: `${URL}/preview`,
          method: "POST",
          body,
          responseHandler: readFile,
        }),
      }),
    }),
  });

export const {
  useGetDocumentLookQuery,
  usePreviewDocumentMutation,
  useReadLogoMutation,
  useRemoveLogoMutation,
  useReplaceLogoMutation,
  useUpdateDocumentLookMutation,
} = documentLookApi;
