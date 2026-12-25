import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ createServiceClient: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: m.createServiceClient }));

import { createOrResetDemoTenant } from "./reset";

const TENANT = "10000000-0000-4000-8000-000000000001";

beforeEach(() => vi.clearAllMocks());

describe("createOrResetDemoTenant", () => {
  it("calls demo_create_or_reset (no arguments: the tenant is never an input) and returns the tenant id", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: TENANT, error: null });
    await expect(createOrResetDemoTenant({ rpc })).resolves.toEqual({
      ok: true,
      data: { tenantId: TENANT },
    });
    expect(rpc).toHaveBeenCalledWith("demo_create_or_reset");
    expect(m.createServiceClient).not.toHaveBeenCalled();
  });

  it("uses the service-role client by default", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: TENANT, error: null });
    m.createServiceClient.mockReturnValue({ rpc });
    await expect(createOrResetDemoTenant()).resolves.toMatchObject({ ok: true });
    expect(m.createServiceClient).toHaveBeenCalledTimes(1);
  });

  it("reports not_configured when the service key is missing", async () => {
    m.createServiceClient.mockImplementation(() => {
      throw new Error("SUPABASE_SERVICE_ROLE_KEY must be set");
    });
    await expect(createOrResetDemoTenant()).resolves.toEqual({
      ok: false,
      error: "not_configured",
      message: "SUPABASE_SERVICE_ROLE_KEY must be set",
    });
  });

  it("reports a database error as reset_failed without throwing", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: "not_demo_tenant" } });
    await expect(createOrResetDemoTenant({ rpc })).resolves.toEqual({
      ok: false,
      error: "reset_failed",
      message: "not_demo_tenant",
    });
  });

  it("reports a reply without a tenant id as reset_failed", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    await expect(createOrResetDemoTenant({ rpc })).resolves.toMatchObject({
      ok: false,
      error: "reset_failed",
    });
  });
});
