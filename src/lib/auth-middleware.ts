import { getSession } from "@/src/lib/db/auth"
import { currentSessionVersion } from "@/src/lib/db/users"
import { createMiddleware } from "hono/factory"
import type { Context, Next } from "hono"
import type { User } from "@/src/lib/db/auth-edge"

/**
 * Reject a session whose JWT was invalidated server-side (#303). Only engages
 * when the token carries a session_version: legacy tokens issued before the
 * field existed skip this check and lapse within the 24h token lifetime.
 */
async function sessionRevoked(session: User): Promise<boolean> {
    if (session.session_version === undefined) return false
    const current = await currentSessionVersion(session.id)
    return current === null || current !== session.session_version
}

/**
 * Middleware that requires a valid authenticated session.
 * Returns 401 if no valid JWT session is found.
 */
export const requireAuth = createMiddleware(async (c: Context, next: Next) => {
    const session = await getSession()

    if (!session) {
        return c.json({ success: false, error: "Unauthorized" }, 401)
    }

    if (await sessionRevoked(session)) {
        return c.json({ success: false, error: "Session expired. Please sign in again." }, 401)
    }

    // Store session in context for downstream handlers
    c.set("session", session)
    await next()
})

/**
 * Middleware that requires the user to have the "admin" role.
 * Returns 401 if not authenticated, 403 if not an admin.
 */
export const requireAdmin = createMiddleware(async (c: Context, next: Next) => {
    const session = await getSession()

    if (!session) {
        return c.json({ success: false, error: "Unauthorized" }, 401)
    }

    if (session.role !== "admin" && session.role !== "superadmin") {
        return c.json({ success: false, error: "Forbidden: administrative access required" }, 403)
    }

    if (await sessionRevoked(session)) {
        return c.json({ success: false, error: "Session expired. Please sign in again." }, 401)
    }

    c.set("session", session)
    await next()
})

/**
 * Middleware that requires the user to have one of the specified roles.
 */
export function requireRole(...roles: string[]) {
    return createMiddleware(async (c: Context, next: Next) => {
        const session = await getSession()

        if (!session) {
            return c.json({ success: false, error: "Unauthorized" }, 401)
        }

        if (!roles.includes(session.role)) {
            return c.json(
                { success: false, error: `Forbidden: requires one of [${roles.join(", ")}] role` },
                403
            )
        }

        if (await sessionRevoked(session)) {
            return c.json({ success: false, error: "Session expired. Please sign in again." }, 401)
        }

        c.set("session", session)
        await next()
    })
}
