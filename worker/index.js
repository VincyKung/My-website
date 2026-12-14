import { digest, hashPassword, verifyPassword, randomToken } from './auth.js';
import { analyzeWithDeepSeek, AiError } from './ai.js';
import { runMonthlyBackup, monthlyBackupStatus } from './monthly-mail.js';

const COLLECTIONS = new Set(['categories','activities','entries','goals','reviews','aiAnalyses','settings']);
const json = (value, status=200, headers={}) => new Response(JSON.stringify(value), {status, headers:{'Content-Type':'application/json; charset=utf-8',...headers}});
const now = () => Date.now();

async function bodyOf(request) {
  if (Number(request.headers.get('content-length')??0)>1_000_000) throw new Error('请求过大');
  const body=await request.json();
  if (!body || typeof body !== 'object') throw new Error('请求内容无效');
  return body;
}

async function sendCode(env, code, kind, challengeId) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM) throw new Error('邮件服务尚未配置');
  const owner=await env.DB.prepare('SELECT email FROM owner WHERE id = 1').first();
  const resetUrl=kind==='reset'&&env.PUBLIC_SITE_URL?`${env.PUBLIC_SITE_URL.replace(/\/$/,'')}/#reset=${encodeURIComponent(challengeId)}.${code}`:null;
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST',headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json'},
    body:JSON.stringify({from:env.RESEND_FROM,to:[owner.email],subject:kind==='reset'?'我的时间：重置密码':'我的时间：登录验证码',text:`${resetUrl?`打开此链接设置新密码：${resetUrl}\n`:''}验证码：${code}\n10 分钟内有效。如果不是你操作，请忽略此邮件。`}),
  });
  if(!response.ok)throw new Error('验证码邮件发送失败');
}

async function createChallenge(env,kind) {
  const id=randomToken();
  const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1_000_000).padStart(6,'0');
  const codeHash=await digest(`${env.CODE_PEPPER}:${id}:${code}`);
  await env.DB.prepare('INSERT INTO challenges (id,kind,code_hash,expires_at) VALUES (?,?,?,?)').bind(id,kind,codeHash,now()+600_000).run();
  try { await sendCode(env,code,kind,id); } catch(error) { await env.DB.prepare('DELETE FROM challenges WHERE id = ?').bind(id).run(); throw error; }
  return id;
}

async function consumeChallenge(env,id,code,kind) {
  const record=await env.DB.prepare('SELECT * FROM challenges WHERE id = ? AND kind = ?').bind(id,kind).first();
  if(!record || record.expires_at<now() || record.attempts>=5) return false;
  await env.DB.prepare('UPDATE challenges SET attempts = attempts + 1 WHERE id = ?').bind(id).run();
  const valid=(await digest(`${env.CODE_PEPPER}:${id}:${code}`))===record.code_hash;
  if(valid) await env.DB.prepare('DELETE FROM challenges WHERE id = ?').bind(id).run();
  return valid;
}

async function authenticated(request,env) {
  const token=request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if(!token) return false;
  const hash=await digest(token);
  return !!(await env.DB.prepare('SELECT token_hash FROM sessions WHERE token_hash = ?').bind(hash).first());
}

