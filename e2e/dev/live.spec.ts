import { expect, type Page, type Response } from '@playwright/test';
import type { Side, VersusConfig } from '../../src/api/versus';
import { liveTest as test, onDevPath, withLiveGame, type LiveGame, type Seat } from './live-fixture';
import { stages } from './live-report';

const hiddenChat = '숨김 처리할 이야기';
const visibleChat = '결과에 남길 공개 이야기';
const candidates = ['후보 하나', '후보 둘', '후보 셋', '후보 넷'];
const questions = [
  { question: '첫 번째 질문', a: '아침', b: '저녁' },
  { question: '두 번째 질문', a: '바다', b: '산' },
];

type Pair = { title: string; a: string; b: string };
type Finished = Pair & { counts: [number, number]; winner?: Side };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const option = (page: Page, side: Side) => page.getByRole('button', { name: new RegExp(`^선택 ${side} `) })
  .and(page.locator('button[aria-pressed]'));
const chatInput = (page: Page) => page.getByRole('textbox', { name: '내 선택에 한마디' });
const camp = (page: Page, side: Side) => page.getByRole('region', { name: `${side} 진영` });
const exact = (page: Page, value: string) => page.getByText(value, { exact: true });

const playPath = (game: LiveGame) => `/vs/${game.code}`;
const hostPath = (game: LiveGame) => `/manage/${game.code}`;
const manageApi = (game: LiveGame) => `/api/manage/contents/${game.code}/versus`;
const guestApi = (game: LiveGame) => `/api/contents/${game.code}`;

function response(page: Page, method: string, path: string) {
  return page.waitForResponse(r => r.request().method() === method && onDevPath(r.url(), path), { timeout: 35_000 });
}

async function sse(response: Response) {
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/event-stream');
}

async function confirmedAction(game: LiveGame, label: string, confirm: string) {
  await button(game.host, label).click();
  const [result] = await Promise.all([
    response(game.host, 'POST', `${manageApi(game)}/actions`),
    game.host.getByRole('alertdialog').getByRole('button', { name: confirm, exact: true }).click(),
  ]);
  return result;
}

async function errorCode(result: Response, status: number, code: string) {
  expect(result.status()).toBe(status);
  const body = await result.json();
  expect((body.errorCode ?? body.code) === code).toBe(true);
}

async function verify(game: LiveGame, seat: Seat) {
  await seat.page.getByPlaceholder('참여 코드 입력').fill(seat.invitation);
  const [result] = await Promise.all([
    response(seat.page, 'POST', `${guestApi(game)}/versus/verify`),
    button(seat.page, '코드 확인').click(),
  ]);
  expect(result.status()).toBe(200);
  expect(Boolean((await result.json()).success)).toBe(true);
}

async function start(game: LiveGame) {
  await test.step(stages.lobby, async () => {
    await game.host.goto(hostPath(game));
    await button(game.host, '대기 열기').click();
    await expect(game.host.getByRole('heading', { name: '입장 대기 중' })).toBeVisible();

    const link = game.host.getByRole('link', { name: '메인 화면 열기' });
    await expect(link).toHaveAttribute('href', `${hostPath(game)}/screen`);
    const [mainStream] = await Promise.all([
      response(game.main, 'GET', `${manageApi(game)}/main/events`),
      game.main.goto(await link.getAttribute('href') ?? ''),
    ]);
    await sse(mainStream);
    await expect(game.main.getByRole('heading', { name: game.title })).toBeVisible();
    await expect(exact(game.main, '참여자가 입장하고 있습니다.')).toBeVisible();

    let participantStreamOpened = false;
    game.a.page.on('request', r => {
      if (onDevPath(r.url(), `${guestApi(game)}/versus/events`)) participantStreamOpened = true;
    });
    await game.a.page.goto(`${playPath(game)}/results`);
    await verify(game, game.a);
    await expect(exact(game.a.page, '게임이 끝나면 결과를 볼 수 있어요.')).toBeVisible();
    await errorCode(await confirmedAction(game, '게임 시작', '시작'), 409, 'VERSUS_PARTICIPANT_REQUIRED');
    await expect(game.host.getByRole('alert')).toHaveText('참여자가 1명 이상 입장한 뒤 시작해 주세요.');
    await expect(game.host.getByRole('heading', { name: '입장 대기 중' })).toBeVisible();
    expect(participantStreamOpened).toBe(false);
  });

  await test.step(stages.start, async () => {
    const [first] = await Promise.all([
      response(game.a.page, 'GET', `${guestApi(game)}/versus/events`),
      game.a.page.getByRole('link', { name: '돌아가기' }).click(),
    ]);
    await sse(first);
    await game.b.page.goto(playPath(game));
    const [second] = await Promise.all([
      response(game.b.page, 'GET', `${guestApi(game)}/versus/events`),
      verify(game, game.b),
    ]);
    await sse(second);
    // This heading requires a connected phase, which the app enters on a snapshot frame.
    for (const { page } of [game.a, game.b]) {
      await expect(page.getByRole('heading', { name: '게임 시작을 기다려요' })).toBeVisible();
    }
    expect((await confirmedAction(game, '게임 시작', '시작')).status()).toBe(200);
  });
}

