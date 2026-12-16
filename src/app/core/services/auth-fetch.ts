/** Bound the SDK transport as well as the UI wait, including reading the response body. */
export function createAuthFetch(
  milliseconds = 12000,
  onServerDate?: (dateHeader: string) => void,
): typeof fetch {
  return async (input, init) => {
    const signals = [AbortSignal.timeout(milliseconds)];
    if (input instanceof Request) signals.push(input.signal);
    if (init?.signal) signals.push(init.signal);
    const response = await fetch(input, { ...init, signal: AbortSignal.any(signals) });
    if (onServerDate) {
      const dateHeader = response.headers.get('date');
      if (dateHeader) onServerDate(dateHeader);
    }
    return response;
  };
}
