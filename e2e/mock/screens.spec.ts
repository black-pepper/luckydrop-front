import { test, expect } from '@playwright/test';
import { mock } from './fixtures';

test('unauthenticated host sees Google login', async ({ page, context }) => {
  const check = await mock(context);
  await page.goto('/manage');
  await expect(page).toHaveURL(/\/manage\/login$/);
  await expect(page.getByRole('button', { name: 'Google로 시작하기' })).toBeVisible();
  check();
});

test('incomplete profile saves nickname and returns to requested URL', async ({ page, context }) => {
  const check = await mock(context, { authenticated: true, incomplete: true });
  await page.goto('/manage?from=e2e');
  await expect(page).toHaveURL(/\/manage\/profile-setup$/);
  await page.getByLabel('닉네임').fill('E2E테스터');
  await page.getByRole('button', { name: '닉네임 설정 완료' }).click();
  await expect(page).toHaveURL(/\/manage\?from=e2e$/);
  await expect(page.getByRole('heading', { name: '내 콘텐츠' })).toBeVisible();
  check();
});

for (const populated of [false, true]) test(`completed profile with ${populated ? 'populated' : 'empty'} content`, async ({ page, context }) => {
  const check = await mock(context, { authenticated: true, populated });
  await page.goto('/manage');
  await expect(page.getByText(populated ? '테스트 콘텐츠' : '표시할 콘텐츠가 없습니다')).toBeVisible();
  check();
});

test('profile error retries and recovers', async ({ page, context }) => {
  const check = await mock(context, { authenticated: true, failUser: true });
  await page.goto('/manage');
  await expect(page.getByRole('alert')).toContainText('사용자 정보를 불러오지 못했습니다');
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByRole('heading', { name: '내 콘텐츠' })).toBeVisible();
  check();
});

test('participant sees result in an independent empty context', async ({ page, context }) => {
  const check = await mock(context);
  await page.goto('/draw/event01?code=valid01');
  await page.getByRole('button', { name: '코드 확인' }).click();
  await page.getByRole('button', { name: '내 결과 보기' }).click();
  await expect(page.getByText('테스트 보상')).toBeVisible();
  check();
});