async function sameMatch(game: LiveGame, expectedTitle: string, progress: string): Promise<Pair> {
  await expect(game.main.getByRole('heading', { name: expectedTitle, exact: true })).toBeVisible();
  await expect(exact(game.main, progress)).toBeVisible();
  const a = await camp(game.main, 'A').getByRole('heading').innerText();
  const b = await camp(game.main, 'B').getByRole('heading').innerText();
  const hostMatch = game.host.getByRole('heading', { name: expectedTitle, exact: true });
  await expect(hostMatch).toBeVisible();
  await expect(hostMatch.locator('..').getByText(progress, { exact: true })).toBeVisible();
  await expect(exact(game.host, '투표 진행 중')).toBeVisible();
  await expect(exact(game.main, '투표 진행 중')).toBeVisible();
  await expect(exact(game.host, `A · ${a}`)).toBeVisible();
  await expect(exact(game.host, `B · ${b}`)).toBeVisible();
  await expect(button(game.host, '투표 마감')).toBeEnabled();
  await expect(button(game.host, '게임 중단')).toBeEnabled();
  for (const seat of [game.a, game.b]) {
    const page = seat.page;
    await expect(page.getByRole('heading', { name: expectedTitle, exact: true })).toBeVisible();
    await expect(exact(page, progress)).toBeVisible();
    await expect(exact(page, '투표 진행 중')).toBeVisible();
    await expect(option(page, 'A')).toContainText(a);
    await expect(option(page, 'B')).toContainText(b);
    await expect(option(page, 'A')).toBeEnabled();
    await expect(option(page, 'B')).toBeEnabled();
    await expect(option(page, 'A')).toHaveAttribute('aria-pressed', 'false');
    await expect(option(page, 'B')).toHaveAttribute('aria-pressed', 'false');
    await expect(button(page, '선택 취소')).toBeDisabled();
    await expect(chatInput(page)).toBeDisabled();
  }
  await tally(game, [], []);
  return { title: expectedTitle, a, b };
}

async function counts(game: LiveGame, a: number, b: number) {
  await expect(camp(game.main, 'A').getByText(String(a), { exact: true })).toBeVisible();
  await expect(camp(game.main, 'B').getByText(String(b), { exact: true })).toBeVisible();
}

async function tally(game: LiveGame, left: Seat[], right: Seat[]) {
  await counts(game, left.length, right.length);
  for (const [side, seats] of [['A', left], ['B', right]] as const) {
    const roster = camp(game.main, side).getByText('이 선택에 함께한 사람들', { exact: false }).locator('..');
    await expect(roster.getByText(`${seats.length}명`, { exact: true })).toBeVisible();
    for (const { name } of [game.a, game.b]) {
      await expect(roster.getByText(name, { exact: true })).toHaveCount(seats.some(seat => seat.name === name) ? 1 : 0);
    }
  }
}

async function selected(seat: Seat, side: Side | null) {
  await expect(option(seat.page, 'A')).toHaveAttribute('aria-pressed', String(side === 'A'));
  await expect(option(seat.page, 'B')).toHaveAttribute('aria-pressed', String(side === 'B'));
}

async function vote(seat: Seat, side: Side | null) {
  await (side ? option(seat.page, side) : button(seat.page, '선택 취소')).click();
  await selected(seat, side);
}

