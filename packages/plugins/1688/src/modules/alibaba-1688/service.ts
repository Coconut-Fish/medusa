import { MedusaError, MedusaService } from "@medusajs/framework/utils"
import Alibaba1688Product from "./models/alibaba-1688-product"
import {
  ALIBABA_1688_MODULE,
  type Alibaba1688PluginOptions,
  type Alibaba1688ResolvedConfig,
} from "../../types"
import { Alibaba1688Client } from "../../lib/alibaba-1688/client"
import { Alibaba1688TokenManager } from "../../lib/alibaba-1688/token"

export type Alibaba1688ProductRecord = {
  id: string
  offer_id: string
  product_id: string | null
  payload_hash: string | null
  last_imported_at: Date | string | null
  last_import_error: string | null
  last_import_result: string | null
  stock_synced_at: Date | string | null
  stock_sync_error: string | null
  metadata: Record<string, unknown> | null
}

export default class Alibaba1688ModuleService extends MedusaService({
  Alibaba1688Product,
}) {
  protected readonly options_: Alibaba1688PluginOptions
  protected client_: Alibaba1688Client | undefined
  protected tokenManager_: Alibaba1688TokenManager | undefined

  constructor(
    container: Record<string, unknown>,
    options: Alibaba1688PluginOptions = {}
  ) {
    super(container, options)
    this.options_ = options
  }

  getPluginOptions(): Alibaba1688PluginOptions {
    return this.options_
  }

  /**
   * The plugin's tracking rows. Typed explicitly: the generated list methods
   * carry generics too deep for some call sites to instantiate.
   */
  async listMappings(
    filters: { offer_id?: string | string[] } = {}
  ): Promise<Alibaba1688ProductRecord[]> {
    // cast away the generated generic: its instantiation is too deep for
    // some call sites. Bound, because the generated methods rely on `this`.
    const list = this.listAlibaba1688Products.bind(this) as unknown as (
      filters: Record<string, unknown>
    ) => Promise<unknown[]>
    return (await list(filters)) as Alibaba1688ProductRecord[]
  }

  async createMapping(
    data: Partial<Alibaba1688ProductRecord> & { offer_id: string }
  ): Promise<void> {
    const create = this.createAlibaba1688Products.bind(this) as unknown as (
      data: unknown
    ) => Promise<unknown>
    await create(data)
  }

  async updateMapping(
    data: Partial<Alibaba1688ProductRecord> & { id: string }
  ): Promise<void> {
    const update = this.updateAlibaba1688Products.bind(this) as unknown as (
      data: unknown
    ) => Promise<unknown>
    await update(data)
  }

  /**
   * The plugin options with defaults applied, as used by the workflows.
   */
  resolveConfig(
    overrides: Partial<Alibaba1688ResolvedConfig> = {}
  ): Alibaba1688ResolvedConfig {
    const options = this.options_

    return {
      currencyCode: overrides.currencyCode ?? options.currencyCode ?? "cny",
      importStatus:
        overrides.importStatus ??
        options.importStatus ??
        ("draft" as Alibaba1688ResolvedConfig["importStatus"]),
      importCategories:
        overrides.importCategories ?? options.importCategories ?? true,
      importStock: overrides.importStock ?? options.importStock ?? true,
      stockLocationId:
        overrides.stockLocationId ?? options.stockLocationId ?? undefined,
      maxImages: overrides.maxImages ?? options.maxImages ?? 10,
      skipUnchanged: overrides.skipUnchanged ?? options.skipUnchanged ?? true,
      syncStatus: overrides.syncStatus ?? false,
    }
  }

  /**
   * True when the plugin has the credentials it needs to call 1688.
   */
  isConfigured(): boolean {
    return Boolean(
      this.options_.appKey &&
        this.options_.appSecret &&
        this.options_.refreshToken
    )
  }

  /**
   * The read-only 1688 client. Throws when the plugin isn't configured yet.
   */
  getClient(): Alibaba1688Client {
    if (!this.isConfigured()) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The 1688 plugin is not configured: set appKey, appSecret and refreshToken options"
      )
    }

    this.client_ ??= new Alibaba1688Client({
      appKey: this.options_.appKey!,
      appSecret: this.options_.appSecret!,
      gatewayUrl: this.options_.gatewayUrl,
    })

    return this.client_
  }

  getTokenManager(): Alibaba1688TokenManager {
    if (!this.isConfigured()) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The 1688 plugin is not configured: set appKey, appSecret and refreshToken options"
      )
    }

    this.tokenManager_ ??= new Alibaba1688TokenManager(
      this.getClient(),
      {
        appKey: this.options_.appKey!,
        appSecret: this.options_.appSecret!,
      },
      () => this.options_.refreshToken
    )

    return this.tokenManager_
  }

  /**
   * A valid access token, refreshing it first when needed.
   */
  async getAccessToken(): Promise<string> {
    return await this.getTokenManager().getAccessToken()
  }
}
