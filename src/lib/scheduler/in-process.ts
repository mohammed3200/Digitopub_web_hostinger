/**
 * In-process scheduler (#294). GitHub's scheduled workflows fire far less
 * often than asked (the every-5-minutes send job ran about 3 times a day), so the
 * long-running Next.js server ticks its own jobs. Each tick goes through the
 * same DB job lock and sync_runs ledger as the HTTP cron endpoints, so a
 * second server process or a GitHub call at the same moment is harmless
 * (one of them gets the lock, the other skips).
 *
 * Started from instrumentation.ts when NOTIFY_INPROCESS_SCHEDULER=true.
 */

import { acquireJobLock } from "@/src/lib/cron-lock"
import { withSyncRun } from "@/src/features/ojs/server/sync-runs"

export interface ScheduledJob {
    /** sync_runs job name; the lock key is `${name}_lock`, shared with the HTTP endpoint. */
    name: string
    everyMs: number
    /** Must be longer than the job's longest run, so two runs never overlap. */
    lockWindowMs: number
    run: () => Promise<{ partial: boolean; stats: Record<string, unknown> }>
}

export type TickOutcome = "ran" | "locked" | "busy" | "failed"

const running = new Set<string>()

/** One tick of one job. Never throws: a failed run is logged and recorded in sync_runs. */
export async function runScheduledJob(job: ScheduledJob): Promise<TickOutcome> {
    if (running.has(job.name)) return "busy"
    running.add(job.name)
    try {
        if (!(await acquireJobLock(`${job.name}_lock`, job.lockWindowMs))) return "locked"
        await withSyncRun(job.name, "scheduler", async () => {
            const { partial, stats } = await job.run()
            return { status: partial ? ("partial" as const) : ("success" as const), stats, result: null }
        })
        return "ran"
    } catch (error) {
        console.error(`[scheduler] ${job.name} failed:`, error instanceof Error ? error.message : error)
        return "failed"
    } finally {
        running.delete(job.name)
    }
}

const STARTED = Symbol.for("digitopub.inProcessScheduler")
type GlobalWithFlag = typeof globalThis & { [STARTED]?: boolean }

/** True when NOTIFY_INPROCESS_SCHEDULER=true. */
export function isInProcessSchedulerEnabled(): boolean {
    return process.env.NOTIFY_INPROCESS_SCHEDULER === "true"
}

/**
 * Starts one interval per job, once per process (dev reloads re-run
 * instrumentation). Returns false when disabled or already started.
 */
export function startInProcessScheduler(jobs: ScheduledJob[]): boolean {
    const g = globalThis as GlobalWithFlag
    if (!isInProcessSchedulerEnabled() || g[STARTED]) return false
    g[STARTED] = true
    for (const job of jobs) {
        const timer = setInterval(() => { void runScheduledJob(job) }, job.everyMs)
        // Never keep the process alive just for the scheduler.
        timer.unref?.()
    }
    console.info(`[scheduler] started: ${jobs.map((j) => `${j.name} every ${Math.round(j.everyMs / 1000)}s`).join(", ")}`)
    return true
}
