import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext, type Page, type Route } from '@playwright/test';
import type { ManageContentResponse } from '../../src/api/types';
import type { VersusConfig } from '../../src/api/versus';
import { setDevSession, signInDev } from './auth';
import { appOrigin, devApi } from './config';
import { stages } from './live-report';

const contentsPath = '/api/manage/contents';
const contentCodePattern = /^[A-Za-z0-9_-]+$/;
const safeMethods = new Set(['GET', 'OPTIONS']);

type RegisterCleanup = (cleanup: () => Promise<void>) => void;

export const liveTest = test.extend<{ registerCleanup: RegisterCleanup }>({
  registerCleanup: [async ({ browser: _browser }, useFixture) => {
    let cleanup: (() => Promise<void>) | undefined;
    try {
      await useFixture(runCleanup => { cleanup = runCleanup; });
    } finally {
      await cleanup?.();
    }
  }, { timeout: 40_000 }],
});

export type Seat = { page: Page; name: string; invitation: string };

export type LiveGame = {
  host: Page;
  main: Page;
  a: Seat;
  b: Seat;
  code: string;
  title: string;
};

async function guardWrites(context: BrowserContext, allow: (route: Route, path: string) => boolean) {
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== devApi || safeMethods.has(request.method())) return route.continue();
    if (allow(route, url.pathname)) return route.continue();
    return route.abort();
  });
}

export function onDevPath(url: string, path: string) {
  const parsed = new URL(url);
  return parsed.origin === devApi && parsed.pathname === path;
}

function requireTrustedWorkflow() {
  if (process.env.GITHUB_ACTIONS !== 'true' ||
      process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      process.env.GITHUB_REF !== 'refs/heads/develop' ||
      process.env.GITHUB_WORKFLOW_REF !== 'black-pepper/luckydrop-front/.github/workflows/playwright-dev.yml@refs/heads/develop') {
    throw new Error('Live DEV writes require the trusted develop manual workflow');
  }
}

