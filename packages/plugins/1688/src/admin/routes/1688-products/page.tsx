import { defineRouteConfig } from "@medusajs/admin-sdk"
import {
  Badge,
  Button,
  Checkbox,
  Container,
  Heading,
  Input,
  Table,
  Text,
  Select,
} from "@medusajs/ui"
import { PermissionGuard, usePermissions } from "@medusajs/dashboard/hooks"
import { useTranslation } from "react-i18next"
import { useMemo, useState } from "react"
import {
  use1688Imports,
  use1688Products,
  use1688Status,
  use1688StockSync,
} from "../../hooks/api/1688"
import type { Admin1688Product } from "../../../types/http"
import "../../lib/permissions"

const PAGE_SIZE = 20
const STATUS_CHOICES = ["published", "expired", "modified", "new", "TBD"]

const Alibaba1688ProductsPage = () => {
  const { t } = useTranslation()
  const { hasPermission } = usePermissions()

  const [offset, setOffset] = useState(0)
  const [keyword, setKeyword] = useState("")
  const [status, setStatus] = useState("")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [importResult, setImportResult] = useState<string | null>(null)

  const statusQuery = use1688Status()
  const productsQuery = use1688Products({
    offset,
    limit: PAGE_SIZE,
    keyword: keyword || undefined,
    status: status || undefined,
  })

  const canCreate = hasPermission("alibaba_1688:create")

  const importMutation = use1688Imports()
  const stockSyncMutation = use1688StockSync({
    onSuccess: (data) => {
      setImportResult(
        `${data.synced} synced, ${data.failed} failed`
      )
    },
  })

  const products = productsQuery.products ?? []

  const summary = useMemo(() => {
    if (!statusQuery) {
      return null
    }
    return statusQuery
  }, [statusQuery])

  const toggleRow = (offerId: string) => {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(offerId)) {
        next.delete(offerId)
      } else {
        next.add(offerId)
      }
      return next
    })
  }

  const importSelected = async () => {
    const offerIds = [...selected]
    if (!offerIds.length) {
      return
    }

    setImportResult(null)
    const data = await importMutation.mutateAsync({
      product_ids: offerIds.slice(0, 20),
    })

    const created = data.results.filter((r) => r.result === "created").length
    const updated = data.results.filter((r) => r.result === "updated").length
    const skipped = data.results.filter((r) => r.result === "skipped").length
    const failed = data.results.filter((r) => r.result === "failed").length

    setImportResult(
      t("alibaba1688.import.result", { created, updated, skipped, failed })
    )
    setSelected(new Set())
  }

  const importOne = async (offerId: string) => {
    setImportResult(null)
    const data = await importMutation.mutateAsync({
      product_ids: [offerId],
    })
    const result = data.results[0]
    if (result?.result === "failed") {
      setImportResult(
        `${t("alibaba1688.import.failedOffer", { offerId })}: ${result.error}`
      )
    } else {
      setImportResult(t("alibaba1688.import.result", {
        created: result?.result === "created" ? 1 : 0,
        updated: result?.result === "updated" ? 1 : 0,
        skipped: result?.result === "skipped" ? 1 : 0,
        failed: 0,
      }))
    }
  }

  const syncStock = async () => {
    if (!window.confirm(t("alibaba1688.import.confirmSyncStock"))) {
      return
    }
    setImportResult(null)
    await stockSyncMutation.mutateAsync({})
  }

  const busy =
    importMutation.isPending || stockSyncMutation.isPending

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div>
            <Heading>{t("alibaba1688.domain")}</Heading>
            <Text className="text-ui-fg-subtle">
              {t("alibaba1688.sidebardescription")}
            </Text>
          </div>
          <div className="flex items-center gap-2">
            <PermissionGuard permission="alibaba_1688:update">
              <Button variant="secondary" onClick={syncStock} disabled={busy}>
                {t("alibaba1688.actions.syncStock")}
              </Button>
            </PermissionGuard>
          </div>
        </div>
        <StatusSection
          summary={summary}
          connectionError={statusQuery?.connection_error ?? null}
        />
      </Container>

      <Container className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
          <div className="flex items-center gap-2">
            <Input
              placeholder={t("alibaba1688.filters.searchPlaceholder")}
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value)
                setOffset(0)
              }}
              className="w-64"
            />
            <Select
              value={status || "all"}
              onValueChange={(value) => {
                setStatus(value === "all" ? "" : value)
                setOffset(0)
              }}
            >
              <Select.Trigger className="w-44">
                <Select.Value
                  placeholder={t("alibaba1688.filters.allStatuses")}
                />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="all">
                  {t("alibaba1688.filters.allStatuses")}
                </Select.Item>
                {STATUS_CHOICES.map((choice) => (
                  <Select.Item key={choice} value={choice}>
                    {choice}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="small"
              onClick={() => {
                productsQuery.refetch()
                statusQuery?.refetch()
              }}
            >
              {t("alibaba1688.actions.refresh")}
            </Button>
            <PermissionGuard permission="alibaba_1688:create">
              <Button
                size="small"
                onClick={importSelected}
                disabled={!selected.size || busy}
              >
                {importMutation.isPending
                  ? t("alibaba1688.import.running", {
                      count: selected.size,
                    })
                  : t("alibaba1688.actions.importSelected") +
                    (selected.size ? ` (${selected.size})` : "")}
              </Button>
            </PermissionGuard>
          </div>
        </div>

        {importResult ? (
          <div className="px-6 pb-2">
            <Text className="text-ui-fg-subtle">{importResult}</Text>
          </div>
        ) : null}
        {!canCreate ? (
          <div className="px-6 pb-2">
            <Text className="text-ui-fg-subtle">
              {t("alibaba1688.import.noPermissionCreate")}
            </Text>
          </div>
        ) : null}

        {productsQuery.isLoading ? (
          <div className="px-6 pb-6">
            <Text>{t("alibaba1688.table.loading")}</Text>
          </div>
        ) : products.length === 0 ? (
          <div className="px-6 pb-6">
            <Text>{t("alibaba1688.table.empty")}</Text>
          </div>
        ) : (
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell />
                <Table.HeaderCell>
                  {t("alibaba1688.table.offer")}
                </Table.HeaderCell>
                <Table.HeaderCell>
                  {t("alibaba1688.table.price")}
                </Table.HeaderCell>
                <Table.HeaderCell>
                  {t("alibaba1688.table.offerStatus")}
                </Table.HeaderCell>
                <Table.HeaderCell>
                  {t("alibaba1688.table.medusaProduct")}
                </Table.HeaderCell>
                <Table.HeaderCell>
                  {t("alibaba1688.table.importedAt")}
                </Table.HeaderCell>
                <Table.HeaderCell />
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {products.map((product) => (
                <ProductRow
                  key={product.offer_id}
                  product={product}
                  selected={selected.has(product.offer_id)}
                  onToggle={() => toggleRow(product.offer_id)}
                  onImport={() => importOne(product.offer_id)}
                  canImport={canCreate}
                  busy={busy}
                />
              ))}
            </Table.Body>
          </Table>
        )}

        <div className="flex items-center justify-between px-6 py-4">
          <Text className="text-ui-fg-subtle">
            {offset + 1} - {offset + products.length}
            {typeof productsQuery.count === "number"
              ? ` / ${productsQuery.count}`
              : ""}
          </Text>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="small"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Prev
            </Button>
            <Button
              variant="secondary"
              size="small"
              disabled={
                offset + PAGE_SIZE >= (productsQuery.count ?? 0)
              }
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </Button>
          </div>
        </div>
      </Container>
    </div>
  )
}

type StatusSummary = {
  configured?: boolean
  connected?: boolean
  counts?: { imported?: number; failed?: number; total_tracked?: number }
  last_stock_sync_at?: string | null
}

const StatusSection = ({
  summary,
  connectionError,
}: {
  summary?: StatusSummary | null
  connectionError: string | null
}) => {
  const { t } = useTranslation()

  if (!summary) {
    return null
  }

  if (!summary.configured) {
    return (
      <div className="px-6 pb-4">
        <Badge color="orange">
          {t("alibaba1688.status.notConfigured")}
        </Badge>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-ui-border-base px-6 py-4">
      {summary.connected ? (
        <Badge color="green">{t("alibaba1688.status.connected")}</Badge>
      ) : (
        <Badge color="red">
          {t("alibaba1688.status.connectionFailed")}
          {connectionError ? `: ${connectionError.slice(0, 120)}` : ""}
        </Badge>
      )}
      <Badge color="grey">
        {t("alibaba1688.status.tracked", {
          count: summary.counts?.total_tracked ?? 0,
        })}
      </Badge>
      <Badge color="green">
        {t("alibaba1688.status.imported", {
          count: summary.counts?.imported ?? 0,
        })}
      </Badge>
      {(summary.counts?.failed ?? 0) > 0 ? (
        <Badge color="red">
          {t("alibaba1688.status.failed", {
            count: summary.counts?.failed ?? 0,
          })}
        </Badge>
      ) : null}
      {summary.last_stock_sync_at ? (
        <Badge color="blue">
          {t("alibaba1688.status.lastStockSync")}:{" "}
          {new Date(summary.last_stock_sync_at).toLocaleString()}
        </Badge>
      ) : null}
    </div>
  )
}

const ProductRow = ({
  product,
  selected,
  onToggle,
  onImport,
  canImport,
  busy,
}: {
  product: Admin1688Product
  selected: boolean
  onToggle: () => void
  onImport: () => void
  canImport: boolean
  busy: boolean
}) => {
  const { t } = useTranslation()

  return (
    <Table.Row>
      <Table.Cell>
        <Checkbox
          checked={selected}
          onCheckedChange={onToggle}
          aria-label={t("alibaba1688.table.selectRow", {
            name: product.subject ?? product.offer_id,
          })}
        />
      </Table.Cell>
      <Table.Cell>
        <div className="flex items-center gap-3">
          {product.image_url ? (
            <img
              src={product.image_url}
              alt=""
              className="h-8 w-8 rounded object-cover"
            />
          ) : null}
          <div>
            <Text size="small" weight="plus">
              {product.subject ?? product.offer_id}
            </Text>
            <Text size="xsmall" className="text-ui-fg-subtle">
              {product.offer_id}
              {product.category_name ? ` · ${product.category_name}` : ""}
            </Text>
          </div>
        </div>
      </Table.Cell>
      <Table.Cell>
        <Text size="small">{product.price_range ?? "-"}</Text>
      </Table.Cell>
      <Table.Cell>
        <Text size="small">{product.status ?? "-"}</Text>
      </Table.Cell>
      <Table.Cell>
        {product.medusa_product ? (
          <a
            href={`/app/products/${product.medusa_product.id}`}
            className="text-ui-fg-interactive"
          >
            {product.medusa_product.title}
          </a>
        ) : (
          <Text size="small" className="text-ui-fg-subtle">
            -
          </Text>
        )}
        {product.import_state.error ? (
          <Text size="xsmall" className="text-ui-fg-error">
            {product.import_state.error.slice(0, 120)}
          </Text>
        ) : null}
      </Table.Cell>
      <Table.Cell>
        <Text size="small">
          {product.import_state.imported_at
            ? new Date(product.import_state.imported_at).toLocaleString()
            : "-"}
        </Text>
        {product.stock_state.synced_at ? (
          <Text size="xsmall" className="text-ui-fg-subtle">
            {t("alibaba1688.table.lastStockSync")}:{" "}
            {new Date(product.stock_state.synced_at).toLocaleString()}
          </Text>
        ) : null}
      </Table.Cell>
      <Table.Cell>
        {canImport ? (
          <Button
            variant="secondary"
            size="small"
            onClick={onImport}
            disabled={busy}
          >
            {t("alibaba1688.actions.import")}
          </Button>
        ) : null}
      </Table.Cell>
    </Table.Row>
  )
}

export const config = defineRouteConfig({
  label: "alibaba1688.domain",
  translationNs: "translation",
  permissions: ["alibaba_1688:read"],
})

export default Alibaba1688ProductsPage
