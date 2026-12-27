import { baseApi } from "@/store/api/base-api";

import type {
  AccountingExport,
  AccountingFormat,
  AccountingPeriod,
  AccountingPreview,
  AccountingSettings,
} from "@/features/accounting/types";

export const accountingApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["Accounting", "Analytics"] })
  .injectEndpoints({
    endpoints: (build) => ({
      getAccountingSettings: build.query<AccountingSettings, void>({
        query: () => ({ url: "/accounting/settings" }),
        providesTags: ["Accounting"],
      }),
      updateAccountingSettings: build.mutation<
        AccountingSettings,
        AccountingSettings
      >({
        query: (body) => ({ url: "/accounting/settings", method: "PUT", body }),
        invalidatesTags: ["Accounting"],
      }),
      getAccountingPreview: build.query<AccountingPreview, AccountingPeriod>({
        query: (params) => ({ url: "/accounting/preview", params }),
        // It also follows the invoices and the payments.
        providesTags: ["Accounting", "Analytics"],
      }),
      getAccountingExports: build.query<AccountingExport[], void>({
        query: () => ({ url: "/accounting/exports" }),
        providesTags: ["Accounting"],
      }),
      createAccountingExport: build.mutation<
        AccountingExport,
        AccountingPeriod & { format: AccountingFormat }
      >({
        query: (body) => ({ url: "/accounting/exports", method: "POST", body }),
        invalidatesTags: ["Accounting"],
      }),
    }),
  });

export const {
  useCreateAccountingExportMutation,
  useGetAccountingExportsQuery,
  useGetAccountingPreviewQuery,
  useGetAccountingSettingsQuery,
  useUpdateAccountingSettingsMutation,
} = accountingApi;
