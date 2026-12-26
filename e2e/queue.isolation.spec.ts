import { expect } from "@playwright/test";
import { test } from "./support/test";
import { subdomain } from "./helpers";
import {
  DARIA,
  DARIA_ID,
  DOOR_SLUG,
  DOOR_TENANT_ID,
  SLUG,
  STAFF,
  TUDOR_TOKEN,
  anonClient,
  cleanupQueue,
  groupName,
  insertEntry,
  serviceClient,
  setHours,
  signIn,
  staffLogin,
} from "./queue-support";

// Spec 005 AC 5, 11 and 12 from the browser and the API: a restaurant's staff and guests never see or change
// another restaurant's queue, by path, by subdomain or by calling the functions directly. e2e-queue is the
// restaurant under test; barul-vechi (with two waiting groups) is "the other one" and is only read, never changed.

test.beforeAll(async () => {
  await cleanupQueue();
  await setHours(true);
});
test.afterEach(async () => {
  await cleanupQueue();
  await setHours(true);
});

const GONE = "This link is no longer valid";

test.describe("staff of one restaurant, another restaurant's queue", () => {
  test("e2e-queue's host gets a 403 on Barul Vechi's queue, by path, and the login by subdomain", async ({
    page,
  }) => {
    await staffLogin(page, STAFF.host);
    const res = await page.goto(`/r/${DOOR_SLUG}/pos/queue`);
    expect(res?.status()).toBe(403);
    await expect(page.getByTestId("queue-entry")).toHaveCount(0);
    await expect(page.getByText("Daria")).toHaveCount(0);
    // the session belongs to the origin of the path: the other restaurant's subdomain has no session at all
    await page.goto(`${subdomain(DOOR_SLUG)}/pos/queue`);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText("Daria")).toHaveCount(0);
  });

  test("the list of a restaurant has only its own groups", async ({ page }) => {
    await insertEntry({ name: groupName("Mine") });
    await staffLogin(page, STAFF.waiter);
    await page.goto(`/r/${SLUG}/pos/queue`);
    await expect(page.getByTestId("queue-entry")).toHaveCount(1);
    await expect(page.getByText("Daria")).toHaveCount(0);
    await expect(page.getByText("Tudor")).toHaveCount(0);
  });

  test("direct calls with the staff's own session read nothing and change nothing of another restaurant", async () => {
    const waiter = await signIn(STAFF.waiter);
    const manager = await signIn(STAFF.manager);
    // Barul Vechi's own manager counts its groups before and after, to prove that nothing was added or changed
    const owner = await signIn("manager@barul-vechi.demo");
    const before = await owner.from("queue_entries").select("id,status,position").order("position");
    expect(before.data).toHaveLength(2);

    const rows = await waiter.from("queue_entries").select("id").eq("tenant_id", DOOR_TENANT_ID);
    expect(rows.error).toBeNull();
    expect(rows.data).toEqual([]);
    const events = await waiter.from("queue_events").select("id").eq("tenant_id", DOOR_TENANT_ID);
    expect(events.data ?? []).toEqual([]);
    // the token hashes and push subscriptions: no policy, no rows, whoever asks
    const secrets = await manager.from("queue_entry_secrets").select("entry_id");
    expect(secrets.data ?? []).toEqual([]);

    // every writer refuses a tenant the caller is not a member of
    for (const [fn, args] of [
      ["queue_staff_list", { p_tenant_id: DOOR_TENANT_ID }],
      ["queue_call", { p_tenant_id: DOOR_TENANT_ID, p_entry_id: DARIA_ID }],
      ["queue_remove", { p_tenant_id: DOOR_TENANT_ID, p_entry_id: DARIA_ID, p_reason: "x" }],
      ["queue_move", { p_tenant_id: DOOR_TENANT_ID, p_entry_id: DARIA_ID, p_direction: "down" }],
      ["queue_no_show", { p_tenant_id: DOOR_TENANT_ID, p_entry_id: DARIA_ID, p_confirmed: true }],
      ["queue_add_walk_in", { p_tenant_id: DOOR_TENANT_ID, p_name: "E2E-Intruder", p_party: 2 }],
      [
        "queue_update_settings",
        {
          p_tenant_id: DOOR_TENANT_ID,
          p_accepting: false,
          p_max_waiting: 1,
          p_max_party: 1,
          p_avg_turn_minutes: 5,
          p_call_timeout_minutes: 1,
        },
      ],
    ] as const) {
      const res = await manager.rpc(fn, args);
      expect(res.error?.message, fn).toBe("forbidden");
    }

    // and Daria's group is exactly as it was
    const live = await anonClient().rpc("queue_live", { p_slug: DOOR_SLUG, p_token: DARIA.token });
    expect(live.error).toBeNull();
    expect(live.data).toMatchObject([{ status: "waiting", queue_position: 1, party: 2 }]);
    const after = await owner.from("queue_entries").select("id,status,position").order("position");
    expect(after.data).toEqual(before.data);
  });

  test("an anonymous client cannot read the queue tables or call the staff functions", async () => {
    const anon = anonClient();
    for (const table of [
      "queue_entries",
      "queue_entry_secrets",
      "queue_events",
      "queue_settings",
    ]) {
      const res = await anon.from(table).select("*").limit(1);
      expect(res.data ?? [], table).toEqual([]);
    }
    const list = await anon.rpc("queue_staff_list", { p_tenant_id: DOOR_TENANT_ID });
    expect(list.error).not.toBeNull();
    const call = await anon.rpc("queue_call", {
      p_tenant_id: DOOR_TENANT_ID,
      p_entry_id: DARIA_ID,
    });
    expect(call.error).not.toBeNull();
  });

  test("the five guest write functions refuse the anon key with 42501 (#255: the rate limit cannot be skipped)", async () => {
    const anon = anonClient();
    const token = "a".repeat(32);
    const calls = [
      anon.rpc("reservation_create_guest", {
        p_slug: SLUG,
        p_starts_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
        p_party: 2,
        p_name: "Direct",
        p_phone: "+40722000001",
        p_email: "direct@example.com",
        p_channel: "email",
        p_note: "",
      }),
      anon.rpc("reservation_cancel_guest", { p_slug: SLUG, p_token: token }),
      anon.rpc("queue_join", { p_slug: SLUG, p_name: "Direct", p_party: 2 }),
      anon.rpc("queue_leave", { p_slug: SLUG, p_token: token }),
      anon.rpc("queue_subscribe_push", {
        p_slug: SLUG,
        p_token: token,
        p_endpoint: "https://fcm.googleapis.com/fcm/send/x",
        p_p256dh: "x",
        p_auth: "x",
      }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.error?.code).toBe("42501");
    }
    // nothing was written
    const owner = await signIn(STAFF.manager);
    const rows = await owner.from("queue_entries").select("id").eq("name", "Direct");
    expect(rows.data ?? []).toEqual([]);
  });
});

