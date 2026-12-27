import { baseApi } from "@/store/api/base-api";

import type {
  AgingReport,
  AnalyticsSummary,
  MrrReport,
  ReportQuery,
  RevenueReport,
} from "@/features/analytics/types";

export const analyticsApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Analytics"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getAnalyticsSummary: build.query<AnalyticsSummary, { currency?: string }>(
        {
          query: (params) => ({ url: "/analytics/summary", params }),
          providesTags: [{ type: "Analytics", id: "SUMMARY" }],
        },
      ),
      getMrrReport: build.query<MrrReport, ReportQuery>({
        query: (params) => ({ url: "/analytics/mrr", params }),
        providesTags: [{ type: "Analytics", id: "MRR" }],
      }),
      getRevenueReport: build.query<RevenueReport, ReportQuery>({
        query: (params) => ({ url: "/analytics/revenue", params }),
        providesTags: [{ type: "Analytics", id: "REVENUE" }],
      }),
      getAgingReport: build.query<
        AgingReport,
        { currency?: string; page: number; pageSize: number }
      >({
        query: (params) => ({ url: "/analytics/aging", params }),
        providesTags: [{ type: "Analytics", id: "AGING" }],
      }),
    }),
  });

export const {
  useGetAgingReportQuery,
  useGetAnalyticsSummaryQuery,
  useGetMrrReportQuery,
  useGetRevenueReportQuery,
} = analyticsApi;
