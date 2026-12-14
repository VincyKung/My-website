import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, digest } from '../worker/auth.js';

test('password hashes use a salt and reject a different password', async () => {
  const first = await hashPassword('correct horse battery staple','server-pepper');
  const second = await hashPassword('correct horse battery staple','server-pepper');
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.hash, second.hash);
  assert.equal(first.iterations,100_000);
  assert.equal(await verifyPassword('correct horse battery staple', first,'server-pepper'), true);
  assert.equal(await verifyPassword('correct horse battery staple', first,'wrong-pepper'), false);
  assert.equal(await verifyPassword('wrong password', first,'server-pepper'), false);
});

test('digest is stable for token lookup', async () => {
  assert.equal(await digest('token'), await digest('token'));
  assert.notEqual(await digest('token'), await digest('other'));
});
