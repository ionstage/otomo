// Fetching again a request that failed for a reason that may pass, such as
// a connection refused by a busy server. Pure apart from the fetch and the
// wait it is given, so it can be tested with `node --test`.

// The pauses before each retry, in milliseconds: two retries.
export const RETRY_DELAYS = [300, 1000];

// Whether a failure may pass if the request is made again: no response at
// all, or a server error. A missing file (404) and the like stay missing.
export function isRetryable(error, response) {
  if (error) {
    return true;
  }
  return response.status >= 500;
}

// Fetches `url`, and again after each pause in `delays` while it fails in
// a way that may pass. Returns the last response, or throws the last
// error. `fetchFn` and `wait` default to the browser's.
export async function fetchWithRetry(url, options = {}, {
  fetchFn = (...args) => fetch(...args),
  delays = RETRY_DELAYS,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  for (let attempt = 0; ; attempt += 1) {
    let response = null;
    let error = null;
    try {
      response = await fetchFn(url, options);
    } catch (caught) {
      error = caught;
    }
    if (!isRetryable(error, response) || attempt >= delays.length) {
      if (error) {
        throw error;
      }
      return response;
    }
    await wait(delays[attempt]);
  }
}
