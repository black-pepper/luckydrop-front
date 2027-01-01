import { expect, type BrowserContext } from '@playwright/test';

const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const jwt = `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ sub: user.id, exp: 4102444800 })).toString('base64url')}.signature`;
const session = { access_token: jwt, refresh_token: 'fake-refresh', expires_at: 4102444800, expires_in: 3600, token_type: 'bearer', user };
type Options = { authenticated?: boolean; incomplete?: boolean; populated?: boolean; failUser?: boolean };

export async function mock(context: BrowserContext, options: Options = {}) {
  const unexpected: string[] = [];
  let profile = { name: options.incomplete ? null : '테스터', profileCompleted: !options.incomplete };
  let failUser = options.failUser;
  if (options.authenticated) await context.addInitScript(value => localStorage.setItem('sb-mock-auth-token', JSON.stringify(value)), session);
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === 'http://[::1]:4173') return route.continue();
    if (url.origin === 'https://fonts.googleapis.com' && url.pathname === '/css2') return route.fulfill({ contentType: 'text/css', body: '' });
    if (url.origin === 'https://api.mock.invalid') {
      let data: unknown;
      if (url.pathname === '/user') {
        if (failUser) { failUser = false; return route.fulfill({ status: 500, json: { success: false } }); }
        if (req.method() === 'PUT') profile = { name: req.postDataJSON().name, profileCompleted: true };
        data = profile;
      } else if (url.pathname === '/api/manage/contents') data = options.populated ? [{ code: 'event01', title: '테스트 콘텐츠', type: 'DRAW', createdAt: '2026-01-01T00:00:00Z' }] : [];
      else if (url.pathname === '/api/contents/event01') data = { code: 'event01', title: '테스트 행사', type: 'DRAW', createdAt: '2026-01-01T00:00:00Z' };
      else if (url.pathname === '/api/contents/event01/verify') data = { type: 'DRAW', detail: { name: '참여자', canDraw: false, remainingCount: 0, drawStatus: 'DRAWABLE' } };
      else if (url.pathname === '/api/contents/event01/draw/results') data = [{ drawResultId: 1, rewardName: '테스트 보상', drawNo: 1, drawnAt: '2026-01-01T00:00:00Z', delivered: false }];
      else if (url.pathname === '/api/contents/event01/draw/rewards') data = [];
      else { unexpected.push(`${req.method()} ${url.origin}${url.pathname}`); return route.abort(); }
      return route.fulfill({ json: { success: true, data } });
    }
    unexpected.push(`${req.method()} ${url.origin}${url.pathname}`);
    return route.abort();
  });
  return () => expect(unexpected, 'unexpected external requests').toEqual([]);
}

