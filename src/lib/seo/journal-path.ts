/**
 * The journal path segment used in every canonical digitopub URL
 * (`/journals/<segment>/...`). Preference order: the OJS `url_path` slug
 * (e.g. "ojbr"), then the OJS numeric id, then the Prisma numeric id as a
 * last resort.
 *
 * This MUST match what the article page emits as its canonical — it builds
 * the path from `article.journalUrlPath`, which is the OJS `url_path`
 * (mirrored into `Journal.ojs_path`). Keeping the sitemap, the journal-page
 * canonical, and the article-page canonical on the same segment is the point
 * of this helper (see #311): a sitemap that advertises a different URL form
 * than the page's own canonical is a Google Scholar risk factor.
 *
 * Truthiness (not `??`) is deliberate: an empty-string slug falls through to
 * the next option, mirroring the article page's `journalUrlPath || id`.
 */
export function journalCanonicalSegment(
  journal: { ojs_path?: string | null; ojs_id?: string | null },
  fallback: string | number | bigint
): string {
  return journal.ojs_path || journal.ojs_id || String(fallback)
}
