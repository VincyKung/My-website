import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { digest } from '../worker/auth.js';

const body = { question: '如何改进？', periods: [{ kind: 'week', key: '2026-12-14', totalMinutes: 120, buckets: [], activities: [], notes: [], reviews: [] }] };
const request = (payload, token = '') => new Request('https://api.test/api/ai/analyze', { method: 'POST', headers: { Origin: 'https://example.github.io', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(payload) });

test('AI analysis requires login and sends only chosen context to DeepSeek', async () => {
  const token = 'private-token', hash = await digest(token);
  const env = { ALLOWED_ORIGIN: 'https://example.github.io', DEEPSEEK_API_KEY: 'server-only-key', DB: { prepare: () => ({ bind: (value) => ({ first: async () => value === hash ? { token_hash: hash } : null }) }) } };
  const oldFetch = globalThis.fetch;
  let upstreamCalls = 0;
  globalThis.fetch = async (url, options) => { upstreamCalls++; assert.equal(url, 'https://api.deepseek.com/chat/completions'); assert.equal(options.headers.Authorization, 'Bearer server-only-key'); const sent = JSON.parse(options.body); assert.equal(sent.model, 'deepseek-flash'); assert.deepEqual(sent.thinking, { type: 'disabled' }); assert.match(sent.messages[1].content, /如何改进/); return new Response(JSON.stringify({ choices: [{ message: { content: '每天固定学习时间' } }] }), { status: 200 }); };
  try {
    assert.equal((await worker.fetch(request(body), env)).status, 401);
    assert.equal(upstreamCalls, 0);
    const response = await worker.fetch(request(body, token), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { answer: '每天固定学习时间' });
    assert.equal(upstreamCalls, 1);
  } finally { globalThis.fetch = oldFetch; }
});

test('AI analysis rejects missing key and excessive input without upstream call', async () => {
  const token = 'private-token', hash = await digest(token);
  const env = { ALLOWED_ORIGIN: 'https://example.github.io', DB: { prepare: () => ({ bind: (value) => ({ first: async () => value === hash ? { token_hash: hash } : null }) }) } };
  const missing = await worker.fetch(request(body, token), env);
  assert.equal(missing.status, 503);
  const invalid = await worker.fetch(request({ ...body, question: 'x'.repeat(1001) }, token), { ...env, DEEPSEEK_API_KEY: 'key' });
  assert.equal(invalid.status, 400);
});
