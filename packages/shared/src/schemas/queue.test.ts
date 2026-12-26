import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ALL_NOTIFICATION_TEMPLATES,
  DEMO_QUEUE_EXPIRY_MINUTES,
  MAX_ONLINE_QUEUE_JOINS_PER_HOUR,
  NOTIFICATION_CHANNELS,
  PUSH_ALLOWED_HOSTS,
  PUSH_NOTIFICATION_RECIPIENT,
  QUEUE_AVG_TURN_MAX,
  QUEUE_AVG_TURN_MIN,
  QUEUE_CALL_TIMEOUT_MAX,
  QUEUE_ERROR_CODES,
  QUEUE_EVENT_ACTIONS,
  QUEUE_MAX_PARTY_MAX,
  QUEUE_MAX_WAITING_MAX,
  QUEUE_NAME_MAX,
  QUEUE_PARTY_MAX,
  QUEUE_REASON_MAX,
  QUEUE_SCREEN_NAME_MAX,
  QUEUE_SCREEN_NEXT_COUNT,
  QUEUE_SETTINGS_DEFAULTS,
  QUEUE_SOURCES,
  QUEUE_STATUSES,
  isAllowedPushEndpoint,
  queueAddResultSchema,
  queueEtaInputsSchema,
  queueJoinInputSchema,
  queueJoinResultSchema,
  queueLiveSchema,
  queueRealtimePayloadSchema,
  queueScreenRowSchema,
  queueStaffRowSchema,
  queueWriteResultSchema,
  updateQueueSettingsInputSchema,
} from "../index";

const read = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), "utf8");
const schemaSql = read("20270104000000_queue_schema.sql");
const fnSql = read("20270104000100_queue_functions.sql");
const demoSql = read("20270104000200_queue_demo.sql");
// spec 009 amendment 3 re-created private.qu_raise with QU010
const deactivationSql = read("20270113000100_tenant_deactivation.sql");

/** The quoted values of `<column> text ... check (<column> in (...))` for a column of the queue schema. */
function checkValues(column: string): string[] {
  const m = new RegExp(
    `${column}\\s+text[^,]*?check\\s*\\(\\s*${column}\\s+in\\s*\\(([^)]*)\\)`,
    "s",
  ).exec(schemaSql);
  if (!m) throw new Error(`no check found for ${column}`);
  return [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!);
}

