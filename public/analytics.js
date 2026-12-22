(()=>{
  if(navigator.globalPrivacyControl||navigator.doNotTrack==='1'||window.doNotTrack==='1')return;
  const page=location.pathname==='/privacy'?'Privacy':'Home';
  let referrer='';
  try{referrer=new URL(document.referrer).origin;}catch{}
  fetch('/api/analytics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({page,referrer}),keepalive:true}).catch(()=>{});
})();
