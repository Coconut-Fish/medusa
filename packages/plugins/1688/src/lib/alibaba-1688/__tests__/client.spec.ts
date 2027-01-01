import { Alibaba1688Client } from "../client"

type CapturedRequest = { url: string; init: RequestInit }

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
): Response {
  return {
    ok: status >= 200 && status < 400,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response
}

function createClient(responses: Array<Promise<Response>>) {
  const captured: CapturedRequest[] = []
  const queue = [...responses]
  const client = new Alibaba1688Client(
    {
      appKey: "123456",
      appSecret: "topsecret",
      gatewayUrl: "https://gateway.test",
      maxRequestsPerSecond: 1000,
    },
    async (url, init) => {
      captured.push({ url, init })
      const response = queue.shift()
      if (!response) {
        throw new Error("no mocked response left")
      }
      return await response
    }
  )
  return { client, captured }
}

describe("Alibaba1688Client", () => {
  it("sends a signed form request to the whitelist URL", async () => {
    const { client, captured } = createClient([
      Promise.resolve(jsonResponse({ success: true })),
    ])

    await client.getProduct({ productID: 123, webSite: "1688" }, "token-1")

    expect(captured).toHaveLength(1)
    expect(captured[0].url).toEqual(
      "https://gateway.test/openapi/param2/1/com.alibaba.product/alibaba.product.get/123456"
    )

    const body = new URLSearchParams(captured[0].init.body as string)
    expect(body.get("productID")).toEqual("123")
    expect(body.get("webSite")).toEqual("1688")
    expect(body.get("access_token")).toEqual("token-1")
    expect(body.get("_aop_signature")).toMatch(/^[0-9A-F]{40}$/)
    expect(captured[0].init.headers).toMatchObject({
      "User-Agent": "Ocean-SDK-Client",
    })
  })

  it("does not sign the OAuth token request", async () => {
    const { client, captured } = createClient([
      Promise.resolve(
        jsonResponse({ access_token: "at", expires_in: 36000 })
      ),
    ])

    await client.getOauthToken({
      grant_type: "authorization_code",
      client_id: "123456",
    })

    const body = new URLSearchParams(captured[0].init.body as string)
    expect(body.get("_aop_signature")).toBeNull()
    expect(captured[0].url).toContain(
      "/openapi/param2/1/system.oauth2/getToken/123456"
    )
  })

  it("JSON-encodes arrays and drops falsy params", async () => {
    const { client, captured } = createClient([
      Promise.resolve(jsonResponse({ success: true })),
    ])

    await client.listProducts(
      {
        pageNo: 1,
        pageSize: 20,
        statusList: ["published"],
        subjectKey: "",
        supportOnlineTrade: true,
        privateOffer: false,
        needDetail: true,
      },
      "token-1"
    )

    const body = new URLSearchParams(captured[0].init.body as string)
    expect(body.get("statusList")).toEqual('["published"]')
    expect(body.get("pageNo")).toEqual("1")
    expect(body.get("supportOnlineTrade")).toEqual("true")
    expect(body.get("needDetail")).toEqual("true")
    expect(body.has("subjectKey")).toBe(false)
    expect(body.has("privateOffer")).toBe(false)
  })

  it("maps a gateway error body to a MedusaError", async () => {
    const { client } = createClient([
      Promise.resolve(
        jsonResponse(
          {
            error_code: "10004",
            error_message: "token expired",
            request_id: "req-1",
          },
          400
        )
      ),
    ])

    const error = await client
      .getProduct({ productID: 1 }, "token-1")
      .catch((e) => e)

    expect(error.message).toContain("10004")
    expect(error.message).toContain("token expired")
    expect(error.message).toContain("req-1")
  })

  it("throws when the body reports success: false", async () => {
    const { client } = createClient([
      Promise.resolve(
        jsonResponse({ success: false, message: "no such product" })
      ),
    ])

    const error = await client
      .getProductsByIdList({ productIdList: [1] }, "token-1")
      .catch((e) => e)

    expect(error.message).toContain("no such product")
  })

  it("retries a 500 response once and then succeeds", async () => {
    const { client, captured } = createClient([
      Promise.resolve(jsonResponse({ error_code: "500" }, 500)),
      Promise.resolve(jsonResponse({ success: true })),
    ])

    const result = await client.getCategory({ categoryID: 0 })

    expect(result).toEqual({ success: true })
    expect(captured).toHaveLength(2)
  })

  it("retries on rate-limit errors reported with success: false", async () => {
    const { client, captured } = createClient([
      Promise.resolve(
        jsonResponse({
          success: false,
          error_code: "flow-control",
          error_message: "too frequent",
        })
      ),
      Promise.resolve(jsonResponse({ success: true })),
    ])

    const result = await client.getCategory({ categoryID: 0 })

    expect(result).toEqual({ success: true })
    expect(captured).toHaveLength(2)
  })

  it("throws a non-JSON response as an unexpected error", async () => {
    const { client } = createClient([
      Promise.resolve({
        ok: true,
        status: 200,
        text: async () => "<html>blocked</html>",
      } as unknown as Response),
    ])

    const error = await client
      .getCategory({ categoryID: 0 })
      .catch((e) => e)

    expect(error.message).toContain("non-JSON")
  })

  it("rejects an auth API called without an access token", async () => {
    const { client } = createClient([])

    const error = await client
      .getProduct({ productID: 1 }, "")
      .catch((e) => e)

    expect(error.message).toContain("requires an access token")
  })

  it("requires appKey and appSecret", () => {
    expect(
      () =>
        new Alibaba1688Client({ appKey: "", appSecret: "x" } as never)
    ).toThrow()
  })
})
