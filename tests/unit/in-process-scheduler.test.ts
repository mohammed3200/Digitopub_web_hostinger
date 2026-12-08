import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

const acquireJobLock = vi.fn()
const ledger: Array<{ job: string; trigger: string; status?: string }> = []
vi.mock("@/src/lib/cron-lock", () => ({ acquireJobLock: (...a: unknown[]) => acquireJobLock(...a) }))
vi.mock("@/src/features/ojs/server/sync-runs", () => ({
    withSyncRun: async (job: string, trigger: string, fn: () => Promise<{ status: string; result: unknown }>) => {
        const row: { job: string; trigger: string; status?: string } = { job, trigger }
        ledger.push(row)
        try {
            const out = await fn()
            row.status = out.status
            return out.result
        } catch (e) {
            row.status = "failed"
            throw e
        }
    },
}))

import { runScheduledJob, startInProcessScheduler, type ScheduledJob } from "@/src/lib/scheduler/in-process"

const job = (run: ScheduledJob["run"], name = "notifications_send"): ScheduledJob => ({ name, everyMs: 60_000, lockWindowMs: 55_000, run })

// #294: the in-process scheduler that replaces GitHub's sparse cron for the send queue.
describe("in-process scheduler (#294)", () => {
    beforeEach(() => {
        acquireJobLock.mockReset().mockResolvedValue(true)
        ledger.length = 0
        vi.spyOn(console, "error").mockImplementation(() => {})
        vi.spyOn(console, "info").mockImplementation(() => {})
    })
    afterEach(() => vi.restoreAllMocks())

    it("runs the job under the shared lock key and records it as a scheduler run", async () => {
        const run = vi.fn(async () => ({ partial: true, stats: { sent: 20 } }))
        expect(await runScheduledJob(job(run))).toBe("ran")
        expect(acquireJobLock).toHaveBeenCalledWith("notifications_send_lock", 55_000)
        expect(ledger).toEqual([{ job: "notifications_send", trigger: "scheduler", status: "partial" }])
    })

    it("skips without running when another process or the HTTP endpoint holds the lock", async () => {
        acquireJobLock.mockResolvedValue(false)
        const run = vi.fn()
        expect(await runScheduledJob(job(run))).toBe("locked")
        expect(run).not.toHaveBeenCalled()
        expect(ledger).toEqual([])
    })

    it("never throws: a failing run is logged and recorded as failed", async () => {
        expect(await runScheduledJob(job(async () => { throw new Error("SMTP down") }))).toBe("failed")
        expect(ledger[0].status).toBe("failed")
        expect(console.error).toHaveBeenCalled()
    })

    it("does not start a second run of the same job while one is still going", async () => {
        let release!: () => void
        const slow = job(() => new Promise((r) => { release = () => r({ partial: false, stats: {} }) }))
        const first = runScheduledJob(slow)
        await vi.waitFor(() => expect(release).toBeTypeOf("function"))
        expect(await runScheduledJob(slow)).toBe("busy")
        release()
        expect(await first).toBe("ran")
    })

    it("starts only when NOTIFY_INPROCESS_SCHEDULER=true, and only once per process", () => {
        vi.useFakeTimers()
        try {
            const run = vi.fn(async () => ({ partial: false, stats: {} }))
            delete process.env.NOTIFY_INPROCESS_SCHEDULER
            expect(startInProcessScheduler([job(run)])).toBe(false)
            process.env.NOTIFY_INPROCESS_SCHEDULER = "true"
            expect(startInProcessScheduler([job(run)])).toBe(true)
            expect(startInProcessScheduler([job(run)])).toBe(false)
            vi.advanceTimersByTime(60_000)
            expect(acquireJobLock).toHaveBeenCalledTimes(1)
        } finally {
            delete process.env.NOTIFY_INPROCESS_SCHEDULER
            vi.useRealTimers()
        }
    })
})
