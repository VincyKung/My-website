const encoder = new TextEncoder();
const hex = (bytes) => [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, '0')).join('');
const fromHex = (value) => Uint8Array.from(value.match(/.{2}/g) ?? [], (pair) => Number.parseInt(pair, 16));

export function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

export async function digest(value) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(salt), iterations, hash: 'SHA-256' }, key, 256));
}

export async function hashPassword(password, pepper='') {
  if (password.length < 12) throw new Error('密码至少需要 12 个字符');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const iterations = 100_000;
  return { salt, iterations, hash: await derive(`${pepper}:${password}`, salt, iterations) };
}

export async function verifyPassword(password, stored, pepper='') {
  const actual = await derive(`${pepper}:${password}`, stored.salt, stored.iterations);
  const left = fromHex(actual), right = fromHex(stored.hash);
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index++) mismatch |= left[index] ^ right[index];
  return mismatch === 0;
}