test.describe("a guest's token belongs to one restaurant", () => {
  test("a Barul Vechi token on another restaurant's slug is the not-valid page, by path and by subdomain", async ({
    page,
  }) => {
    for (const url of [
      `/r/${SLUG}/queue/${DARIA.token}`,
      `${subdomain(SLUG)}/queue/${DARIA.token}`,
      `/r/${SLUG}/queue/${TUDOR_TOKEN}`,
    ]) {
      await page.goto(url);
      await expect(page.getByRole("heading", { name: GONE }), url).toBeVisible();
      await expect(page.getByTestId("position")).toHaveCount(0);
      await expect(page.getByText("Daria")).toHaveCount(0);
    }
  });

  test("an e2e-queue token on Barul Vechi's slug is the not-valid page, and cannot leave its queue", async ({
    page,
  }) => {
    const name = groupName("Cross");
    const { token } = await insertEntry({ name });
    await page.goto(`/r/${DOOR_SLUG}/queue/${token}`);
    await expect(page.getByRole("heading", { name: GONE })).toBeVisible();

    const anon = anonClient();
    // the guest writes are server-only since #255: the service client stands in for the Server Action, which
    // is the only caller that reaches them
    const service = serviceClient();
    const live = await anon.rpc("queue_live", { p_slug: DOOR_SLUG, p_token: token });
    expect(live.error).not.toBeNull();
    const leave = await service.rpc("queue_leave", { p_slug: DOOR_SLUG, p_token: token });
    expect(leave.error).not.toBeNull();
    // the same token on its own restaurant still works: nothing was left
    await page.goto(`/r/${SLUG}/queue/${token}`);
    await expect(page.getByTestId("position")).toHaveText("1");

    // and Barul Vechi's token cannot leave through e2e-queue's slug
    const other = await service.rpc("queue_leave", { p_slug: SLUG, p_token: DARIA.token });
    expect(other.error).not.toBeNull();
    await page.goto(`/r/${DOOR_SLUG}/queue/${DARIA.token}`);
    await expect(page.getByTestId("position")).toHaveText("1");
  });
});

test.describe("guests cannot reach the staff areas", () => {
  test("/pos, /pos/queue and /manage send a signed-out visitor to the login", async ({ page }) => {
    for (const path of ["pos", "pos/queue", "manage"]) {
      await page.goto(`/r/${SLUG}/${path}`);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });
});
