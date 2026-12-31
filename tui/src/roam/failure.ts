import type { LiveState } from '@earendil-works/pi-durable';
import { messages } from '@earendil-works/pi-roam/v1/sessions';

type Reason = NonNullable<LiveState['runFailure']>['reason'];

const words = {
  model_error: 'failedModel',
  no_model: 'failedNoModel',
  reset: 'failedReset',
  faulted: 'failedFault',
  orphaned: 'failedOrphaned',
  interrupted: 'failedInterrupted',
  restart_limit: 'failedRestarts',
  nothing_to_answer: 'failedNothing',
  turn_limit: 'failedTurns',
} as const satisfies Record<Exclude<Reason, 'aborted'>, string>;

export function failure({ reason, detail }: { reason: string; detail?: string }) {
  if (reason === 'aborted') return;
  if (detail && reason !== 'orphaned' && reason !== 'turn_limit') return detail;
  return Object.hasOwn(words, reason) ? messages(words[reason as keyof typeof words]) : reason;
}
