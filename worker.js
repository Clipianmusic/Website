const CONTACT_EMAIL = 'clipianmusic@gmail.com';
const VIDEO_ID = 'aNfoVI2KowM';
const CONSENT = 'Sign up to our mailing list to receive news and gig updates by email';
const DEFAULT_BIO = 'Clipian are a three-piece band.';
const initialized = new WeakSet();
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS gigs (id INTEGER PRIMARY KEY AUTOINCREMENT,date TEXT NOT NULL,venue TEXT NOT NULL,location TEXT NOT NULL,time TEXT NOT NULL DEFAULT '',tickets_url TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '')",
  "CREATE INDEX IF NOT EXISTS gigs_date_idx ON gigs(date)",
  "CREATE TABLE IF NOT EXISTS pending_signups (token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,first_name TEXT NOT NULL DEFAULT '',last_name TEXT NOT NULL DEFAULT '',expires_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS pending_signups_email_idx ON pending_signups(email)",
  "CREATE TABLE IF NOT EXISTS mailing_consent (id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT NOT NULL,confirmed_at TEXT NOT NULL,consent_text TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS site_content (key TEXT PRIMARY KEY,value TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS analytics_totals (day TEXT NOT NULL,dimension TEXT NOT NULL,label TEXT NOT NULL,views INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,dimension,label))",
  "CREATE TABLE IF NOT EXISTS mailing_events (id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT NOT NULL,event TEXT NOT NULL,detail TEXT NOT NULL,occurred_at TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS mailing_events_email ON mailing_events(email)",
  "CREATE TABLE IF NOT EXISTS policy_versions (id INTEGER PRIMARY KEY AUTOINCREMENT,body TEXT NOT NULL,published_at TEXT NOT NULL)"
];
async function ensureSchema(env){
  if(!env.DB)fail(503,'Database not configured.');
  if(initialized.has(env.DB))return;
  await env.DB.batch(SCHEMA.map(sql=>env.DB.prepare(sql)));
  initialized.add(env.DB);
}
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src https://www.youtube-nocookie.com https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};
class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const fail=(status,message)=>{throw new HttpError(status,message);};
const method=(req,...allowed)=>{if(!allowed.includes(req.method)) fail(405,'Method not allowed.');};
function sameOrigin(req,url){
  if(req.headers.get('Origin')!==url.origin||req.headers.get('Sec-Fetch-Site')==='cross-site') fail(403,'Invalid request origin.');
}
async function body(req,url){
  sameOrigin(req,url);
  if(!req.headers.get('Content-Type')?.startsWith('application/json'))fail(415,'Expected JSON.');
  if(Number(req.headers.get('Content-Length'))>16000)fail(413,'Request is too large.');
  const input=await req.text();
  if(input.length>16000)fail(413,'Request is too large.');
  let data;try{data=JSON.parse(input);}catch{fail(400,'Invalid JSON.');}
  if(!data||typeof data!=='object'||Array.isArray(data))fail(400,'Invalid request.');
  return data;
}
function field(value,label,max,required=false){
  if(value==null)value='';
  if(typeof value!=='string')fail(400,'Invalid '+label+'.');
  const s=value.trim();
  if((required&&!s)||s.length>max)fail(400,'Please enter a valid '+label+' (maximum '+max+' characters).');
  return s;
}
function email(value){
  const s=field(value,'email address',254,true).toLowerCase();
  if(!/^[^\s@<>,";]+@[^\s@<>,";]+\.[^\s@<>,";]+$/.test(s))fail(400,'Please enter a valid email address.');
  return s;
}
function validateDate(value){
  const date=field(value,'date',10,true);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))fail(400,'Invalid gig date.');
  const d=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date)fail(400,'Invalid gig date.');
  return date;
}
function gigValues(b){
  const date=validateDate(b.date);
  const venue=field(b.venue,'venue',160,true);
  const location=field(b.location,'location',160,true);
  const time=field(b.time,'time',80);
  const tickets=field(b.tickets_url,'ticket URL',2000);
  const notes=field(b.notes,'notes',500);
  if(tickets){
    let u;try{u=new URL(tickets);}catch{fail(400,'Enter a complete ticket URL.');}
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password)fail(400,'Ticket URL must use HTTP or HTTPS.');
  }
  return [date,venue,location,time,tickets,notes];
}
function todayLondon(){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=t=>parts.find(p=>p.type===t).value;
  return get('year')+'-'+get('month')+'-'+get('day');
}
const SELECT_GIGS='SELECT id,date,venue,location,time,tickets_url,notes FROM gigs';
async function publicGigs(req,env){
  method(req,'GET');
  await ensureSchema(env);
  const {results}=await env.DB.prepare(SELECT_GIGS+' WHERE date>=? ORDER BY date ASC,id ASC').bind(todayLondon()).all();
  return json(results);
}
async function adminGigs(req,env,url){
  method(req,'GET','POST','PUT','DELETE');
  await ensureSchema(env);
  if(req.method==='GET')return json((await env.DB.prepare(SELECT_GIGS+' ORDER BY date ASC,id ASC').all()).results);
  const b=await body(req,url);
  if(req.method==='POST'){
    const result=await env.DB.prepare('INSERT INTO gigs(date,venue,location,time,tickets_url,notes) VALUES(?,?,?,?,?,?)').bind(...gigValues(b)).run();
    return json({ok:true,id:result.meta.last_row_id},201);
  }
  if(!Number.isSafeInteger(b.id)||b.id<1)fail(400,'Invalid gig ID.');
  let result;
  if(req.method==='PUT')result=await env.DB.prepare('UPDATE gigs SET date=?,venue=?,location=?,time=?,tickets_url=?,notes=? WHERE id=?').bind(...gigValues(b),b.id).run();
  else result=await env.DB.prepare('DELETE FROM gigs WHERE id=?').bind(b.id).run();
  if(!result.meta.changes)fail(404,'Gig not found.');
  return json({ok:true});
}
const decode64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const parse64=s=>JSON.parse(new TextDecoder().decode(decode64(s)));
async function accessAuthorized(req,env){
  if(!env.ACCESS_TEAM_DOMAIN||!env.ACCESS_AUD)return false;
  try{
    const issuer=env.ACCESS_TEAM_DOMAIN.replace(/\/$/,'');
    if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/i.test(issuer))return false;
    const token=req.headers.get('Cf-Access-Jwt-Assertion');
    if(!token||token.length>20000)return false;
    const [h,p,s,...rest]=token.split('.');
    if(rest.length||!s)return false;
    const header=parse64(h),claims=parse64(p),now=Date.now()/1000;
    if(header.alg!=='RS256'||claims.iss!==issuer||!(Array.isArray(claims.aud)?claims.aud:[claims.aud]).includes(env.ACCESS_AUD)||!Number.isFinite(claims.exp)||claims.exp<=now||(claims.nbf!=null&&(!Number.isFinite(claims.nbf)||claims.nbf>now))||typeof claims.email!=='string'||!claims.email)return false;
    const r=await fetch(issuer+'/cdn-cgi/access/certs',{signal:AbortSignal.timeout(8000),cf:{cacheTtl:300,cacheEverything:true}});
    if(!r.ok)return false;
    const {keys}=await r.json();
    const jwk=keys.find(k=>k.kid===header.kid&&k.kty==='RSA');
    if(!jwk)return false;
    const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode64(s),new TextEncoder().encode(h+'.'+p));
  }catch{return false;}
}
async function verifyTurnstile(req,env,url,b,action){
  if(!env.TURNSTILE_SECRET_KEY||!env.TURNSTILE_SITE_KEY)fail(503,'Verification is not available right now.');
  const token=field(b.turnstile_token,'verification token',2048,true);
  const details={secret:env.TURNSTILE_SECRET_KEY,response:token};
  const ip=req.headers.get('CF-Connecting-IP');if(ip)details.remoteip=ip;
  let result;try{
    const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(details),signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error();
    result=await r.json();
  }catch{fail(503,'Verification is temporarily unavailable. Please try again.');}
  if(!result.success||result.hostname!==url.hostname||result.action!==action)fail(400,'Verification failed. Please try again.');
}
async function resend(key,path,method='GET',data){
  if(!key)fail(503,'Email service is not configured.');
  let response;
  try{
    response=await fetch('https://api.resend.com/'+path,{method,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(12000)});
  }catch{fail(502,'Email service is temporarily unavailable. Please try again.');}
  let result;try{result=await response.json();}catch{result={};}
  return {ok:response.ok,status:response.status,data:result};
}
async function sendEmail(env,payload){
  if(!env.RESEND_FROM)fail(503,'Email service is not configured.');
  const r=await resend(env.RESEND_API_KEY,'emails','POST',{from:env.RESEND_FROM,...payload});
  if(!r.ok)fail(502,'Email could not be sent. Please try again later.');
}
async function contact(req,env,url){
  method(req,'POST');
  const b=await body(req,url);
  if(b.website)return json({ok:true,message:'Thank you for getting in touch.'});
  const first=field(b.first_name,'first name',100,typeof b.name!=='string');
  const last=field(b.last_name,'last name',100,typeof b.name!=='string');
  const name=first||last?[first,last].filter(Boolean).join(' '):field(b.name,'name',200,true);
  const address=email(b.email),message=field(b.message,'message',4000),location=field(b.location,'location',150);
  const consent=b.consent===true,copy=b.copy===true;
  if(!message&&!consent)fail(400,'Enter a message or tick the mailing list box.');
  if(copy&&!message)fail(400,'Enter a message to receive a copy.');
  await verifyTurnstile(req,env,url,b,'contact');
  const outcome=[],errors=[];
  let messageSent=false,mailingAccepted=false;
  if(message){
    const text='Name: '+name+'\nEmail: '+address+(location?'\nLocation: '+location:'')+'\n\n'+message;
    try{
      await sendEmail(env,{to:[CONTACT_EMAIL],subject:'Clipian website enquiry',reply_to:address,text});
      messageSent=true;outcome.push('Your message has been sent.');
    }catch{errors.push('Your message could not be sent. Please try again later.');}
    if(copy&&messageSent){
      try{
        await sendEmail(env,{to:[address],subject:'Copy of your message to Clipian',reply_to:CONTACT_EMAIL,text});
        outcome.push('A copy has been emailed to you.');
      }catch{errors.push('Your message was sent, but the copy could not be emailed.');}
    }
  }
  if(consent){
    try{
      outcome.push(await signupImmediately(env,address,first,last));
      mailingAccepted=true;
    }catch{errors.push('Mailing list signup could not be completed. Please try again later.');}
  }
  const partial=errors.length>0;
  if(!outcome.length)fail(503,errors.join(' ')||'Unable to submit right now.');
  return json({ok:true,partial,messageSent,mailingAccepted,message:[...outcome,...errors].join(' ')});
}
async function bio(req,env,url,admin=false){
  method(req,...(admin?['GET','PUT']:['GET']));
  await ensureSchema(env);
  if(req.method==='PUT'){
    const b=await body(req,url),value=field(b.bio,'band bio',2000,true);
    await env.DB.prepare("INSERT INTO site_content(key,value) VALUES('bio',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(value).run();
    return json({ok:true,bio:value});
  }
  const record=await env.DB.prepare("SELECT value FROM site_content WHERE key='bio'").first();
  return json({bio:record?.value??DEFAULT_BIO});
}
async function hashToken(token){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
function randomToken(){return [...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');}
function mailingConfigured(env){return !!(env.RESEND_MAILING_API_KEY&&env.RESEND_SEGMENT_ID);}
async function mailingSignup(req,env,url){
  method(req,'POST');
  const b=await body(req,url);
  const generic='Thank you for joining our mailing list.';
  if(b.website)return json({ok:true,message:generic});
  const address=email(b.email),first=field(b.first_name,'first name',100),last=field(b.last_name,'last name',100);
  if(b.consent!==true)fail(400,'Please confirm that you want to receive mailing list updates.');
  await verifyTurnstile(req,env,url,b,'mailing');
  const message=await signupImmediately(env,address,first,last);
  return json({ok:true,message});
}
// Match the original site's single opt-in: the verified form request supplies consent.
async function signupImmediately(env,address,first,last){
  if(!mailingConfigured(env))fail(503,'Mailing list is not configured.');
  await ensureSchema(env);
  const joined=await subscribe(env,{email:address,first_name:first,last_name:last});
  await env.DB.batch([
    env.DB.prepare('INSERT INTO mailing_consent(email,confirmed_at,consent_text) VALUES(?,?,?)').bind(address,new Date().toISOString(),CONSENT+' (website opt-in; email address not independently verified)'),
    env.DB.prepare('DELETE FROM pending_signups WHERE email=?').bind(address)
  ]);
  return joined?'Thank you for joining our mailing list.':'You are already on our mailing list.';
}
// Retain the separate admin invitation flow and links already issued.
async function requestSignup(env,url,address,first,last){
  const generic='Check your inbox for a confirmation email to join the mailing list.';
  if(!mailingConfigured(env)||!env.RESEND_API_KEY||!env.RESEND_FROM)fail(503,'Mailing list invitation is not configured.');
  await ensureSchema(env);
  const now=Date.now(),token=randomToken(),hash=await hashToken(token);
  await env.DB.prepare('DELETE FROM pending_signups WHERE expires_at<=?').bind(now).run();
  const recent=await env.DB.prepare('SELECT token_hash FROM pending_signups WHERE email=? AND expires_at>?').bind(address,now+23.5*60*60*1000).first();
  // At most one confirmation email per address in a half-hour window.
  if(recent)return generic;
  await env.DB.prepare('INSERT INTO pending_signups(token_hash,email,first_name,last_name,expires_at) VALUES(?,?,?,?,?)').bind(hash,address,first,last,now+86400000).run();
  const link=new URL('/api/mailing-list/confirm',env.SITE_ORIGIN||url.origin);
  link.searchParams.set('token',token);
  try{await sendEmail(env,{to:[address],subject:'Confirm your Clipian mailing list signup',text:'Thanks for signing up to hear from Clipian.\n\nConfirm your subscription: '+link.href+'\n\nThis link expires in 24 hours. If you did not request this, you can ignore this email.'});}
  catch(e){await env.DB.prepare('DELETE FROM pending_signups WHERE token_hash=?').bind(hash).run();throw e;}
  return generic;
}
const ensureResend=r=>{if(!r.ok)fail(502,'Mailing list service is temporarily unavailable. Please try again.');return r.data;};
async function subscribe(env,signup){
  const key=env.RESEND_MAILING_API_KEY,segment=env.RESEND_SEGMENT_ID;
  let existing=await resend(key,'contacts/'+encodeURIComponent(signup.email));
  let contact;
  if(existing.status===404){
    const created=await resend(key,'contacts','POST',{email:signup.email,first_name:signup.first_name,last_name:signup.last_name,unsubscribed:false,segments:[{id:segment}]});
    if(created.ok)return true;
    else {existing=await resend(key,'contacts/'+encodeURIComponent(signup.email));contact=ensureResend(existing);}
  }else contact=ensureResend(existing);
  if(!contact.id)fail(502,'Mailing list service is temporarily unavailable.');
  const path='contacts/'+encodeURIComponent(contact.id);
  const memberships=ensureResend(await resend(key,path+'/segments'));
  if(!Array.isArray(memberships.data))fail(502,'Mailing list service is temporarily unavailable.');
  const already=memberships.data.some(s=>s.id===segment);
  if(!already)ensureResend(await resend(key,path+'/segments/'+encodeURIComponent(segment),'POST'));
  if(contact.unsubscribed===true)ensureResend(await resend(key,path,'PATCH',{unsubscribed:false}));
  return !already||contact.unsubscribed===true;
}
function confirmPage(title,message,token='',status=200){
  // All interpolated values are fixed messages or a validated hexadecimal token.
  const action=token?'<form method="post" action="/api/mailing-list/confirm"><input type="hidden" name="token" value="'+token+'"><button class="button" type="submit">Confirm subscription</button></form>':'';
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>'+title+' · Clipian</title><link rel="stylesheet" href="/styles.css"></head><body><main class="section mailing"><div class="container"><a class="wordmark" href="/">clipian<span>.</span></a><h1>'+title+'</h1><p>'+message+'</p>'+action+'<p><a href="/">Return to Clipian</a></p></div></main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
async function confirmSignup(req,env,url){
  method(req,'GET','POST');
  await ensureSchema(env);
  let token=url.searchParams.get('token');
  if(req.method==='POST'){
    sameOrigin(req,url);
    if(!req.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded'))fail(415,'Invalid form.');
    if(Number(req.headers.get('Content-Length'))>1000)fail(413,'Invalid form.');
    const form=await req.text();if(form.length>1000)fail(413,'Invalid form.');
    token=new URLSearchParams(form).get('token');
  }
  if(!token||!(/^[a-f0-9]{64}$/).test(token))return confirmPage('Invalid link','Please sign up again on the homepage.','',400);
  const hash=await hashToken(token);
  const signup=await env.DB.prepare('SELECT email,first_name,last_name FROM pending_signups WHERE token_hash=? AND expires_at>?').bind(hash,Date.now()).first();
  if(!signup)return confirmPage('Link expired','This link has expired or has already been used. Please sign up again if needed.','',410);
  if(req.method==='GET')return confirmPage('Confirm your subscription','Click below to receive news and gig updates from Clipian.',token);
  try{
    if(!mailingConfigured(env))fail(503,'Mailing list not configured.');
    await subscribe(env,signup);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO mailing_consent(email,confirmed_at,consent_text) SELECT email,?,? FROM pending_signups WHERE token_hash=?').bind(new Date().toISOString(),CONSENT,hash),
      env.DB.prepare('DELETE FROM pending_signups WHERE email=?').bind(signup.email)
    ]);
    return confirmPage('You’re on the list','Thanks for signing up. We’ll be in touch with news and gig updates.');
  }catch{return confirmPage('Please try again','We couldn’t confirm your subscription right now. You can try again below.',token,503);}
}
async function thumbnail(req){
  method(req,'GET');
  // Prefer the full-resolution thumbnail, falling back if the video has no HD poster.
  for(const name of ['maxresdefault.jpg','hqdefault.jpg']){
    try{
      const r=await fetch('https://i.ytimg.com/vi/'+VIDEO_ID+'/'+name,{signal:AbortSignal.timeout(5000),cf:{cacheEverything:true,cacheTtl:86400}});
      if(!r.ok||!r.headers.get('Content-Type')?.startsWith('image/'))continue;
      return new Response(r.body,{headers:{'Content-Type':r.headers.get('Content-Type'),'Cache-Control':'public, max-age=86400'}});
    }catch{}
  }
  return new Response(null,{status:404});
}
async function analyticsHit(req,env,url){
  method(req,'POST');
  const b=await body(req,url);
  if(req.headers.get('DNT')==='1'||req.headers.get('Sec-GPC')==='1')return new Response(null,{status:204});
  const ua=req.headers.get('User-Agent')||'';
  if(/bot|crawler|spider|headless/i.test(ua))return new Response(null,{status:204});
  if(!['Home','Privacy'].includes(b.page))fail(400,'Invalid page.');
  let source='Direct / unknown';
  try{const ref=new URL(b.referrer);if(ref.origin===url.origin)source='Internal';else if(['http:','https:'].includes(ref.protocol))source=ref.hostname.slice(0,120);}catch{}
  const country=typeof req.cf?.country==='string'?req.cf.country.slice(0,3):'Unknown';
  const device=/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)?'Tablet':/Mobile|iPhone|Android/i.test(ua)?'Mobile':'Desktop / other';
  await ensureSchema(env);
  await env.DB.batch([['total','All'],['page',b.page],['country',country],['source',source],['device',device]].map(([dimension,label])=>env.DB.prepare('INSERT INTO analytics_totals(day,dimension,label,views) VALUES(?,?,?,1) ON CONFLICT(day,dimension,label) DO UPDATE SET views=views+1').bind(todayLondon(),dimension,label)));
  return new Response(null,{status:204});
}
function rangeDates(days){
  const end=todayLondon(),day=Date.parse(end+'T00:00:00Z');
  return Array.from({length:days},(_,i)=>new Date(day-(days-1-i)*86400000).toISOString().slice(0,10));
}
async function analyticsAdmin(req,env,url){
  method(req,'GET');await ensureSchema(env);
  const days=Number(url.searchParams.get('days')||30);
  if(![7,30,90].includes(days))fail(400,'Invalid date range.');
  const dates=rangeDates(days),since=dates[0],dimensions=['page','country','source','device'];
  const results=await env.DB.batch([
    env.DB.prepare("SELECT day,SUM(views) AS views FROM analytics_totals WHERE dimension='total' AND day>=? GROUP BY day ORDER BY day").bind(since),
    ...dimensions.map(key=>env.DB.prepare('SELECT label,SUM(views) AS views FROM analytics_totals WHERE dimension=? AND day>=? GROUP BY label ORDER BY views DESC,label LIMIT 100').bind(key,since))
  ]);
  const byDate=new Map(results[0].results.map(r=>[r.day,Number(r.views)]));
  const trend=dates.map(date=>({date,views:byDate.get(date)||0}));
  return json({days,total:trend.reduce((n,d)=>n+d.views,0),trend,...Object.fromEntries(dimensions.map((key,i)=>[key,results[i+1].results]))});
}
async function overview(req,env){
  method(req,'GET');await ensureSchema(env);
  const today=todayLondon(),since=rangeDates(30)[0];
  const [gigs,views,consent,bio]=await Promise.all([
    env.DB.prepare('SELECT id,date,venue,location FROM gigs WHERE date>=? ORDER BY date,id LIMIT 5').bind(today).all(),
    env.DB.prepare("SELECT COALESCE(SUM(views),0) AS total FROM analytics_totals WHERE day>=? AND dimension='total'").bind(since).first(),
    env.DB.prepare('SELECT COUNT(DISTINCT email) AS total FROM mailing_consent WHERE confirmed_at>=?').bind(since).first(),
    env.DB.prepare("SELECT value FROM site_content WHERE key='bio'").first()
  ]);
  const count=await env.DB.prepare('SELECT COUNT(*) AS total FROM gigs WHERE date>=?').bind(today).first();
  return json({upcoming:count.total,nextGigs:gigs.results,views:Number(views.total),confirmed:Number(consent.total),bio:bio?.value??DEFAULT_BIO,mailingReady:mailingConfigured(env),contactReady:!!(env.RESEND_API_KEY&&env.RESEND_FROM&&env.TURNSTILE_SITE_KEY&&env.TURNSTILE_SECRET_KEY)});
}
async function mailingAdmin(req,env,url){
  method(req,'GET','POST');
  if(!env.RESEND_MAILING_API_KEY||!env.RESEND_SEGMENT_ID)fail(503,'Connect Resend before managing the mailing list.');
  const key=env.RESEND_MAILING_API_KEY,segment=env.RESEND_SEGMENT_ID;
  if(req.method==='GET'){
    const params=new URLSearchParams({limit:'100',segment_id:segment});
    const after=url.searchParams.get('after');
    if(after)params.set('after',field(after,'cursor',100,true));
    const data=ensureResend(await resend(key,'contacts?'+params));
    if(!Array.isArray(data.data))fail(502,'Unable to load mailing list.');
    const contacts=data.data.map(c=>({id:c.id,email:c.email,first_name:c.first_name||'',last_name:c.last_name||'',created_at:c.created_at||'',unsubscribed:c.unsubscribed===true}));
    return json({contacts,next:data.has_more&&contacts.length?contacts.at(-1).id:null});
  }
  const b=await body(req,url),address=email(b.email);
  if(b.action==='invite'){
    if(b.consent!==true)fail(400,'Confirm that this person requested the mailing list invitation.');
    const first=field(b.first_name,'first name',100),last=field(b.last_name,'last name',100);
    return json({ok:true,message:await requestSignup(env,url,address,first,last)});
  }
  if(b.action!=='remove')fail(400,'Invalid action.');
  const person=ensureResend(await resend(key,'contacts/'+encodeURIComponent(address)));
  const path='contacts/'+encodeURIComponent(person.id);
  const membership=ensureResend(await resend(key,path+'/segments'));
  if(!Array.isArray(membership.data)||!membership.data.some(s=>s.id===segment))fail(404,'Contact is not in the Clipian list.');
  await ensureSchema(env);
  ensureResend(await resend(key,path+'/segments/'+encodeURIComponent(segment),'DELETE'));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM pending_signups WHERE email=?').bind(address),
    env.DB.prepare('INSERT INTO mailing_events(email,event,detail,occurred_at) VALUES(?,?,?,?)').bind(address,'removed','Removed from the Clipian segment by an admin.',new Date().toISOString())
  ]);
  return json({ok:true,message:'Contact removed from the Clipian mailing list.'});
}
async function consentHistory(req,env,url){
  method(req,'GET');await ensureSchema(env);
  const address=email(url.searchParams.get('email'));
  const rows=(await env.DB.prepare("SELECT confirmed_at AS occurred_at,CASE WHEN consent_text LIKE '%website opt-in; email address not independently verified%' THEN 'opted_in' ELSE 'confirmed' END AS event,consent_text AS detail FROM mailing_consent WHERE email=? UNION ALL SELECT occurred_at,event,detail FROM mailing_events WHERE email=? ORDER BY occurred_at DESC LIMIT 100").bind(address,address).all()).results;
  return json({events:rows});
}
async function adminPolicy(req,env,url){
  method(req,'GET','POST');await ensureSchema(env);
  if(req.method==='GET'){
    const draft=await env.DB.prepare("SELECT value FROM site_content WHERE key='privacy_draft'").first();
    const versions=(await env.DB.prepare('SELECT id,body,published_at FROM policy_versions ORDER BY id DESC LIMIT 20').all()).results;
    return json({draft:draft?.value||'',versions});
  }
  const b=await body(req,url),text=field(b.body,'policy text',10000,true);
  if(!['draft','publish'].includes(b.action))fail(400,'Invalid action.');
  const save=env.DB.prepare("INSERT INTO site_content(key,value) VALUES('privacy_draft',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(text);
  if(b.action==='publish')await env.DB.batch([save,env.DB.prepare('INSERT INTO policy_versions(body,published_at) VALUES(?,?)').bind(text,new Date().toISOString())]);
  else await save.run();
  return json({ok:true});
}
const escapeHTML=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
async function publicPolicy(req,env){
  method(req,'GET');await ensureSchema(env);
  const latest=await env.DB.prepare('SELECT body,published_at FROM policy_versions ORDER BY id DESC LIMIT 1').first();
  const content=latest?'<p>Updated '+escapeHTML(latest.published_at.slice(0,10))+'</p><div class="policy-text">'+escapeHTML(latest.body)+'</div>':'<p>Privacy information has not yet been published. Please contact <a href="mailto:'+CONTACT_EMAIL+'">'+CONTACT_EMAIL+'</a> with any questions.</p>';
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy · Clipian</title><link rel="stylesheet" href="/styles.css"><script src="/analytics.js" defer></script></head><body><header class="masthead"><div class="masthead-inner"><a class="wordmark" href="/">clipian<span>.</span></a><nav><a href="/">Back to website</a></nav></div></header><main class="section"><div class="container"><h1>Privacy &amp; cookies</h1>'+content+'</div></main></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
async function route(req,env){
  const url=new URL(req.url);
  const path=decodeURIComponent(url.pathname).replace(/\/+$/,'')||'/';
  // A page is retained in the source but is deliberately not served.
  if(path==='/shop'||path.startsWith('/shop/'))return new Response('Not found',{status:404});
  if(path==='/admin'||path.startsWith('/admin/')){
    if(!await accessAuthorized(req,env))return new Response('Admin access requires Cloudflare Access authentication.',{status:403,headers:{'Cache-Control':'no-store'}});
    if(path==='/admin/api/gigs')return adminGigs(req,env,url);
    if(path==='/admin/api/bio')return bio(req,env,url,true);
    if(path==='/admin/api/overview')return overview(req,env);
    if(path==='/admin/api/analytics')return analyticsAdmin(req,env,url);
    if(path==='/admin/api/mailing-list')return mailingAdmin(req,env,url);
    if(path==='/admin/api/consent-history')return consentHistory(req,env,url);
    if(path==='/admin/api/policy')return adminPolicy(req,env,url);
    if(path.startsWith('/admin/api/'))return json({error:'Not found.'},404);
    // Serve the HTML explicitly at both /admin and /admin/; do not redirect-loop.
    const pages=['/admin','/admin/overview','/admin/bio','/admin/gigs','/admin/analytics','/admin/mailing-list','/admin/consent-history','/admin/policies','/admin/index.html'];
    if(![...pages,'/admin/admin.js','/admin/admin.css'].includes(path))return new Response('Not found',{status:404});
    const target=pages.includes(path)?'/admin/index.html':path;
    const response=await env.ASSETS.fetch(new Request(new URL(target,url),req));
    const out=new Response(response.body,response);out.headers.set('Cache-Control','no-store');return out;
  }
  if(path==='/api/gigs')return publicGigs(req,env);
  if(path==='/api/analytics')return analyticsHit(req,env,url);
  if(path==='/privacy')return publicPolicy(req,env);
  if(path==='/api/bio')return bio(req,env,url);
  if(path==='/api/config'){method(req,'GET');return json({turnstileSiteKey:env.TURNSTILE_SITE_KEY||null});}
  if(path==='/api/contact')return contact(req,env,url);
  if(path==='/api/mailing-list')return mailingSignup(req,env,url);
  if(path==='/api/mailing-list/confirm')return confirmSignup(req,env,url);
  if(path==='/api/video-thumbnail')return thumbnail(req);
  if(path==='/gigmaillist'||path==='/gigmaillist/index.html')return Response.redirect(new URL('/#mailing-list',url),302);
  if(path==='/api'||path.startsWith('/api/'))return json({error:'Not found.'},404);
  if(!['/','/index.html','/styles.css','/script.js','/analytics.js','/assets/clipian.webp'].includes(path))return new Response('Not found',{status:404});
  const target=path==='/'?'/index.html':path;
  return env.ASSETS.fetch(new Request(new URL(target,url),req));
}
export default {
  async fetch(req,env){
    let response;
    try{response=await route(req,env);}
    catch(error){
      response=error instanceof HttpError?json({error:error.message},error.status):json({error:'Service temporarily unavailable.'},503);
      if(!(error instanceof HttpError))console.error('Worker request failed:',error.name);
    }
    const result=new Response(response.body,response);
    for(const [key,value] of Object.entries(securityHeaders))if(!result.headers.has(key))result.headers.set(key,value);
    return result;
  }
};
