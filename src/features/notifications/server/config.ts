/** Runtime limits for the notifications feature, read from env with safe defaults. */

function positiveInt(raw: string | undefined, fallback: number): number {
    const n = raw ? Number.parseInt(raw, 10) : NaN
    return Number.isFinite(n) && n > 0 ? n : fallback
}

/** Max data rows per uploaded subscriber list (`NOTIFY_IMPORT_MAX_ROWS`, default 10,000). */
export function getImportMaxRows(): number {
    return positiveInt(process.env.NOTIFY_IMPORT_MAX_ROWS, 10_000)
}

/** Upload size limit in bytes (`MAX_FILE_SIZE_MB`, default 50, shared with other upload handlers). */
export function getImportMaxBytes(): number {
    return positiveInt(process.env.MAX_FILE_SIZE_MB, 50) * 1024 * 1024
}

/** Consent wording versions recorded on subscribers. Bump when the wording changes. */
export const CONSENT_VERSIONS = {
    import: "import-invite-v1",
    admin_manual: "admin-manual-v1",
    public_form: "public-form-v1",
    orcid_account: "orcid-account-v1",
} as const

export const SITE_NAME = "DigitoPub"

/** Absolute base URL for links in emails (`NEXT_PUBLIC_APP_URL`, no trailing slash). */
export function getAppBaseUrl(): string {
    return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "")
}

/** Unconfirmed (pending) subscribers are purged after this many days (#199). */
export const PENDING_SUBSCRIBER_RETENTION_DAYS = 90

/**
 * Kill switch (`NOTIFICATIONS_ENABLED`, default off). While off, detection,
 * digest and send crons do nothing; sign-up and admin pages still work.
 */
export function isNotificationsEnabled(): boolean {
    return process.env.NOTIFICATIONS_ENABLED === "true"
}

export interface SendLimits {
    perRun: number
    perHour: number
    perDay: number
}

/**
 * Throttle for the send cron (`NOTIFY_MAX_PER_RUN/HOUR/DAY`). Set the hour
 * and day values to about 80% of the hosting plan's SMTP limits (hPanel).
 */
export function getSendLimits(): SendLimits {
    return {
        perRun: positiveInt(process.env.NOTIFY_MAX_PER_RUN, 20),
        perHour: positiveInt(process.env.NOTIFY_MAX_PER_HOUR, 60),
        perDay: positiveInt(process.env.NOTIFY_MAX_PER_DAY, 300),
    }
}

/**
 * Retries for temporary SMTP failures (#294): 5 attempts, waiting 10 min,
 * 1 h, 4 h and 12 h after attempts 1-4, so a short outage on the receiving
 * side (e.g. "451 Temporary lookup failure") does not use up every attempt.
 */
export const MAX_SEND_ATTEMPTS = 5
const RETRY_DELAYS_MS = [10, 60, 240, 720].map((m) => m * 60 * 1000)

/** How long a delivery that has failed `attempts` times waits before its next try. */
export function retryDelayMs(attempts: number): number {
    if (attempts <= 0) return 0
    return RETRY_DELAYS_MS[Math.min(attempts, RETRY_DELAYS_MS.length) - 1]
}

/**
 * Longest a send run keeps sending (#294). Below every job-lock window used
 * for notifications_send (55 s in-process, 4 min over HTTP), so two runs never overlap.
 */
export const SEND_RUN_TIME_BUDGET_MS = 45 * 1000
