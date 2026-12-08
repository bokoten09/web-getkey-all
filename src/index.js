const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), x=>x.toString(16).padStart(2,'0')).join('');
const hash = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const fail=(error,status=400)=>json({ok:false,error},status);
const eq=async(a,b)=>{if(!a||!b)return false;const x=await hash(a),y=await hash(b);let n=0;for(let i=0;i<x.length;i++)n|=x.charCodeAt(i)^y.charCodeAt(i);return n===0;};
const body=async r=>{const s=await r.text();if(s.length>4096)throw Error('BODY_TOO_LARGE');return JSON.parse(s);};
const cookie=r=>r.headers.get('Cookie')?.match(/(?:^|;\s*)owner=([a-f0-9]{48})(?:;|$)/)?.[1];
const row=(e,id)=>e.DB.prepare('SELECT * FROM sessions WHERE id=?').bind(id).first();
const duration=e=>Math.max(1,Math.min(8760,Number(e.LICENSE_HOURS)||24))*3600000;
function status(s,e,t=Date.now()){if(s.revoked)return 'revoked';if(s.state==='pending')return t>=s.deadline?'link_expired':'pending';if(s.activated)return t>=s.activated+duration(e)?'expired':'active';return t>=s.issued+900000?'key_expired':'ready';}
const alphabet='0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function makeKey(n=10){let out='';while(out.length<n){for(const x of crypto.getRandomValues(new Uint8Array(32))){if(x<248&&out.length<n)out+=alphabet[x%62];}}return 'NB-'+out;}
async function issue(e,id,p){
 let s=await row(e,id);if(!s||s.provider!==p||s.state!=='pending'||s.revoked||s.deadline<=Date.now())return s;
 let n=10;
 for(let attempt=0;attempt<32;attempt++){
  const t=Date.now();
  await e.DB.prepare("UPDATE OR IGNORE sessions SET state='issued',license=?,issued=? WHERE id=? AND provider=? AND state='pending' AND deadline>? AND revoked=0").bind(makeKey(n),t,id,p,t).run();
  s=await row(e,id);if(!s||s.state!=='pending'||s.deadline<=Date.now()||s.revoked)return s;
  if(attempt%4===3){const count=await e.DB.prepare('SELECT CAST(COUNT(*) AS TEXT) AS total FROM sessions WHERE length(license)=? AND substr(license,1,3)=?').bind(n+3,'NB-').first();if(BigInt(count.total)>=62n**BigInt(n))n++;}
 }
 throw Error('KEY_GENERATION_RETRY');
}
// A return token proves possession of the destination URL, not ad completion.
const providersConfig = {
  1: {endpoint:'https://manager.gtraffic.io/api/cong-khai/tao-lien-ket', domain:'https://gtraffic.io/'},
  2: {endpoint:'https://manager.trafficso1.com/api/cong-khai/tao-lien-ket', domain:'https://trafficso1.com/'}
};
async function returnProof(owner,id,provider){
 const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(owner),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode('return-v1:'+id+':'+provider))),x=>x.toString(16).padStart(2,'0')).join('');
}
async function createLink(e,p,id,returnUrl){
 const config=providersConfig[p], token=e['PROVIDER_'+p+'_TOKEN'];
 const endpoint=new URL(config.endpoint);endpoint.searchParams.set('apikey',token);endpoint.searchParams.set('url',returnUrl);
 const r=await fetch(endpoint,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('provider');const d=await r.json();
 if(typeof d.id!=='string'||! /^[a-zA-Z0-9_-]{1,128}$/.test(d.id))throw Error('provider_response');
 return new URL(d.id,config.domain).href;
}
const app = {async fetch(r,e){try{const u=new URL(r.url),p=u.pathname,m=r.method,t=Date.now();
if(!p.startsWith('/api/'))return e.ASSETS.fetch(r);
if(p==='/api/health'&&m==='GET'){await e.DB.prepare('SELECT 1').first();return json({ok:true,demo:e.DEMO_MODE==='true'});}
if(p==='/api/start'&&m==='POST'){
 if(r.headers.get('Origin')!==u.origin)return fail('ORIGIN',403);
 const owner=cookie(r)||rand(),oh=await hash(owner);let providers=Object.keys(providersConfig).filter(i=>e['PROVIDER_'+i+'_TOKEN']);if(e.DEMO_MODE==='true')providers=['demo'];
 if(!providers.length)return fail('NO_PROVIDER_CONFIGURED',503);
 while(providers.length){const i=providers.splice(Math.floor(Math.random()*providers.length),1)[0],id=rand();await e.DB.prepare('INSERT INTO sessions(id,owner,provider,created,deadline) VALUES(?,?,?,?,?)').bind(id,oh,String(i),t,t+1800000).run();const back=u.origin+'/?id='+id;try{const link=i==='demo'?back+'&demo=1':await createLink(e,i,id,u.origin+'/api/return?id='+id+'&proof='+await returnProof(owner,id,i));return json({ok:true,url:link},200,{'Set-Cookie':`owner=${owner}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`});}catch{await e.DB.prepare("UPDATE sessions SET state='failed',revoked=1 WHERE id=? AND state='pending'").bind(id).run();}}
 return fail('PROVIDERS_UNAVAILABLE',503);}
if(p==='/api/return'&&m==='GET'){
 const id=u.searchParams.get('id')||'',proof=u.searchParams.get('proof')||'',owner=cookie(r);
 if(!/^[a-f0-9]{48}$/.test(id)||!owner||! /^[a-f0-9]{64}$/.test(proof))return fail('INVALID_RETURN',403);
 const s=await row(e,id);
 if(!s||!providersConfig[s.provider]||!await eq(s.owner,await hash(owner))||!await eq(proof,await returnProof(owner,id,s.provider)))return fail('INVALID_RETURN',403);
 if(!s.revoked&&s.state==='pending'&&s.deadline>Date.now())await issue(e,id,s.provider);
 return new Response(null,{status:303,headers:{Location:u.origin+'/?id='+id,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
if(p==='/api/session'&&m==='GET'){const s=await row(e,u.searchParams.get('id')||'');if(!s||!cookie(r)||!await eq(s.owner,await hash(cookie(r))))return fail('NOT_FOUND',404);return json({ok:true,status:status(s,e),key:s.license,deadline:s.deadline,activation_deadline:s.issued?s.issued+900000:null,expires_at:s.activated?s.activated+duration(e):null});}
if(p==='/api/demo'&&m==='POST'){if(e.DEMO_MODE!=='true'||r.headers.get('Origin')!==u.origin)return fail('DISABLED',403);const b=await body(r),s=await row(e,b.id||'');if(!s||!cookie(r)||!await eq(s.owner,await hash(cookie(r))))return fail('NOT_FOUND',404);await issue(e,s.id,'demo');return json({ok:true});}
if(/^\/api\/callback\/[123]$/.test(p)&&m==='POST'){const i=p.at(-1);if(!await eq(r.headers.get('Authorization'),'Bearer '+(e['CALLBACK_'+i+'_SECRET']||'') )||!e['CALLBACK_'+i+'_SECRET'])return fail('UNAUTHORIZED',401);const b=await body(r);if(b.verified!==true||typeof b.session_id!=='string')return fail('UNVERIFIED');const s=await issue(e,b.session_id,i);return s&&s.provider===i&&s.state==='issued'?json({ok:true}):fail('INVALID_OR_EXPIRED',409);}
if(p==='/api/verify'&&m==='POST'){const b=await body(r);if(typeof b.key!=='string'||typeof b.device_id!=='string'||!b.device_id.trim()||b.device_id.length>256)return fail('INVALID_INPUT');const device=await hash(b.device_id);await e.DB.prepare("UPDATE sessions SET activated=?,device=? WHERE license=? AND state='issued' AND revoked=0 AND activated IS NULL AND issued+900000>? AND (provider!='demo' OR ?='true')").bind(t,device,b.key,t,e.DEMO_MODE||'false').run();const s=await e.DB.prepare('SELECT * FROM sessions WHERE license=?').bind(b.key).first();if(!s||(s.provider==='demo'&&e.DEMO_MODE!=='true'))return fail('INVALID_KEY',403);if(status(s,e)!=='active'||s.device!==device)return fail(s.device&&s.device!==device?'DEVICE_MISMATCH':status(s,e),403);return json({ok:true,expires_at:s.activated+duration(e),server_time:t});}
if(p.startsWith('/api/admin/')){if(!e.ADMIN_TOKEN||!await eq(r.headers.get('Authorization'),'Bearer '+e.ADMIN_TOKEN))return fail('UNAUTHORIZED',401);if(p==='/api/admin/list'&&m==='GET'){const d=await e.DB.prepare('SELECT * FROM sessions ORDER BY created DESC LIMIT 200').all();return json({ok:true,items:d.results.map(s=>({id:s.id,provider:s.provider,key:s.license,status:status(s,e),created:s.created}))});}if(p==='/api/admin/revoke'&&m==='POST'){const b=await body(r);await e.DB.prepare('UPDATE sessions SET revoked=1 WHERE id=?').bind(b.id||'').run();return json({ok:true});}}
return fail('NOT_FOUND',404);
}catch(err){return fail('SERVER_ERROR',500);}}};

export default {async fetch(r,e){
 const u=new URL(r.url), origin=r.headers.get('Origin');
 const admin=u.pathname.startsWith('/api/admin/');
 const allowed=admin && !!e.GITHUB_ORIGIN && origin===e.GITHUB_ORIGIN;
 const cors={'Access-Control-Allow-Origin':origin||'', 'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Vary':'Origin'};
 if(admin && r.method==='OPTIONS')return allowed?new Response(null,{status:204,headers:cors}):fail('ORIGIN',403);
 const res=await app.fetch(r,e);
 if(!allowed)return res;
 const headers=new Headers(res.headers);for(const [k,v] of Object.entries(cors))headers.set(k,v);
 return new Response(res.body,{status:res.status,headers});
}};
