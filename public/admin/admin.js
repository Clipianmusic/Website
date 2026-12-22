const $=s=>document.querySelector(s),form=$('#gig-form'),save=$('#save-gig'),cancel=$('#cancel-edit'),note=$('#form-note'),list=$('#admin-gigs'),listNote=$('#list-note');
let editing=null,busy=false;
const fields=['date','venue','location','time','tickets_url','notes'];
const format=new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeZone:'UTC'});
const londonToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(new Date());
async function api(method='GET',data){
  const r=await fetch('/admin/api/gigs',{method,cache:'no-store',...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
  if(r.status===403)throw Error('Your admin session has expired. Reload the page to sign in.');
  const response=await r.json();
  if(!r.ok)throw Error(response.error||'Request failed.');
  return response;
}
function element(tag,text,cls){const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;}
function status(message,error=false){note.textContent=message;note.dataset.error=String(error);}
function reset(){form.reset();editing=null;$('#form-title').textContent='Add a gig';save.textContent='Add gig';cancel.hidden=true;}
function edit(gig){editing=gig.id;for(const key of fields)form.elements[key].value=gig[key]||'';$('#form-title').textContent='Edit gig';save.textContent='Save changes';cancel.hidden=false;status('');form.scrollIntoView({behavior:'smooth',block:'start'});form.elements.date.focus();}
function render(gigs){
  list.replaceChildren();listNote.textContent=gigs.length?gigs.length+' gig'+(gigs.length===1?'':'s')+'. Past dates are kept here but not shown publicly.':'No gigs yet. Add the first date using the form.';
  for(const gig of gigs){
    const row=element('article');row.append(element('p',format.format(new Date(gig.date+'T00:00:00Z'))+(gig.date<londonToday()?' · Past':' · Upcoming')),element('h3',gig.venue),element('p',[gig.location,gig.time].filter(Boolean).join(' · ')));
    if(gig.notes)row.append(element('p',gig.notes));
    if(gig.tickets_url){const a=element('a','Ticket link ↗','text-link');a.href=gig.tickets_url;a.target='_blank';a.rel='noopener noreferrer';row.append(a);}
    const actions=element('div',null,'admin-actions'),editButton=element('button','Edit','secondary'),del=element('button','Delete','secondary danger');
    editButton.type=del.type='button';
    editButton.addEventListener('click',()=>edit(gig));
    del.addEventListener('click',async()=>{
      if(!window.confirm('Delete this gig? It will be removed from the website.'))return;
      del.disabled=true;editButton.disabled=true;
      try{await api('DELETE',{id:gig.id});if(editing===gig.id)reset();status('Gig deleted.');await load();}
      catch(error){listNote.textContent=error.message;del.disabled=false;editButton.disabled=false;}
    });
    actions.append(editButton,del);row.append(actions);list.append(row);
  }
}
async function load(){try{render(await api());}catch(error){listNote.textContent=error.message;}}
form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy)return;
  busy=true;save.disabled=true;status('Saving…');
  const payload=Object.fromEntries(new FormData(form));
  if(editing)payload.id=editing;
  try{await api(editing?'PUT':'POST',payload);reset();status('Gig saved.');await load();}
  catch(error){status(error.message,true);}
  finally{busy=false;save.disabled=false;}
});
cancel.addEventListener('click',()=>{reset();status('');});
$('#refresh').addEventListener('click',load);
load();

const bioForm=$('#bio-form'),bioSave=$('#save-bio'),bioNote=$('#bio-note');
async function loadBio(){
  try{
    const r=await fetch('/admin/api/bio',{cache:'no-store'});
    if(!r.ok)throw Error('Unable to load the band bio.');
    const data=await r.json();
    bioForm.elements.bio.value=data.bio;
    bioSave.disabled=false;bioNote.textContent='';
  }catch(error){bioNote.textContent=error.message;bioNote.dataset.error='true';}
}
bioForm.addEventListener('submit',async event=>{
  event.preventDefault();bioSave.disabled=true;bioNote.textContent='Saving…';bioNote.dataset.error='false';
  try{
    const response=await fetch('/admin/api/bio',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({bio:bioForm.elements.bio.value})});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Unable to save bio.');
    bioForm.elements.bio.value=data.bio;bioNote.textContent='Bio saved.';
  }catch(error){bioNote.textContent=error.message;bioNote.dataset.error='true';}
  finally{bioSave.disabled=false;}
});
loadBio();
