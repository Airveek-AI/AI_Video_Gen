import assert from "node:assert/strict";
import { test } from "node:test";

test("email auth is explicit when no provider is configured", async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const auth = await import("../app/_lib/email-auth.ts?unconfigured");
  assert.equal(auth.getEmailAuth(), undefined);
  assert.match((await auth.requestEmailCode("qa@example.test", "signup")).message, /No code was sent/);
});

test("OTP requests use the right account policy and validate responses", async (t) => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://auth.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  const requests = [];
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (resource, options) => {
    const path = new URL(String(resource)).pathname;
    const body = JSON.parse(options.body);
    requests.push({ path, body });
    if (path.endsWith("/verify")) {
      if (body.token === "001234") {
        return Response.json({
          access_token: "test-access-token",
          refresh_token: "test-refresh-token",
          expires_in: 3600,
          token_type: "bearer",
          user: { id: "test-user", email: body.email, aud: "authenticated" },
        });
      }
      return Response.json({ error_code: "otp_expired", msg: "expired" }, { status: 403 });
    }
    if (body.email === "rate-limited@example.test") {
      return Response.json({ code: "over_email_send_rate_limit", msg: "Please try again after 35 seconds." }, { status: 429 });
    }
    return Response.json({});
  };

  const auth = await import("../app/_lib/email-auth.ts?configured");
  assert.equal(await auth.requestEmailCode("qa@example.test", "signup"), null);
  assert.equal(await auth.requestEmailCode("qa@example.test", "login"), null);
  assert.equal(requests[0].path, "/auth/v1/otp");
  assert.equal(requests[0].body.create_user, true);
  assert.equal(requests[1].body.create_user, false);
  assert.equal((await auth.requestEmailCode("rate-limited@example.test", "login")).retryAfterSeconds, 35);
  assert.match((await auth.confirmEmailCode("qa@example.test", "123456")).message, /invalid or expired/i);
  assert.deepEqual(
    { path: requests[3].path, token: requests[3].body.token, type: requests[3].body.type },
    { path: "/auth/v1/verify", token: "123456", type: "email" },
  );
  assert.equal(await auth.confirmEmailCode("qa@example.test", "001234"), null);
  const { data } = await auth.getEmailAuth().auth.getSession();
  assert.equal(data.session?.user.email, "qa@example.test");
  await auth.getEmailAuth().auth.stopAutoRefresh();
});


test("cooldown survives reopening and keeps addresses independent", async () => {
  const { createOtpCooldowns, getOtpRetrySeconds, OTP_COOLDOWN_SECONDS } = await import("../app/_lib/otp-cooldown.ts");
  let time = 100000;
  const model = createOtpCooldowns(() => time);
  assert.equal(model.begin(" Test@example.test "), true);
  assert.equal(model.begin("test@example.test"), false);
  assert.equal(model.read("test@example.test").pending, true);
  assert.equal(OTP_COOLDOWN_SECONDS, 60);
  model.finish("test@example.test", OTP_COOLDOWN_SECONDS);
  time += 25_000;
  assert.deepEqual(model.read("TEST@example.test"), { pending: false, remaining: 35 });
  assert.equal(model.begin("test@example.test"), false);
  assert.equal(model.begin("other@example.test"), true);
  model.finish("other@example.test");
  time += 35_000;
  assert.equal(model.begin("test@example.test"), true);
  assert.equal(getOtpRetrySeconds("Email rate limit exceeded"), undefined);
});

test("code entry keeps leading zeroes and rejects letters and invalid lengths", async () => {
  const { applyCodeInput } = await import("../app/_lib/verification-code.ts");
  const blank = Array(8).fill("");
  assert.equal(applyCodeInput(blank, "a", 0), null);
  assert.equal(applyCodeInput(blank, "123456789", 0), null);
  assert.equal(applyCodeInput(blank, "12a34567", 0), null);
  assert.equal(applyCodeInput(blank, "12", 7), null);
  const first = applyCodeInput(blank, "0", 0);
  assert.equal(first.focus, 1);
  assert.equal(first.digits[0], "0");
  const paste = applyCodeInput(first.digits, "0123 4567", 4);
  assert.deepEqual(paste, { digits: [..."01234567"], focus: 7 });
  assert.deepEqual(applyCodeInput(paste.digits, "", 2).digits, ["0","1","","3","4","5","6","7"]);
  assert.deepEqual(blank, Array(8).fill(""));
});
