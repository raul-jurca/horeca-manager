import type { TenantRole } from "@repo/shared";

/** The log and the order timeline are for owners and managers only (spec 006 amendment 1 AC 1, 8). Kept apart from the
 * rest of the helpers so the POS bill (a client component) imports nothing else. */
export const ACTIVITY_ROLES: readonly TenantRole[] = ["owner", "manager"];
export const canViewActivity = (role: TenantRole): boolean => ACTIVITY_ROLES.includes(role);

/** Tenant-relative path of an order's timeline. The id is the order's uuid. */
export const orderTimelinePath = (orderId: string): string => `/manage/activity/orders/${orderId}`;
