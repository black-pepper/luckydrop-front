import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { mkdir, rm } from 'node:fs/promises';
import { appOrigin, devApi as api, devSupabase as supabaseUrl } from './config';

const statePath = 'playwright/.auth/dev.json';

test('DEV account accesses dashboard after session reuse and reload', async ({ browser, baseURL }) => {
  await rm(statePath, { force: true });
  let context;
  let second;
  try {
    if (baseURL !== appOrigin || process.env.VITE_API_BASE_URL !== api || process.env.VITE_SUPABASE_URL !== supabaseUrl) throw new Error('DEV URL guard failed before sign-in');
    const key = process.env.VITE_SUPABASE_ANON_KEY;
    const email = process.env.E2E_EMAIL;
    const password = process.env.E2E_PASSWORD;
    if (!key || !email || !password) throw new Error('Missing DEV public key or dedicated E2E_EMAIL/E2E_PASSWORD');
    if (!/^sb_publishable_[\w-]+$/.test(key)) {
      let role;
      try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role; } catch { /* invalid key */ }
      if (role !== 'anon') throw new Error('DEV key must be publishable or anon');
    }
    const client = createClient(supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.session || !data.user) throw new Error('DEV sign-in failed');
    if (!data.user.email_confirmed_at) throw new Error('DEV account email is not confirmed');
    console.log('DEV stage: sign-in and email confirmation passed');
    const response = await fetch(`${api}/user`, { headers: { Authorization: `Bearer ${data.session.access_token}` } });
    if (!response.ok) throw new Error(`DEV GET /user failed (HTTP ${response.status}); check backend provider restriction`);
    const body = await response.json();
    if (!body.success || typeof body.data?.profileCompleted !== 'boolean') throw new Error('DEV GET /user returned an invalid profile');
    if (!body.data.profileCompleted && body.data.name) throw new Error('Incomplete DEV profile has an existing nickname; preserving it');
    console.log(body.data.profileCompleted ? 'DEV stage: existing completed profile preserved; nickname initialization skipped' : 'DEV stage: nickname missing; initialization required');
    context = await browser.newContext({ baseURL });
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === api && request.method() !== 'GET' && request.method() !== 'OPTIONS') {
        const allowed = !body.data.profileCompleted && url.pathname === '/user' && request.method() === 'PUT' && request.postDataJSON()?.name === 'E2E테스터';
        if (!allowed) return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto('/manage/login');
    const result = await page.evaluate(async ({ accessToken, refreshToken }) => {
      // Import the same app client on the app origin; credentials never enter a bundle or URL.
      const { supabase } = await import('/src/lib/supabase.ts');
      const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      return !error;
    }, { accessToken: data.session.access_token, refreshToken: data.session.refresh_token });
    if (!result) throw new Error('DEV browser setSession failed');
    console.log('DEV stage: browser setSession passed');
    const initialUser = page.waitForResponse(r => r.url() === `${api}/user` && r.request().method() === 'GET');
    await page.goto('/manage');
    if (!(await initialUser).ok()) throw new Error('DEV browser GET /user failed');
    console.log('DEV stage: browser GET /user passed');
    if (!body.data.profileCompleted) {
      await expect(page).toHaveURL(/\/manage\/profile-setup$/);
      await page.getByLabel('닉네임').fill('E2E테스터');
      await page.getByRole('button', { name: '닉네임 설정 완료' }).click();
      await expect(page.getByRole('heading', { name: '내 콘텐츠' })).toBeVisible();
      const confirmation = await fetch(`${api}/user`, { headers: { Authorization: `Bearer ${data.session.access_token}` } });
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