async function chat(seat: Seat, body: string) {
  await chatInput(seat.page).fill(body);
  await button(seat.page, '전송').click();
  await expect(chatInput(seat.page)).toHaveValue('');
}

async function moderateChat(game: LiveGame) {
  await chat(game.a, hiddenChat);
  const bubble = exact(game.main, hiddenChat);
  const moderation = exact(game.host, hiddenChat);
  await expect(bubble).toHaveCount(1);
  await expect(bubble).toBeVisible();
  await expect(moderation).toHaveCount(1);
  await expect(moderation).toBeVisible();
  await moderation.locator('../..').getByRole('button', { name: '숨김', exact: true }).click();
  await expect(bubble).toHaveCount(0);
  await expect(moderation).toHaveCount(0);
  await chat(game.a, visibleChat);
  await expect(exact(game.main, visibleChat)).toHaveCount(1);
  await expect(exact(game.host, visibleChat)).toHaveCount(1);
}

async function checkReconnect(game: LiveGame) {
  const context = game.main.context();
  const reconnecting = game.main.getByText('게임 상태를 다시 연결하고 있습니다.', { exact: false });
  let navigations = 0;
  game.main.on('framenavigated', frame => { if (frame === game.main.mainFrame()) navigations++; });
  await context.setOffline(true);
  try {
    await expect(reconnecting).toBeVisible({ timeout: 35_000 });
    await vote(game.b, 'B');
    await counts(game, 2, 0);
    const [stream] = await Promise.all([
      response(game.main, 'GET', `${manageApi(game)}/main/events`),
      context.setOffline(false),
    ]);
    await sse(stream);
    await expect(reconnecting).toHaveCount(0);
    await tally(game, [game.a], [game.b]);
    await expect(exact(game.main, visibleChat)).toHaveCount(1);
    await expect(exact(game.main, hiddenChat)).toHaveCount(0);
    await expect(exact(game.host, hiddenChat)).toHaveCount(0);
    await vote(game.b, 'A');
    await tally(game, [game.a, game.b], []);
    expect(navigations).toBe(0);
  } finally {
    await context.setOffline(false);
  }
}

async function pauseAndResume(game: LiveGame, match: Pair) {
  await button(game.host, '게임 중단').click();
  await expect(button(game.host, '게임 재개')).toBeEnabled();
  await expect(exact(game.main, '게임이 중단되었습니다.').first()).toBeVisible();
  for (const seat of [game.a, game.b]) {
    await expect(exact(seat.page, '게임이 잠시 중단되었어요')).toBeVisible();
    await expect(option(seat.page, 'A')).toBeDisabled();
    await expect(option(seat.page, 'B')).toBeDisabled();
    await expect(button(seat.page, '선택 취소')).toBeDisabled();
    await expect(chatInput(seat.page)).toBeDisabled();
    await selected(seat, 'A');
  }
  const [returning] = await Promise.all([
    response(game.a.page, 'GET', `${guestApi(game)}/versus/events`),
    game.a.page.reload({ waitUntil: 'domcontentloaded' }),
  ]);
  await sse(returning);
  await expect(exact(game.a.page, '게임이 잠시 중단되었어요')).toBeVisible();
  await expect(game.a.page.getByRole('heading', { name: '게임에 입장하는 중' })).toHaveCount(0);
  await expect(game.a.page.getByRole('heading', { name: '다시 연결하는 중' })).toHaveCount(0);
  await expect(option(game.a.page, 'B')).toBeDisabled();
  await selected(game.a, 'A');

  await button(game.host, '게임 재개').click();
  await expect(button(game.host, '게임 중단')).toBeEnabled();
  for (const seat of [game.a, game.b]) {
    await expect(option(seat.page, 'A')).toContainText(match.a);
    await expect(option(seat.page, 'B')).toContainText(match.b);
    await expect(option(seat.page, 'B')).toBeEnabled();
    await selected(seat, 'A');
  }
  await tally(game, [game.a, game.b], []);
  await vote(game.b, 'B');
  await tally(game, [game.a], [game.b]);
  await vote(game.b, 'A');
  await tally(game, [game.a, game.b], []);
}

