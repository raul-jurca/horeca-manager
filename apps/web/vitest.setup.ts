import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Unmount rendered components after each test (no-op in node-environment tests).
afterEach(() => cleanup());
