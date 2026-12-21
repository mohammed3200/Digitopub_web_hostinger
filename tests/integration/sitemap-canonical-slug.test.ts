import { describe, it, expect, beforeEach, vi } from "vitest"

// #311: the sitemap must advertise the slug URL form that each page declares as
// its canonical (`/journals/ojbr/...`), not the numeric OJS id (`/journals/2/...`).
// Mock Prisma + the OJS issue services so we exercise only the URL-building path.

vi.mock("@/src/lib/db/config", () => ({
  prisma: { journal: { findMany: vi.fn() } },
}))

vi.mock("@/src/features/ojs/server/ojs-client", () => ({
  isOjsConfigured: vi.fn(() => true),
}))

vi.mock("@/src/features/journals/server/current-issue-service", () => ({
  fetchCurrentIssue: vi.fn(),
}))

vi.mock("@/src/features/journals/server/archive-issue-service", () => ({
  fetchArchiveIssues: vi.fn(),
  fetchIssueWithArticles: vi.fn(),
}))

import sitemap from "@/app/sitemap"
import { prisma } from "@/src/lib/db/config"
import { fetchCurrentIssue } from "@/src/features/journals/server/current-issue-service"
import {
  fetchArchiveIssues,
  fetchIssueWithArticles,
} from "@/src/features/journals/server/archive-issue-service"

describe("sitemap canonical URL form (#311)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("emits /journals/<slug>/articles/<id> (matching the page canonical), not the numeric id", async () => {
    vi.mocked(prisma.journal.findMany).mockResolvedValue([
      { id: 2n, ojs_id: "2", ojs_path: "ojbr", updated_at: new Date("2026-10-27") },
    ] as never)
    vi.mocked(fetchCurrentIssue).mockResolvedValue({
      issueId: 5,
      datePublished: "2026-10-27",
    } as never)
    vi.mocked(fetchArchiveIssues).mockResolvedValue([] as never)
    vi.mocked(fetchIssueWithArticles).mockResolvedValue({
      volume: 5,
      number: "2",
      datePublished: "2026-10-27",
      articles: [{ publicationId: 200086, datePublished: "2026-10-27" }],
    } as never)

    const urls = (await sitemap()).map((e) => e.url)

    expect(urls.some((u) => u.endsWith("/journals/ojbr/articles/200086"))).toBe(true)
    expect(urls.some((u) => u.endsWith("/journals/ojbr"))).toBe(true)
    expect(urls.some((u) => u.endsWith("/journals/2/articles/200086"))).toBe(false)
    expect(urls.some((u) => u.endsWith("/journals/2"))).toBe(false)
  })

  it("falls back to the numeric id when a journal has no slug or ojs_id", async () => {
    vi.mocked(prisma.journal.findMany).mockResolvedValue([
      { id: 9n, ojs_id: null, ojs_path: null, updated_at: new Date("2026-10-27") },
    ] as never)
    vi.mocked(fetchCurrentIssue).mockResolvedValue(null as never)
    vi.mocked(fetchArchiveIssues).mockResolvedValue([] as never)

    const urls = (await sitemap()).map((e) => e.url)

    expect(urls.some((u) => u.endsWith("/journals/9"))).toBe(true)
  })
})
