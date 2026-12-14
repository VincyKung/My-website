import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const env = { ALLOWED_ORIGIN: 'https://example.github.io', SETUP_TOKEN: 'secret', DB: { prepare() { throw new Error('DB should not be read'); } } };

test('private sync rejects requests without a session before reading data', async () => {
  const request = new Request('https://api.example.workers.dev/api/sync', { method: 'POST', headers: { Origin: 'https://example.github.io' }, body: '{}' });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 401);
});

test('setup cannot be called without the server-side setup token', async () => {
  const request = new Request('https://api.example.workers.dev/api/setup', { method: 'POST', headers: { Origin: 'https://example.github.io' }, body: '{}' });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 403);
});

test('requests from an unapproved web origin are rejected', async () => {
  const request = new Request('https://api.example.workers.dev/api/sync', { method: 'POST', headers: { Origin: 'https://evil.invalid' }, body: '{}' });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 403);
});