export async function withLiveGame(browser: Browser, baseURL: string | undefined, config: VersusConfig,
  registerCleanup: RegisterCleanup, play: (game: LiveGame) => Promise<void>) {
  const title = `E2E ${config.mode} ${randomUUID()}`;
  test.info().annotations.push({ type: 'dev-run-title', description: title });
  const contexts: BrowserContext[] = [];
  let code: string | undefined;
  let createSent = false;
  let accessToken: string | undefined;

  async function context(storageState?: Awaited<ReturnType<BrowserContext['storageState']>>) {
    const created = await browser.newContext({ baseURL: appOrigin, storageState, serviceWorkers: 'block' });
    contexts.push(created);
    created.setDefaultTimeout(20_000);
    return created;
  }

  async function seat(name: string): Promise<Seat> {
    const guest = await context();
    const invitation = randomUUID().toUpperCase();
    await guardWrites(guest, (route, path) => {
      const request = route.request();
      if (request.headers().authorization) return false;
      const pathBase = `/api/contents/${code}`;
      if (path === `${pathBase}/versus/verify` && request.method() === 'POST') {
        return request.postDataJSON()?.invitationCode === invitation;
      }
      const matchPath = `${pathBase}/versus/matches/`;
      if (!path.startsWith(matchPath) || request.headers()['x-invitation-code'] !== invitation) return false;
      const [match, resource, extra] = path.slice(matchPath.length).split('/');
      return !!match && !extra && ((request.method() === 'PUT' && resource === 'vote') ||
        (request.method() === 'POST' && resource === 'chats'));
    });
    return { page: await guest.newPage(), name, invitation };
  }

  async function cleanup() {
    if (!createSent || !accessToken) return;
    const headers = { Authorization: `Bearer ${accessToken}` };
    const request = (path: string, method: 'GET' | 'DELETE') =>
      fetch(`${devApi}${path}`, { method, headers, signal: AbortSignal.timeout(10_000), redirect: 'error' });
    const ownedCodes = new Set<string>(code ? [code] : []);
    let deleteFailed: boolean;
    try {
      // A transport retry can create another game even when the first response was lost.
      const response = await request(contentsPath, 'GET');
      if (!response.ok) throw new Error('Could not check for partially created games');
      const body = await response.json() as { success: boolean; data: ManageContentResponse[] };
      if (!body.success || !Array.isArray(body.data)) throw new Error('Could not read owned games for cleanup');
      for (const item of body.data.filter(item => item.type === 'VERSUS' && item.title === title)) {
        if (typeof item.code !== 'string' || !contentCodePattern.test(item.code)) throw new Error('Run game has an invalid code');
        ownedCodes.add(item.code);
      }
      if (!ownedCodes.size) throw new Error('Could not confirm cleanup after an ambiguous create');
    } finally {
      const outcomes = await Promise.allSettled([...ownedCodes].map(async ownedCode => {
        const response = await request(`${contentsPath}/${ownedCode}`, 'DELETE');
        const body = await response.json() as { success?: boolean; data?: { code?: string } };
        if (!response.ok || !body.success || body.data?.code !== ownedCode) throw new Error('Run game deletion was not confirmed');
      }));
      deleteFailed = outcomes.some(outcome => outcome.status === 'rejected');
    }
    if (deleteFailed) throw new Error('Run game cleanup was incomplete');
  }

  registerCleanup(async () => {
    // Close browser streams first. Fixture teardown has its own timeout after a test failure.
    try {
      await Promise.allSettled(contexts.map(ctx => ctx.close()));
    } finally {
      await test.step(createSent ? stages.cleanup : stages.noCleanup, cleanup);
    }
  });

  const game = await test.step(stages.auth, async () => {
    requireTrustedWorkflow();
    const { session, userId, profile } = await signInDev(baseURL);
    if (!profile.profileCompleted) throw new Error('Live DEV requires the existing completed E2E profile');
    accessToken = session.access_token;
    const organizer = await context();
    await guardWrites(organizer, (route, path) => {
      const request = route.request();
      const method = request.method();
      if (!code && !createSent && path === contentsPath && method === 'POST') {
        const body = request.postDataJSON();
        if (body?.type !== 'VERSUS' || body?.title !== title || body?.detail?.mode !== config.mode) return false;
        createSent = true;
        return true;
      }
      if (!code) return false;
      const gamePath = `${contentsPath}/${code}`;
      return (method === 'PUT' && path === `${gamePath}/versus/config`) ||
        (method === 'POST' && path === `${gamePath}/invitation-codes/batch`) ||
        (method === 'POST' && path === `${gamePath}/versus/actions`) ||
        (method === 'PATCH' && path.startsWith(`${gamePath}/versus/chats/`));
    });
    const host = await organizer.newPage();
    await setDevSession(host, session);
    const display = await context(await organizer.storageState());
    await guardWrites(display, () => false);
    const [main, a, b] = await Promise.all([display.newPage(), seat('E2E 참여자 A'), seat('E2E 참여자 B')]);
    // Chromium can keep an already-open fetch stream alive while emulating offline.
    // Cut only the main SSE transport on the offline event. Its reconnect uses the real API.
    await main.addInitScript(origin => {
      const fetchFromBrowser = window.fetch.bind(window);
      let connection = new AbortController();
      window.addEventListener('offline', () => connection.abort());
      window.addEventListener('online', () => { connection = new AbortController(); });
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (url.origin !== origin || !/^\/api\/manage\/contents\/[^/]+\/versus\/main\/events$/.test(url.pathname)) {
          return fetchFromBrowser(input, init);
        }
        const original = init?.signal ?? (input instanceof Request ? input.signal : null);
        const signal = original ? AbortSignal.any([original, connection.signal]) : connection.signal;
        return fetchFromBrowser(input, { ...init, signal });
      };
    }, devApi);
    expect(a.invitation === b.invitation).toBe(false);
    return { host, main, a, b, userId };
  });

  await test.step(stages.seed, async () => {
    const created = await game.host.evaluate(async ({ title, mode, userId }) => {
      const clientPath = '/src/api/client.ts';
      const { createManageContent }: typeof import('../../src/api/client') = await import(clientPath);
      return createManageContent({ type: 'VERSUS', title, detail: { mode } }, { userId, signal: AbortSignal.timeout(15_000) });
    }, { title, mode: config.mode, userId: game.userId });
    if (created.type !== 'VERSUS' || created.title !== title ||
        typeof created.code !== 'string' || !contentCodePattern.test(created.code)) {
      throw new Error('Unexpected game create response');
    }
    code = created.code;
    await game.host.evaluate(async ({ code, config, userId, invitations }) => {
      const clientPath = '/src/api/client.ts';
      const versusPath = '/src/api/versus.ts';
      const { createManageInvitationCodesBatch }: typeof import('../../src/api/client') = await import(clientPath);
      const { getVersusConfig, updateVersusConfig }: typeof import('../../src/api/versus') = await import(versusPath);
      const access = { role: 'host', contentCode: code, userId } as const;
      const signal = AbortSignal.timeout(20_000);
      const saved = await getVersusConfig(access, signal);
      const updated = await updateVersusConfig(access, config, saved.controlVersion, signal);
      if (updated.mode !== config.mode || updated.controlVersion <= saved.controlVersion) throw new Error('Game configuration was not saved');
      const issued = await createManageInvitationCodesBatch(code, { invitationCodes: invitations }, { userId, signal });
      if (issued.length !== invitations.length || !invitations.every(item => issued.some(entry =>
        entry.code === item.code && entry.name === item.name && entry.active))) throw new Error('Game invitations were not issued');
    }, {
      code, config, userId: game.userId,
      invitations: [game.a, game.b].map(({ invitation, name }) => ({ code: invitation, name })),
    });
  });

  if (!code) throw new Error('Game code was not recorded');
  await play({ ...game, code, title });
}
