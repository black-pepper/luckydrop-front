import type { Reporter, TestCase, TestResult, TestStep } from '@playwright/test/reporter';

export const stages = {
  auth: 'Authenticate and create four isolated contexts',
  seed: 'Create game, save configuration and issue two invitations',
  lobby: 'Open lobby and reject start with results-only visitor',
  start: 'Admit two participants on initial SSE snapshots and start',
  tie: 'Verify same semifinal across all screens and reject tied close',
  votes: 'Cancel, restore and switch vote with exact counts and rosters',
  chat: 'Deliver and hide chat on main and host',
  reconnect: 'Reconnect main without reload and recover latest SSE state',
  pause: 'Pause, reconnect participant and resume existing match and votes',
  bracket: 'Close semifinals and advance both winners into the final',
  worldCupResults: 'Complete and reopen result tallies, chat history, bracket and champion',
  balanceTie: 'Verify first question across all screens and close a tie',
  balanceNext: 'Reset selections and counts for question two and close it',
  balanceResults: 'Complete and reopen result tallies and public chat history',
  cleanup: 'Delete run game',
  noCleanup: 'Cleanup unnecessary, no create sent',
};

const common = [stages.auth, stages.seed, stages.lobby, stages.start];
const plans: Record<string, string[]> = {
  'DEV World Cup': [...common, stages.tie, stages.votes, stages.chat, stages.reconnect, stages.pause,
    stages.bracket, stages.worldCupResults],
  'DEV Balance': [...common, stages.balanceTie, stages.balanceNext, stages.balanceResults],
};

function scenarioSteps(steps: TestStep[]): TestStep[] {
  return steps.flatMap(step => step.category === 'test.step' ? [step] : scenarioSteps(step.steps));
}

export default class LiveDevReporter implements Reporter {
  printsToStdio() { return true; }

  onTestEnd(test: TestCase, result: TestResult) {
    const plan = plans[test.title];
    if (!plan) return;
    const steps = scenarioSteps(result.steps);
    console.log(`${test.title}: ${result.status}`);
    const title = result.annotations.find(item => item.type === 'dev-run-title')?.description;
    if (title && /^E2E (WORLD_CUP|BALANCE) [0-9a-f-]{36}$/.test(title)) console.log(`  Game title: ${title}`);
    for (const stage of [...plan, stages.cleanup, stages.noCleanup]) {
      const step = steps.find(item => item.title === stage);
      const status = !step ? 'unrun' : step.error ? 'failed' : 'passed';
      console.log(`  ${status}: ${stage}`);
    }
  }

  // Avoid printing exception strings, browser call logs, stdout or network details.
  onError() { console.error('DEV runner failed outside a scenario'); }
  onEnd(result: { status: string }) { console.log(`Live DEV suite: ${result.status}`); }
}
