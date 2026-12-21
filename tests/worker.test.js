import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../worker.js';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../migrations/0001_initial.sql',import.meta.url),'utf8'));
const D1={
  prepare(sql){return statement(sql,[]);},
  async batch(statements){db.exec('BEGIN');try{const results=await Promise.all(statements.map(s=>s.run()));db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}
};
function statement(sql,params){return{
  bind(...args){return statement(sql,args);},
  async all(){return {results:db.prepare(sql).all(...params)};},
  async first(){return db.prepare(sql).get(...params)||null;},
  async run(){const r=db.prepare(sql).run(...params);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};}
};}
const env={
  DB:D1,ASSETS:{fetch:async req=>new Response('Asset: '+new URL(req.url).pathname)},
  ACCESS_TEAM_DOMAIN:'https://test-team.cloudflareaccess.com',ACCESS_AUD:'test-aud',
  RESEND_API_KEY:'mock-send-key',RESEND_MAILING_API_KEY:'mock-contacts-key',RESEND_SEGMENT_ID:'new-segment',RESEND_FROM:'Clipian <mock@example.test>',
  TURNSTILE_SITE_KEY:'mock-site',TURNSTILE_SECRET_KEY:'mock-secret',SITE_ORIGIN:'https://clipian.example'
};
const origin='https://clipian.example',keypair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...await crypto.subtle.exportKey('jwk',keypair.publicKey),kid:'test-key'};
const b64=x=>Buffer.from(x).toString('base64url');
async function jwt(overrides={}){
  const head=b64(JSON.stringify({alg:'RS256',kid:'test-key'}));
  const claims=b64(JSON.stringify({iss:env.ACCESS_TEAM_DOMAIN,aud:[env.ACCESS_AUD],exp:Math.floor(Date.now()/1000)+1200,email:'admin@example.test',...overrides}));
  const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keypair.privateKey,new TextEncoder().encode(head+'.'+claims));
  return head+'.'+claims+'.'+b64(new Uint8Array(sig));
}
const token=await jwt(),sent=[],contacts=new Map(),memberships=new Map();
const originalFetch=globalThis.fetch;
globalThis.fetch=async(input,options={})=>{
  const url=new URL(input instanceof Request?input.url:input);
  const response=(value,status=200)=>Response.json(value,{status});
  if(url.hostname==='test-team.cloudflareaccess.com')return response({keys:[jwk]});
  if(url.hostname==='challenges.cloudflare.com'){
    const body=JSON.parse(options.body);
    return response({success:body.response!=='bad',hostname:'clipian.example',action:body.response==='mail-token'?'mailing':'contact'});
  }
  if(url.hostname==='api.resend.com'){
    const m=options.method;
    if(url.pathname==='/emails'&&m==='POST'){sent.push(JSON.parse(options.body));return response({id:'message'});}
    if(url.pathname==='/contacts'&&m==='POST'){
      const payload=JSON.parse(options.body);const contact={...payload,id:'contact-'+contacts.size};contacts.set(payload.email,contact);return response({id:contact.id});
    }
    const parts=url.pathname.split('/'),id=decodeURIComponent(parts[2]||'');
    const found=contacts.get(id)||[...contacts.values()].find(c=>c.id===id);
    if(!found)return response({error:'Not found'},404);
    if(parts[3]==='segments'){
      if(m==='GET')return response({data:memberships.get(found.id)||[]});
      if(m==='POST'){memberships.set(found.id,[{id:parts[4]}]);return response({id:parts[4]});}
    }
    if(m==='GET')return response(found);
    if(m==='PATCH'){Object.assign(found,JSON.parse(options.body));return response({id:found.id});}
  }
  throw Error('Unexpected network request: '+url.hostname);
};
after(()=>{globalThis.fetch=originalFetch;db.close();});
const request=(path,{method='GET',data,auth=false,headers={},raw,environment=env}={})=>worker.fetch(new Request(origin+path,{method,headers:{...(auth?{'Cf-Access-Jwt-Assertion':token}:{}),...(method!=='GET'?{Origin:origin}:{}),...(data?{'Content-Type':'application/json'}:{}),...headers},...(data?{body:JSON.stringify(data)}:raw?{body:raw}:{})}),environment);
test('homepage available; hidden shop and retired API routes unreachable',async()=>{
  assert.equal(await (await request('/')).text(),'Asset: /index.html');
  for(const path of ['/shop','/shop/','/shop/index.html','/%73hop/index.html','/api/products','/worker.js','/wrangler.jsonc','//admin/index.html'])assert.equal((await request(path)).status,404,path);
  assert.equal((await request('/admin')).status,403);
  assert.equal((await request('/admin/admin.js')).status,403);
  assert.equal((await request('/admin/api/gigs')).status,403);
  assert.equal((await request('/admin',{auth:true})).status,200);
  assert.equal((await request('/admin',{headers:{'Cf-Access-Jwt-Assertion':await jwt({aud:['wrong']})}})).status,403);
  assert.equal((await request('/admin',{headers:{'Cf-Access-Jwt-Assertion':await jwt({exp:10})}})).status,403);
});
test('empty database; add, edit, list, filter, delete gigs with authorisation',async()=>{
  assert.deepEqual(await (await request('/api/gigs')).json(),[]);
  const data={date:'2099-06-02',venue:'Test venue',location:'Test city',time:'8 pm',tickets_url:'https://example.test/ticket',notes:'Test note'};
  assert.equal((await request('/admin/api/gigs',{method:'POST',data})).status,403);
  assert.equal((await request('/admin/api/gigs',{method:'POST',auth:true,data,headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await request('/admin/api/gigs',{method:'POST',auth:true,data:{...data,date:'2099-02-30'}})).status,400);
  assert.equal((await request('/admin/api/gigs',{method:'POST',auth:true,data:{...data,tickets_url:'javascript:alert(1)'}})).status,400);
  const create=await request('/admin/api/gigs',{method:'POST',auth:true,data});
  assert.equal(create.status,201);const {id}=await create.json();
  const past=await request('/admin/api/gigs',{method:'POST',auth:true,data:{...data,date:'2001-01-01'}});
  assert.equal(past.status,201);
  assert.equal((await (await request('/api/gigs')).json()).length,1);
  assert.equal((await (await request('/admin/api/gigs',{auth:true})).json()).length,2);
  assert.equal((await request('/admin/api/gigs',{method:'PUT',auth:true,data:{...data,id,venue:'Updated test venue'}})).status,200);
  assert.equal((await (await request('/api/gigs')).json())[0].venue,'Updated test venue');
  assert.equal((await request('/admin/api/gigs',{method:'DELETE',auth:true,data:{id}})).status,200);
  assert.deepEqual(await (await request('/api/gigs')).json(),[]);
});
test('contact validates spam verification and sends to exact destination without subscribing',async()=>{
  const data={name:'Test',email:'visitor@example.test',message:'Hello',turnstile_token:'contact-token'};
  assert.equal((await request('/api/contact',{method:'POST',data:{...data,turnstile_token:'bad'}})).status,400);
  assert.equal((await request('/api/contact',{method:'POST',data:{...data,email:'invalid'}})).status,400);
  assert.equal(sent.length,0);
  const result=await request('/api/contact',{method:'POST',data});
  assert.equal(result.status,200);
  assert.deepEqual(sent[0].to,['clipianmusic@gmail.co.uk']);
  assert.equal(sent[0].reply_to,'visitor@example.test');
  assert.equal(contacts.size,0);
});
test('mailing signup requires consent and confirmation before joining the Resend segment',async()=>{
  const data={first_name:'Test',last_name:'User',email:'visitor@example.test',consent:true,turnstile_token:'mail-token'};
  assert.equal((await request('/api/mailing-list',{method:'POST',data:{...data,consent:false}})).status,400);
  assert.equal((await request('/api/mailing-list',{method:'POST',data})).status,200);
  assert.equal(contacts.size,0);
  const href=sent.at(-1).text.match(/https:\/\/[^\s]+/)[0],link=new URL(href);
  const token=link.searchParams.get('token');
  assert.equal((await request(link.pathname+link.search)).status,200);
  assert.equal(contacts.size,0);
  assert.equal((await request(link.pathname,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},raw:'token='+token})).status,200);
  assert.equal(contacts.size,1);
  assert.deepEqual(memberships.get(contacts.get(data.email).id),[{id:env.RESEND_SEGMENT_ID}]);
  assert.equal(db.prepare('SELECT COUNT(*) as n FROM mailing_consent').get().n,1);
  assert.equal((await request(link.pathname+link.search)).status,410);
});
test('missing configuration fails closed with no emails',async()=>{
  const previous=sent.length;
  const r=await request('/api/contact',{method:'POST',data:{name:'Test',email:'visitor@example.test',message:'Hello',turnstile_token:'contact-token'},environment:{...env,RESEND_API_KEY:''}});
  assert.equal(r.status,503);assert.equal(sent.length,previous);
});
