import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  kuboApi,
  setApiAccessToken,
  setApiSessionRefreshedHandler,
  setApiUnauthorizedHandler,
} from '../kuboApiClient';

const user = {
  id: 'user-1',
  email: 'user@example.com',
  fullName: 'Test User',
  systemRole: 'org_admin',
  orgId: 'org-1',
  isActive: true,
};

function tokenWithExpiry(expirySeconds: number): string {
  const payload = btoa(JSON.stringify({ exp: expirySeconds }))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `header.${payload}.signature`;
}

afterEach(() => {
  setApiAccessToken(null);
  setApiSessionRefreshedHandler(null);
  setApiUnauthorizedHandler(null);
  vi.unstubAllGlobals();
});

describe('Kubo API access-token refresh', () => {
  it('refreshes an expired cached token before requesting the protected endpoint', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const refreshedToken = tokenWithExpiry(nowSeconds + 3600);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return new Response(
          JSON.stringify({
            status: 'success',
            message: 'refreshed',
            data: { user, accessToken: refreshedToken },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ status: 'success', message: 'ok', data: { user } }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    setApiAccessToken(tokenWithExpiry(nowSeconds - 1));

    await expect(kuboApi.me()).resolves.toMatchObject({ data: { user } });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      '/api/v1/auth/refresh',
      '/api/v1/auth/me',
    ]);
  });

  it('does not send protected requests when no access token exists', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(kuboApi.listProjects()).rejects.toMatchObject({ httpStatus: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears a stale session without retrying its protected endpoint when refresh is rejected', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => new Response('{}', { status: 401 }));
    const onUnauthorized = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setApiAccessToken(tokenWithExpiry(Math.floor(Date.now() / 1000) - 1));
    setApiUnauthorizedHandler(onUnauthorized);

    await expect(kuboApi.me()).rejects.toMatchObject({ httpStatus: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/v1/auth/refresh');
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it('handles silent refresh 200 unauthenticated response cleanly without 401 console error', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response(
          JSON.stringify({
            status: 'success',
            message: 'Chưa có phiên đăng nhập hiệu lực',
            data: { authenticated: false, user: null, accessToken: null },
          }),
          { status: 200 }
        )
    );
    const onUnauthorized = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setApiAccessToken(tokenWithExpiry(Math.floor(Date.now() / 1000) - 1));
    setApiUnauthorizedHandler(onUnauthorized);

    await expect(kuboApi.me()).rejects.toMatchObject({ httpStatus: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });
});
