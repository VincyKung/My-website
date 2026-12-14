import { initialState } from '../src/storage.js';
import { applyChanges } from '../src/sync.js';
import { monthlySnapshot, monthlyReport, monthlyHtml } from './monthly-report.js';

const MONTH_RE=/^\d{4}-(0[1-9]|1[0-2])$/;
const currentMonth=(when)=>new Date(when+480*60_000).toISOString().slice(0,7);

async function currentState(env) {
  const rows=(await env.DB.prepare('SELECT collection,item_id,payload FROM operations ORDER BY seq').all()).results??[];
  return applyChanges(initialState(),rows.map((row)=>({collection:row.collection,id:row.item_id,value:row.payload===null?null:JSON.parse(row.payload)})));
}

function base64(bytes) {
  let binary='';
  for(let index=0;index<bytes.length;index+=8192)binary+=String.fromCharCode(...bytes.subarray(index,index+8192));
  return btoa(binary);
}

async function recordStatus(env,month,status,when,error='',resendId=null) {
  await env.DB.prepare('INSERT INTO monthly_emails (month,status,sent_at,attempted_at,error,resend_id) VALUES (?,?,?,?,?,?) ON CONFLICT(month) DO UPDATE SET status=excluded.status,sent_at=excluded.sent_at,attempted_at=excluded.attempted_at,error=excluded.error,resend_id=excluded.resend_id')
    .bind(month,status,status==='sent'?when:null,when,error,resendId).run();
}

export async function monthlyBackupStatus(env) {
  const rows=(await env.DB.prepare('SELECT month,status,sent_at,attempted_at,error FROM monthly_emails ORDER BY month DESC LIMIT 24').all()).results??[];
  return {months:rows};
}

export async function runMonthlyBackup(env, when=Date.now()) {
  const state=await currentState(env);
  const sent=new Set((await env.DB.prepare("SELECT month FROM monthly_emails WHERE status = 'sent'").all()).results?.map((row)=>row.month)??[]);
  const review=(state.reviews??[]).filter((item)=>item.kind==='month'&&item.status==='complete'&&MONTH_RE.test(item.key)&&item.key<currentMonth(when)&&!sent.has(item.key)).sort((a,b)=>a.key.localeCompare(b.key))[0];
  if(!review)return {status:'waiting'};
  const month=review.key;
  try {
    if(!env.BROWSER?.quickAction||!env.RESEND_API_KEY||!env.RESEND_FROM)throw new Error('月报邮件服务尚未配置');
    const report=monthlyReport(state,month),snapshot=monthlySnapshot(state,month),html=monthlyHtml(report),json=JSON.stringify(snapshot,null,2);
    const pdfResponse=await env.BROWSER.quickAction('pdf',{html,pdfOptions:{format:'a4',printBackground:true}});
    if(!pdfResponse.ok)throw new Error('PDF 月报生成失败');
    const pdfBytes=new Uint8Array(await pdfResponse.arrayBuffer());
    if(new TextDecoder().decode(pdfBytes.subarray(0,4))!=='%PDF')throw new Error('PDF 月报生成失败');
    const htmlBytes=new TextEncoder().encode(html),jsonBytes=new TextEncoder().encode(json);
    if((htmlBytes.length+jsonBytes.length+pdfBytes.length)*4/3>25_000_000)throw new Error('邮件附件过大，请在网站下载完整备份');
    const owner=await env.DB.prepare('SELECT email FROM owner WHERE id = 1').first();
    if(!owner?.email)throw new Error('账号邮箱未配置');
    const attachments=[
      {filename:`my-time-${month}.html`,content:base64(htmlBytes)},
      {filename:`my-time-${month}.pdf`,content:base64(pdfBytes)},
      {filename:`my-time-${month}.json`,content:base64(jsonBytes)},
    ];
    const response=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':`my-time-monthly-${month}`},
      body:JSON.stringify({from:env.RESEND_FROM,to:[owner.email],subject:`我的时间 · ${month} 月报与数据备份`,html,attachments}),
    });
    if(!response.ok)throw new Error('邮件发送失败，请检查 Resend 设置');
    const result=await response.json();
    await recordStatus(env,month,'sent',when,'',result.id??null);
    return {status:'sent',month};
  } catch(error) {
    const message=['月报邮件服务尚未配置','PDF 月报生成失败','邮件附件过大，请在网站下载完整备份','账号邮箱未配置','邮件发送失败，请检查 Resend 设置'].includes(error.message)?error.message:'月报邮件发送失败，稍后自动重试';
    await recordStatus(env,month,'failed',when,message);
    return {status:'failed',month,error:message};
  }
}
