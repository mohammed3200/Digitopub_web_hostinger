import { describe, it, expect, vi, beforeEach } from 'vitest'

// ════════════════════════════════════════
// #303 — admin JWTs carry a session_version snapshot; the server-side auth
// guards reject a token whose version no longer matches the AdminUser row
// (e.g. after a password reset bumps it). Legacy tokens issued before the
// field existed carry no session_version and must still pass.
// ════════════════════════════════════════

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('server-only', () => ({}))

let mockSession: Record<string, unknown> | null = null
vi.mock('@/src/lib/db/auth', () => ({
  getSession: vi.fn(() => mockSession),
}))

let mockCurrentVersion: number | null = 0
vi.mock('@/src/lib/db/users', () => ({
  currentSessionVersion: vi.fn(async () => mockCurrentVersion),
}))

import { Hono } from 'hono'
import { requireAdmin } from '@/src/lib/auth-middleware'
import { currentSessionVersion } from '@/src/lib/db/users'

const currentSessionVersionMock = vi.mocked(currentSessionVersion)

function createApp() {
  const app = new Hono()
  app.get('/admin-only', requireAdmin, (c) => c.json({ success: true }))
  return app
}

const ADMIN = { id: '7', email: 'admin@example.com', full_name: 'Admin', role: 'admin' }

describe('admin session revocation (#303)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSession = null
    mockCurrentVersion = 0
  })

  it('allows a request whose token session_version matches the DB', async () => {
    mockSession = { ...ADMIN, session_version: 5 }
    mockCurrentVersion = 5

    const res = await createApp().request('/admin-only')

    expect(res.status).toBe(200)
    expect(currentSessionVersionMock).toHaveBeenCalledWith('7')
  })

  it('rejects a token whose session_version is older than the DB (post-reset)', async () => {
    mockSession = { ...ADMIN, session_version: 5 }
    mockCurrentVersion = 6 // reset-password bumped it

    const res = await createApp().request('/admin-only')

    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.success).toBe(false)
  })

  it('rejects a token when the admin row no longer exists', async () => {
    mockSession = { ...ADMIN, session_version: 5 }
    mockCurrentVersion = null // row deleted

    const res = await createApp().request('/admin-only')

    expect(res.status).toBe(401)
  })

  it('skips the DB check for a legacy token that carries no session_version', async () => {
    mockSession = { ...ADMIN } // no session_version field

    const res = await createApp().request('/admin-only')

    expect(res.status).toBe(200)
    expect(currentSessionVersionMock).not.toHaveBeenCalled()
  })
})
