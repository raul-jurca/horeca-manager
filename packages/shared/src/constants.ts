import { z } from "zod";

/** Subdomains that can never be a tenant slug. */
export const RESERVED_SUBDOMAINS = ["www", "dashboard", "api", "admin", "app"] as const;

export const reservedSubdomainSchema = z.enum(RESERVED_SUBDOMAINS);
