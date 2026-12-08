/**
 * The notifications_send job body, shared by the HTTP cron endpoint
 * (cron-route.ts) and the in-process scheduler (instrumentation.ts, #294).
 * Callers own the job lock and the sync_runs ledger.
 */

import { getNotificationTransport } from "@/src/lib/email/notification-transport"

import { isNotificationsEnabled } from "./config"
import { runSendBatch } from "./send-service"

export const SEND_JOB_NAME = "notifications_send"

export const NOTIFICATIONS_DISABLED = { partial: false, stats: { skipped: true, reason: "NOTIFICATIONS_ENABLED is not true" } }

export async function runNotificationsSendJob(): Promise<{ partial: boolean; stats: Record<string, unknown> }> {
    if (!isNotificationsEnabled()) return NOTIFICATIONS_DISABLED
    const result = await runSendBatch(getNotificationTransport())
    // Messages left in the queue under the rate limit are normal, not a partial
    // run: the scheduler runs every minute, and counting them would flood the
    // failed-sync-runs alert (#296). Partial means the run was cut short.
    return { partial: result.throttled || result.timed_out, stats: { ...result } }
}