async function closeMatch(game: LiveGame, match: Pair, a: number, b: number, winner?: Side): Promise<Finished> {
  const [result] = await Promise.all([
    response(game.host, 'POST', `${manageApi(game)}/actions`),
    button(game.host, '투표 마감').click(),
  ]);
  expect(result.status()).toBe(200);
  await expect(button(game.host, '투표 마감')).toHaveCount(0);
  await expect(exact(game.host, '투표 마감')).toBeVisible();
  await expect(exact(game.main, '투표 마감')).toBeVisible();
  await counts(game, a, b);
  await expect(game.main.getByText('이 선택에 함께한 사람들', { exact: false })).toHaveCount(0);
  for (const seat of [game.a, game.b]) {
    await expect(exact(seat.page, '투표 마감')).toBeVisible();
    const resultText = a === 0 && b === 0 ? '투표 없이 마감됐어요.'
      : a === b ? '동점으로 마감됐어요.' : `선택 ${a > b ? 'A' : 'B'}가 더 많은 표를 받았어요.`;
    await expect(exact(seat.page, resultText)).toBeVisible();
    await expect(seat.page.getByRole('button', { name: /^선택 [AB] 참여자 / })).toHaveCount(0);
    await expect(option(seat.page, 'A')).toHaveCount(0);
    await expect(option(seat.page, 'B')).toHaveCount(0);
    await expect(button(seat.page, '선택 취소')).toHaveCount(0);
    await expect(chatInput(seat.page)).toHaveCount(0);
  }
  if (winner) {
    const badge = match.title === '결승' ? '우승' : '다음 단계 진출';
    await expect(camp(game.main, winner).getByText(badge, { exact: true })).toBeVisible();
  }
  return { ...match, counts: [a, b], winner };
}

async function results(game: LiveGame, matches: Finished[], champion?: string) {
  expect((await confirmedAction(game, '게임 종료', '종료')).status()).toBe(200);
  await expect(exact(game.main, '게임이 종료되었습니다.')).toBeVisible();
  for (const { page } of [game.a, game.b]) {
    await expect(page.getByRole('link', { name: '결과 보기' })).toBeVisible();
    await page.goto(`${playPath(game)}/results`);
  }
  await game.host.getByRole('tab', { name: '결과', exact: true }).click();
  await expect(game.host.getByRole('heading', { name: '게임 결과' })).toBeVisible();
  // Reopen the organizer result view through a fresh route load as well.
  await game.host.reload({ waitUntil: 'domcontentloaded' });
  await game.host.getByRole('tab', { name: '결과', exact: true }).click();

  for (const page of [game.host, game.a.page, game.b.page]) {
    await expect(page.getByRole('heading', { name: '게임 결과' })).toBeVisible();
    await expect(exact(page, '확정')).toHaveCount(matches.length);
    if (champion) {
      await expect(exact(page, '최종 우승자')).toBeVisible();
      await expect(exact(page, '최종 우승자').locator('..').getByRole('heading', { name: champion, exact: true })).toBeVisible();
    }
    for (const [index, match] of matches.entries()) {
      // Both semifinals share a heading and appear in bracket order.
      const result = page.getByRole('heading', { level: 3, name: match.title, exact: true })
        .nth(matches.slice(0, index).filter(previous => previous.title === match.title).length)
        .locator('../..');
      for (const [side, label, count] of [['A', match.a, match.counts[0]], ['B', match.b, match.counts[1]]] as const) {
        const card = result.getByText(`${side} · ${label}`, { exact: true }).locator('..');
        await expect(card.getByText(new RegExp(`^${count}\\s*표`))).toBeVisible();
      }
      if (champion) {
        const bracket = page.getByRole('heading', { name: '확정 대진표' }).locator('..');
        const slot = bracket.locator('div.rounded-lg')
          .filter({ has: page.getByText(`A · ${match.a}`, { exact: true }) })
          .filter({ has: page.getByText(`B · ${match.b}`, { exact: true }) });
        await expect(slot.getByText(match.counts.join(' : '), { exact: true })).toBeVisible();
        await expect(slot.getByText(match.winner === 'A' ? `A · ${match.a}` : `B · ${match.b}`, { exact: true })).toHaveClass(/font-bold/);
      }
      await result.getByText('채팅 기록', { exact: true }).click();
      await expect(result.getByText(/채팅 기록이 없(습니다|어요)\./)).toHaveCount(index === 0 ? 1 : 2);
      await expect(result.getByText(visibleChat, { exact: true })).toHaveCount(index === 0 ? 1 : 0);
      await expect(result.getByText(hiddenChat, { exact: true })).toHaveCount(0);
    }
  }
}

