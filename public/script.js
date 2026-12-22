const $ = (selector, root=document) => root.querySelector(selector);
const dateFormat = new Intl.DateTimeFormat('en-GB', {day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
$('#copyright-year').textContent = new Date().getFullYear();
const make = (tag, cls, value) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value !== undefined) el.textContent = value;
  return el;
};
async function loadGigs() {
  const status=$('#gig-status'), list=$('#gig-list');
  try {
    const response=await fetch('/api/gigs',{headers:{Accept:'application/json'}});
    if (!response.ok) throw Error();
    const gigs=await response.json();
    if (!Array.isArray(gigs)) throw Error();
    if (!gigs.length) { status.textContent='No upcoming gigs announced. Check back soon.'; return; }
    list.replaceChildren();
    for (const gig of gigs) {
      const row=make('article','gig-row');
      const date=make('time','gig-date',dateFormat.format(new Date(gig.date+'T00:00:00Z')));
      date.dateTime=gig.date;
      row.append(date,make('div','gig-venue',gig.venue),make('div','gig-details', [gig.location,gig.time].filter(Boolean).join(' · ')));
      if (gig.tickets_url) {
        const url=new URL(gig.tickets_url);
        if (['https:','http:'].includes(url.protocol)) {
          const a=make('a','ticket-link','Tickets ↗');
          a.href=url.href; a.target='_blank'; a.rel='noopener noreferrer';
          row.append(a);
        }
      }
      if (gig.notes) { const note=make('p','gig-details',gig.notes); note.style.gridColumn='1 / -1'; note.style.margin='0'; row.append(note); }
      list.append(row);
    }
    status.hidden=true; list.hidden=false;
  } catch { status.textContent='Gig listings are temporarily unavailable. Please check back soon.'; }
}
loadGigs();
(async function loadBio(){
  try{
    const response=await fetch('/api/bio',{headers:{Accept:'application/json'}});
    if(!response.ok)return;
    const data=await response.json();
    if(typeof data.bio==='string')$('#band-bio').textContent=data.bio;
  }catch{}
})();

const thumbnail=$('#video-player img');
thumbnail.addEventListener('error',()=>thumbnail.hidden=true);
if (thumbnail.complete&&!thumbnail.naturalWidth) thumbnail.hidden=true;
$('#play-video').addEventListener('click',()=>{
  const frame=document.createElement('iframe');
  frame.src='https://www.youtube-nocookie.com/embed/aNfoVI2KowM?autoplay=1';
  frame.title='Clipian – YouTube video';
  frame.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
  frame.allowFullscreen=true;
  frame.referrerPolicy='strict-origin-when-cross-origin';
  $('#video-player').replaceChildren(frame);
  frame.focus();
});

const forms=[...document.querySelectorAll('form[data-endpoint]')];
function updateSubmitLabel(){
  const form=$('#contact-form'),label=$('#submit-label');
  if(!form||!label)return;
  label.textContent=!form.elements.message.value.trim()&&form.elements.consent.checked?'Join mailing list':'Send';
  if(!form.elements.message.value.trim()){form.elements.copy.checked=false;form.elements.copy.disabled=true;}
  else form.elements.copy.disabled=false;
}
$('#contact-form').addEventListener('input',updateSubmitLabel);
$('#contact-form').addEventListener('change',updateSubmitLabel);
updateSubmitLabel();
function setupForm(form, siteKey) {
  const button=$('button[type=submit]',form), note=$('.form-note',form);
  let widget, token='', busy=false;
  const enable=()=>{button.disabled=busy||!token;};
  const message=(text,error=false)=>{note.textContent=text; note.dataset.error=String(error);};
  try {
    widget=window.turnstile.render($('.verification',form),{
      sitekey:siteKey,action:form.dataset.action,theme:'light',size:'flexible',
      callback:(value)=>{token=value;enable();},
      'expired-callback':()=>{token='';enable();},
      'error-callback':()=>{token='';enable();message('Verification is unavailable. Please refresh the page.',true);},
      'timeout-callback':()=>{token='';enable();}
    });
  } catch { message('Verification is unavailable. Please refresh the page.',true); return; }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (!token || busy) return;
    busy=true;enable();message('Submitting…');
    try {
      const data=Object.fromEntries(new FormData(form));
      data.consent=Boolean(form.elements.consent?.checked);
      data.copy=Boolean(form.elements.copy?.checked);
      if(!String(data.message||'').trim()&&!data.consent)throw Error('Enter a message or tick the mailing list box.');
      if(data.copy&&!String(data.message||'').trim())throw Error('Enter a message to receive a copy.');
      data.turnstile_token=token;
      const response=await fetch(form.dataset.endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      const result=await response.json();
      if (!response.ok) throw Error(result.error||'Unable to submit right now.');
      message(result.message||'Thank you!', Boolean(result.partial));
      if(result.partial){
        if(result.messageSent){form.elements.message.value='';form.elements.copy.checked=false;}
        if(result.mailingAccepted)form.elements.consent.checked=false;
      }else if(result.ok)form.reset();
      updateSubmitLabel();
    } catch(error) { message(error.message||'Unable to submit right now.',true); }
    finally { busy=false;token='';enable();window.turnstile.reset(widget); }
  });
}
(async function prepareForms(){
  try {
    const response=await fetch('/api/config'); if (!response.ok) throw Error();
    const config=await response.json(); if (!config.turnstileSiteKey) throw Error();
    const script=document.createElement('script');
    script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async=true;
    script.onload=()=>window.turnstile.ready(()=>forms.forEach(form=>setupForm(form,config.turnstileSiteKey)));
    script.onerror=()=>forms.forEach(form=>{$('.form-note',form).textContent='Verification unavailable. Please try again later.';});
    document.head.append(script);
  } catch { forms.forEach(form=>{$('.form-note',form).textContent='This form is not available right now.';}); }
})();
