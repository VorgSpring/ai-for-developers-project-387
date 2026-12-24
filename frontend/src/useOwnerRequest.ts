import type { Session } from '@app/shared';
import { useQueryClient } from '@tanstack/react-query';
import { SignInRequiredError } from './api/response.ts';
import { sessionQueryKey } from './api/session.ts';

/** Returns a function that runs an owner request and brings back the sign-in form on 401. */
export function useOwnerRequest() {
  const queryClient = useQueryClient();

  return async <Result>(request: () => Promise<Result>): Promise<Result> => {
    try {
      return await request();
    } catch (error) {
      if (error instanceof SignInRequiredError) {
        queryClient.setQueryData<Session>(sessionQueryKey, { signedIn: false });
      }
      throw error;
    }
  };
}
