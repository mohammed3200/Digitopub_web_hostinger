import { describe, it, expect, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { escapeHtml, renderHtmlTemplate, renderTemplate } from "@/src/lib/email/renderer"
import { classifySmtpError } from "@/src/lib/email/notification-transport"
import { computeBudget } from "@/src/features/notifications/server/send-service"
import { MAX_SEND_ATTEMPTS, retryDelayMs } from "@/src/features/notifications/server/config"
import { buildArticles, buildToc, RAW_BLOCK_VARIABLES } from "@/src/features/notifications/server/render-blocks"

describe("renderHtmlTemplate", () => {
    it("escapes {{var}} by default", () => {
        expect(renderHtmlTemplate("<p>{{t}}</p>", { t: `<script>x</script> & "q"` }))
            .toBe("<p>&lt;script&gt;x&lt;/script&gt; &amp; &quot;q&quot;</p>")
    })

    it("allows raw {{{var}}} only for allow-listed names", () => {
        const vars = { toc_html: "<table></table>", name: "<b>Eve</b>" }
        expect(renderHtmlTemplate("{{{toc_html}}}|{{{name}}}", vars, RAW_BLOCK_VARIABLES))
            .toBe("<table></table>|&lt;b&gt;Eve&lt;/b&gt;")
    })

    it("leaves unknown placeholders untouched, and the plain renderer unchanged", () => {
        expect(renderHtmlTemplate("{{missing}}", {})).toBe("{{missing}}")
        expect(renderTemplate("Hi {{n}} & co", { n: "<A>" })).toBe("Hi <A> & co")
        expect(escapeHtml("'")).toBe("&#39;")
    })
})

describe("computeBudget", () => {
    const limits = { perRun: 10, perHour: 60, perDay: 300 }
    it("takes the tightest of per-run, hourly and daily remaining", () => {
        expect(computeBudget(limits, 0, 0)).toBe(10)
        expect(computeBudget(limits, 55, 55)).toBe(5)
        expect(computeBudget(limits, 0, 296)).toBe(4)
        expect(computeBudget(limits, 70, 0)).toBe(0)
    })
})

describe("classifySmtpError", () => {
    const c = (responseCode: number, message: string) => classifySmtpError({ responseCode, message })

    it("keeps the error text with its code, and treats connection errors as temporary", () => {
        expect(c(550, "No such user")).toEqual({ permanent: true, throttled: false, error: "550 No such user" })
        expect(classifySmtpError({ code: "ECONNRESET" })).toEqual({ permanent: false, throttled: false, error: "ECONNRESET" })
    })

    // #294: only a reply about the recipient's address is a hard bounce.
    it.each([
        [550, "No such user"],
        [550, "5.1.1 <r@example.org>: Recipient address rejected: User unknown"],
        [550, "5.1.10 Recipient address rejected"],
        [553, "5.1.3 Invalid recipient address syntax"],
        [550, "5.2.1 The email account that you tried to reach is disabled"],
    ])("%i %s is a hard bounce", (code, message) => {
        expect(c(code, message)).toMatchObject({ permanent: true, throttled: false })
    })

    it.each([
        [552, "5.2.2 Mailbox full, quota exceeded"],
        [550, "5.7.1 Message rejected as spam by Content Filtering"],
        [554, "5.7.1 Service unavailable; client host blocked using a policy"],
        [421, "Try later"],
        [451, "4.3.0 <r@example.org>: Temporary lookup failure"],
    ])("%i %s is temporary and leaves the subscriber alone", (code, message) => {
        expect(c(code, message)).toMatchObject({ permanent: false, throttled: false })
    })

    // Our own mailbox hit a sending limit: nothing is wrong with the recipient.
    it.each([
        [451, "4.7.1 Ratelimit exceeded for user"],
        [550, "5.4.6 Daily sending limit exceeded"],
        [421, "Too many messages, slow down"],
        [554, "Sending quota exceeded for this account"],
        // Hostinger's reply once it blocked our mailbox (2026-12-09).
        [554, "Message failed: 554 5.7.1 Outbound sending is disabled for this account"],
    ])("%i %s throttles the run", (code, message) => {
        expect(c(code, message)).toMatchObject({ permanent: false, throttled: true })
    })
})

describe("retry backoff (#294)", () => {
    it("waits 10 min, 1 h, 4 h and 12 h between the 5 attempts", () => {
        const MIN = 60_000
        expect(MAX_SEND_ATTEMPTS).toBe(5)
        expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([10 * MIN, 60 * MIN, 240 * MIN, 720 * MIN])
        expect(retryDelayMs(0)).toBe(0)
    })
})

describe("render blocks", () => {
    const a = {
        title: `Aligners <b>& retention</b>`, authors: [{ name: "Ada <Lovelace>" }], doi: "10.1/x", section: "Research",
        is_open_access: true, url: "javascript:alert(1)",
    }
    it("escapes OJS values and neutralises non-http links in the TOC", () => {
        const toc = buildToc({ title: null, volume: 1, number: "1", year: 2026, cover_url: null, journal_title: "J", journal_issn: null, journal_id: null, url: "https://x", articles: [a] })
        expect(toc.html).toContain("Aligners &lt;b&gt;&amp; retention&lt;/b&gt;")
        expect(toc.html).toContain("Ada &lt;Lovelace&gt;")
        expect(toc.html).toContain('href="#"')
        expect(toc.html).not.toContain("<b>")
        expect(toc.text).toContain("RESEARCH")
    })

    it("groups digest articles by discipline", () => {
        const snap = { ...a, url: "https://x/a", abstract_excerpt: "Short.", keywords: [], section_id: null, journal_title: "J", journal_id: null, issue_id: null, publication_id: 1 }
        const out = buildArticles([{ snapshot: snap, disciplineName: "Orthodontics" }, { snapshot: snap, disciplineName: null }])
        expect(out.html).toContain("Orthodontics")
        expect(out.html).toContain("Other research")
        expect(out.text).toContain("Short.")
    })
})

describe("notification SMTP config", () => {
    it("falls back to SMTP_* when NOTIFY_SMTP_* is blank", async () => {
        const { isNotificationSmtpConfigured, notificationFromAddress } = await import("@/src/lib/email/notification-transport")
        const saved = { ...process.env }
        Object.assign(process.env, {
            NOTIFY_SMTP_HOST: "", NOTIFY_SMTP_USER: "", NOTIFY_SMTP_PASSWORD: "", NOTIFY_SMTP_FROM_EMAIL: "",
            SMTP_HOST: "smtp.example.org", SMTP_USER: "u@example.org", SMTP_PASSWORD: "p", NOTIFY_FROM_NAME: 'Alerts "x"',
        })
        try {
            expect(isNotificationSmtpConfigured()).toBe(true)
            expect(notificationFromAddress()).toBe('"Alerts x" <u@example.org>')
        } finally {
            process.env = saved
        }
    })
})
