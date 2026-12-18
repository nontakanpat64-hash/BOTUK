
let latestData=null;
let lastCheckinSignature="";

// Paste-only image attachment: users never need to open the file picker.
let lastImagePasteInput=null;
function setupImagePasteZones(root=document){
  root.querySelectorAll?.('input[type="file"][accept*="image/"]').forEach(input=>{
    if(input.dataset.pasteZoneReady)return;
    input.dataset.pasteZoneReady='1'; input.classList.add('paste-only-input');
    input.removeAttribute('required'); input.setAttribute('tabindex','-1');
    const zone=document.createElement('div'); zone.className='paste-image-zone'; zone.tabIndex=0; zone.setAttribute('role','button'); zone.setAttribute('aria-label','วางรูปภาพด้วย Ctrl+V');
    zone.textContent='คลิกพื้นที่นี้ แล้วกด Ctrl+V เพื่อแนบรูปภาพ (ไม่ต้องเลือกไฟล์)';
    input.insertAdjacentElement('afterend',zone);
    const activate=()=>{lastImagePasteInput=input;zone.focus();};
    zone.addEventListener('click',activate);
    zone.addEventListener('focus',()=>{lastImagePasteInput=input;});
    zone.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}});
    zone.addEventListener('dragover',e=>{e.preventDefault();zone.classList.add('paste-ready');});
    zone.addEventListener('dragleave',()=>zone.classList.remove('paste-ready'));
    zone.addEventListener('drop',e=>{e.preventDefault();zone.classList.remove('paste-ready');const f=Array.from(e.dataTransfer?.files||[]).find(x=>x.type.startsWith('image/'));if(f)putImageOnInput(input,f);});
  });
}
function putImageOnInput(input,file){
  if(!input?.isConnected||!file)return;
  if(!file.type?.startsWith('image/')){alert('กรุณาวางไฟล์รูปภาพเท่านั้น');return;}
  if(file.size>5*1024*1024){alert('รูปภาพต้องมีขนาดไม่เกิน 5MB');return;}
  const ext=(file.type.split('/')[1]||'png').replace('jpeg','jpg');
  const namedFile=new File([file],file.name||`pasted-image-${Date.now()}.${ext}`,{type:file.type});
  const dt=new DataTransfer();dt.items.add(namedFile);input.files=dt.files;
  input.dispatchEvent(new Event('change',{bubbles:true}));
  const zone=input.nextElementSibling;if(zone?.classList.contains('paste-image-zone'))zone.textContent='✓ แนบรูปแล้ว · '+namedFile.name+' (คลิกแล้ว Ctrl+V เพื่อเปลี่ยนรูป)';
}
setupImagePasteZones();
new MutationObserver(records=>records.forEach(r=>r.addedNodes.forEach(n=>{if(n.nodeType===1)setupImagePasteZones(n);}))).observe(document.body,{childList:true,subtree:true});
document.addEventListener('focusin',event=>{const zone=event.target?.closest?.('.paste-image-zone');if(zone){const input=zone.previousElementSibling;if(input?.matches?.('input[type="file"][accept*="image/"]'))lastImagePasteInput=input;}},true);
document.addEventListener('paste',event=>{
  const clipboard=event.clipboardData; if(!clipboard)return;
  const item=Array.from(clipboard.items||[]).find(x=>x.type?.startsWith('image/'));
  const file=item?.getAsFile()||Array.from(clipboard.files||[]).find(x=>x.type?.startsWith('image/'));
  if(!file)return;
  const zone=event.target?.closest?.('.paste-image-zone');
  let input=lastImagePasteInput;
  if(zone){const prev=zone.previousElementSibling;if(prev?.matches?.('input[type="file"][accept*="image/"]'))input=prev;}
  if(!input||!input.isConnected)return;
  event.preventDefault(); putImageOnInput(input,file);
},true);

