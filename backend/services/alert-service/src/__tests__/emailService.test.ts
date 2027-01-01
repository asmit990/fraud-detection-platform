// Set email config BEFORE importing the module (env is read at import time).
process.env.EMAIL_USER = "sender@example.com";
process.env.EMAIL_PASS = "app-password";
process.env.EMAIL_TO = "soc@example.com";
process.env.EMAIL_RETRY_BASE_MS = "0"; // no real delay in tests

const sendMail = jest.fn();
const verify = jest.fn();

jest.mock("nodemailer", () => ({
  createTransport: jest.fn(() => ({ sendMail, verify })),
}));

import {
  sendFraudEmail,
  sendFraudNotification,
  verifyEmailConnection,
  buildHtml,
  buildText,
  buildSubject,
  escapeHtml,
} from "../services/emailService";
import { Alertmessage } from "../types";

const baseAlert: Alertmessage = {
  transaction_id: "txn-1",
  user_id: "user-1",
  amount: 4200,
  country: "NG",
  risk_score: 87,
  reasons: ["large amount", "geo anomaly"],
  severity: "HIGH",
  timestamp: "2026-07-06T00:00:00.000Z",
};

beforeEach(() => {
  sendMail.mockReset();
  verify.mockReset();
});

describe("sendFraudEmail", () => {
  it("sends an email and returns true on success", async () => {
    sendMail.mockResolvedValueOnce({ messageId: "1" });

    const ok = await sendFraudEmail(baseAlert);

    expect(ok).toBe(true);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const msg = sendMail.mock.calls[0][0];
    expect(msg.to).toBe("soc@example.com");
    expect(msg.from).toBe("sender@example.com");
    expect(msg.subject).toContain("txn-1");
    expect(msg.text).toContain("user-1");
    expect(msg.html).toContain("Fraud Alert");
  });

  it("retries and eventually succeeds", async () => {
    sendMail
      .mockRejectedValueOnce(new Error("smtp timeout"))
      .mockResolvedValueOnce({ messageId: "2" });

    const ok = await sendFraudEmail(baseAlert, { maxAttempts: 3 });

    expect(ok).toBe(true);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it("returns false (without throwing) after exhausting retries", async () => {
    sendMail.mockRejectedValue(new Error("smtp down"));

    const ok = await sendFraudEmail(baseAlert, { maxAttempts: 2 });

    expect(ok).toBe(false);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it("handles reasons provided as a plain string", async () => {
    sendMail.mockResolvedValueOnce({ messageId: "3" });

    const ok = await sendFraudEmail({ ...baseAlert, reasons: "velocity fraud" });

    expect(ok).toBe(true);
    expect(sendMail.mock.calls[0][0].text).toContain("velocity fraud");
  });
});

describe("verifyEmailConnection", () => {
  it("returns true when verify resolves", async () => {
    verify.mockResolvedValueOnce(true);
    expect(await verifyEmailConnection()).toBe(true);
  });

  it("returns false when verify rejects", async () => {
    verify.mockRejectedValueOnce(new Error("bad creds"));
    expect(await verifyEmailConnection()).toBe(false);
  });
});

describe("template builders", () => {
  it("escapes HTML in user-controlled fields (injection guard)", () => {
    const html = buildHtml({
      ...baseAlert,
      country: '<script>alert(1)</script>',
      user_id: 'a"b',
    });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&quot;");
  });

  it("escapeHtml handles all special characters", () => {
    expect(escapeHtml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#39;");
  });

  it("plaintext body includes the key alert fields", () => {
    const text = buildText(baseAlert);
    expect(text).toContain("txn-1");
    expect(text).toContain("87");
    expect(text).toContain("large amount, geo anomaly");
  });

  it("subject reflects severity", () => {
    expect(buildSubject(baseAlert)).toContain("HIGH");
  });
});

describe("sendFraudNotification", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.SLACK_WEBHOOK_URL;
    delete process.env.DISCORD_WEBHOOK_URL;
  });

  it("does nothing when no webhook URLs are configured", async () => {
    global.fetch = jest.fn();
    await sendFraudNotification(baseAlert);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("posts formatted alerts to Slack and Discord webhooks", async () => {
    process.env.SLACK_WEBHOOK_URL = "https://hooks.slack.test/123";
    process.env.DISCORD_WEBHOOK_URL = "https://discord.test/api/webhooks/456";
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 });

    await sendFraudNotification(baseAlert);

    expect(global.fetch).toHaveBeenCalledTimes(2);
    const slackBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
    const discordBody = JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body);
    expect(slackBody.text).toContain("txn-1");
    expect(discordBody.content).toContain("geo anomaly");
  });

  it("supports FraudAlert shape and never throws on webhook failures", async () => {
    process.env.SLACK_WEBHOOK_URL = "https://hooks.slack.test/123";
    global.fetch = jest.fn().mockRejectedValueOnce(new Error("network down"));

    await expect(
      sendFraudNotification({
        rule: "velocity",
        severity: "CRITICAL",
        message: "Too many transactions",
        count: 9,
      })
    ).resolves.toBeUndefined();
  });
});