describe("constants match the SQL", () => {
  it("statuses, sources, event actions", () => {
    expect(checkValues("status")).toEqual([...QUEUE_STATUSES]);
    expect(checkValues("source")).toEqual([...QUEUE_SOURCES]);
    expect(checkValues("action")).toEqual([...QUEUE_EVENT_ACTIONS]);
  });
  it("notification channels and templates of the outbox", () => {
    const channel = /notifications_channel_check check \(channel in \(([^)]*)\)\)/.exec(schemaSql)!;
    expect([...channel[1]!.matchAll(/'([a-z]+)'/g)].map((x) => x[1])).toEqual([
      ...NOTIFICATION_CHANNELS,
    ]);
    const template = /notifications_template_check check \(template in \(([^)]*)\)\)/.exec(
      schemaSql,
    )!;
    expect([...template[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1])).toEqual([
      ...ALL_NOTIFICATION_TEMPLATES,
    ]);
    expect(schemaSql).toContain(`recipient = '${PUSH_NOTIFICATION_RECIPIENT}'`);
  });
  it("limits", () => {
    expect(schemaSql).toContain(`length(name) between 1 and ${QUEUE_NAME_MAX}`);
    expect(schemaSql).toContain(`party between 1 and ${QUEUE_PARTY_MAX}`);
    expect(schemaSql).toContain(`max_waiting between 1 and ${QUEUE_MAX_WAITING_MAX}`);
    expect(schemaSql).toContain(`max_party between 1 and ${QUEUE_MAX_PARTY_MAX}`);
    expect(schemaSql).toContain(
      `avg_turn_minutes between ${QUEUE_AVG_TURN_MIN} and ${QUEUE_AVG_TURN_MAX}`,
    );
    expect(schemaSql).toContain(`call_timeout_minutes between 1 and ${QUEUE_CALL_TIMEOUT_MAX}`);
    expect(fnSql).toContain(`length(v_name) not between 1 and ${QUEUE_NAME_MAX}`);
    expect(fnSql).toContain(`length(v_reason) not between 1 and ${QUEUE_REASON_MAX}`);
    expect(fnSql).toContain(`select left(split_part(regexp_replace(btrim(p_name)`);
    expect(fnSql).toContain(`' ', 'g'), ' ', 1), ${QUEUE_SCREEN_NAME_MAX});`);
    expect(fnSql).toContain(`w.rk <= ${QUEUE_SCREEN_NEXT_COUNT}`);
  });
  it("settings defaults, table and the fallback row of private.qu_settings", () => {
    const d = QUEUE_SETTINGS_DEFAULTS;
    expect(schemaSql).toContain("accepting boolean not null default true");
    expect(schemaSql).toContain(`max_waiting int not null default ${d.max_waiting}`);
    expect(schemaSql).toContain(`max_party int not null default ${d.max_party}`);
    expect(schemaSql).toContain(`avg_turn_minutes int not null default ${d.avg_turn_minutes}`);
    expect(schemaSql).toContain(
      `call_timeout_minutes int not null default ${d.call_timeout_minutes}`,
    );
    expect(fnSql).toContain("v.accepting := true;");
    expect(fnSql).toContain(`v.max_waiting := ${d.max_waiting};`);
    expect(fnSql).toContain(`v.max_party := ${d.max_party};`);
    expect(fnSql).toContain(`v.avg_turn_minutes := ${d.avg_turn_minutes};`);
    expect(fnSql).toContain(`v.call_timeout_minutes := ${d.call_timeout_minutes};`);
  });
  it("error codes and SQLSTATEs of private.qu_raise", () => {
    const raise = /create or replace function private\.qu_raise[\s\S]*?\$\$;/.exec(
      deactivationSql,
    )![0];
    const pairs = [...raise.matchAll(/when '([a-z_]+)' then '([0-9A-Z]{5})'/g)].map(
      (m) => [m[1], m[2]] as const,
    );
    expect(Object.fromEntries(pairs)).toEqual(QUEUE_ERROR_CODES);
  });
  it("the abuse cap and the demo expiry", () => {
    expect(fnSql).toContain(`>= ${MAX_ONLINE_QUEUE_JOINS_PER_HOUR} then`);
    expect(fnSql).toContain(`interval '${DEMO_QUEUE_EXPIRY_MINUTES} minutes'`);
  });
  it("the Realtime policy lists the topic", () => {
    expect(fnSql).toContain(":queue$'");
  });
  it("the demo seed is for demo tenants only and the reset reseeds the queue", () => {
    expect(demoSql).toContain("perform private.seed_demo_queue(p_tenant_id);");
    expect(demoSql).toContain(
      "delete from public.queue_entry_secrets where tenant_id = p_tenant_id;",
    );
  });
});

describe("the SQL Web Push allowlist mirrors PUSH_ALLOWED_HOSTS", () => {
  const body = /create function private\.qu_push_endpoint_ok[\s\S]*?end \$\$;/.exec(fnSql)![0];
  it("has every exact host and every wildcard suffix, and nothing else", () => {
    const exact = PUSH_ALLOWED_HOSTS.filter((h) => !h.startsWith("*."));
    const wild = PUSH_ALLOWED_HOSTS.filter((h) => h.startsWith("*.")).map((h) => h.slice(2));
    const sqlExact = [...body.matchAll(/'([a-z0-9.-]+\.[a-z]+)'/g)].map((m) => m[1]!);
    expect(sqlExact.sort()).toEqual([...exact].sort());
    const sqlWild2 = [...body.matchAll(/\\\.([a-z]+(?:\\\.[a-z]+)+)\$'/g)].map((m) =>
      m[1]!.replace(/\\/g, ""),
    );
    expect(sqlWild2.sort()).toEqual([...wild].sort());
  });
  it("the pgTAP test exercises an allowed endpoint for every pattern, the TypeScript one agrees", () => {
    const tap = readFileSync(
      new URL("../../../../supabase/tests/016_queue.test.sql", import.meta.url),
      "utf8",
    );
    for (const url of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://WEB.push.apple.com/abc",
      "https://updates.push.services.mozilla.com:443/wpush/v2/x",
      "https://wns2-par02p.notify.windows.com/w/?token=x",
    ]) {
      expect(tap).toContain(url);
      expect(isAllowedPushEndpoint(url)).toBe(true);
    }
    for (const url of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com.evil.test/x",
      "https://evil.test/x",
      "https://fcm.googleapis.com@evil.test/x",
      "https://fcm.googleapis.com:8443/x",
      "https://127.0.0.1/x",
    ]) {
      expect(tap).toContain(url);
      expect(isAllowedPushEndpoint(url)).toBe(false);
    }
  });
});

const id = "11111111-1111-4111-8111-111111111111";
const ts = "2026-12-25T18:00:00+00:00";

