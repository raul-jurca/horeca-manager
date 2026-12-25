import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  invite: vi.fn(),
  otp: vi.fn(),
  siteUrl: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/site-url", () => ({ siteUrl: m.siteUrl }));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({ auth: { admin: { inviteUserByEmail: m.invite } } }),
}));
vi.mock("@/lib/supabase/mailer", () => ({
  createMailerClient: () => ({ auth: { signInWithOtp: m.otp } }),
}));

import { sendInviteEmail } from "./invite-email";

const ID = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.siteUrl.mockReturnValue("https://example.com");
  m.invite.mockResolvedValue({ error: null });
  m.otp.mockResolvedValue({ error: null });
});

describe("sendInviteEmail", () => {
  it("sends Auth's invite email to a new person, linking to /invite/<id> on the site origin", async () => {
    expect(await sendInviteEmail("a@b.test", ID)).toBe(true);
    expect(m.invite).toHaveBeenCalledWith("a@b.test", {
      redirectTo: `https://example.com/invite/${ID}`,
    });
    expect(m.otp).not.toHaveBeenCalled();
  });

  it.each(["email_exists", "user_already_exists"])(
    "falls back to a sign-in link for an existing account (%s)",
    async (code) => {
      m.invite.mockResolvedValue({ error: { status: 422, code } });
      expect(await sendInviteEmail("a@b.test", ID)).toBe(true);
      expect(m.otp).toHaveBeenCalledWith({
        email: "a@b.test",
        options: { shouldCreateUser: false, emailRedirectTo: `https://example.com/invite/${ID}` },
      });
    },
  );

  it("is false when the sign-in link fails, when Auth fails otherwise, and when it throws", async () => {
    m.invite.mockResolvedValue({ error: { status: 422, code: "email_exists" } });
    m.otp.mockResolvedValue({ error: { status: 429, code: "over_email_send_rate_limit" } });
    expect(await sendInviteEmail("a@b.test", ID)).toBe(false);
    m.invite.mockResolvedValue({ error: { status: 500, code: "unexpected_failure" } });
    expect(await sendInviteEmail("a@b.test", ID)).toBe(false);
    expect(m.otp).toHaveBeenCalledTimes(1);
    m.invite.mockRejectedValue(new Error("network"));
    expect(await sendInviteEmail("a@b.test", ID)).toBe(false);
  });

  it("is false when the site URL is not configured, without calling Auth", async () => {
    m.siteUrl.mockImplementation(() => {
      throw new Error("NEXT_PUBLIC_SITE_URL");
    });
    expect(await sendInviteEmail("a@b.test", ID)).toBe(false);
    expect(m.invite).not.toHaveBeenCalled();
  });

  it("never logs the address", async () => {
    m.invite.mockResolvedValue({ error: { status: 500, code: "x" } });
    await sendInviteEmail("secret@b.test", ID);
    m.invite.mockRejectedValue(new Error("secret@b.test failed"));
    await sendInviteEmail("secret@b.test", ID);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret@b.test");
  });
});
