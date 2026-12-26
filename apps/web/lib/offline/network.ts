/**
 * Whether a thrown error is the network failing, as opposed to the server answering with an error (spec 007 AC 30).
 * A Server Action call that cannot reach the server rejects with a `TypeError` ("Failed to fetch" in Chrome, "Load
 * failed" in Safari, "NetworkError when attempting to fetch resource" in Firefox). An error the server raised (a 500, a
 * crash in the action) is a plain `Error` from Next and does not count: the device is online.
 */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  return (
    error instanceof Error &&
    /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(
      error.message,
    )
  );
}
