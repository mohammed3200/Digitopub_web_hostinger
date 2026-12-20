import { describe, it, expect } from "vitest"

import { journalCanonicalSegment } from "@/src/lib/seo/journal-path"

// #311: the sitemap, the journal-page canonical, and the article-page canonical
// must all use the same journal path segment. This helper is that single source
// of precedence: ojs_path (slug) → ojs_id → numeric id.
describe("journalCanonicalSegment (#311)", () => {
  it("prefers the ojs_path slug", () => {
    expect(journalCanonicalSegment({ ojs_path: "ojbr", ojs_id: "2" }, 7n)).toBe("ojbr")
  })

  it("falls back to ojs_id when there is no slug", () => {
    expect(journalCanonicalSegment({ ojs_path: null, ojs_id: "2" }, 7n)).toBe("2")
    expect(journalCanonicalSegment({ ojs_id: "2" }, 7n)).toBe("2")
  })

  it("falls back to the numeric id when neither slug nor ojs_id is set", () => {
    expect(journalCanonicalSegment({ ojs_path: null, ojs_id: null }, 7n)).toBe("7")
    expect(journalCanonicalSegment({}, 42)).toBe("42")
    expect(journalCanonicalSegment({}, "13")).toBe("13")
  })

  it("treats an empty-string slug/id as absent, matching the article page's `journalUrlPath || id`", () => {
    expect(journalCanonicalSegment({ ojs_path: "", ojs_id: "2" }, 7n)).toBe("2")
    expect(journalCanonicalSegment({ ojs_path: "", ojs_id: "" }, 7n)).toBe("7")
  })
})
