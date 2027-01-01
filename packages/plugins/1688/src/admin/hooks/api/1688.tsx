import { ClientHeaders, FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  useMutation,
  UseMutationOptions,
  useQuery,
  UseQueryOptions,
  useQueryClient,
} from "@tanstack/react-query"
import type {
  Admin1688ImportRequest,
  Admin1688ImportResponse,
  Admin1688ProductListParams,
  Admin1688ProductListResponse,
  Admin1688StatusResponse,
  Admin1688StockSyncRequest,
  Admin1688StockSyncResponse,
} from "../../../types/http"
import { queryKeysFactory } from "../../lib/query-key"
import { sdk } from "../../lib/sdk"

const _1688QueryKey = queryKeysFactory("1688")

export const use1688Status = (
  options?: UseQueryOptions<
    Admin1688StatusResponse,
    FetchError,
    Admin1688StatusResponse,
    QueryKey
  >
) => {
  const fetchStatus = (headers?: ClientHeaders) =>
    sdk.client.fetch<Admin1688StatusResponse>(`/admin/1688/status`, {
      headers,
    })

  const { data, ...rest } = useQuery({
    ...options,
    queryFn: () => fetchStatus(),
    queryKey: _1688QueryKey.detail("status"),
  })

  return { ...data, ...rest }
}

export const use1688Products = (
  query: Admin1688ProductListParams,
  options?: UseQueryOptions<
    Admin1688ProductListResponse,
    FetchError,
    Admin1688ProductListResponse,
    QueryKey
  >
) => {
  const fetchProducts = (
    query: Admin1688ProductListParams,
    headers?: ClientHeaders
  ) =>
    sdk.client.fetch<Admin1688ProductListResponse>(`/admin/1688/products`, {
      query,
      headers,
    })

  const { data, ...rest } = useQuery({
    ...options,
    queryFn: () => fetchProducts(query)!,
    queryKey: _1688QueryKey.list(query),
  })

  return { ...data, ...rest }
}

export const use1688Imports = (
  options?: UseMutationOptions<
    Admin1688ImportResponse,
    FetchError,
    Admin1688ImportRequest
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: Admin1688ImportRequest) =>
      sdk.client.fetch<Admin1688ImportResponse>(`/admin/1688/imports`, {
        body,
        method: "POST",
      }),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: _1688QueryKey.lists() })
      queryClient.invalidateQueries({
        queryKey: _1688QueryKey.detail("status"),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const use1688StockSync = (
  options?: UseMutationOptions<
    Admin1688StockSyncResponse,
    FetchError,
    Admin1688StockSyncRequest
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: Admin1688StockSyncRequest) =>
      sdk.client.fetch<Admin1688StockSyncResponse>(`/admin/1688/stock-sync`, {
        body,
        method: "POST",
      }),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: _1688QueryKey.detail("status"),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}
