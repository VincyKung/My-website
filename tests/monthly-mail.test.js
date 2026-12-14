import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { runMonthlyBackup } from '../worker/monthly-mail.js';
import worker from '../worker/index.js';
import { digest } from '../worker/auth.js';
import { parseBackup } from '../src/storage.js';

function d1(db) { return { prepare(sql) { let args=[]; return { bind(...values){args=values;return this;}, async first(){return db.prepare(sql).get(...args)??null;}, async all(){return {results:db.prepare(sql).all(...args)};}, async run(){db.prepare(sql).run(...args);return {success:true};} }; } }; }
function fixture(status='complete') {
  const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../worker/schema.sql',import.meta.url),'utf8'));
  db.prepare('INSERT INTO owner (id,email,salt,iterations,hash,created_at) VALUES (1,?,?,?,?,?)').run('owner@example.com','salt',1,'hash',1);
  const review={id:'monthly',kind:'month',key:'2026-12',fields:{highlight:'本月高光'},happyThings:[],status};
  db.prepare('INSERT INTO operations (op_id,collection,item_id,payload,created_at) VALUES (?,?,?,?,?)').run('op1','reviews','monthly',JSON.stringify(review),1);
  const env={DB:d1(db),ALLOWED_ORIGIN:'https://example.github.io',RESEND_API_KEY:'test-secret',RESEND_FROM:'Test <test@example.com>',BROWSER:{quickAction:async(kind,options)=>{assert.equal(kind,'pdf');assert.match(options.html,/本月高光/);assert.equal(options.url,undefined);return new Response(new TextEncoder().encode('%PDF-1.7 test'),{status:200,headers:{'content-type':'application/pdf'}});}}};
  return {db,env};
}

test('daily job waits for month end and completed monthly review', async () => {
  const {db,env}=fixture('draft');
  try {
    assert.equal((await runMonthlyBackup(env,Date.parse('2026-12-20T00:00:00Z'))).status,'waiting');
    assert.equal((await runMonthlyBackup(env,Date.parse('2027-01-02T00:00:00Z'))).status,'waiting');
  } finally {db.close();}
});

test('completed month sends HTML PDF JSON once, and JSON can be restored', async () => {
  const {db,env}=fixture();let sends=0;const oldFetch=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{
    sends++;assert.equal(url,'https://api.resend.com/emails');
    assert.equal(options.headers['Idempotency-Key'],'my-time-monthly-2026-12');
    const mail=JSON.parse(options.body);
    assert.deepEqual(mail.to,['owner@example.com']);
    assert.equal(mail.attachments.length,3);
    assert.deepEqual(mail.attachments.map((item)=>item.filename).sort(),['my-time-2026-12.html','my-time-2026-12.json','my-time-2026-12.pdf']);
    const backup=mail.attachments.find((item)=>item.filename.endsWith('.json'));
    assert.equal(parseBackup(Buffer.from(backup.content,'base64').toString('utf8')).reviews[0].fields.highlight,'本月高光');
    return new Response(JSON.stringify({id:'email-id'}),{status:200});
  };
  try {
    assert.equal((await runMonthlyBackup(env,Date.parse('2027-01-02T00:00:00Z'))).status,'sent');
    assert.equal((await runMonthlyBackup(env,Date.parse('2027-01-03T00:00:00Z'))).status,'waiting');
    assert.equal(sends,1);
  } finally {globalThis.fetch=oldFetch;db.close();}
});

test('PDF failure is recorded and retried without sending an incomplete email', async () => {
  const {db,env}=fixture();let sends=0;const oldFetch=globalThis.fetch;
  globalThis.fetch=async()=>{sends++;return new Response('{}',{status:200});};
  env.BROWSER.quickAction=async()=>new Response('error',{status:502});
  try {
    assert.equal((await runMonthlyBackup(env,Date.parse('2027-01-02T00:00:00Z'))).status,'failed');
    assert.equal(sends,0);
    assert.equal(db.prepare('SELECT status FROM monthly_emails WHERE month = ?').get('2026-12').status,'failed');
    env.BROWSER.quickAction=async()=>new Response(new TextEncoder().encode('%PDF-1.7 test'),{status:200});
    assert.equal((await runMonthlyBackup(env,Date.parse('2027-01-03T00:00:00Z'))).status,'sent');
    assert.equal(sends,1);
  } finally {globalThis.fetch=oldFetch;db.close();}
});

test('monthly email status API requires login', async () => {
  const {db,env}=fixture();
  const url='https://api.test/api/monthly-backup/status';
  try {
    assert.equal((await worker.fetch(new Request(url,{headers:{Origin:'https://example.github.io'}}),env)).status,401);
    const token='private-token';db.prepare('INSERT INTO sessions (token_hash) VALUES (?)').run(await digest(token));
    const response=await worker.fetch(new Request(url,{headers:{Origin:'https://example.github.io',Authorization:`Bearer ${token}`}}),env);
    assert.equal(response.status,200);
    assert.ok(Array.isArray((await response.json()).months));
  } finally {db.close();}
});
