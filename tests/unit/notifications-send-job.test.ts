import { beforeEach, describe, expect, it, vi } from "vitest"

const runSendBatch = vi.fn()

vi.mock("@/src/features/notifications/server/send-service", () => ({ runSendBatch: (...a: unknown[]) => runSendBatch(...a) }))
vi.mock("@/src/features/notifications/server/config", () => ({ isNotificationsEnabled: () => true }))
vi.mock("@/src/lib/email/notification-transport", () => ({ getNotificationTransport: () => ({}) }))

import { runNotificationsSendJob } from "@/src/features/notifications/server/send-job"

const base = { budget: 20, sent: 20, failed: 0, retried: 0, skipped: 0, remaining: 0, completed_campaigns: [], promoted: 0, throttled: false, timed_out: false }

describe("runNotificationsSendJob status (#296)", () => {
    beforeEach(() => runSendBatch.mockReset())

    it("is a success when it used its budget and messages are still queued", async () => {
        runSendBatch.mockResolvedValue({ ...base, remaining: 2341 })
        const r = await runNotificationsSendJob()
        expect(r.partial).toBe(false)
        expect(r.stats.remaining).toBe(2341)
    })

    it("is a success when the hourly budget is already spent", async () => {
        runSendBatch.mockResolvedValue({ ...base, budget: 0, sent: 0, remaining: 2341 })
        expect((await runNotificationsSendJob()).partial).toBe(false)
    })

    it("is partial when the mailbox's sending limit stopped the run", async () => {
        runSendBatch.mockResolvedValue({ ...base, sent: 4, remaining: 2337, throttled: true })
        expect((await runNotificationsSendJob()).partial).toBe(true)
    })

    it("is partial when the run hit its time budget", async () => {
        runSendBatch.mockResolvedValue({ ...base, sent: 9, remaining: 2332, timed_out: true })
        expect((await runNotificationsSendJob()).partial).toBe(true)
    })
})
