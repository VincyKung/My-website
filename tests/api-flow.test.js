import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';

function d1(db) {
  return { prepare(sql) { let args=[]; return { bind(...values){args=values;return this;}, async first(){return db.prepare(sql).get(...args)??null;}, async all(){return {results:db.prepare(sql).all(...args)};}, async run(){db.prepare(sql).run(...args);return {success:true};} }; } };
}
function request(path, body, extra={}) { return new Request(`https://api.test${path}`,{method:'POST',headers:{Origin:'https://example.github.io','Content-Type':'application/json',...extra},body:JSON.stringify(body)}); }

test('single owner can verify email, sync privately, and reset by email link', async () => {
  const db=new DatabaseSync(':memory:'); db.exec(readFileSync(new URL('../worker/schema.sql',import.meta.url),'utf8'));
  const env={DB:d1(db),ALLOWED_ORIGIN:'https://example.github.io',PUBLIC_SITE_URL:'https://example.github.io/my-time/',SETUP_TOKEN:'setup-secret',CODE_PEPPER:'pepper-secret',PASSWORD_PEPPER:'password-pepper-secret',RESEND_API_KEY:'test',RESEND_FROM:'Test <test@example.com>'};
  let emailText=''; const originalFetch=globalThis.fetch;
  globalThis.fetch=async(_url,options)=>{emailText=JSON.parse(options.body).text;return new Response('{}',{status:200});};
  try {
    const setup=await worker.fetch(request('/api/setup',{email:'owner@example.com',password:'a strong password 123'},{'X-Setup-Token':'setup-secret'}),env);
    assert.equal(setup.status,201);
    const repeat=await worker.fetch(request('/api/setup',{email:'other@example.com',password:'a strong password 123'},{'X-Setup-Token':'setup-secret'}),env);
    assert.equal(repeat.status,409);
    const login=await worker.fetch(request('/api/login',{email:'owner@example.com',password:'a strong password 123'}),env);
    assert.equal(login.status,200);
    const {challengeId}=await login.json();
    const code=emailText.match(/\d{6}/)?.[0]; assert.ok(code);
    const verify=await worker.fetch(request('/api/verify',{challengeId,code}),env);
    assert.equal(verify.status,200);
    const {token}=await verify.json();
    const sync=await worker.fetch(request('/api/sync',{since:0,changes:[{opId:'op-1',collection:'entries',id:'entry-1',value:{id:'entry-1',note:'private'}}]},{Authorization:`Bearer ${token}`}),env);
    assert.equal(sync.status,200);
    assert.equal((await sync.json()).changes[0].value.note,'private');
    const reset=await worker.fetch(request('/api/reset/request',{email:'owner@example.com'}),env);
    assert.equal(reset.status,200);
    const resetChallenge=(await reset.json()).challengeId;
    assert.match(emailText,/https:\/\/example\.github\.io\/my-time\/#reset=/);
    const resetCode=emailText.match(/#reset=[^\s.]+\.(\d{6})/)?.[1];
    assert.ok(resetCode);
    const confirm=await worker.fetch(request('/api/reset/confirm',{challengeId:resetChallenge,code:resetCode,password:'another strong password 123'}),env);
    assert.equal(confirm.status,200);
    const revoked=await worker.fetch(request('/api/sync',{since:0,changes:[]},{Authorization:`Bearer ${token}`}),env);
    assert.equal(revoked.status,401);
  } finally {globalThis.fetch=originalFetch;db.close();}
});
