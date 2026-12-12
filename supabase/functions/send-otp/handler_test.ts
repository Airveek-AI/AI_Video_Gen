import { deepStrictEqual, equal, match } from "node:assert/strict";
import { Webhook } from "npm:standardwebhooks@1.0.0";
import { createSendOtpHandler } from "./handler.ts";

const secret = btoa("airveek-test-secret-not-used-in-production");
const key = "test-brevo-key";
const config = {
  hookSecret: "v1,whsec_" + secret,
  brevoApiKey: key,
  templateId: 73,
  otpParam: "CODE",
};
const otp = "001234";

function signedRequest(
  action: string,
  options: { tamper?: boolean; expired?: boolean; token?: string } = {},
) {
  const body = JSON.stringify({
    user: { email: "qa@example.test", user_metadata: { notForwarded: true } },
    email_data: {
      email_action_type: action,
      token: options.token ?? otp,
      token_hash: "not-forwarded",
    },
  });
  const time = new Date(Date.now() - (options.expired ? 600_000 : 0));
  const id = "test-hook-event";
  return new Request("https://edge.example.test/send-otp", {
    method: "POST",
    body: options.tamper
      ? body.replace("qa@example.test", "other@example.test")
      : body,
    headers: {
      "webhook-id": id,
      "webhook-timestamp": String(Math.floor(time.getTime() / 1000)),
      "webhook-signature": new Webhook(secret).sign(id, time, body),
    },
  });
}

for (const action of ["signup", "magiclink"]) {
  Deno.test(`accepts signed ${action} and forwards only the OTP to the chosen template`, async () => {
    const handler = createSendOtpHandler(config, async (url, request) => {
      equal(url, "https://api.brevo.com/v3/smtp/email");
      equal(new Headers(request?.headers).get("api-key"), key);
      equal(request?.method, "POST");
      deepStrictEqual(JSON.parse(String(request?.body)), {
        templateId: 73,
        to: [{ email: "qa@example.test" }],
        params: { CODE: otp },
      });
      return Response.json({ messageId: "test-message" }, { status: 201 });
    });
    const response = await handler(signedRequest(action));
    equal(response.status, 200);
    deepStrictEqual(await response.json(), {});
  });
}

Deno.test("rejects unsigned, modified, expired, unsupported and malformed requests before sending", async () => {
  let calls = 0;
  const handler = createSendOtpHandler(config, async () => {
    calls++;
    return new Response(null, { status: 201 });
  });
  equal(
    (await handler(
      new Request("https://edge.example.test", { method: "POST", body: "{}" }),
    )).status,
    401,
  );
  equal((await handler(signedRequest("signup", { tamper: true }))).status, 401);
  equal(
    (await handler(signedRequest("signup", { expired: true }))).status,
    401,
  );
  equal((await handler(signedRequest("recovery"))).status, 400);
  equal(
    (await handler(signedRequest("signup", { token: "nope" }))).status,
    400,
  );
  equal((await handler(new Request("https://edge.example.test"))).status, 405);
  equal(calls, 0);
});

Deno.test("does not report success when delivery is rejected, unavailable, or not acknowledged", async () => {
  for (
    const send of [
      async () => Response.json({ message: otp }, { status: 400 }),
      async () => {
        throw new Error(otp);
      },
      async () => Response.json({}, { status: 201 }),
    ]
  ) {
    const response = await createSendOtpHandler(config, send)(
      signedRequest("magiclink"),
    );
    equal(response.status, 502);
    const message = await response.text();
    match(message, /Could not send verification email/);
    equal(message.includes(otp), false);
  }
});
