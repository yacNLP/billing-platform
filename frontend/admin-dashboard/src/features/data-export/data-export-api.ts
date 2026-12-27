import { baseApi } from "@/store/api/base-api";
import { readFile, type DownloadedFile } from "@/store/api/file-response";

export type ExportRequest = {
  path: string;
  params?: Record<string, string>;
};

export const dataExportApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    downloadExport: build.mutation<DownloadedFile, ExportRequest>({
      query: ({ path, params }) => ({
        url: path,
        params,
        responseHandler: readFile,
      }),
    }),
  }),
});

export const { useDownloadExportMutation } = dataExportApi;