let speechEnabled=false;
const spokenAlerts=new Set();
let thaiVoices=[];
let selectedThaiVoice=null;
function loadThaiVoices(){
  if(!('speechSynthesis' in window)) return [];
  thaiVoices=window.speechSynthesis.getVoices().filter(v=>v.lang&&/^th([_-]|$)/i.test(v.lang));
  const female=thaiVoices.find(v=>/premwadee|kanya|female|หญิง|เพศหญิง/i.test(v.name));
  selectedThaiVoice=female||thaiVoices[0]||null;
  return thaiVoices;
}
function waitForThaiVoices(timeoutMs=2500){
  return new Promise(resolve=>{
    const found=loadThaiVoices();
    if(found.length){resolve(found);return;}
    let done=false;
    const finish=()=>{if(done)return;done=true;clearTimeout(timer);window.speechSynthesis.removeEventListener?.('voiceschanged',onChanged);resolve(loadThaiVoices());};
    const onChanged=()=>{if(loadThaiVoices().length)finish();};
    const timer=setTimeout(finish,timeoutMs);
    window.speechSynthesis.addEventListener?.('voiceschanged',onChanged);
    // Older browsers expose only the onvoiceschanged property.
    const previous=window.speechSynthesis.onvoiceschanged;
    window.speechSynthesis.onvoiceschanged=()=>{if(typeof previous==='function')previous();onChanged();};
  });
}
function setAudioStatus(message){
  const el=document.getElementById('audioStatus');
  if(el) el.textContent=message;
}
function speakThai(text, force=false){
  if((!speechEnabled&&!force)||!('speechSynthesis' in window)) return false;
  loadThaiVoices();
  if(!selectedThaiVoice){
    setAudioStatus('ไม่พบเสียงภาษาไทยในเบราว์เซอร์ · ติดตั้งเสียงภาษาไทยใน Windows แล้วเปิด Chrome ใหม่');
    return false;
  }
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.lang='th-TH';
  utterance.voice=selectedThaiVoice;
  utterance.rate=0.92;
  utterance.pitch=1.12;
  utterance.onstart=()=>setAudioStatus(`กำลังพูดภาษาไทย · ${selectedThaiVoice.name} (${selectedThaiVoice.lang})`);
  utterance.onerror=(event)=>setAudioStatus(`เสียงภาษาไทยเล่นไม่สำเร็จ (${event.error||'unknown'})`);
  utterance.onend=()=>setAudioStatus(`พร้อมใช้งาน · ${selectedThaiVoice.name} (${selectedThaiVoice.lang})`);
  window.speechSynthesis.speak(utterance);
  return true;
}
function checkSpeechAlerts(){
  if(!speechEnabled||!latestData||!Array.isArray(latestData.categories)) return;
  const now=Math.floor(Date.now()/1000);
  for(const cat of latestData.categories){
    for(const event of (cat.events||[])){
      const remaining=Number(event.timestamp)-now;
      const key=`${cat.name}|${event.round}|${event.timestamp}`;
      if(remaining>=175&&remaining<=180&&!spokenAlerts.has(`3|${key}`)){
        spokenAlerts.add(`3|${key}`);
        speakThai(`แจ้งเตือนค่ะ อีก 3 นาที ${cat.name} จะเริ่มแล้วค่ะ เตรียมตัวให้พร้อมนะคะ`);
      }
      if(remaining>=-2&&remaining<=2&&!spokenAlerts.has(`0|${key}`)){
        spokenAlerts.add(`0|${key}`);
        speakThai(`ขณะนี้ถึงเวลากิจกรรม ${cat.name} รอบที่ ${event.round} แล้วค่ะ`);
      }
    }
  }
}
if('speechSynthesis' in window){
  window.speechSynthesis.onvoiceschanged=()=>{
    const voices=loadThaiVoices();
    if(voices.length) setAudioStatus(`พบเสียงภาษาไทย ${voices.length} เสียง · เลือก ${selectedThaiVoice.name}`);
    else setAudioStatus('ยังไม่พบเสียงภาษาไทย · ติดตั้ง Thai Speech ใน Windows');
  };
  loadThaiVoices();
  waitForThaiVoices().then(voices=>{
    if(voices.length) setAudioStatus(`พบเสียงภาษาไทย ${voices.length} เสียง · เลือก ${selectedThaiVoice.name}`);
    else setAudioStatus('ไม่พบเสียงภาษาไทย · กรุณาติดตั้งเสียงภาษาไทยใน Windows');
  });
}else{
  setAudioStatus('เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง');
}
document.getElementById('audioTest').addEventListener('click',async()=>{
  if(!('speechSynthesis' in window)){
    setAudioStatus('เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง');
    return;
  }
  window.speechSynthesis.cancel();
  const voices=await waitForThaiVoices();
  if(!voices.length){
    setAudioStatus('ไม่พบเสียงภาษาไทย จึงหยุดทดสอบเพื่อไม่ให้อ่านเป็นภาษาอังกฤษ · ติดตั้ง Thai Speech ใน Windows แล้วเปิด Chrome ใหม่');
    return;
  }
  speakThai('ทดสอบเสียงค่ะ ระบบประกาศกิจกรรม Country Timer พร้อมใช้งานแล้วค่ะ อีก 3 นาทีจะเริ่มกิจกรรม และเมื่อถึงเวลาจะมีเสียงแจ้งเตือนค่ะ', true);
});
document.getElementById('audioToggle').addEventListener('click',async()=>{
  const button=document.getElementById('audioToggle');
  if(!speechEnabled){
    const voices=await waitForThaiVoices();
    if(!voices.length){
      setAudioStatus('ยังเปิดเสียงไม่ได้ เพราะไม่พบเสียงภาษาไทย · ติดตั้ง Thai Speech ใน Windows ก่อน');
      return;
    }
    speechEnabled=true;
    button.textContent='🔇 ปิดเสียงประกาศ';
    speakThai('เปิดระบบเสียงประกาศกิจกรรมแล้วค่ะ');
    setAudioStatus(`เปิดเสียงภาษาไทยแล้ว · ${selectedThaiVoice.name}`);
  }else{
    speechEnabled=false;
    button.textContent='🔊 เปิดเสียงประกาศ';
    if('speechSynthesis' in window) window.speechSynthesis.cancel();
    setAudioStatus('ปิดเสียงประกาศ');
  }
});
function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function apiPost(url,payload){
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if(!response.ok){let message='บันทึกไม่สำเร็จ';try{message=await response.text();}catch{}throw new Error(message);}
  return response.json();
}
async function attachEventEvidence(eventId,timestamp){
  try{
    const url=await uploadSelectedImage('evidence-'+timestamp);
    if(!url){alert('กรุณาเลือกรูปก่อน');return;}
    await apiPost('/api/event-photo',{event_id:eventId,photo_url:url});
    const records=latestData?.attendance?.[eventId]||{};
    for(const [memberId,record] of Object.entries(records)){
      await apiPost('/api/attendance',{event_id:eventId,member_id:memberId,status:record.status,photo_url:url});
    }
    await refresh();alert('แนบรูปหลักฐานเรียบร้อยแล้ว');
  }catch(e){alert(e.message);}
}
async function addMember(){
  const input=document.getElementById('memberName');const name=input.value.trim();if(!name){alert('กรุณากรอกชื่อสมาชิก');return;}
  try{await apiPost('/api/members',{name});input.value='';await refresh();}catch(e){alert(e.message);}
}

