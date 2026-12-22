'use strict';
const $=(s,r=document)=>r.querySelector(s);
const byId=id=>document.getElementById(id);
const dateFormat=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'});
const dateTimeFormat=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'});
const londonToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(new Date());
const shortDate=value=>{const d=new Date(value?.length===10?value+'T00:00:00Z':value);return Number.isFinite(d.getTime())?dateFormat.format(d):'—';};
const dateTime=value=>{const d=new Date(value);return Number.isFinite(d.getTime())?dateTimeFormat.format(d):'—';};
const num=value=>new Intl.NumberFormat('en-GB').format(Number(value)||0);
const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined&&text!==null)e.textContent=text;if(cls)e.className=cls;return e;};
function setNote(id,message,error=false){const element=byId(id);element.textContent=message;element.dataset.error=String(error);}
async function api(path,method='GET',data){
  const response=await fetch('/admin/api/'+path,{method,cache:'no-store',...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
  if(response.status===403||response.redirected)throw Error('Your admin session is unavailable. Reload this page to sign in.');
  let result;try{result=await response.json();}catch{throw Error('Unable to load data. Reload the page to check your session.');}
  if(!response.ok)throw Error(result.error||'Request failed.');
  return result;
}
function button(text,action,cls='secondary'){
  const b=make('button',text,cls);b.type='button';b.addEventListener('click',action);return b;
}
function safeLink(url,text){
  try{const u=new URL(url);if(!['https:','http:'].includes(u.protocol))return null;
    const a=make('a',text,'text-link');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a;
  }catch{return null;}
}
function showPage(){
  const path=location.pathname.replace(/\/+$/,'');
  let page=path.split('/')[2]||'overview';
  if(page==='index.html')page='overview';
  if(!['overview','bio','gigs','analytics','mailing-list','consent-history','policies'].includes(page))page='overview';
  document.querySelectorAll('[data-page]').forEach(el=>el.hidden=el.dataset.page!==page);
  document.querySelectorAll('[data-nav]').forEach(el=>{if(el.dataset.nav===page)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');});
  document.title=(document.querySelector('[data-page="'+page+'"] h1')?.textContent||'Admin')+' · Clipian';
  return page;
}
async function overview(){
  setNote('overview-note','Loading…');
  try{
    const data=await api('overview');
    byId('metric-gigs').textContent=num(data.upcoming);
    byId('metric-views').textContent=num(data.views);
    byId('metric-signups').textContent=num(data.confirmed);
    byId('overview-bio').textContent=data.bio;
    const list=byId('next-gigs');list.replaceChildren();
    for(const gig of data.nextGigs){
      const row=make('div',null,'connection');
      row.append(make('span',gig.venue+' · '+gig.location),make('span',shortDate(gig.date)));list.append(row);
    }
    if(!data.nextGigs.length)list.append(make('p','No upcoming gigs.','status'));
    for(const [id,value] of [['status-mail',data.mailingReady],['status-contact',data.contactReady]]){
      const el=byId(id);el.dataset.ready=String(value);el.textContent=value?'Configured':'Setup required';
    }
    byId('overview-data').hidden=false;setNote('overview-note','');
  }catch(e){setNote('overview-note',e.message,true);}
}
function initBio(){
  const form=byId('bio-form'),save=byId('save-bio');
  (async()=>{try{const data=await api('bio');form.elements.bio.value=data.bio;save.disabled=false;setNote('bio-note','');}catch(e){setNote('bio-note',e.message,true);}})();
  form.addEventListener('submit',async e=>{e.preventDefault();save.disabled=true;setNote('bio-note','Saving…');
    try{const data=await api('bio','PUT',{bio:form.elements.bio.value});form.elements.bio.value=data.bio;setNote('bio-note','Bio saved.');}
    catch(err){setNote('bio-note',err.message,true);}finally{save.disabled=false;}
  });
}
function initGigs(){
  const form=byId('gig-form'),save=byId('save-gig'),cancel=byId('cancel-edit'),list=byId('admin-gigs'),showPast=byId('show-past');
  const fields=['date','venue','location','time','tickets_url','notes'];let current=null,gigs=[],busy=false;
  const reset=()=>{form.reset();current=null;byId('form-title').textContent='Add a gig';save.textContent='Add gig';cancel.hidden=true;};
  const edit=gig=>{current=gig.id;for(const key of fields)form.elements[key].value=gig[key]||'';byId('form-title').textContent='Edit gig';save.textContent='Save changes';cancel.hidden=false;setNote('gig-note','');form.scrollIntoView({block:'start'});form.elements.date.focus();};
  const render=()=>{
    list.replaceChildren();
    const visible=gigs.filter(g=>showPast.checked||g.date>=londonToday());
    setNote('list-note',visible.length?visible.length+' date'+(visible.length===1?'':'s'):'No '+(showPast.checked?'':'upcoming ')+'gigs.');
    for(const gig of visible){
      const row=make('article');row.append(make('p',shortDate(gig.date)+(gig.date<londonToday()?' · Past':'')),make('h3',gig.venue),make('p',[gig.location,gig.time].filter(Boolean).join(' · ')));
      if(gig.notes)row.append(make('p',gig.notes));
      const ticket=safeLink(gig.tickets_url,'Ticket link ↗');if(ticket)row.append(ticket);
      const actions=make('div',null,'admin-actions');
      const deleteButton=button('Delete',async()=>{
        if(!window.confirm('Delete this gig from the website?'))return;
        deleteButton.disabled=true;
        try{await api('gigs','DELETE',{id:gig.id});if(current===gig.id)reset();setNote('gig-note','Gig deleted.');await load();}
        catch(e){setNote('list-note',e.message,true);deleteButton.disabled=false;}
      },'secondary danger');
      actions.append(button('Edit',()=>edit(gig)),deleteButton);row.append(actions);list.append(row);
    }
  };
  const load=async()=>{setNote('list-note','Loading…');try{gigs=await api('gigs');render();}catch(e){setNote('list-note',e.message,true);}};
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;busy=true;save.disabled=true;setNote('gig-note','Saving…');
    const data=Object.fromEntries(new FormData(form));if(current)data.id=current;
    try{await api('gigs',current?'PUT':'POST',data);reset();setNote('gig-note','Gig saved.');await load();}
    catch(e){setNote('gig-note',e.message,true);}finally{busy=false;save.disabled=false;}
  });
  cancel.addEventListener('click',()=>{reset();setNote('gig-note','');});
  showPast.addEventListener('change',render);byId('refresh-gigs').addEventListener('click',load);load();
}
function initAnalytics(){
  const range=byId('analytics-days');let version=0;
  const countryNames=new Intl.DisplayNames(['en-GB'],{type:'region'});
  function renderBreakdown(target,rows,total,kind){
    const wrap=byId(target);wrap.replaceChildren();
    if(!rows.length){wrap.append(make('p','No data yet.','status'));return;}
    for(const row of rows){
      let name=row.label;
      if(kind==='country'&&/^[A-Z]{2}$/.test(name)){try{name=countryNames.of(name)||name;}catch{}}
      const line=make('div',null,'breakdown-row'),track=make('div',null,'breakdown-track'),fill=make('div',null,'breakdown-fill');
      fill.style.width=Math.min(100,Math.max(0,100*Number(row.views)/Math.max(total,1)))+'%';
      track.append(fill);line.append(make('span',name,'dimension-label'),make('span',num(row.views),'dimension-count'),track);wrap.append(line);
    }
  }
  const load=async()=>{
    const request=++version;setNote('analytics-note','Loading…');
    try{
      const data=await api('analytics?days='+encodeURIComponent(range.value));if(request!==version)return;
      byId('analytics-total').textContent=num(data.total);
      byId('trend-start').textContent=shortDate(data.trend[0]?.date);
      byId('trend-end').textContent=shortDate(data.trend.at(-1)?.date);
      const chart=byId('trend-bars');chart.replaceChildren();
      const max=Math.max(1,...data.trend.map(d=>Number(d.views)));
      chart.setAttribute('aria-label','Daily page views: '+data.trend.map(d=>shortDate(d.date)+': '+d.views).join('; '));
      for(const day of data.trend){
        const bar=make('div',null,'trend-bar');bar.style.height=day.views?Math.max(2,100*day.views/max)+'%':'1px';bar.title=shortDate(day.date)+': '+num(day.views)+' views';chart.append(bar);
      }
      for(const key of ['page','source','country','device'])renderBreakdown('analytics-'+key,data[key],data.total,key);
      byId('analytics-data').hidden=false;setNote('analytics-note','');
    }catch(e){if(request===version)setNote('analytics-note',e.message,true);}
  };
  range.addEventListener('change',load);load();
}
function initMailing(){
  const rows=byId('contact-rows'),search=byId('contact-search'),prev=byId('contacts-prev'),next=byId('contacts-next'),invite=byId('invite-form'),inviteButton=byId('invite-button');
  let contacts=[],stack=[null],index=0,nextCursor=null,version=0;
  function render(){
    const q=search.value.trim().toLowerCase();rows.replaceChildren();
    const matches=contacts.filter(c=>[c.first_name,c.last_name,c.email].join(' ').toLowerCase().includes(q));
    for(const c of matches){
      const row=make('tr'),actions=make('td'),buttons=make('div',null,'admin-actions');
      const history=make('a','History');history.href='/admin/consent-history?email='+encodeURIComponent(c.email);
      const remove=button('Remove',async()=>{
        if(!window.confirm('Remove '+c.email+' from the Clipian mailing list?'))return;
        remove.disabled=true;setNote('mailing-note','Removing contact…');
        try{await api('mailing-list','POST',{action:'remove',email:c.email});await load();}
        catch(e){setNote('mailing-note',e.message,true);remove.disabled=false;}
      },'secondary danger');
      buttons.append(history,remove);actions.append(buttons);
      row.append(make('td',[c.first_name,c.last_name].filter(Boolean).join(' ')||'—'),make('td',c.email),make('td',c.unsubscribed?'Unsubscribed':'Subscribed',c.unsubscribed?'status-inactive':'status-active'),make('td',shortDate(c.created_at)),actions);rows.append(row);
    }
    setNote('mailing-note',matches.length+' contact'+(matches.length===1?'':'s')+' on this page'+(nextCursor?' · more available':'')+'.');
  }
  async function load(){
    const request=++version;setNote('mailing-note','Loading contacts…');prev.disabled=next.disabled=true;
    try{
      const cursor=stack[index],data=await api('mailing-list'+(cursor?'?after='+encodeURIComponent(cursor):''));if(request!==version)return;
      contacts=data.contacts;nextCursor=data.next;render();prev.disabled=index===0;next.disabled=!nextCursor;
    }catch(e){if(request===version){contacts=[];rows.replaceChildren();setNote('mailing-note',e.message,true);prev.disabled=index===0;next.disabled=true;}}
  }
  search.addEventListener('input',render);
  prev.addEventListener('click',()=>{if(index>0){index--;load();}});
  next.addEventListener('click',()=>{if(nextCursor){stack=stack.slice(0,index+1);stack.push(nextCursor);index++;load();}});
  byId('refresh-contacts').addEventListener('click',()=>{stack=[null];index=0;load();});
  invite.addEventListener('submit',async event=>{
    event.preventDefault();inviteButton.disabled=true;setNote('invite-note','Sending…');
    const data=Object.fromEntries(new FormData(invite));data.action='invite';data.consent=invite.elements.consent.checked;
    try{const result=await api('mailing-list','POST',data);setNote('invite-note',result.message);invite.reset();}
    catch(e){setNote('invite-note',e.message,true);}finally{inviteButton.disabled=false;}
  });
  load();
}
function initConsent(){
  const form=byId('consent-form'),rows=byId('consent-rows');
  async function load(){
    rows.replaceChildren();setNote('consent-note','Loading…');
    try{const result=await api('consent-history?email='+encodeURIComponent(form.elements.email.value.trim()));
      for(const event of result.events){const row=make('tr');row.append(make('td',dateTime(event.occurred_at)),make('td',event.event==='confirmed'?'Confirmed':event.event==='opted_in'?'Opted in':'Removed'),make('td',event.detail));rows.append(row);}
      setNote('consent-note',result.events.length?result.events.length+' recorded event'+(result.events.length===1?'':'s'):'No website-recorded events for this email.');
    }catch(e){setNote('consent-note',e.message,true);}
  }
  form.addEventListener('submit',event=>{event.preventDefault();load();});
  const selected=new URLSearchParams(location.search).get('email');if(selected){form.elements.email.value=selected;if(form.checkValidity())load();}
}
function initPolicy(){
  const form=byId('policy-form'),draft=byId('save-draft'),publish=byId('publish-policy'),versions=byId('policy-versions');
  async function load(){
    const data=await api('policy');form.elements.body.value=data.draft||data.versions[0]?.body||'';
    versions.replaceChildren();
    for(const v of data.versions){const row=make('article');row.append(make('span','Version '+v.id+' · '+dateTime(v.published_at)),button('Load into editor',()=>{if(window.confirm('Replace the text in the editor with this version?')){form.elements.body.value=v.body;form.scrollIntoView({block:'start'});setNote('policy-note','Version loaded into editor. Not published.');}}));versions.append(row);}
    if(!data.versions.length)versions.append(make('p','No published versions.','status'));
    draft.disabled=publish.disabled=false;
  }
  async function save(action){
    if(!form.reportValidity())return;
    if(action==='publish'&&!window.confirm('Publish this privacy notice on the public website?'))return;
    draft.disabled=publish.disabled=true;setNote('policy-note','Saving…');
    try{await api('policy','POST',{action,body:form.elements.body.value});await load();setNote('policy-note',action==='publish'?'Policy published.':'Draft saved.');}
    catch(e){setNote('policy-note',e.message,true);}finally{draft.disabled=publish.disabled=false;}
  }
  draft.addEventListener('click',()=>save('draft'));form.addEventListener('submit',e=>{e.preventDefault();save('publish');});
  load().then(()=>setNote('policy-note','')).catch(e=>setNote('policy-note',e.message,true));
}
switch(showPage()){
  case 'overview':byId('refresh-overview').addEventListener('click',overview);overview();break;
  case 'bio':initBio();break;
  case 'gigs':initGigs();break;
  case 'analytics':initAnalytics();break;
  case 'mailing-list':initMailing();break;
  case 'consent-history':initConsent();break;
  case 'policies':initPolicy();break;
}
