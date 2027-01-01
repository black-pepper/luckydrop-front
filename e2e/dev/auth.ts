import type { Page } from '@playwright/test';
import { createClient, type Session } from '@supabase/supabase-js';
import { appOrigin, devApi as api, devSupabase as supabaseUrl } from './config';

export async function signInDev(baseURL: string | undefined) {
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
  const response = await fetch(`${api}/user`, { headers: { Authorization: `Bearer ${data.session.access_token}` }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`DEV GET /user failed (HTTP ${response.status}); check backend provider restriction`);
  const body = await response.json();
  if (!body.success || typeof body.data?.profileCompleted !== 'boolean') throw new Error('DEV GET /user returned an invalid profile');
  return { session: data.session, userId: data.user.id, profile: body.data as { profileCompleted: boolean; name: string | null } };
}

export async function setDevSession(page: Page, session: Session) {
  await page.goto('/manage/login');
  const result = await page.evaluate(async ({ accessToken, refreshToken }) => {
    // Import the same app client on the app origin; credentials never enter a bundle or URL.
    const clientPath = '/src/lib/supabase.ts';
    const { supabase }: typeof import('../../src/lib/supabase') = await import(clientPath);
    const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    return !error;
  }, { accessToken: session.access_token, refreshToken: session.refresh_token });
  if (!result) throw new Error('DEV browser setSession failed');
}