async function renameMember(id){if(!latestData?.admin)return;const m=(latestData.members||[]).find(x=>x.id===id);if(!m)return;const name=prompt('แก้ไขชื่อสมาชิก',m.name||'');if(name===null)return;try{await apiRequest('/api/members','PATCH',{id,name:name.trim()});await refresh();alert('แก้ไขชื่อสมาชิกแล้ว');}catch(e){alert(e.message);}}
async function removeMember(id){if(!latestData?.admin){alert('เฉพาะแอดมินเท่านั้น');return;}if(!id)return;if(!confirm('ยืนยันลบสมาชิกคนนี้? ประวัติเช็คชื่อเดิมจะยังคงอยู่'))return;try{await apiRequest('/api/members','DELETE',{id});await refresh();}catch(e){alert(e.message);}}
async function setAttendance(eventId,memberId,status){
  try{await apiPost('/api/attendance',{event_id:eventId,member_id:memberId,status});await refresh();}
  catch(e){alert(e.message);}
}
function renderCheckin(data){
  const members=data.members||[];const attendance=data.attendance||{};
  document.getElementById('memberCount').textContent=`สมาชิก ${members.length} คน`;
  document.getElementById('memberRoster').innerHTML=members.length?`<table class="member-table"><thead><tr><th>สมาชิก</th><th>จัดการ</th></tr></thead><tbody>${members.map(m=>`<tr><td>${escapeHtml(m.name)}</td><td>${data.admin?`<button class="status-btn" onclick="renameMember('${m.id}')">แก้ไขชื่อ</button> <button class="status-btn danger" onclick="removeMember('${m.id}')">ลบ</button>`:'—'}</td></tr>`).join('')}</tbody></table>`:'<div class="empty-small">ยังไม่มีสมาชิก · เพิ่มรายชื่อด้านบนก่อนเริ่มเช็คชื่อ</div>';
  const now=Number(data.now_timestamp||Date.now()/1000);const visible=[];
  // Show the event only from its scheduled start until 10 minutes afterwards.
  for(const cat of (data.categories||[]))for(const ev of (cat.events||[])){
    const delta=now-Number(ev.timestamp);
    if(delta < 0 || delta > 600) continue;
    const open=delta>=0&&delta<=600;
    visible.push({name:cat.name,round:ev.round,time:ev.time,timestamp:Number(ev.timestamp),event_id:ev.event_id||`${cat.name}|${ev.timestamp}`,open,remaining:600-delta,untilStart:false});
  }
  const host=document.getElementById('checkinEvents');
  if(!visible.length){host.innerHTML='<div class="empty-small">ยังไม่ถึงเวลาเช็คชื่อรอบถัดไป · ระบบจะแสดงกิจกรรมเมื่อถึงเวลาเริ่ม และปิดหลังจากนั้น 10 นาที</div>';return;}
  host.innerHTML=visible.sort((a,b)=>a.timestamp-b.timestamp).map(ev=>{
    const records=attendance[ev.event_id]||{};const marked=Object.keys(records).length;
    const pendingMembers=members.filter(m=>m.id===data.current_member_id&&!records[m.id]);
    const stateText=`เปิดให้ลงชื่อ · เหลือเวลา ${fmtDuration(ev.remaining)} ก่อนปิดรอบ`;
    const evidence=`<div class="checkin-toolbar"><label class="muted">แนบรูปกิจกรรม / หลักฐาน</label><input type="file" accept="image/*" required id="evidence-${ev.timestamp}"><button class="status-btn" onclick="attachEventEvidence('${escapeHtml(ev.event_id)}',${ev.timestamp})">อัปโหลดรูป</button>${data.event_photos?.[ev.event_id]?`<a class="muted" href="${escapeHtml(data.event_photos[ev.event_id])}" target="_blank" rel="noopener">ดูรูปกิจกรรม</a>`:''}</div>`;
    const self=members.find(m=>m.id===data.current_member_id);const memberRows=data.admin?`<table class="member-table"><thead><tr><th>สมาชิก</th><th>สถานะ</th><th>จัดการ</th></tr></thead><tbody>${members.map(m=>{const rec=records[m.id];return `<tr><td>${escapeHtml(m.name)}</td><td>${rec?escapeHtml(rec.status):'ยังไม่ลงชื่อ'}</td><td><button class="status-btn danger" onclick="removeMember('${m.id}')">ลบสมาชิก</button></td></tr>`;}).join('')}</tbody></table>`:(pendingMembers.length?`<table class="member-table"><thead><tr><th>บัญชีของคุณ</th><th>ดำเนินการ</th></tr></thead><tbody>${pendingMembers.map(m=>`<tr><td>${escapeHtml(m.name)}</td><td><button class="status-btn" ${ev.open?'':'disabled'} onclick="setAttendance('${escapeHtml(ev.event_id)}','${m.id}','มา')">ลงชื่อ</button></td></tr>`).join('')}</tbody></table>`:(self?'<div class="empty-small">คุณลงชื่อกิจกรรมนี้แล้ว</div>':'<div class="empty-small">บัญชีนี้ยังไม่ได้ผูกกับสมาชิก</div>'));
    return `<div class="event-check-card ready"><div class="event-check-head"><h3>● ${escapeHtml(ev.name)} · รอบ ${ev.round}</h3><span class="muted">เริ่ม ${escapeHtml(ev.time)} น. · เช็คแล้ว ${marked}/${members.length}</span></div><p class="muted">${stateText}</p>${evidence}${memberRows}</div>`;
  }).join('');
}
document.getElementById('addMemberBtn').addEventListener('click',addMember);
document.getElementById('memberName').addEventListener('keydown',e=>{if(e.key==='Enter')addMember();});
const pad=n=>String(n).padStart(2,'0');
function fmtDuration(sec){
  sec=Math.max(0,Math.floor(sec));
  const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60),s=sec%60;
  return h>0?`${h}:${pad(m)}:${pad(s)}`:`${pad(m)}:${pad(s)}`;
}
function localDate(ts){return new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(ts*1000))}
function render(data){
  latestData=data;
  const status=document.getElementById('botStatus');
  if(status){
    const online=Boolean(data.bot_online);
    status.className='bot-status '+(online?'online':'offline');
    status.innerHTML='<span class="dot"></span><span>'+(online?'บอท Discord ออนไลน์ · ระบบตารางพร้อมใช้งาน':(data.message||'บอท Discord ยังไม่เชื่อมต่อ · Dashboard ยังเปิดใช้งานได้'))+'</span>';
  }
  const root=document.getElementById('cards');

  document.getElementById('scheduleStart').textContent=data.start_time?`${data.start_time} น. · ${data.start_date}`:'ยังไม่ได้ตั้งค่า';
  document.getElementById('scheduleReset').textContent=data.reset_label||'—';
  const checkinSignature=JSON.stringify({members:data.members||[],attendance:data.attendance||{},event_photos:data.event_photos||{},
    events:(data.categories||[]).flatMap(c=>(c.events||[]).map(e=>`${c.name}|${e.timestamp}`)),visible:(data.categories||[]).flatMap(c=>(c.events||[]).filter(e=>data.now_timestamp>=e.timestamp&&data.now_timestamp<=e.timestamp+600).map(e=>`${c.name}|${e.timestamp}`))});
  if(checkinSignature!==lastCheckinSignature){lastCheckinSignature=checkinSignature;renderCheckin(data);}
  document.body.classList.toggle('admin-on',Boolean(data.admin));
  if(data.admin&&!discordSettingsLoaded)loadDiscordNotifySettings();
  if(!data.admin)discordSettingsLoaded=false;
  document.getElementById('adminStatus').textContent=data.admin?'เข้าสู่ระบบแอดมินแล้ว · แก้ไขข้อมูลได้':'โหมดสมาชิก · ดูข้อมูลและเช็คชื่อได้';
  document.getElementById('adminLogin').style.display=data.admin?'none':'inline-flex';
  document.getElementById('adminLogout').style.display=data.admin?'inline-flex':'none';
  loadAllModules();
  renderReports(data);
  const structuredSignature=JSON.stringify({admin:Boolean(data.admin),members:data.members||[],events:(data.categories||[]).map(c=>[c.name,(c.events||[]).map(e=>e.event_id||e.timestamp)])});
  if(window._structuredSignature!==structuredSignature){window._structuredSignature=structuredSignature;loadStructured();}else if(!window._structuredLoaded){window._structuredLoaded=true;loadStructured();}
  if(!data.bot_online){
    root.innerHTML='<div class="empty">Dashboard ยังทำงานอยู่ แต่กำลังรอการเชื่อมต่อ Discord</div>';return;
  }
  if(!data.categories||!data.categories.length){
    root.innerHTML='<div class="empty">ยังไม่มีตารางเวลา กรุณาใช้คำสั่ง <b>/เปิดประเทศ</b> ใน Discord ก่อน</div>';return;
  }
  root.innerHTML=data.categories.map((cat,i)=>{
    const upcoming=cat.upcoming;
    const past=cat.events.filter(e=>e.timestamp<data.now_timestamp).length;
    const nextText=upcoming?upcoming.time:'ครบทุก รอบแล้ว';
    const countText=upcoming?fmtDuration(upcoming.timestamp-data.now_timestamp):'--:--';
    const prev=cat.previous?cat.previous.timestamp:(data.start_time?Math.floor(new Date(data.start_date+'T'+data.start_time+':00+07:00').getTime()/1000):data.now_timestamp);
    const span=upcoming?Math.max(1,upcoming.timestamp-prev):1;
    const progress=upcoming?Math.min(100,Math.max(0,((data.now_timestamp-prev)/span)*100)):100;
    const rows=cat.events.map(e=>{
      const cls=e.timestamp<data.now_timestamp?'past':(upcoming&&e.round===upcoming.round?'active':'');
      const openForCheckin=(data.now_timestamp>=e.timestamp&&data.now_timestamp<=e.timestamp+600);
      return `<button type="button" class="event-row ${cls}" ${openForCheckin?`onclick="openEventCheckin('${escapeHtml(cat.name)}',${e.round})" title="กดเพื่อเช็คชื่อ"`:'disabled title="ยังไม่ถึงเวลาเช็คชื่อ"'}>${e.time}${openForCheckin?' · เช็คชื่อ':''}</button>`;
    }).join('');
    return `<section class="card">
      <div class="card-top"><h2>${cat.name}</h2><span class="next-time">${nextText}</span></div>
      <div class="countdown">${countText}</div>
      <div class="bar"><span style="width:${progress}%"></span></div>
      <div class="event-list">
        ${rows||'<div class="event-empty">ไม่มีรอบในช่วงนี้</div>'}
      </div>
    </section>`;
  }).join('');

}
function tick(){
  const now=new Date();
  document.getElementById('liveClock').textContent=new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(now);
  document.getElementById('liveDate').textContent=new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now);
  if(latestData){
    latestData.now_timestamp=Math.floor(Date.now()/1000);
    checkSpeechAlerts();
    // Schedule cards refresh from the server every five seconds; keep form inputs intact between refreshes.
  }
}
let refreshInFlight=false;
async function refresh(){
  if(refreshInFlight)return;
  refreshInFlight=true;
  try{const res=await fetch('/api/state',{cache:'no-store'});if(res.status===401||res.status===403){await initDiscordAuth();return;}if(!res.ok)throw new Error('API');render(await res.json());}
  catch(e){document.getElementById('cards').innerHTML='<div class="empty">เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่...</div>';}
  finally{refreshInFlight=false;}
}

