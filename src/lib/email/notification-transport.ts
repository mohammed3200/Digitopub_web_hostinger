/**
 * Transport for publication-alert mail (#201), separate from the
 * transactional transport in ./transport.ts so bulk volume runs through its
 * own mailbox and cannot affect OTP or admin email.
 *
 * v1 is the hosting provider's SMTP (pooled). The interface is the seam for
 * a later SES / Resend adapter: callers only see `send()` and its outcome.
 */

import "server-only"
import nodemailer from "nodemailer"
import type { Transporter } from "nodemailer"

import { cleanSenderName, defaultSenderName } from "./sender-display-name"

export interface NotificationMessage {
    to: string
    subject: string
    html: string
    text: string
    headers: Record<string, string>
    /** Display name for this message (e.g. a journal title). The address never changes. */
    fromName?: string | null
}

/**
 * `permanent`: the recipient's address is bad (suppress it). `throttled`: our
 * own mailbox hit a sending limit, so the caller should stop and try later.
 */
export type SendOutcome = { ok: true } | { ok: false; permanent: boolean; throttled?: boolean; error: string }

export interface NotificationTransport {
    send(message: NotificationMessage): Promise<SendOutcome>
}

const env = (name: string) => process.env[`NOTIFY_${name}`] || process.env[name] || ""

/** True when an SMTP host and credentials are available (NOTIFY_SMTP_* or the SMTP_* fallback). */
export function isNotificationSmtpConfigured(): boolean {
    return !!(env("SMTP_HOST") && env("SMTP_USER") && env("SMTP_PASSWORD"))
}

/**
 * The From header. Only the display name varies (per campaign, e.g. a journal
 * title); the address is always the alerts mailbox, so SPF, DKIM and DMARC
 * alignment never change.
 */
export function notificationFromAddress(name?: string | null): string {
    const address = env("SMTP_FROM_EMAIL") || env("SMTP_USER")
    const display = cleanSenderName(name) || defaultSenderName()
    return `"${display}" <${address}>`
}

/** Wording of a sender-side sending/rate limit (our mailbox, not the recipient). */
const SENDER_LIMIT = /rate ?limit|sending (limit|quota)|quota exceeded for|(daily|hourly|message) limit|limit exceeded|too many (messages|emails|mails|connections|recipients)|slow down|throttl|sending is (disabled|suspended|blocked)/i

/**
 * Classifies an SMTP failure (#294). Only a reply about the recipient's
 * address is a hard bounce: enhanced status 5.1.x or 5.2.1, or a bare 5xx
 * with no enhanced status. A full mailbox (x.2.2), a policy or spam refusal
 * (x.7.x) and every 4xx or connection error are temporary. A sending-limit
 * reply means our own mailbox is over its limit: `throttled`, never a bounce.
 */
export function classifySmtpError(err: unknown): { permanent: boolean; throttled: boolean; error: string } {
    const e = err as { responseCode?: number; message?: string; code?: string }
    const code = typeof e?.responseCode === "number" ? e.responseCode : null
    const message = (e?.message || e?.code || "Unknown SMTP error").slice(0, 500)
    const error = code ? `${code} ${message}` : message
    if (code === null) return { permanent: false, throttled: false, error }

    const enhanced = /\b([245])\.(\d{1,3})\.(\d{1,3})\b/.exec(message)
    const mailboxFull = enhanced?.[2] === "2" && enhanced[3] === "2"
    if (!mailboxFull && SENDER_LIMIT.test(message)) return { permanent: false, throttled: true, error }
    if (code < 500 || code >= 600) return { permanent: false, throttled: false, error }

    const permanent = enhanced
        ? enhanced[2] === "1" || (enhanced[2] === "2" && enhanced[3] === "1")
        : true
    return { permanent, throttled: false, error }
}

export class SmtpNotificationTransport implements NotificationTransport {
    private transporter: Transporter | null = null

    private get(): Transporter {
        if (this.transporter) return this.transporter
        const port = Number.parseInt(env("SMTP_PORT") || "587", 10)
        if (!Number.isFinite(port) || port < 1 || port > 65535) throw new Error(`Invalid notification SMTP port: ${env("SMTP_PORT")}`)
        // env() treats "" as unset, so a blank NOTIFY_SMTP_SECURE= falls back to SMTP_SECURE.
        const secureRaw = env("SMTP_SECURE") || undefined
        this.transporter = nodemailer.createTransport({
            pool: true,
            maxConnections: 2,
            maxMessages: 50,
            // A hung server must not outlast the send run's lock (#294); nodemailer's default socket timeout is 10 min.
            connectionTimeout: 15_000,
            greetingTimeout: 15_000,
            socketTimeout: 30_000,
            host: env("SMTP_HOST"),
            port,
            secure: secureRaw !== undefined ? secureRaw === "true" : port === 465,
            auth: { user: env("SMTP_USER"), pass: env("SMTP_PASSWORD") },
        })
        return this.transporter
    }

    async send(message: NotificationMessage): Promise<SendOutcome> {
        if (!isNotificationSmtpConfigured()) return { ok: false, permanent: false, error: "Notification SMTP not configured" }
        try {
            await this.get().sendMail({
                from: notificationFromAddress(message.fromName),
                to: message.to,
                subject: message.subject,
                html: message.html,
                text: message.text,
                headers: message.headers,
            })
            return { ok: true }
        } catch (err) {
            return { ok: false, ...classifySmtpError(err) }
        }
    }

    close() {
        this.transporter?.close()
        this.transporter = null
    }
}

let shared: SmtpNotificationTransport | null = null

export function getNotificationTransport(): NotificationTransport {
    shared ??= new SmtpNotificationTransport()
    return shared
}
