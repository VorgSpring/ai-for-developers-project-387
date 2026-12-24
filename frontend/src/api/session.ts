import { zSession, type Session, type SignInRequest } from '@app/shared';
import { assertOk } from './response.ts';
import { REQUEST_TIMEOUT_MS } from './timeout.ts';

export const sessionQueryKey = ['session'];

/** The server refused to sign the owner in. */
export class SignInRefusedError extends Error {
  readonly reason: 'wrongPassword' | 'tooManyAttempts';

  constructor(reason: SignInRefusedError['reason']) {
    super(`Sign-in refused: ${reason}`);
    this.reason = reason;
  }
}

export async function fetchSession(): Promise<Session> {
  const response = await fetch('/api/session', { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  assertOk(response);
  return zSession.parse(await response.json());
}

export async function signIn(request: SignInRequest): Promise<void> {
  const response = await fetch('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 401) throw new SignInRefusedError('wrongPassword');
  if (response.status === 429) throw new SignInRefusedError('tooManyAttempts');
  assertOk(response);
}

export async function signOut(): Promise<void> {
  const response = await fetch('/api/session', {
    method: 'DELETE',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  assertOk(response);
}
