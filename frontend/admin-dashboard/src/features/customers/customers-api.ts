import { baseApi } from "@/store/api/base-api";

import type {
  Customer,
  CustomerActivity,
  CustomersListResponse,
  CustomersQueryParams,
} from "@/features/customers/types";

export const customersApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Analytics", "Customers", "Invoices", "Subscriptions"],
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
      createCustomer: build.mutation<Customer, { name: string; email: string }>({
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
      updateCustomer: build.mutation<
        Customer,
        { id: number; name: string; email: string }
      >({
        query: ({ id, ...body }) => ({
          url: `/customers/${id}`,
          method: "PATCH",
          body,
        }),
        invalidatesTags: (_result, _error, { id }) => [
          { type: "Customers", id: "LIST" },
          { type: "Customers", id },
        ],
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
  useCreateCustomerMutation,
  useDeleteCustomerMutation,
  useGetCustomerActivityQuery,
  useGetCustomerByIdQuery,
  useGetCustomersQuery,
  useUpdateCustomerMutation,
} = customersApi;
