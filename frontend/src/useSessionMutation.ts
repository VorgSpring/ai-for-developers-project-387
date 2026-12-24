import type { Session } from '@app/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sessionQueryKey } from './api/session.ts';

/** Runs a request that signs the owner in or out and remembers the resulting session. */
export function useSessionMutation<Variables = void>(
  mutationFn: (variables: Variables) => Promise<void>,
  session: Session,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn,
    networkMode: 'always',
    onSuccess: async () => {
      // A session check that started earlier would bring back the previous state.
      await queryClient.cancelQueries({ queryKey: sessionQueryKey });
      queryClient.setQueryData<Session>(sessionQueryKey, session);
    },
  });
}
