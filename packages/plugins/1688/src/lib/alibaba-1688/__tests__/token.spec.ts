import { MedusaError } from "@medusajs/framework/utils"
import { Alibaba1688Client } from "../client"
import { Alibaba1688TokenManager } from "../token"

function jsonResponse(body: Record<string, unknown>): Response {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

describe("Alibaba1688TokenManager", () => {
  const options = { appKey: "123456", appSecret: "topsecret" }

  function createManager(
    responses: Array<Promise<Response>>,
    refreshToken?: string
  ) {
    const client = new Alibaba1688Client(
      { ...options, maxRequestsPerSecond: 1000 },
      async () => {
        const response = responses.shift()
        if (!response) {
          throw new Error("no mocked response left")
        }
        return await response
      }
    )
    const manager = new Alibaba1688TokenManager(
      client,
      options,
      () => refreshToken
    )
    return { client, manager }
  }

  it("exchanges the refresh token for an access token", async () => {
    const { manager } = createManager(
      [Promise.resolve(jsonResponse({ access_token: "at-1", expires_in: 36000 }))],
      "rt-1"
    )

    const token = await manager.getAccessToken()
    expect(token).toEqual("at-1")
  })

  it("caches the token until shortly before expiry", async () => {
    const { manager } = createManager(
      [
        Promise.resolve(
          jsonResponse({ access_token: "at-1", expires_in: 36000 })
        ),
      ],
      "rt-1"
    )

    await manager.getAccessToken()

    // expires_in 36000s → TTL 36000s - 5min > 1h, so this must not refresh
    const token = await manager.getAccessToken()
    expect(token).toEqual("at-1")
  })

  it("refreshes again after invalidation", async () => {
    const { manager } = createManager(
      [
        Promise.resolve(jsonResponse({ access_token: "at-1", expires_in: 36000 })),
        Promise.resolve(jsonResponse({ access_token: "at-2", expires_in: 36000 })),
      ],
      "rt-1"
    )

    expect(await manager.getAccessToken()).toEqual("at-1")
    manager.invalidate()
    expect(await manager.getAccessToken()).toEqual("at-2")
  })

  it("keeps the configured refresh token (responses carry no new one)", async () => {
    const { client, manager } = createManager(
      [
        Promise.resolve(jsonResponse({ access_token: "at-1", expires_in: 36000 })),
        Promise.resolve(jsonResponse({ access_token: "at-2", expires_in: 36000 })),
      ],
      "rt-original"
    )

    await manager.getAccessToken()

    // spy on the next call's body to make sure the original refresh token is
    // reused
    const clientAny = client as never as {
      getOauthToken: (params: Record<string, unknown>) => Promise<unknown>
    }
    const spy = jest.spyOn(clientAny, "getOauthToken")
    manager.invalidate()
    await manager.getAccessToken()

    expect(spy.mock.calls[0][0].refresh_token).toEqual("rt-original")
  })

  it("fails with a helpful error when no refresh token is configured", async () => {
    const { manager } = createManager([], undefined)

    const error = await manager.getAccessToken().catch((e) => e)
    expect(error).toBeInstanceOf(MedusaError)
    expect(error.message).toContain("1688-authorize")
  })

  it("surfaces the refresh error message", async () => {
    const { manager } = createManager(
      [
        Promise.resolve(
          jsonResponse({
            error: "invalid_grant",
            error_description: "refresh token expired",
          })
        ),
      ],
      "rt-dead"
    )

    const error = await manager.getAccessToken().catch((e) => e)
    expect(error.message).toContain("refresh token expired")
  })
})
