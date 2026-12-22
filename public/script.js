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
    const table=make('table','gig-table');
    const caption=make('caption','sr-only','Upcoming Clipian gigs');
    const colgroup=document.createElement('colgroup');
    for(const name of ['date','venue','location','tickets'])colgroup.append(make('col','gig-col-'+name));
    const head=document.createElement('thead'),headRow=document.createElement('tr');
    for(const label of ['Date','Venue','Location','Tickets']){
      const cell=make('th',null,label);cell.scope='col';headRow.append(cell);
    }
    head.append(headRow);
    const body=document.createElement('tbody');
    for (const gig of gigs) {
      const row=make('tr','gig-row');
      const dateCell=make('td','gig-date');
      const date=make('time',null,dateFormat.format(new Date(gig.date+'T00:00:00Z')));
      date.dateTime=gig.date;dateCell.append(date);
      const venue=make('td','gig-venue');
      venue.append(make('div','gig-name',gig.venue));
      if(gig.notes)venue.append(make('div','gig-note',gig.notes));
      const details=make('td','gig-details');
      details.append(make('div','gig-location',gig.location));
      if(gig.time)details.append(make('div','gig-time',gig.time));
      const tickets=make('td','gig-tickets');
      if (gig.tickets_url) {
        try{
          const url=new URL(gig.tickets_url);
          if (['https:','http:'].includes(url.protocol)) {
            const a=make('a','ticket-link','Tickets');
            a.href=url.href; a.target='_blank'; a.rel='noopener noreferrer';
            tickets.append(a);
          }
        }catch{}
      }
      row.append(dateCell,venue,details,tickets);body.append(row);
    }
    table.append(caption,colgroup,head,body);list.append(table);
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

const form=$('#contact-form'),button=$('button[type=submit]',form),note=$('.form-note',form);
const verification=$('#contact-verification');
let widget=null,pending=null,sending=false,verificationState='loading',timer=null;
let verificationError='';
function message(text,error=false){note.textContent=text;note.dataset.error=String(error);}
function updateSubmitLabel(){
  const hasMessage=Boolean(form.elements.message.value.trim());
  $('#submit-label').textContent=!hasMessage&&form.elements.consent.checked?'Sign up':'Send';
  if(!hasMessage){form.elements.copy.checked=false;form.elements.copy.disabled=true;}
  else form.elements.copy.disabled=false;
}
form.addEventListener('input',updateSubmitLabel);
form.addEventListener('change',updateSubmitLabel);
updateSubmitLabel();
function unlock(){
  clearTimeout(timer);timer=null;pending=null;button.disabled=false;
}
function verificationFailure(text){
  if(sending)return;
  unlock();message(text,true);
}
async function submitVerified(token){
  if(!pending||sending||!token)return;
  const data={...pending,turnstile_token:token};
  pending=null;sending=true;clearTimeout(timer);timer=null;
  button.disabled=true;message('Submitting…');
  try{
    const response=await fetch(form.dataset.endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Unable to submit right now.');
    message(result.message||'Thank you!',Boolean(result.partial));
    if(result.partial){
      if(result.messageSent){form.elements.message.value='';form.elements.copy.checked=false;}
      if(result.mailingAccepted)form.elements.consent.checked=false;
    }else if(result.ok)form.reset();
    updateSubmitLabel();
  }catch(error){message(error.message||'Unable to submit right now.',true);}
  finally{
    sending=false;unlock();
    try{if(widget!==null)window.turnstile.reset(widget);}catch{}
  }
}
function startVerification(){
  if(!pending||sending||verificationState!=='ready'||widget===null)return;
  message('Checking verification…');
  try{
    // Each submission gets a fresh token; no message is sent before validation.
    window.turnstile.reset(widget);
    window.turnstile.execute('#contact-verification');
  }catch{verificationFailure('Verification could not start. Please refresh the page and try again.');}
}
form.addEventListener('submit',event=>{
  event.preventDefault();
  if(pending||sending)return;
  const data=Object.fromEntries(new FormData(form));
  data.consent=form.elements.consent.checked;data.copy=form.elements.copy.checked;
  if(!String(data.message||'').trim()&&!data.consent){message('Enter a message or tick the mailing list box.',true);return;}
  if(data.copy&&!String(data.message||'').trim()){message('Enter a message to receive a copy.',true);return;}
  if(verificationState==='failed'){message(verificationError,true);return;}
  pending=data;button.disabled=true;
  message(verificationState==='ready'?'Checking verification…':'Loading verification…');
  timer=setTimeout(()=>verificationFailure('Verification took too long. Please try again.'),90000);
  startVerification();
});
(async function prepareForm(){
  const fail=text=>{
    if(verificationState!=='loading')return;
    clearTimeout(loadTimer);
    verificationState='failed';verificationError=text;
    verificationFailure(text);
  };
  const loadTimer=setTimeout(()=>fail('Verification could not load. Check your connection or content blocker, then refresh the page.'),15000);
  try{
    const response=await fetch('/api/config',{cache:'no-store'});
    if(!response.ok)throw Error('Unable to load verification settings.');
    const config=await response.json();
    if(verificationState!=='loading')return;
    if(!config.turnstileSiteKey)throw Error('Spam verification has not been configured.');
    // Turnstile's explicit onload callback supports async loading;
    // turnstile.ready() does not support an async script tag.
    window.clipianTurnstileReady=()=>{
      if(verificationState!=='loading')return;
      try{
        widget=window.turnstile.render(verification,{
          sitekey:config.turnstileSiteKey,action:form.dataset.action,theme:'light',size:'flexible',
          execution:'execute',appearance:'interaction-only',
          callback:submitVerified,
          'before-interactive-callback':()=>{if(pending)message('Please complete the security check.');},
          'expired-callback':()=>{if(pending)verificationFailure('Verification expired. Please try again.');},
          'error-callback':code=>{
            const detail=/^[0-9]+$/.test(String(code||''))?' (code '+code+')':'';
            verificationFailure('Verification failed'+detail+'. Please try again.');
          },
          'timeout-callback':()=>verificationFailure('Verification timed out. Please try again.')
        });
        if(widget===null||widget===undefined)throw Error();
        clearTimeout(loadTimer);
        verificationState='ready';startVerification();
      }catch{fail('Verification could not be displayed. Please refresh the page.');}
    };
    const script=document.createElement('script');
    script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?onload=clipianTurnstileReady&render=explicit';
    script.async=true;
    script.onerror=()=>fail('Verification could not load. Check your connection and refresh the page.');
    document.head.append(script);
  }catch(error){fail(error.message||'Verification is unavailable. Please refresh the page.');}
})();
