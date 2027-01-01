import { test, expect } from '@playwright/test';
import { mock } from '../mock/fixtures';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-01T00:00:00Z'));
});

test('host creates content', async ({ page, context }) => {
  const check = await mock(context, { authenticated: true });
  await page.goto('/manage');
  await page.getByRole('link', { name: '새 콘텐츠 만들기' }).click();
  await expect(page.getByRole('heading', { name: '콘텐츠 생성' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot('host-create.png', { fullPage: true });
  check();
});

test('participant result', async ({ page, context }) => {
  const check = await mock(context);
  await page.goto('/draw/event01?code=valid01');
  await page.getByRole('button', { name: '코드 확인' }).click();
  await page.getByRole('button', { name: '내 결과 보기' }).click();
  await expect(page.getByText('테스트 보상')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot('participant-result.png', { fullPage: true });
  check();
});
