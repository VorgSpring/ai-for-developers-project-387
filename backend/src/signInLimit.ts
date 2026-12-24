const MAX_FAILURES = 10;
const PERIOD_MS = 15 * 60 * 1000;

/** Counts failed sign-in attempts per address in memory, so a restart forgets them. */
export function createSignInLimit(now: () => Date) {
  const failuresByAddress = new Map<string, number[]>();

  function forgetOldFailures() {
    const oldest = now().getTime() - PERIOD_MS;
    for (const [address, failures] of failuresByAddress) {
      const recent = failures.filter((time) => time > oldest);
      if (recent.length > 0) failuresByAddress.set(address, recent);
      else failuresByAddress.delete(address);
    }
  }

  return {
    isReached(address: string): boolean {
      forgetOldFailures();
      return (failuresByAddress.get(address)?.length ?? 0) >= MAX_FAILURES;
    },
    addFailure(address: string) {
      const failures = failuresByAddress.get(address) ?? [];
      failuresByAddress.set(address, [...failures, now().getTime()]);
    },
  };
}
