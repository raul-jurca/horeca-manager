import type { TenantRole } from "@repo/shared";

export * from "./describe";
export * from "./filters";
export * from "./format";
export * from "./labels";

/** The log and the order timeline are for owners and managers only (spec 006 amendment 1 AC 1, 8). */
export const ACTIVITY_ROLES: readonly TenantRole[] = ["owner", "manager"];
export const canViewActivity = (role: TenantRole): boolean => ACTIVITY_ROLES.includes(role);

/** Tenant-relative path of an order's timeline. The id is the order's uuid. */
export const orderTimelinePath = (orderId: string): string => `/manage/activity/orders/${orderId}`;
