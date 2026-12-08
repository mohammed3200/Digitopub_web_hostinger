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
    return { partial: result.remaining > 0, stats: { ...result } }
}
