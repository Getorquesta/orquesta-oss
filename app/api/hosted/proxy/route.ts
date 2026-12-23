import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'

/**
 * POST /api/hosted/proxy
 *
 * Server-side proxy to hosted Orquesta APIs. Avoids CORS issues when the
 * browser calls getorquesta.com from localhost.
 *
 * Body: { url: string, token: string, method?: string, body?: object }
 * Returns: proxied JSON response
 */
export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const payload = await request.json() as {
      url?: string
      token?: string
      method?: string
      body?: Record<string, unknown>
    }

    if (!payload.url || !payload.token) {
      return NextResponse.json({ error: 'url and token are required' }, { status: 400 })
    }

    // Only allow proxying to known Orquesta domains (security: prevent SSRF)
    const parsed = new URL(payload.url)
    const allowedHosts = ['getorquesta.com', 'ws.getorquesta.com']
    if (parsed.protocol !== 'https:' || parsed.port || !allowedHosts.some(h => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`))) {
      return NextResponse.json({ error: 'Host not allowed' }, { status: 403 })
    }

    const method = payload.method || 'GET'
    const fetchOpts: RequestInit = {
      method,
      // The token must not follow a redirect to another host.
      redirect: 'manual',
      headers: {
        'Authorization': `Bearer ${payload.token}`,
        'Content-Type': 'application/json',
      },
    }

    // Include body for non-GET requests
    if (method !== 'GET' && payload.body) {
      fetchOpts.body = JSON.stringify(payload.body)
    }

    const res = await fetch(payload.url, fetchOpts)
    if (res.status >= 300 && res.status < 400) {
      return NextResponse.json({ error: 'Unexpected redirect' }, { status: 502 })
    }
    const data = await res.json().catch(() => ({}))

    return NextResponse.json(data, { status: res.status })
  } catch (error) {
    console.error('[hosted/proxy] error:', error)
    return NextResponse.json({ error: 'Proxy request failed' }, { status: 502 })
  }
}
