import { test, expect } from '@playwright/test';
import { mkdir, rm } from 'node:fs/promises';
import { devApi as api } from './config';
import { setDevSession, signInDev } from './auth';

const statePath = 'playwright/.auth/dev.json';

test('DEV account accesses dashboard after session reuse and reload', async ({ browser, baseURL }) => {
  await rm(statePath, { force: true });
  let context;
  let second;
  try {
    const { session, profile } = await signInDev(baseURL);
    if (!profile.profileCompleted && profile.name) throw new Error('Incomplete DEV profile has an existing nickname; preserving it');
    console.log(profile.profileCompleted ? 'DEV stage: existing completed profile preserved; nickname initialization skipped' : 'DEV stage: nickname missing; initialization required');
    context = await browser.newContext({ baseURL });
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === api && request.method() !== 'GET' && request.method() !== 'OPTIONS') {
        const allowed = !profile.profileCompleted && url.pathname === '/user' && request.method() === 'PUT' && request.postDataJSON()?.name === 'E2E테스터';
        if (!allowed) return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    await setDevSession(page, session);
    console.log('DEV stage: browser setSession passed');
    const initialUser = page.waitForResponse(r => r.url() === `${api}/user` && r.request().method() === 'GET');
    await page.goto('/manage');
    if (!(await initialUser).ok()) throw new Error('DEV browser GET /user failed');
    console.log('DEV stage: browser GET /user passed');
    if (!profile.profileCompleted) {
      await expect(page).toHaveURL(/\/manage\/profile-setup$/);
      await page.getByLabel('닉네임').fill('E2E테스터');
      await page.getByRole('button', { name: '닉네임 설정 완료' }).click();
      await expect(page.getByRole('heading', { name: '내 콘텐츠' })).toBeVisible();
      const confirmation = await fetch(`${api}/user`, { headers: { Authorization: `Bearer ${session.access_token}` } });
      if (!confirmation.ok) throw new Error('DEV profile confirmation failed');
      const confirmed = await confirmation.json();
      if (!confirmed.success || !confirmed.data?.profileCompleted || confirmed.data.name !== 'E2E테스터') throw new Error('DEV nickname confirmation failed');
      console.log('DEV stage: missing nickname initialized and verified');
    }
    await expect(page.getByRole('heading', { name: '내 콘텐츠' })).toBeVisible();
    console.log('DEV stage: manage dashboard passed');
    await mkdir('playwright/.auth', { recursive: true, mode: 0o700 });
    await context.storageState({ path: statePath });
    second = await browser.newContext({ baseURL, storageState: statePath });
    await second.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === api && request.method() !== 'GET' && request.method() !== 'OPTIONS') return route.abort();
      return route.continue();
    });
    const restored = await second.newPage();
    const getUser = restored.waitForResponse(r => r.url() === `${api}/user` && r.request().method() === 'GET');
    await restored.goto('/manage');
    if (!(await getUser).ok()) throw new Error('DEV restored session GET /user failed');
    await expect(restored.getByRole('heading', { name: '내 콘텐츠' })).toBeVisible();
    console.log('DEV stage: new context session restoration passed');
    const reloadUser = restored.waitForResponse(r => r.url() === `${api}/user` && r.request().method() === 'GET');
    await restored.reload();
    if (!(await reloadUser).ok()) throw new Error('DEV reloaded session GET /user failed');
    await expect(restored.getByRole('heading', { name: '내 콘텐츠' })).toBeVisible();
    console.log('DEV stage: reload and real GET /user passed');
  } catch (error) {
    // Do not print Playwright call logs, responses, URLs with credentials, or SDK errors.
    const message = error instanceof Error && /^DEV |^Missing DEV |^Incomplete DEV /.test(error.message) ? error.message : 'DEV browser or profile verification failed';
    // The original error may contain tokens or request details.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(message);
  } finally {
    await second?.close();
    await context?.close();
    await rm(statePath, { force: true });
  }
});