test.describe.configure({ timeout: 300_000 });

test('DEV World Cup', async ({ browser, baseURL, registerCleanup }) => {
  const config: VersusConfig = { mode: 'WORLD_CUP', candidates };
  await withLiveGame(browser, baseURL, config, registerCleanup, async game => {
    await start(game);
    const semi1 = await test.step(stages.tie, async () => {
      const match = await sameMatch(game, '4강', '4강 1 / 2');
      await vote(game.a, 'A');
      await vote(game.b, 'B');
      await tally(game, [game.a], [game.b]);
      const [rejected] = await Promise.all([
        response(game.host, 'POST', `${manageApi(game)}/actions`),
        button(game.host, '투표 마감').click(),
      ]);
      await errorCode(rejected, 409, 'VERSUS_TIE');
      await expect(game.host.getByRole('alert')).toHaveText('동점입니다. 투표를 더 받은 뒤 마감해 주세요.');
      await expect(button(game.host, '투표 마감')).toBeEnabled();
      await expect(button(game.host, '다음 대결 진행')).toHaveCount(0);
      await expect(exact(game.main, '투표 진행 중')).toBeVisible();
      await expect(exact(game.main, '4강 1 / 2')).toBeVisible();
      await expect(exact(game.main, '다음 단계 진출')).toHaveCount(0);
      await expect(option(game.b.page, 'B')).toBeEnabled();
      await tally(game, [game.a], [game.b]);
      return match;
    });
    await test.step(stages.votes, async () => {
      await vote(game.b, null);
      await tally(game, [game.a], []);
      await vote(game.b, 'B');
      await tally(game, [game.a], [game.b]);
      await vote(game.b, 'A');
      await tally(game, [game.a, game.b], []);
    });
    await test.step(stages.chat, () => moderateChat(game));
    await test.step(stages.reconnect, () => checkReconnect(game));
    await test.step(stages.pause, () => pauseAndResume(game, semi1));
    const matches = await test.step(stages.bracket, async () => {
      const first = await closeMatch(game, semi1, 2, 0, 'A');
      await button(game.host, '다음 대결 진행').click();
      const semi2 = await sameMatch(game, '4강', '4강 2 / 2');
      expect([semi1.a, semi1.b, semi2.a, semi2.b].sort()).toEqual([...candidates].sort());
      await vote(game.a, 'B');
      await vote(game.b, 'B');
      await tally(game, [], [game.a, game.b]);
      const second = await closeMatch(game, semi2, 0, 2, 'B');
      await button(game.host, '다음 대결 진행').click();
      const final = await sameMatch(game, '결승', '결승 1 / 1');
      expect([final.a, final.b].sort()).toEqual([semi1.a, semi2.b].sort());
      await vote(game.a, 'A');
      await vote(game.b, 'A');
      await tally(game, [game.a, game.b], []);
      return [first, second, await closeMatch(game, final, 2, 0, 'A')];
    });
    await test.step(stages.worldCupResults, () =>
      results(game, matches, matches[2].a));
  });
});

test('DEV Balance', async ({ browser, baseURL, registerCleanup }) => {
  const config: VersusConfig = { mode: 'BALANCE', questions };
  await withLiveGame(browser, baseURL, config, registerCleanup, async game => {
    await start(game);
    const first = await test.step(stages.balanceTie, async () => {
      const match = await sameMatch(game, questions[0].question, '질문 1 / 2');
      expect([match.a, match.b]).toEqual([questions[0].a, questions[0].b]);
      await vote(game.a, 'A');
      await vote(game.b, 'B');
      await tally(game, [game.a], [game.b]);
      await moderateChat(game);
      return closeMatch(game, match, 1, 1);
    });
    const second = await test.step(stages.balanceNext, async () => {
      await button(game.host, '다음 대결 진행').click();
      const match = await sameMatch(game, questions[1].question, '질문 2 / 2');
      expect([match.a, match.b]).toEqual([questions[1].a, questions[1].b]);
      await vote(game.a, 'B');
      await tally(game, [], [game.a]);
      return closeMatch(game, match, 0, 1);
    });
    await test.step(stages.balanceResults, () => results(game, [first, second]));
  });
});
