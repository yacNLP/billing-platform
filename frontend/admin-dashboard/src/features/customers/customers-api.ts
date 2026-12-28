import { baseApi, BILLING_TAGS } from "@/store/api/base-api";

import type {
  Customer,
  CustomerActivity,
  CustomerInput,
  CustomersImportReport,
  CustomersListResponse,
  CustomersQueryParams,
  PortalAccess,
  SentPortalAccess,
} from "@/features/customers/types";

import type { CustomerEmail } from "@/features/invoices/types";

export const customersApi = baseApi
  .enhanceEndpoints({
    addTagTypes: [
      "Analytics",
      "Customers",
      "PortalAccess",
      "Invoices",
      "Subscriptions",
      "InvoiceRequirements",
      "InvoiceEmails",
    ],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getCustomers: build.query<
        CustomersListResponse,
        CustomersQueryParams | void
      >({
        query: (params) => ({
          url: "/customers",
          ...(params ? { params } : {}),
        }),
        providesTags: [{ type: "Customers", id: "LIST" }],
      }),
      getCustomerById: build.query<Customer, number>({
        query: (id) => ({
          url: `/customers/${id}`,
        }),
        providesTags: (_result, _error, id) => [{ type: "Customers", id }],
      }),
      getCustomerActivity: build.query<CustomerActivity, number>({
        query: (id) => ({
          url: `/customers/${id}/summary`,
        }),
        providesTags: ["Invoices", "Subscriptions"],
      }),
      getCustomerEmails: build.query<CustomerEmail[], number>({
        query: (id) => ({ url: `/customers/${id}/emails` }),
        // The access to the portal can be sent from the same page.
        providesTags: ["InvoiceEmails", "PortalAccess"],
      }),
      createCustomer: build.mutation<Customer, CustomerInput>({
        query: (body) => ({
          url: "/customers",
          method: "POST",
          body,
        }),
        invalidatesTags: [
          { type: "Analytics", id: "SUMMARY" },
          "Onboarding",
          { type: "Customers", id: "LIST" },
        ],
      }),
      updateCustomer: build.mutation<Customer, CustomerInput & { id: number }>({
        query: ({ id, ...body }) => ({
          url: `/customers/${id}`,
          method: "PATCH",
          body,
        }),
        invalidatesTags: (_result, _error, { id }) => [
          { type: "Customers", id: "LIST" },
          { type: "Customers", id },
          "InvoiceRequirements",
          "RevenueActions",
        ],
      }),
      importCustomers: build.mutation<
        CustomersImportReport,
        { file: File; isDryRun: boolean }
      >({
        query: ({ file, isDryRun }) => {
          const body = new FormData();
          body.append("file", file);

          return {
            url: "/customers/import",
            method: "POST",
            params: { dryRun: isDryRun },
            body,
          };
        },
        invalidatesTags: (_result, _error, { isDryRun }) =>
          isDryRun
            ? []
            : [
                { type: "Analytics", id: "SUMMARY" },
                "Onboarding",
                { type: "Customers", id: "LIST" },
              ],
      }),
      anonymizeCustomer: build.mutation<
        Customer,
        { id: number; email: string }
      >({
        query: ({ id, email }) => ({
          url: `/customers/${id}/anonymize`,
          method: "POST",
          body: { email },
        }),
        // Their name is shown next to the invoices too.
        invalidatesTags: ["Customers", ...BILLING_TAGS],
      }),
      getPortalAccess: build.query<PortalAccess, number>({
        query: (id) => ({ url: `/customers/${id}/portal-access` }),
        providesTags: ["PortalAccess"],
      }),
      sendPortalAccess: build.mutation<SentPortalAccess, number>({
        query: (id) => ({
          url: `/customers/${id}/portal-access`,
          method: "POST",
        }),
        invalidatesTags: ["PortalAccess"],
      }),
      removePortalAccess: build.mutation<void, number>({
        query: (id) => ({
          url: `/customers/${id}/portal-access`,
          method: "DELETE",
        }),
        invalidatesTags: ["PortalAccess"],
      }),
      deleteCustomer: build.mutation<void, number>({
        query: (id) => ({
          url: `/customers/${id}`,
          method: "DELETE",
        }),
        invalidatesTags: (_result, _error, id) => [
          { type: "Analytics", id: "SUMMARY" },
          "Onboarding",
          { type: "Customers", id: "LIST" },
          { type: "Customers", id },
        ],
      }),
    }),
  });

export const {
  useAnonymizeCustomerMutation,
  useCreateCustomerMutation,
  useDeleteCustomerMutation,
  useGetCustomerActivityQuery,
  useGetCustomerByIdQuery,
  useGetCustomerEmailsQuery,
  useGetCustomersQuery,
  useGetPortalAccessQuery,
  useImportCustomersMutation,
  useRemovePortalAccessMutation,
  useSendPortalAccessMutation,
  useUpdateCustomerMutation,
} = customersApi;