let moduleCache={};
let moduleSignatures={};
let pendingModuleImage={};
async function apiRequest(url,method='GET',payload=null){
  const opts={method,headers:{}};
  if(payload!==null){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(payload);}
  opts.cache='no-store';const res=await fetch(url,opts);if(!res.ok){let msg='ดำเนินการไม่สำเร็จ';try{msg=await res.text()}catch{}throw new Error(msg);}
  return res.status===204?{}:res.json();
}
document.getElementById('adminLogin').addEventListener('click',async()=>{
  const password=document.getElementById('adminPassword').value;
  try{await apiRequest('/api/admin/login','POST',{password});document.getElementById('adminPassword').value='';await refresh();alert('เข้าสู่ระบบแอดมินแล้ว');}
  catch(e){alert(e.message);}
});
document.getElementById('adminLogout').addEventListener('click',async()=>{await apiRequest('/api/admin/logout','POST',{});await refresh();});
let modulesInFlight=false;
let discordSettingsLoaded=false;
async function loadDiscordNotifySettings(){
  if(!latestData?.admin)return;
  try{
    const res=await fetch('/api/admin/discord-settings');
    if(!res.ok)throw new Error(await res.text());
    const data=await res.json();
    document.getElementById('notify-channel-id').value=data.notification_channel_id||'';
    document.getElementById('notify-role-id').value=data.mention_role_id||'';
    discordSettingsLoaded=true;
  }catch(e){console.warn('Discord settings unavailable',e);}
}
async function saveDiscordNotifySettings(){
  if(!latestData?.admin){alert('เฉพาะแอดมินเท่านั้น');return;}
  const notification_channel_id=document.getElementById('notify-channel-id').value.trim();
  const mention_role_id=document.getElementById('notify-role-id').value.trim();
  try{
    const res=await fetch('/api/admin/discord-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({notification_channel_id,mention_role_id})});
    if(!res.ok)throw new Error(await res.text());
    document.getElementById('notify-settings-status').textContent='บันทึกแล้ว';
    alert('บันทึกการแจ้งเตือน Discord แล้ว');
  }catch(e){alert(e.message);}
}
async function loadAllModules(){
  if(modulesInFlight)return;
  modulesInFlight=true;
  try{
    const names=['lineup','leave','payments','resources','warehouse','settings'];
    const results=await Promise.all(names.map(module=>apiRequest('/api/records/'+module)));
    names.forEach((module,i)=>{moduleCache[module]=results[i].records||[];renderModuleRecords(module);});
  }catch(e){console.warn('module refresh',e);}
  finally{modulesInFlight=false;}
}
function renderModuleRecords(module){
  const host=document.getElementById(module+'-records');if(!host)return;
  const records=moduleCache[module]||[];
  const signature=JSON.stringify(records);
  if(moduleSignatures[module]===signature)return;
  moduleSignatures[module]=signature;
  host.innerHTML=records.length?records.map(r=>`<article class="record-card"><h3>${escapeHtml(r.title)}</h3><div class="muted">${escapeHtml(r.date||'ไม่ระบุวันที่')} · ${escapeHtml(r.status||'')}</div>${r.amount?`<p>จำนวน / มูลค่า: ${escapeHtml(r.amount)}</p>`:''}<p>${escapeHtml(r.details||'')}</p>${r.image_url?`<a href="${escapeHtml(r.image_url)}" target="_blank" rel="noopener"><img src="${escapeHtml(r.image_url)}" alt="รูปประกอบ ${escapeHtml(r.title)}"></a>`:''}${latestData?.admin?`<div class="record-actions"><button class="status-btn" onclick="editModuleRecord('${module}','${r.id}')">แก้ไข</button><button class="status-btn danger" onclick="deleteModuleRecord('${module}','${r.id}')">ลบ</button></div>`:''}</article>`).join(''):'<div class="empty-small">ยังไม่มีข้อมูลในหมวดนี้</div>';
}
async function uploadSelectedImage(inputId){
  const file=document.getElementById(inputId)?.files?.[0];if(!file)throw new Error('กรุณาแนบรูปภาพทุกครั้ง (เลือกไฟล์หรือกด Ctrl+V เพื่อวางรูป)');
  if(file.size>5*1024*1024)throw new Error('รูปภาพต้องมีขนาดไม่เกิน 5MB');
  const form=new FormData();form.append('image',file);
  const res=await fetch('/api/upload',{method:'POST',body:form});
  if(!res.ok)throw new Error(await res.text());
  return (await res.json()).url;
}
async function saveModuleRecord(module){
  if(!latestData?.admin){alert('เฉพาะแอดมินเท่านั้น');return;}
  try{
    const editing=document.getElementById(module+'-editing').value;
    const image=await uploadSelectedImage(module+'-image');
    const old=(moduleCache[module]||[]).find(r=>r.id===editing);
    const payload={title:document.getElementById(module+'-title').value, date:document.getElementById(module+'-date').value,
      amount:document.getElementById(module+'-amount').value,status:document.getElementById(module+'-status').value,
      details:document.getElementById(module+'-details').value,image_url:image||old?.image_url||''};
    if(editing)payload.id=editing;
    await apiRequest('/api/records/'+module,editing?'PUT':'POST',payload);
    clearModuleForm(module);await loadAllModules();alert('บันทึกข้อมูลแล้ว');
  }catch(e){alert(e.message);}
}
function editModuleRecord(module,id){
  const r=(moduleCache[module]||[]).find(x=>x.id===id);if(!r)return;
  document.getElementById(module+'-editing').value=id;
  for(const [key,field] of [['title','title'],['date','date'],['amount','amount'],['status','status'],['details','details']])document.getElementById(module+'-'+field).value=r[key]||'';
  document.getElementById(module+'-records').scrollIntoView({behavior:'smooth',block:'start'});
}
function clearModuleForm(module){
  for(const field of ['title','date','amount','details','image'])document.getElementById(module+'-'+field).value='';
  document.getElementById(module+'-status').value='ปกติ';document.getElementById(module+'-editing').value='';
}
async function deleteModuleRecord(module,id){
  if(!confirm('ยืนยันลบรายการนี้?'))return;
  try{await apiRequest('/api/records/'+module,'DELETE',{id});await loadAllModules();}catch(e){alert(e.message);}
}
let structured={lineups:[],leaves:[],rooms:[],submissions:[],items:[],moves:[]};
let lineupSelection={};let lineupPositions={};let editingLineupId='';let editingRoomId='';let editingWarehouseId='';
function eventOptions(){const out=[];for(const c of (latestData?.categories||[]))for(const e of (c.events||[]))out.push({id:e.event_id||`${c.name}|${e.timestamp}`,label:`${c.name} · รอบ ${e.round} · ${e.time}`});return out;}
function fillSelect(id,items,placeholder){const el=document.getElementById(id);if(!el)return;const old=el.value;el.innerHTML=(placeholder?`<option value="">${escapeHtml(placeholder)}</option>`:'')+items.map(x=>`<option value="${escapeHtml(x.value??x.id)}">${escapeHtml(x.label)}</option>`).join('');if(items.some(x=>(x.value??x.id)===old))el.value=old;}
async function structuredRequest(kind,method='GET',payload=null){return apiRequest('/api/modules/'+kind,method,payload);}
let structuredInFlight=false,structuredSignature='';
async function loadStructured(){
  if(structuredInFlight)return;
  structuredInFlight=true;
  try{
    const [a,b,c,d,e,f]=await Promise.all(['lineups','leaves','payment-rooms','payment-submissions','warehouse-items','warehouse-moves'].map(k=>structuredRequest(k)));
    const next={lineups:a.items||[],leaves:b.items||[],rooms:c.items||[],submissions:d.items||[],items:e.items||[],moves:f.items||[]};
    const signature=JSON.stringify(next);
    window._structuredLoaded=true;
    if(signature!==structuredSignature){structured=next;structuredSignature=signature;renderStructured();}
  }catch(err){console.warn('structured modules',err);}
  finally{structuredInFlight=false;}
}
function renderStructured(){
 const members=latestData?.members||[],events=eventOptions();
 fillSelect('lu-event',events,'เลือกกิจกรรม');fillSelect('pay-event',events,'ไม่ผูกกับกิจกรรม');
 
 fillSelect('pay-room',structured.rooms.map(r=>({value:r.id,label:`${r.title} · ${r.type}`})),'เลือกห้องรายการ');
 const memberBox=document.getElementById('lu-members');if(memberBox){const q=(document.getElementById('lu-search')?.value||'').toLowerCase();const editingRow=structured.lineups.find(x=>String(x.id)===String(editingLineupId));const assigned=new Set(structured.lineups.flatMap(x=>(x.member_ids||[]).map(id=>String(id))));const editingMembers=new Set((editingRow?.member_ids||[]).map(id=>String(id)));const availableMembers=members.filter(m=>!assigned.has(String(m.id))||editingMembers.has(String(m.id)));memberBox.innerHTML=availableMembers.filter(m=>String(m.name||'').toLowerCase().includes(q)).map(m=>{const id=String(m.id);return `<label class="member-pick"><input type="checkbox" data-house-member="${id}" ${lineupSelection[id]?'checked':''}><span>${escapeHtml(m.name)}</span></label>`;}).join('')||'<div class="empty-small">ไม่มีสมาชิกว่างให้เลือก (สมาชิกที่มีบ้านแล้วจะถูกซ่อน)</div>';memberBox.querySelectorAll('[data-house-member]').forEach(el=>el.addEventListener('change',()=>{const id=String(el.dataset.houseMember);if(el.checked&&Object.values(lineupSelection).filter(Boolean).length>=5){el.checked=false;alert('บ้านหนึ่งมีสมาชิกได้สูงสุด 5 คน');return;}if(el.checked)lineupSelection[id]='สมาชิก';else delete lineupSelection[id];renderLineupSelection();}));}
 renderLineupSelection();
 const ll=document.getElementById('lineupList');if(ll){ll.innerHTML=Array.from({length:6},(_,i)=>{const house=String(i+1);const l=structured.lineups.find(x=>String(x.house||'')===house);const ids=l?(l.member_ids||[]):[];return `<section class="house-card"><h3><span>บ้าน ${house}${l?.title?' · '+escapeHtml(l.title):''}</span><span class="status-chip">${ids.length}/5 คน</span></h3><div class="house-members">${ids.length?ids.map((id,j)=>`<div class="house-member">${j+1}. ${escapeHtml(members.find(m=>String(m.id)===String(id))?.name||'สมาชิกที่ถูกลบ')}</div>`).join(''):'<div class="muted">ยังไม่มีสมาชิกในบ้านนี้</div>'}</div>${l?.image_url?`<img src="${escapeHtml(l.image_url)}" alt="ภาพบ้าน ${house}" style="max-width:180px;max-height:130px;object-fit:contain;margin-top:10px">`:''}${latestData?.admin&&l?`<div class="inline-actions"><button class="status-btn" onclick="editLineup('${l.id}')">แก้ไขบ้าน</button><button class="status-btn danger" onclick="deleteStructured('lineups','${l.id}')">ลบข้อมูลบ้าน</button></div>`:''}</section>`;}).join('');}
 const lv=document.getElementById('leaveList');if(lv)lv.innerHTML=structured.leaves.slice().reverse().map(l=>`<article class="structured-card"><h3>${escapeHtml(l.member_name)}</h3><span class="status-chip ${l.status==='อนุมัติ'?'good':'wait'}">${escapeHtml(l.status)}</span><p>${escapeHtml(l.start_date||'')} – ${escapeHtml(l.end_date||'')}</p><p>${escapeHtml(l.reason||'')}</p>${latestData?.admin?`<div class="inline-actions"><button class="status-btn" onclick="setStructuredStatus('leaves','${l.id}','อนุมัติ')">อนุมัติ</button><button class="status-btn danger" onclick="setStructuredStatus('leaves','${l.id}','ไม่อนุมัติ')">ไม่อนุมัติ</button><button class="status-btn" onclick="deleteStructured('leaves','${l.id}')">ลบ</button></div>`:''}</article>`).join('')||'<div class="empty-small">ยังไม่มีรายการแจ้งลา</div>';
 const pl=document.getElementById('paymentList');if(pl)pl.innerHTML=structured.rooms.map(r=>{const subs=structured.submissions.filter(x=>x.room_id===r.id);return `<article class="structured-card"><h3>${escapeHtml(r.title)}</h3><span class="status-chip">${escapeHtml(r.type)}</span><p>ยอด / รายการ: ${escapeHtml(r.amount||'—')} · กำหนดส่ง: ${escapeHtml(r.due_date||'—')}</p><p>${escapeHtml(r.details||'')}</p><p>ส่งแล้ว ${subs.length} รายการ</p>${subs.map(x=>`<div class="record-card"><b>${escapeHtml(x.member_name)}</b> · ${escapeHtml(x.amount)} <span class="status-chip ${x.status==='รับแล้ว'?'good':'wait'}">${escapeHtml(x.status)}</span>${x.image_url?`<a href="${escapeHtml(x.image_url)}" target="_blank"><img src="${escapeHtml(x.image_url)}"></a>`:''}${latestData?.admin?`<div class="inline-actions"><button class="status-btn" onclick="setStructuredStatus('payment-submissions','${x.id}','รับแล้ว')">รับแล้ว</button><button class="status-btn danger" onclick="setStructuredStatus('payment-submissions','${x.id}','ปฏิเสธ')">ปฏิเสธ</button></div>`:''}</div>`).join('')}${latestData?.admin?`<div class="inline-actions"><button class="status-btn" onclick="editPaymentRoom('${r.id}')">แก้ไขห้อง</button><button class="status-btn danger" onclick="deleteStructured('payment-rooms','${r.id}')">ลบห้อง</button></div>`:''}</article>`}).join('')||'<div class="empty-small">ยังไม่มีห้องส่งเงิน / ของ</div>';
 const wl=document.getElementById('warehouseList');if(wl)wl.innerHTML=structured.items.map(i=>`<article class="structured-card"><h3>${escapeHtml(i.title)}</h3><div class="muted">${escapeHtml(i.category||'ไม่ระบุหมวด')}</div><div class="stock-number">${Number(i.quantity)||0} <small>${escapeHtml(i.unit||'ชิ้น')}</small></div><p>${escapeHtml(i.details||'')}</p>${i.image_url?`<img src="${escapeHtml(i.image_url)}">`:''}<div class="inline-actions"><span class="muted">ผู้ทำรายการ: บัญชี Discord ที่เข้าสู่ระบบ</span><input class="field" id="wh-move-${i.id}" type="number" min="1" value="1" style="width:80px;min-width:70px"><button class="status-btn" onclick="moveStock('${i.id}','เข้า')" >รับของเข้าคลัง</button><button class="status-btn danger" onclick="moveStock('${i.id}','ออก')" >เบิกของ</button>${latestData?.admin?`<button class="status-btn" onclick="editWarehouseItem('${i.id}')">แก้ไข</button><button class="status-btn" onclick="deleteStructured('warehouse-items','${i.id}')">ลบ</button>`:''}</div></article>`).join('')||'<div class="empty-small">คลังยังไม่มีสิ่งของ</div>';
 const wh=document.getElementById('warehouseHistory');if(wh)wh.innerHTML=structured.moves.slice().reverse().slice(0,30).map(m=>`<article class="record-card"><b>${escapeHtml(m.item_title)}</b> · ${m.direction==='เข้า'?'รับของเข้าคลัง':'เบิกของ'} ${m.quantity} · ${escapeHtml(m.member_name||'ไม่ระบุสมาชิก')}<div class="muted">${escapeHtml(m.created_at||'')} · ${escapeHtml(m.note||'')}</div></article>`).join('')||'<div class="empty-small">ยังไม่มีประวัติ</div>';
}
function renderLineupSelection(){const el=document.getElementById('lu-selection');if(!el)return;const ids=Object.keys(lineupSelection).filter(id=>lineupSelection[id]);const members=latestData?.members||[];el.innerHTML=`เลือกแล้ว ${ids.length}/5 คน`+(ids.length?'<br>'+ids.map(id=>escapeHtml(members.find(m=>String(m.id)===String(id))?.name||'สมาชิก')).join('<br>'):'');}
async function saveLineup(){if(!latestData?.admin){alert('เฉพาะแอดมิน');return;}try{const house=String(document.getElementById('lu-house').value);const member_ids=Object.keys(lineupSelection).filter(id=>lineupSelection[id]);if(member_ids.length>5)throw new Error('บ้านหนึ่งมีสมาชิกได้สูงสุด 5 คน');const old=structured.lineups.find(x=>x.id===editingLineupId)||structured.lineups.find(x=>String(x.house||'')===house);const payload={house,member_ids,title:document.getElementById('lu-title').value,image_url:old?.image_url||''};if(old)payload.id=old.id;await structuredRequest('lineups',old?'PATCH':'POST',payload);lineupSelection={};lineupPositions={};editingLineupId='';document.getElementById('lu-title').value='';await loadStructured();alert('บันทึกข้อมูลบ้านแล้ว');}catch(e){alert(e.message);}}
function editLineup(id){const l=structured.lineups.find(x=>x.id===id);if(!l)return;editingLineupId=id;lineupSelection={};(l.member_ids||[]).forEach(id=>lineupSelection[id]='สมาชิก');document.getElementById('lu-house').value=String(l.house||1);document.getElementById('lu-title').value=l.title||'';renderStructured();document.getElementById('lineupAdmin').scrollIntoView({behavior:'smooth'});}
async function submitLeave(){try{await structuredRequest('leaves','POST',{start_date:document.getElementById('leave-start').value,end_date:document.getElementById('leave-end').value,reason:document.getElementById('leave-reason').value});document.getElementById('leave-reason').value='';await loadStructured();alert('ส่งคำขอลาแล้ว');}catch(e){alert(e.message);}}
async function createPaymentRoom(){if(!latestData?.admin){alert('เฉพาะแอดมิน');return;}try{const payload={title:document.getElementById('pay-title').value,type:document.getElementById('pay-type').value,amount:document.getElementById('pay-amount').value,due_date:document.getElementById('pay-due').value,event_id:document.getElementById('pay-event').value,details:document.getElementById('pay-details').value};if(editingRoomId)payload.id=editingRoomId;await structuredRequest('payment-rooms',editingRoomId?'PATCH':'POST',payload);editingRoomId='';await loadStructured();alert('บันทึกห้องแล้ว');}catch(e){alert(e.message);}}
function editPaymentRoom(id){const r=structured.rooms.find(x=>x.id===id);if(!r)return;editingRoomId=id;document.getElementById('pay-title').value=r.title||'';document.getElementById('pay-type').value=r.type||'ส่งเงิน';document.getElementById('pay-amount').value=r.amount||'';document.getElementById('pay-due').value=r.due_date||'';document.getElementById('pay-event').value=r.event_id||'';document.getElementById('pay-details').value=r.details||'';document.getElementById('paymentAdmin').scrollIntoView({behavior:'smooth'});}
async function submitPayment(){try{const image_url=await uploadSelectedImage('pay-proof');await structuredRequest('payment-submissions','POST',{room_id:document.getElementById('pay-room').value,amount:document.getElementById('pay-submit-amount').value,note:document.getElementById('pay-note').value,image_url});await loadStructured();alert('ส่งหลักฐานแล้ว');}catch(e){alert(e.message);}}
async function createWarehouseItem(){if(!latestData?.admin){alert('เฉพาะแอดมิน');return;}try{const image_url=await uploadSelectedImage('wh-image');const payload={title:document.getElementById('wh-title').value,category:document.getElementById('wh-category').value,quantity:document.getElementById('wh-qty').value,unit:document.getElementById('wh-unit').value,details:document.getElementById('wh-details').value,image_url};if(editingWarehouseId)payload.id=editingWarehouseId;await structuredRequest('warehouse-items',editingWarehouseId?'PATCH':'POST',payload);editingWarehouseId='';await loadStructured();alert('บันทึกคลังแล้ว');}catch(e){alert(e.message);}}
function editWarehouseItem(id){const r=structured.items.find(x=>x.id===id);if(!r)return;editingWarehouseId=id;document.getElementById('wh-title').value=r.title||'';document.getElementById('wh-category').value=r.category||'';document.getElementById('wh-qty').value=r.quantity||0;document.getElementById('wh-unit').value=r.unit||'';document.getElementById('wh-details').value=r.details||'';document.getElementById('warehouseAdmin').scrollIntoView({behavior:'smooth'});}
async function moveStock(item_id,direction){try{await apiRequest('/api/warehouse/move','POST',{item_id,direction,quantity:document.getElementById('wh-move-'+item_id).value});await loadStructured();await refresh();alert(direction==='เข้า'?'รับของเข้าคลังเรียบร้อย':'เบิกของเรียบร้อย');}catch(e){alert(e.message);}}
async function setStructuredStatus(kind,id,status){try{await structuredRequest(kind,'PATCH',{id,status});await loadStructured();}catch(e){alert(e.message);}}
async function deleteStructured(kind,id){if(!latestData?.admin||!confirm('ยืนยันลบรายการนี้?'))return;try{await structuredRequest(kind,'DELETE',{id});await loadStructured();}catch(e){alert(e.message);}}
document.getElementById('lu-search')?.addEventListener('input',()=>renderStructured());
function openEventCheckin(category,round){
  document.querySelectorAll('.nav-btn').forEach(b=>b.classList.toggle('active',b.dataset.page==='checkin'));
  document.querySelectorAll('.page-panel').forEach(p=>p.classList.toggle('active',p.id==='page-checkin'));
  const cards=[...document.querySelectorAll('.event-check-card')];
  const target=cards.find(c=>c.textContent.includes(category+' · รอบ '+round));
  if(target)target.scrollIntoView({behavior:'smooth',block:'center'});
}
function renderReports(data){
  const host=document.getElementById('reportSummary');if(!host)return;
  const attendance=data.attendance||{};let present=0,leave=0,absent=0,total=0;
  const weeks={};
  const isoWeek=(date)=>{const d=new Date(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()));d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));const yearStart=new Date(Date.UTC(d.getUTCFullYear(),0,1));const week=Math.ceil((((d-yearStart)/86400000)+1)/7);return `${d.getUTCFullYear()}-W${String(week).padStart(2,'0')}`;};
  for(const [eventId,records] of Object.entries(attendance)){
    const ts=Number(eventId.split('|').pop());const date=new Date(ts*1000);const week=Number.isFinite(ts)?isoWeek(date):'ไม่ระบุสัปดาห์';
    weeks[week]??={};
    for(const [memberId,rec] of Object.entries(records)){total++;if(rec.status==='มา')present++;else if(rec.status==='ลา')leave++;else if(rec.status==='ขาด')absent++;weeks[week][memberId]={name:rec.member_name||memberId,status:rec.status||'—'};}
  }
  host.innerHTML=[['สมาชิก',String((data.members||[]).length)],['บันทึกเช็คชื่อ',String(total)],['มา',String(present)],['ลา',String(leave)],['ขาด',String(absent)]].map(([k,v])=>`<div class="record-card"><div class="muted">${k}</div><div class="countdown">${v}</div></div>`).join('');
  const weekly=document.getElementById('weeklyAttendance');if(!weekly)return;
  const memberRows=(data.members||[]).map(m=>m);
  const keys=Object.keys(weeks).sort().reverse();
  weekly.innerHTML=keys.map(week=>{const rows=memberRows.map(m=>{const r=weeks[week][m.id];return `<tr><td>${escapeHtml(m.name)}</td><td>${r?escapeHtml(r.status):'ไม่มีข้อมูล'}</td></tr>`;}).join('');return `<section class="structured-card"><h3>${escapeHtml(week)}</h3><table class="member-table"><thead><tr><th>สมาชิก</th><th>สถานะ</th></tr></thead><tbody>${rows||'<tr><td colspan="2">ไม่มีข้อมูล</td></tr>'}</tbody></table></section>`;}).join('')||'<div class="empty-small">ยังไม่มีข้อมูลเช็คชื่อรายสัปดาห์</div>';
}

