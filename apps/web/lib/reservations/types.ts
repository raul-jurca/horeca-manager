import type {
  AvailabilitySlot,
  FreeTable,
  Notification,
  NotificationTemplate,
  NotifyChannel,
  PlanErrorCode,
  PublicConfig,
  RateLimitedError,
  Reservation,
  ReservationErrorCode,
  ReservationLookup,
  ReservationSettings,
  TenantRole,
} from "@repo/shared";

/** Codes a client may see: the database codes (RS001-RS010, 42501, 22023), the plan guard, and `internal`. */
export type ReservationActionErrorCode =
  ReservationErrorCode | PlanErrorCode | "internal" | RateLimitedError["code"];

export type ReservationActionError = {
  code: ReservationActionErrorCode;
  /** Human text, safe to show. */
  message: string;
  /** The database's machine-readable reason: a slot reason, the field, the occupied table's label, ... */
  detail?: string;
  /** Only for `RATE_LIMITED` (spec 007 AC 11): the seconds until the limit's window ends. */
  retryAfterSeconds?: number;
};

/** Server Action result: expected failures are values, not exceptions. */
export type ReservationActionResult<T> =
  { ok: true; data: T } | { ok: false; error: ReservationActionError };

/** What a staff writer returns to the browser. Never the notification ids. */
export type StaffWriteData = {
  id: string;
  status: Reservation["status"];
  /** For `arrived`: the table to open. */
  table_id: string | null;
  starts_at: string;
  /**
   * Set when a message was queued and the server knows it will be held (demo, phone channel, no email
   * provider): the screen shows "Message not sent. Call the guest: <phone>".
   */
  messageNotSent: { phone: string } | null;
};

/** The guest create result: the token for the redirect to `/book/<token>`, never an id. */
export type GuestCreateData = { token: string; status: "booked" | "requested"; starts_at: string };

export type PublicBookingConfig = PublicConfig;
export type Availability = AvailabilitySlot[];

export type StaffReservationRow = Pick<
  Reservation,
  | "id"
  | "starts_at"
  | "ends_at"
  | "party"
  | "name"
  | "phone"
  | "email"
  | "notify_channel"
  | "note"
  | "status"
  | "table_id"
  | "source"
  | "erased_at"
>;

export type MessageRow = Pick<Notification, "id" | "attempts" | "last_error" | "created_at"> & {
  /** A reservation message (the queue's push rows are not listed with them). */
  reservation_id: string;
  channel: NotifyChannel;
  template: NotificationTemplate;
  /** `queued` or `sending` for more than 5 minutes is shown as `failed`. */
  status: Notification["status"];
  /** Set once the address was cleared (spec 007 AC 4): the list says "Address erased". */
  redacted_at: string | null;
  /** The booking's name and time, so the list reads without a second lookup. */
  reservation: Pick<Reservation, "name" | "starts_at" | "phone"> | null;
};

export type TableOption = { id: string; label: string; seats: number };

/** Everything the `/pos/reservations` screen needs for one day. */
export type StaffDaySnapshot = {
  tenantId: string;
  timezone: string;
  role: TenantRole;
  /** Local day shown, `YYYY-MM-DD`. */
  day: string;
  serverTime: string;
  reservations: StaffReservationRow[];
  toConfirm: StaffReservationRow[];
  messages: MessageRow[];
  settings: ReservationSettings;
  /** The tables to pick from: never an archived one. */
  tables: TableOption[];
  /** Archived tables (spec 006), kept only so a past booking still shows its table's label. */
  archivedTables: { id: string; label: string }[];
};

export type ReservedBadge = { tableId: string; startsAt: string };
export type PublicLookup = ReservationLookup;
export type StaffFreeTables = FreeTable[];