describe("schemas", () => {
  it("queue_live: a waiting, a called and an expired row", () => {
    const base = {
      party: 2,
      name: "Ana",
      joined_at: ts,
      restaurant_name: "Bistro",
      restaurant_phone: "+40 21 555 0001",
    };
    expect(
      queueLiveSchema.parse({
        ...base,
        status: "waiting",
        queue_position: 1,
        groups_ahead: 0,
        table_label: null,
      }),
    ).toBeTruthy();
    expect(
      queueLiveSchema.parse({
        ...base,
        status: "called",
        queue_position: null,
        groups_ahead: null,
        table_label: "S3",
      }),
    ).toBeTruthy();
    // an erased entry: ended, no name, position or table (spec 007 AC 5)
    expect(
      queueLiveSchema.parse({
        ...base,
        status: "ended",
        name: null,
        queue_position: null,
        groups_ahead: null,
        table_label: null,
      }),
    ).toBeTruthy();
    expect(() =>
      queueLiveSchema.parse({
        ...base,
        status: "gone",
        queue_position: null,
        groups_ahead: null,
        table_label: null,
      }),
    ).toThrow();
  });
  it("queue_screen rows cut the first name to 12 characters and never carry a phone", () => {
    const row = {
      kind: "waiting",
      first_name: "Maximilianop",
      party: 3,
      table_label: null,
      queue_position: 2,
    };
    expect(queueScreenRowSchema.parse(row)).toEqual(row);
    expect(() => queueScreenRowSchema.parse({ ...row, first_name: "Maximilianopo" })).toThrow();
    expect(queueScreenRowSchema.parse({ ...row, phone: "+40721000001" })).not.toHaveProperty(
      "phone",
    );
  });
  it("queue_eta_inputs", () => {
    const v = {
      server_now: ts,
      avg_turn_minutes: 60,
      tables: [{ capacity: 2, area_id: null, free_at: null }],
      entries: [{ party: 2, area_id: id, position: 1 }],
    };
    expect(queueEtaInputsSchema.parse(v)).toEqual(v);
    expect(() => queueEtaInputsSchema.parse({ ...v, avg_turn_minutes: 4 })).toThrow();
  });
  it("join: name, party, phone, area", () => {
    expect(queueJoinInputSchema.parse({ name: " Ana ", party: 2 }).name).toBe("Ana");
    expect(() => queueJoinInputSchema.parse({ name: "x".repeat(31), party: 2 })).toThrow();
    expect(() => queueJoinInputSchema.parse({ name: "Ana", party: 0 })).toThrow();
    expect(() => queueJoinInputSchema.parse({ name: "Ana", party: 2, phone: "(0721)" })).toThrow();
    expect(
      queueJoinInputSchema.parse({ name: "Ana", party: 2, phone: "0721 000 001", area_id: id }),
    ).toBeTruthy();
  });
  it("results", () => {
    const token = "0123456789abcdef0123456789abcdef";
    expect(queueJoinResultSchema.parse({ token, status: "waiting", joined_at: ts })).toBeTruthy();
    expect(queueAddResultSchema.parse({ id, status: "waiting", token })).toBeTruthy();
    expect(
      queueWriteResultSchema.parse({ id, status: "called", table_id: null, notification_ids: [] }),
    ).toBeTruthy();
    expect(
      queueStaffRowSchema.parse({
        id,
        name: "Ana",
        party: 2,
        phone: "+40721000001",
        area_id: null,
        source: "door",
        status: "waiting",
        rank: 1,
        sort_key: 3,
        table_id: null,
        table_label: null,
        joined_at: ts,
        called_at: null,
      }),
    ).toBeTruthy();
    expect(
      queueRealtimePayloadSchema.parse({
        id,
        action: "expired",
        status: "expired",
        table_id: null,
      }),
    ).toBeTruthy();
  });
  it("settings bounds are the column checks", () => {
    const ok = {
      accepting: true,
      max_waiting: 30,
      max_party: 8,
      avg_turn_minutes: 60,
      call_timeout_minutes: 10,
    };
    expect(updateQueueSettingsInputSchema.parse(ok)).toEqual(ok);
    expect(() => updateQueueSettingsInputSchema.parse({ ...ok, avg_turn_minutes: 4 })).toThrow();
    expect(() => updateQueueSettingsInputSchema.parse({ ...ok, max_party: 51 })).toThrow();
    expect(() =>
      updateQueueSettingsInputSchema.parse({ ...ok, call_timeout_minutes: 0 }),
    ).toThrow();
  });
});