function exportReportCsv(){
  if(!latestData?.admin){alert('เฉพาะแอดมินเท่านั้น');return;}
  const rows=[['กิจกรรม','สมาชิก','สถานะ','เวลาอัปเดต','รูปหลักฐาน']];
  for(const [eventId,records] of Object.entries(latestData?.attendance||{}))for(const rec of Object.values(records))rows.push([eventId,rec.member_name,rec.status,rec.updated_at,rec.photo_url||'']);
  const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='unknown-attendance.csv';a.click();URL.revokeObjectURL(a.href);
}
document.querySelectorAll('.nav-btn').forEach(btn=>btn.addEventListener('click',()=>{if(btn.dataset.page==='reports'&&!latestData?.admin){alert('เฉพาะแอดมินเท่านั้น');return;}document.querySelectorAll('.nav-btn').forEach(b=>b.classList.toggle('active',b===btn));document.querySelectorAll('.page-panel').forEach(panel=>panel.classList.toggle('active',panel.id===`page-${btn.dataset.page}`));}));
// Discord login is required before the dashboard initializes.
let authInitialized=false;
async function initDiscordAuth(){
  const gate=document.getElementById('discordGate');const error=document.getElementById('gateError');
  try{
    const res=await fetch('/api/auth/me',{cache:'no-store'});const auth=await res.json();
    if(!auth.authenticated){gate.style.display='flex';document.getElementById('gateTitle').textContent='เข้าสู่ระบบก่อนใช้งาน';document.getElementById('gateMessage').textContent='กรุณาเข้าสู่ระบบด้วยบัญชี Discord ก่อน จึงจะใช้งานเว็บไซต์ UNKNOWN ได้';document.getElementById('gateLoginButton').style.display='block';document.getElementById('gateBinding').style.display='none';return;}
    if(auth.needs_binding){
      gate.style.display='flex';document.getElementById('gateTitle').textContent='ลงทะเบียนชื่อสมาชิก';document.getElementById('gateMessage').textContent=`เข้าสู่ระบบเป็น ${auth.discord.username} แล้ว กรุณากรอกชื่อตัวเองก่อนเข้าใช้งาน (จำเป็น)`;document.getElementById('gateLoginButton').style.display='none';document.getElementById('gateBinding').style.display='block';
      const nameInput=document.getElementById('gateMemberName');
      document.getElementById('gateBindButton').onclick=async()=>{const name=nameInput.value.trim();if(!name){error.textContent='กรุณากรอกชื่อตัวเองก่อนเข้าใช้งาน';nameInput.focus();return;}if(name.length>60){error.textContent='ชื่อต้องมีความยาวไม่เกิน 60 ตัวอักษร';return;}try{const r=await fetch('/api/member/bind',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});if(!r.ok)throw new Error(await r.text());gate.style.display='none';authInitialized=false;await initDiscordAuth();}catch(e){error.textContent=e.message;}};
      nameInput.onkeydown=(event)=>{if(event.key==='Enter')document.getElementById('gateBindButton').click();};
      document.getElementById('gateAdminLogin').onclick=async()=>{try{const password=document.getElementById('gateAdminPassword').value;const r=await fetch('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});if(!r.ok)throw new Error(await r.text());error.textContent='';authInitialized=false;await initDiscordAuth();}catch(e){error.textContent=e.message;}};
      return;
    }
    gate.style.display='none';
    if(!authInitialized){authInitialized=true;await refresh();loadStructured();loadAllModules();setInterval(refresh,2000);setInterval(loadStructured,3000);setInterval(loadAllModules,4000);setInterval(tick,1000);tick();}
  }catch(e){gate.style.display='flex';error.textContent='เชื่อมต่อระบบยืนยันตัวตนไม่ได้ กรุณาลองใหม่';}
}
async function discordLogout(){try{await fetch('/auth/discord/logout',{method:'POST'});}finally{location.reload();}}
async function resetWholeSystem(){
  if(!latestData?.admin){alert('เฉพาะแอดมินเท่านั้น');return;}
  const warning='การรีเซ็ตจะลบสมาชิก การผูกบัญชี ประวัติเช็คชื่อ ตารางกิจกรรม รายการทุกโมดูล คลัง และรูปภาพที่อัปโหลดทั้งหมด โดยไม่สามารถกู้คืนได้\n\nพิมพ์ RESET ALL เพื่อยืนยัน';
  const answer=prompt(warning);
  if(answer===null)return;
  if(answer.trim()!=='RESET ALL'){alert('ยกเลิกการรีเซ็ต: คำยืนยันไม่ถูกต้อง');return;}
  try{
    const result=await apiRequest('/api/admin/system-reset','POST',{confirmation:'RESET ALL'});
    alert(result.message||'รีเซ็ตระบบเรียบร้อยแล้ว');
    location.reload();
  }catch(e){alert(e.message);}
}
async function manageBindings(){if(!latestData?.admin)return;try{const r=await apiRequest('/api/admin/member-bindings');const rows=r.bindings||[];if(!rows.length){alert('ยังไม่มีบัญชีที่ผูกไว้');return;}const list=rows.map((x,i)=>`${i+1}. ${x.member_name} · Discord ID ${x.discord_id}`).join('\n');const answer=prompt('บัญชีที่ผูกอยู่ (กรอกเลขรายการเพื่อยกเลิกการผูก):\n'+list);if(answer===null)return;const row=rows[Number(answer)-1];if(!row)throw new Error('เลขรายการไม่ถูกต้อง');if(!confirm(`ยืนยันยกเลิกการผูก ${row.member_name} ?`))return;await apiRequest('/api/admin/member-bindings','DELETE',{discord_id:row.discord_id});alert('ยกเลิกการผูกแล้ว สมาชิกต้องผูกบัญชีใหม่');}catch(e){alert(e.message);}}
// Live sync starts only after Discord authentication and member binding.
initDiscordAuth();
