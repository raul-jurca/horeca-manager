import { describe, expect, it } from "vitest";
import { STALE_OUTBOX_MS, displayOutboxStatus, isUnsent, reservedBadges } from "./outbox";
import { localDayBounds, localDayString } from "./day";

const NOW = Date.parse("2027-01-10T12:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("displayOutboxStatus", () => {
  it("shows queued and sending rows older than 5 minutes as failed", () => {
    expect(
      displayOutboxStatus({ status: "queued", created_at: ago(STALE_OUTBOX_MS + 1) }, NOW),
    ).toBe("failed");
    expect(
      displayOutboxStatus(
        { status: "sending", created_at: ago(60 * 60_000), updated_at: ago(STALE_OUTBOX_MS + 1) },
        NOW,
      ),
    ).toBe("failed");
  });
  it("keeps a fresh queued row, and a sending row claimed just now", () => {
    expect(displayOutboxStatus({ status: "queued", created_at: ago(STALE_OUTBOX_MS) }, NOW)).toBe(
      "queued",
    );
    expect(
      displayOutboxStatus(
        { status: "sending", created_at: ago(60 * 60_000), updated_at: ago(1000) },
        NOW,
      ),
    ).toBe("sending");
  });
  it("leaves held, failed and sent alone", () => {
    for (const status of ["held", "failed", "sent"] as const) {
      expect(displayOutboxStatus({ status, created_at: ago(99 * 3600_000) }, NOW)).toBe(status);
    }
  });
  it("isUnsent excludes sent only", () => {
    expect(["queued", "sending", "held", "failed"].every((s) => isUnsent(s as never))).toBe(true);
    expect(isUnsent("sent")).toBe(false);
  });
});

describe("reservedBadges", () => {
  const b = (table_id: string | null, startMin: number, lenMin = 120) => ({
    table_id,
    starts_at: new Date(NOW + startMin * 60_000).toISOString(),
    ends_at: new Date(NOW + (startMin + lenMin) * 60_000).toISOString(),
  });
  it("badges a table whose booking starts within the duration", () => {
    expect([...reservedBadges([b("t1", 90)], NOW, 120).keys()]).toEqual(["t1"]);
    expect(reservedBadges([b("t1", 120)], NOW, 120).has("t1")).toBe(true);
  });
  it("ignores a booking further away, one already over, and one without a table", () => {
    expect(reservedBadges([b("t1", 121)], NOW, 120).size).toBe(0);
    expect(reservedBadges([b("t1", -180)], NOW, 120).size).toBe(0);
    expect(reservedBadges([b(null, 30)], NOW, 120).size).toBe(0);
  });
  it("keeps a late guest's table badged and the earliest start per table", () => {
    const m = reservedBadges([b("t1", 60), b("t1", -10)], NOW, 120);
    expect(m.get("t1")).toBe(new Date(NOW - 10 * 60_000).toISOString());
  });
  it("is empty without bookings", () => {
    expect(reservedBadges([], NOW, 120).size).toBe(0);
  });
});

describe("local day", () => {
  it("names the day in the tenant's zone across midnight", () => {
    // 22:30Z on 9 Jan is 00:30 on 10 Jan in Bucharest
    expect(localDayString(Date.parse("2027-01-09T22:30:00Z"), "Europe/Bucharest")).toBe(
      "2027-01-10",
    );
    expect(localDayString(Date.parse("2027-01-09T21:30:00Z"), "Europe/Bucharest")).toBe(
      "2027-01-09",
    );
  });
  it("bounds a normal day and both DST days of Europe/Bucharest", () => {
    expect(localDayBounds("2027-01-10", "Europe/Bucharest")).toEqual({
      from: "2027-01-09T22:00:00.000Z",
      to: "2027-01-10T22:00:00.000Z",
    });
    const spring = localDayBounds("2027-03-28", "Europe/Bucharest"); // 23 hours
    expect((Date.parse(spring.to) - Date.parse(spring.from)) / 3_600_000).toBe(23);
    const autumn = localDayBounds("2027-10-31", "Europe/Bucharest"); // 25 hours
    expect((Date.parse(autumn.to) - Date.parse(autumn.from)) / 3_600_000).toBe(25);
  });
  it("rejects an impossible day", () => {
    expect(() => localDayBounds("2027-02-30", "Europe/Bucharest")).toThrow();
  });
});
