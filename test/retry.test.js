import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RETRY_DELAYS, fetchWithRetry, isRetryable } from '../js/retry.js';

// A fetch that answers with each of `results` in turn: a status, or an
// error to throw. It records the calls and the waits.
function fake(results) {
  const calls = [];
  const waits = [];
  return {
    calls,
    waits,
    fetchFn: async (url, options) => {
      calls.push({ url, options });
      const result = results[Math.min(calls.length - 1, results.length - 1)];
      if (result instanceof Error) {
        throw result;
      }
      return { ok: result < 400, status: result };
    },
    wait: async (ms) => {
      waits.push(ms);
    },
  };
}

test('a request that succeeds is made once', async () => {
  const f = fake([200]);
  const response = await fetchWithRetry('a.m4a', {}, f);
  assert.equal(response.status, 200);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.waits, []);
});

test('a request refused, as by a busy server, is made again after a pause', async () => {
  const f = fake([new TypeError('Failed to fetch'), 200]);
  const response = await fetchWithRetry('a.m4a', { cache: 'no-cache' }, f);
  assert.equal(response.status, 200);
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.waits, [RETRY_DELAYS[0]]);
  // The options are kept on the retry.
  assert.deepEqual(f.calls[1].options, { cache: 'no-cache' });
});

test('a server error is retried too, and the last response is given if it never passes', async () => {
  const f = fake([503, 503, 503, 200]);
  const response = await fetchWithRetry('a.m4a', {}, f);
  assert.equal(response.status, 503);
  assert.equal(f.calls.length, 1 + RETRY_DELAYS.length);
  assert.deepEqual(f.waits, RETRY_DELAYS);
});

test('an error that never passes is thrown after the retries', async () => {
  const f = fake([new TypeError('Failed to fetch')]);
  await assert.rejects(fetchWithRetry('a.m4a', {}, f), /Failed to fetch/);
  assert.equal(f.calls.length, 3);
});

test('a missing file is not retried', async () => {
  const f = fake([404, 200]);
  const response = await fetchWithRetry('a.m4a', {}, f);
  assert.equal(response.status, 404);
  assert.equal(f.calls.length, 1);
});

test('only no response or a server error may pass', () => {
  assert.ok(isRetryable(new TypeError('Failed to fetch'), null));
  assert.ok(isRetryable(null, { status: 500 }));
  assert.ok(!isRetryable(null, { status: 404 }));
  assert.ok(!isRetryable(null, { status: 200 }));
});
