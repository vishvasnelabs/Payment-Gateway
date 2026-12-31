import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { systemQuery } from "./db.js";

/**
 * Transactional mail.
 *
 * Requests never talk to a mail server: they write a row to `mail_outbox` and return. A transport
 * delivers it — today the `file` transport, which writes RFC-822 files into a local folder so the whole
 * signup/verify/invite flow can be exercised without credentials. When an SMTP/provider transport is
 * configured, it drains the same outbox; the endpoints do not change.
 */
export type MailTemplate = "verify_email" | "already_registered";

const outboxDir = (): string => process.env.MAIL_OUTBOX_DIR?.trim() || path.resolve(process.cwd(), ".mail-outbox");
const publicBase = (): string => (process.env.PUBLIC_BASE_URL?.trim() || "http://localhost:8787").replace(/\/+$/, "");
const fromAddress = (): string => process.env.MAIL_FROM?.trim() || "Nelabs <no-reply@nelabs.local>";

export const newToken = (): string => crypto.randomBytes(32).toString("base64url");
export const hashToken = (token: string): string => crypto.createHash("sha256").update(token).digest("hex");

export function verifyLink(token: string): string {
  return `${publicBase()}/verify?token=${encodeURIComponent(token)}`;
}

interface QueuedMail { to: string; subject: string; body: string; template: MailTemplate; vars?: Record<string, unknown> }

async function deliverFile(id: string, m: QueuedMail): Promise<boolean> {
  try {
    fs.mkdirSync(outboxDir(), { recursive: true });
    const file = path.join(outboxDir(), `${new Date().toISOString().replace(/[:.]/g, "-")}-${id}.eml`);
    const eml = [
      `From: ${fromAddress()}`,
      `To: ${m.to}`,
      `Subject: ${m.subject}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "",
      m.body,
      "",
    ].join("\r\n");
    fs.writeFileSync(file, eml, "utf8");
    return true;
  } catch (e) {
    await systemQuery(`UPDATE mail_outbox SET last_error = $2, attempts = attempts + 1 WHERE id = $1`,
      [id, e instanceof Error ? e.message : String(e)]).catch(() => {});
    return false;
  }
}

/**
 * Queue one message and try to deliver it immediately through the configured transport. A delivery
 * failure never fails the caller: the row stays in the outbox for the worker/operator to drain.
 */
export async function queueMail(m: QueuedMail): Promise<{ id: string; delivered: boolean }> {
  const id = "mail_" + crypto.randomBytes(8).toString("hex");
  await systemQuery(
    `INSERT INTO mail_outbox (id, to_email, subject, body_text, template, vars) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [id, m.to, m.subject, m.body, m.template, JSON.stringify(m.vars ?? {})]);
  const delivered = await deliverFile(id, m);
  if (delivered) {
    await systemQuery(`UPDATE mail_outbox SET sent_at = now() WHERE id = $1`, [id]);
  }
  return { id, delivered };
}

export function verifyEmailContent(name: string, link: string): { subject: string; body: string } {
  return {
    subject: "Verify your email for Nelabs",
    body: [
      `Hello ${name},`,
      "",
      "Confirm this email address to finish creating your Nelabs workspace:",
      link,
      "",
      "The link works once and expires in 24 hours. If you did not sign up, ignore this message.",
      "",
      "— Nelabs",
    ].join("\n"),
  };
}

export function alreadyRegisteredContent(link: string): { subject: string; body: string } {
  return {
    subject: "You already have a Nelabs account",
    body: [
      "Someone tried to sign up with this email address, but a Nelabs account already exists for it.",
      "",
      `Sign in instead: ${publicBase()}/login`,
      "",
      "Forgotten your password? Ask your workspace owner or admin to reset it. If this wasn't you, ignore this message.",
      "",
      "— Nelabs",
    ].join("\n"),
  };
}

/** Used by tests and the local demo to read the most recent mail for an address without an inbox. */
export async function outboxFor(email: string, limit = 3): Promise<Array<{ id: string; subject: string; body_text: string; sent_at: string | null }>> {
  const rows = await systemQuery<{ id: string; subject: string; body_text: string; sent_at: string | null }>(
    `SELECT id, subject, body_text, sent_at FROM mail_outbox WHERE lower(to_email) = lower($1) ORDER BY created_at DESC LIMIT $2`,
    [email, limit]);
  return rows;
}
