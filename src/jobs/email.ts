import { Resend } from "resend";
import { redactValue } from "@/lib/redact";
import type { ClaimedMessage } from "./outbox";
import type { MessageSender } from "./coordinator";

/**
 * The outbox's email sender.
 *
 * Constructed lazily, per tick, never at module scope: a missing RESEND_API_KEY
 * must not throw during `next build`.
 */

export interface EmailPayload {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly from?: string;
}

function parsePayload(payload: unknown): EmailPayload {
  if (typeof payload !== "object" || payload === null) {
    throw new TypeError("email payload is not an object");
  }
  const o = payload as Record<string, unknown>;
  for (const key of ["to", "subject", "html", "text"]) {
    if (typeof o[key] !== "string" || (o[key] as string).length === 0) {
      // A malformed payload is permanent: retrying cannot make it well-formed.
      throw new TypeError(`email payload missing "${key}"`);
    }
  }
  return {
    to: o.to as string,
    subject: o.subject as string,
    html: o.html as string,
    text: o.text as string,
    from: typeof o.from === "string" ? o.from : undefined,
  };
}

export function isEmailConfigured(): boolean {
  return (process.env.RESEND_API_KEY ?? "").length > 0;
}

/**
 * Returns a sender, or null when email is not configured.
 *
 * Returning null rather than a sender that always fails is deliberate: an
 * unconfigured environment leaves messages `pending` instead of burning their
 * attempt budget and dead-lettering every login link before anyone notices the
 * key was missing.
 */
export function emailSender(): MessageSender | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  const defaultFrom = process.env.EMAIL_FROM ?? "Offerproof <no-reply@offerproof.com>";
  const client = new Resend(apiKey);

  return async (message: ClaimedMessage): Promise<void> => {
    if (message.kind !== "email") {
      throw Object.assign(new TypeError(`email sender received "${message.kind}"`), { status: 400 });
    }
    const payload = parsePayload(message.payload);
    const result = await client.emails.send({
      from: payload.from ?? defaultFrom,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      // Resend's own idempotency, layered on ours. Two senders that both got
      // the message through a lease race still produce one delivery.
      headers: { "X-Entity-Ref-ID": message.dedupeKey },
    });

    if (result.error) {
      // Surface the provider's status so classifyFailure can decide whether
      // this is worth retrying. The message body is redacted before it lands
      // anywhere, because a bounce reason quotes the recipient.
      throw Object.assign(new Error(String(result.error.message ?? "resend error")), {
        name: result.error.name ?? "ResendError",
        status: (result.error as { statusCode?: number }).statusCode ?? 502,
      });
    }
  };
}

/** Render the login email. Kept here so the route stays about HTTP. */
export function renderMagicLinkEmail(input: {
  readonly to: string;
  readonly url: string;
  readonly expiresInMinutes: number;
}): EmailPayload {
  const subject = "Your Offerproof sign-in link";
  const text = [
    "Sign in to Offerproof:",
    input.url,
    "",
    `This link works once and expires in ${input.expiresInMinutes} minutes.`,
    "If you did not request it, you can ignore this email.",
  ].join("\n");
  const html = [
    "<p>Sign in to Offerproof:</p>",
    `<p><a href="${escapeHtml(input.url)}">Sign in</a></p>`,
    `<p>This link works once and expires in ${input.expiresInMinutes} minutes.</p>`,
    "<p>If you did not request it, you can ignore this email.</p>",
  ].join("");
  return { to: input.to, subject, html, text };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Log helper: never let an email address or a link reach a log line. */
export function describeMessage(message: ClaimedMessage): unknown {
  return redactValue({ id: message.id, kind: message.kind, attempts: message.attempts });
}
