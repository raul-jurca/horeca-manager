import { z } from "zod";
import { tenantSlugSchema } from "./tenant";

/**
 * Sign-in form. `tenant` is the slug of the page the form is on (the server
 * re-resolves it and checks membership; it is never a tenant id). `next` is an
 * untrusted tenant-relative path: sanitise it with `safeNext` before use.
 */
export const signInSchema = z.object({
  email: z.email().max(320),
  password: z.string().min(1).max(200),
  tenant: tenantSlugSchema,
  next: z.string().max(2048).optional(),
});
export type SignInInput = z.infer<typeof signInSchema>;

/** The one-click accounts of the demo tenant (seeded as <role>@<slug>.demo). */
export const DEMO_ROLES = ["manager", "waiter", "kitchen", "host"] as const;

/** One-click demo login. The server maps (tenant, role) to a seeded user. */
export const demoSignInSchema = z.object({
  tenant: tenantSlugSchema,
  role: z.enum(DEMO_ROLES),
});
export type DemoSignInInput = z.infer<typeof demoSignInSchema>;
