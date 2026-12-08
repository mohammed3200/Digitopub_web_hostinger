/**
 * Node.js-runtime startup (#294): starts the in-process scheduler when
 * NOTIFY_INPROCESS_SCHEDULER=true. The GitHub scheduler stays as a backup and
 * shares the same job lock, so the two never send the same batch.
 */
import { isInProcessSchedulerEnabled, startInProcessScheduler } from "@/src/lib/scheduler/in-process"
import { SEND_JOB_NAME, runNotificationsSendJob } from "@/src/features/notifications/server/send-job"

export async function registerNode(): Promise<void> {
    if (!isInProcessSchedulerEnabled()) return
    startInProcessScheduler([
        // Lock window above the send run's 45 s time budget (SEND_RUN_TIME_BUDGET_MS).
        { name: SEND_JOB_NAME, everyMs: 60 * 1000, lockWindowMs: 55 * 1000, run: runNotificationsSendJob },
    ])
}
