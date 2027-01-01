import { buildPolicies, PolicyOperation, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import path from "path"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(60 * 1000)

process.env.ENABLE_RBAC_MODULE = "true"

// The test runner doesn't run migration scripts, so the plugin's is run here
// from the built plugin, like `db:migrate` would.
const runPolicyScript = async (container) => {
  const pluginRoot = path.dirname(
    require.resolve("@medusajs/1688-plugin/package.json")
  )
  const script = require(
    path.join(
      pluginRoot,
      ".medusa/server/src/migration-scripts/create-1688-rbac-policies.js"
    )
  )
  await script.default({ container })
}

const POLICY_KEYS = buildPolicies({
  resource: ["alibaba_1688"],
  operation: [
    PolicyOperation.read,
    PolicyOperation.create,
    PolicyOperation.update,
  ],
}).map((policy) => policy.key)

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, api, getContainer }) => {
    let container
    const readerHeaders = { headers: {} }
    const outsiderHeaders = { headers: {} }

    beforeEach(async () => {
      container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      await runPolicyScript(container)

      const rbacModule = container.resolve(Modules.RBAC)
      const [reader, outsider] = await rbacModule.createRbacRoles([
        { name: "1688 Reader" },
        { name: "Product Reader" },
      ])
      const policies = await rbacModule.listRbacPolicies({
        key: ["alibaba_1688:read", "product:read"],
      })
      const policyId = (key: string) =>
        policies.find((policy) => policy.key === key)!.id

      await rbacModule.createRbacRolePolicies([
        { role_id: reader.id, policy_id: policyId("alibaba_1688:read") },
        { role_id: outsider.id, policy_id: policyId("product:read") },
      ])

      await createAdminUser(dbConnection, readerHeaders, container, {
        email: "1688-reader@medusa.js",
        roles: [reader.id],
      })
      await createAdminUser(dbConnection, outsiderHeaders, container, {
        email: "product-reader@medusa.js",
        roles: [outsider.id],
      })
    })

    it("creates the 1688 policies once", async () => {
      await runPolicyScript(container)

      const policies = await container
        .resolve(Modules.RBAC)
        .listRbacPolicies({ key: POLICY_KEYS })

      expect(policies.map((policy) => policy.key).sort()).toEqual(
        [...POLICY_KEYS].sort()
      )
    })

    it("forbids the admin routes to an actor without 1688 policies", async () => {
      const attempts = [
        () => api.get(`/admin/1688/status`, outsiderHeaders),
        () => api.get(`/admin/1688/products`, outsiderHeaders),
        () =>
          api.post(
            `/admin/1688/imports`,
            { product_ids: ["1"] },
            outsiderHeaders
          ),
        () =>
          api.post(`/admin/1688/stock-sync`, {}, outsiderHeaders),
      ]

      for (const attempt of attempts) {
        const error = await attempt().catch((e) => e)
        expect(error.response.status).toEqual(403)
      }
    })

    it("lets a reader read but not import or sync", async () => {
      const status = await api.get(`/admin/1688/status`, readerHeaders)
      expect(status.status).toEqual(200)

      const error = await api
        .post(
          `/admin/1688/imports`,
          { product_ids: ["1"] },
          readerHeaders
        )
        .catch((e) => e)
      expect(error.response.status).toEqual(403)
      expect(error.response.data.message).toContain("alibaba_1688:create")
    })
  },
})