async function handle(request,env) {
  const path=new URL(request.url).pathname;
  if(path==='/api/health'&&request.method==='GET')return json({ok:true});
  if(path==='/api/monthly-backup/status'&&request.method==='GET'){
    if(!await authenticated(request,env))return json({error:'请先登录'},401);
    return json(await monthlyBackupStatus(env));
  }
  if(path==='/api/setup'&&request.method==='POST'){
    if(!env.SETUP_TOKEN || request.headers.get('x-setup-token')!==env.SETUP_TOKEN)return json({error:'无权限'},403);
    if(!env.PASSWORD_PEPPER)return json({error:'密码服务尚未配置'},503);
    if(await env.DB.prepare('SELECT id FROM owner WHERE id = 1').first())return json({error:'账号已存在'},409);
    const body=await bodyOf(request); const email=String(body.email??'').trim().toLowerCase();
    if(!/^\S+@\S+\.\S+$/.test(email))return json({error:'邮箱无效'},400);
    const password=await hashPassword(String(body.password??''),env.PASSWORD_PEPPER);
    await env.DB.prepare('INSERT INTO owner (id,email,salt,iterations,hash,created_at) VALUES (1,?,?,?,?,?)').bind(email,password.salt,password.iterations,password.hash,now()).run();
    return json({ok:true},201);
  }
  if(path==='/api/login'&&request.method==='POST'){
    const recent=await env.DB.prepare('SELECT COUNT(*) AS total FROM login_attempts WHERE attempted_at > ?').bind(now()-900_000).first();
    if(recent.total>=20)return json({error:'尝试次数过多，请稍后重试'},429);
    await env.DB.prepare('INSERT INTO login_attempts (attempted_at) VALUES (?)').bind(now()).run();
    const body=await bodyOf(request); const owner=await env.DB.prepare('SELECT * FROM owner WHERE id = 1').first();
    if(!owner || String(body.email??'').trim().toLowerCase()!==owner.email || !await verifyPassword(String(body.password??''),owner,env.PASSWORD_PEPPER))return json({error:'邮箱或密码不正确'},401);
    return json({challengeId:await createChallenge(env,'login')});
  }
  if(path==='/api/verify'&&request.method==='POST'){
    const body=await bodyOf(request);
    if(!await consumeChallenge(env,String(body.challengeId??''),String(body.code??''),'login'))return json({error:'验证码无效或已过期'},401);
    const token=randomToken(); await env.DB.prepare('INSERT INTO sessions (token_hash) VALUES (?)').bind(await digest(token)).run();
    return json({token});
  }
  if(path==='/api/reset/request'&&request.method==='POST'){
    const recent=await env.DB.prepare('SELECT COUNT(*) AS total FROM login_attempts WHERE attempted_at > ?').bind(now()-900_000).first();
    if(recent.total>=20)return json({error:'尝试次数过多，请稍后重试'},429);
    await env.DB.prepare('INSERT INTO login_attempts (attempted_at) VALUES (?)').bind(now()).run();
    const body=await bodyOf(request);const owner=await env.DB.prepare('SELECT email FROM owner WHERE id = 1').first();
    if(owner && String(body.email??'').trim().toLowerCase()===owner.email)return json({challengeId:await createChallenge(env,'reset')});
    return json({challengeId:null});
  }
  if(path==='/api/reset/confirm'&&request.method==='POST'){
    const body=await bodyOf(request);
    if(!await consumeChallenge(env,String(body.challengeId??''),String(body.code??''),'reset'))return json({error:'验证码无效或已过期'},401);
    const password=await hashPassword(String(body.password??''),env.PASSWORD_PEPPER);
    await env.DB.prepare('UPDATE owner SET salt = ?, iterations = ?, hash = ? WHERE id = 1').bind(password.salt,password.iterations,password.hash).run();
    await env.DB.prepare('DELETE FROM sessions').run();
    return json({ok:true});
  }
  if(path==='/api/ai/analyze'&&request.method==='POST'){
    if(!await authenticated(request,env))return json({error:'请先登录'},401);
    try { return json(await analyzeWithDeepSeek(env, await bodyOf(request))); }
    catch(error) { if(error instanceof AiError)return json({error:error.message},error.status); throw error; }
  }
  if(path==='/api/sync'&&request.method==='POST'){
    if(!await authenticated(request,env))return json({error:'请先登录'},401);
    const body=await bodyOf(request), since=Number(body.since??0),changes=body.changes??[];
    if(!Number.isSafeInteger(since)||since<0||!Array.isArray(changes)||changes.length>40)return json({error:'同步参数无效'},400);
    for(const change of changes){
      if(!COLLECTIONS.has(change.collection)||typeof change.id!=='string'||change.id.length>100||typeof change.opId!=='string'||change.opId.length>100||!(change.value===null||(change.value&&typeof change.value==='object'&&change.value.id===change.id)))return json({error:'变更内容无效'},400);
      const payload=change.value===null?null:JSON.stringify(change.value);
      if(payload&&payload.length>100_000)return json({error:'单条记录过大'},400);
    }
    for(const change of changes)await env.DB.prepare('INSERT OR IGNORE INTO operations (op_id,collection,item_id,payload,created_at) VALUES (?,?,?,?,?)').bind(change.opId,change.collection,change.id,change.value===null?null:JSON.stringify(change.value),now()).run();
    const rows=await env.DB.prepare('SELECT seq,op_id,collection,item_id,payload FROM operations WHERE seq > ? ORDER BY seq LIMIT 500').bind(since).all();
    const result=rows.results??[];
    return json({cursor:result.at(-1)?.seq??since,changes:result.map((row)=>({opId:row.op_id,collection:row.collection,id:row.item_id,value:row.payload===null?null:JSON.parse(row.payload)}))});
  }
  if(path==='/api/logout'&&request.method==='POST'){
    const token=request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];if(token)await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await digest(token)).run();
    return json({ok:true});
  }
  return json({error:'未找到'},404);
}

export default {
  async scheduled(controller,env){await runMonthlyBackup(env,controller.scheduledTime);},
  async fetch(request,env){
    const origin=request.headers.get('origin');
    const allowed=(env.ALLOWED_ORIGIN??'').split(',').map((value)=>value.trim());
    if(origin && !allowed.includes(origin))return json({error:'来源不允许'},403);
    const headers={'Access-Control-Allow-Origin':origin??allowed[0]??'', 'Access-Control-Allow-Headers':'Authorization, Content-Type, X-Setup-Token','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Vary':'Origin'};
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    try { const response=await handle(request,env);for(const [key,value] of Object.entries(headers))response.headers.set(key,value);return response; }
    catch(error){const message=error.message==='邮件服务尚未配置'||error.message==='验证码邮件发送失败'?error.message:'请求处理失败';return json({error:message},500,headers);}
  }
};
