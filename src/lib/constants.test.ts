import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from './constants.js'

describe('apiFetch', () => {
  const fetchMock = vi.fn(async (_url: unknown, _init?: RequestInit) => {
    return new Response('{}')
  })
  const sent = () => new Headers(fetchMock.mock.calls[0]![1]!.headers)

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('chrome', {
      runtime: { getManifest: () => ({ version: '62' }) }
    })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("says which version and install it is, and keeps the request's own headers", async () => {
    await apiFetch('https://api.test/v1/version', {
      headers: { Authorization: 'Bearer x' }
    })

    expect(sent().get('X-Extension-Version')).toBe('62')
    expect(sent().get('X-Extension-Install')).toBe('manual')
    expect(sent().get('Authorization')).toBe('Bearer x')
  })

  it('says when it is the store copy', async () => {
    vi.stubEnv('WXT_STORE_BUILD', 'true')
    await apiFetch('https://api.test/v1/version')

    expect(sent().get('X-Extension-Install')).toBe('store')
  })
})
