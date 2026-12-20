
let latestData=null;
let lastCheckinSignature="";

// Paste-only image attachment: clicking a zone selects its hidden input; Ctrl+V attaches directly.
let lastImagePasteInput=null;
function setupImagePasteZones(root=document){
  root.querySelectorAll?.('input[type="file"][accept*="image/"]').forEach(input=>{
    if(input.dataset.pasteZoneReady)return;
    input.dataset.pasteZoneReady='1';
    input.classList.add('paste-only-input');
    input.removeAttribute('required');
    input.setAttribute('tabindex','-1');
    input.setAttribute('aria-hidden','true');
    const zone=document.createElement('div');
    zone.className='paste-image-zone';
    zone.tabIndex=0;
    zone.setAttribute('role','button');
    zone.setAttribute('aria-label','คลิกแล้วกด Ctrl+V เพื่อวางรูปภาพ');
    zone.textContent='📋 คลิกตรงนี้ แล้วกด Ctrl+V เพื่อวางรูปภาพได้เลย (ไม่ต้องค้นหาไฟล์)';
    input.insertAdjacentElement('afterend',zone);
    const activate=()=>{
      lastImagePasteInput=input;
      zone.focus({preventScroll:true});
      zone.classList.add('paste-ready');
    };
    zone.addEventListener('pointerdown',()=>{lastImagePasteInput=input;});
    zone.addEventListener('click',activate);
    zone.addEventListener('focus',()=>{lastImagePasteInput=input;});
    zone.addEventListener('keydown',e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}
    });
    zone.addEventListener('dragover',e=>{e.preventDefault();zone.classList.add('paste-ready');lastImagePasteInput=input;});
    zone.addEventListener('dragleave',()=>zone.classList.remove('paste-ready'));
    zone.addEventListener('drop',e=>{
      e.preventDefault();zone.classList.remove('paste-ready');
      const f=Array.from(e.dataTransfer?.files||[]).find(x=>x.type.startsWith('image/'));
      if(f)putImageOnInput(input,f);
    });
  });
}
function putImageOnInput(input,file){
  if(!input?.isConnected||!file)return;
  if(!file.type?.startsWith('image/')){alert('กรุณาวางรูปภาพเท่านั้น');return;}
  if(file.size>5*1024*1024){alert('รูปภาพต้องมีขนาดไม่เกิน 5MB');return;}
  const ext=(file.type.split('/')[1]||'png').replace('jpeg','jpg');
  const namedFile=new File([file],file.name||`pasted-image-${Date.now()}.${ext}`,{type:file.type});
  const dt=new DataTransfer();
  dt.items.add(namedFile);
  input.files=dt.files;
  input.dispatchEvent(new Event('change',{bubbles:true}));
  const zone=input.nextElementSibling;
  if(zone?.classList.contains('paste-image-zone')){
    zone.textContent='✓ วางรูปสำเร็จแล้ว · คลิกแล้ว Ctrl+V เพื่อเปลี่ยนรูป';
    zone.classList.remove('paste-ready');
  }
}
function clipboardImageFromEvent(event){
  const clipboard=event.clipboardData;
  if(!clipboard)return null;
  const item=Array.from(clipboard.items||[]).find(x=>x.type?.startsWith('image/'));
  let file=item?.getAsFile()||Array.from(clipboard.files||[]).find(x=>x.type?.startsWith('image/'));
  // Some clipboard providers expose the screenshot as a data URL in HTML instead of an image item.
  if(!file){
    const html=clipboard.getData('text/html')||'';
    const match=html.match(/<img[^>]+src=["'](data:image\/[^"']+)["']/i);
    if(match){
      const parts=match[1].match(/^data:(image\/[^;,]+);base64,([\s\S]+)$/i);
      if(parts){
        const raw=atob(parts[2]),bytes=new Uint8Array(raw.length);
        for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
        file=new File([bytes],`pasted-image-${Date.now()}.png`,{type:parts[1]});
      }
    }
  }
  return file;
}
setupImagePasteZones();
new MutationObserver(records=>records.forEach(r=>r.addedNodes.forEach(n=>{
  if(n.nodeType===1)setupImagePasteZones(n);
}))).observe(document.body,{childList:true,subtree:true});
document.addEventListener('focusin',event=>{
  const zone=event.target?.closest?.('.paste-image-zone');
  if(zone){
    const input=zone.previousElementSibling;
    if(input?.matches?.('input[type="file"][accept*="image/"]'))lastImagePasteInput=input;
  }
},true);
document.addEventListener('paste',event=>{
  const file=clipboardImageFromEvent(event);
  if(!file)return;
  const zone=event.target?.closest?.('.paste-image-zone');
  let input=lastImagePasteInput;
  if(zone){
    const prev=zone.previousElementSibling;
    if(prev?.matches?.('input[type="file"][accept*="image/"]'))input=prev;
  }
  // If focus moved to the page after clicking, retain the last explicitly selected paste zone.
  if(!input||!input.isConnected){
    const focused=document.activeElement?.closest?.('.paste-image-zone');
    const prev=focused?.previousElementSibling;
    if(prev?.matches?.('input[type="file"][accept*="image/"]'))input=prev;
  }
  if(!input||!input.isConnected)return;
  event.preventDefault();
  putImageOnInput(input,file);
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
  const members=data.members||[];
  const count=document.getElementById('memberCount');if(count)count.textContent=`สมาชิก ${members.length} คน`;
  const roster=document.getElementById('memberRoster');
  if(roster)roster.innerHTML=members.length?`<table class="member-table"><thead><tr><th>สมาชิก</th><th>จัดการ</th></tr></thead><tbody>${members.map(m=>`<tr><td>${escapeHtml(m.name)}</td><td>${data.admin?`<button class="status-btn" onclick="renameMember('${m.id}')">แก้ไขชื่อ</button> <button class="status-btn danger" onclick="removeMember('${m.id}')">ลบ</button>`:'—'}</td></tr>`).join('')}</tbody></table>`:'<div class="empty-small">ยังไม่มีสมาชิก · เพิ่มรายชื่อก่อนบันทึก</div>';
  const picker=document.getElementById('deliveryMembers');
  if(picker){
    const selected=new Set(Array.from(picker.querySelectorAll('input:checked')).map(x=>x.value));
    picker.innerHTML=members.map(m=>`<label class="member-pick"><input type="checkbox" value="${escapeHtml(m.id)}" ${selected.has(m.id)?'checked':''}><span>${escapeHtml(m.name)}</span></label>`).join('')||'<div class="empty-small">ยังไม่มีสมาชิกในระบบ</div>';
  }
  const history=document.getElementById('deliveryHistory');
  const rows=(data.gang_deliveries||[]).slice().sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  if(history)history.innerHTML=rows.map(r=>`<article class="record-card"><h3>${escapeHtml(r.title)}</h3><p class="muted">${escapeHtml(new Date(r.created_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}))} · ส่งโดย ${escapeHtml(r.submitter_name||'สมาชิก')}</p><p>${escapeHtml(r.details||'')}</p><p><b>รายการของ:</b> ${escapeHtml((r.goods||[]).map(g=>data.admin?`${g.name} ${g.quantity} × ${Number(g.unit_price||0).toLocaleString('th-TH')} = ${Number(g.total_price??(g.quantity||0)*(g.unit_price||0)).toLocaleString('th-TH')} ฿`:`${g.name} ${g.quantity}`).join(' · ')||'—')}</p>${data.admin?`<p><b>ยอดขาย:</b> ${Number(r.gross_total||0).toLocaleString('th-TH')} ฿ · <b>เข้าแก๊ง ${Number(r.gang_percent??50)}%:</b> ${Number(r.gang_amount||0).toLocaleString('th-TH')} ฿</p><p><b>ผู้เล่น ${Number(r.player_count||(r.member_ids||[]).length)} คน · เงินต่อคน:</b> ${Number(r.per_player||0).toLocaleString('th-TH',{maximumFractionDigits:2})} ฿</p>`:''}<p><b>สมาชิกในลูป (${(r.member_names||[]).length}):</b> ${escapeHtml((r.member_names||[]).join(', '))}</p>${r.photo_url?`<a href="${escapeHtml(r.photo_url)}" target="_blank" rel="noopener"><img class="evidence" src="${escapeHtml(r.photo_url)}" alt="หลักฐานส่งของ"></a>`:''}</article>`).join('')||'<div class="empty-small">ยังไม่มีประวัติการส่งของ</div>';
}
function deliveryMoney(n){return Number(n||0).toLocaleString('th-TH',{maximumFractionDigits:2})+' ฿';}
function selectedDeliveryGoods(){
  const goods=[];
  for(const label of document.querySelectorAll('#deliveryGoods label')){
    const check=label.querySelector('input[type="checkbox"]');if(!check?.checked)continue;
    const quantity=Number(label.querySelector('.goods-qty')?.value);
    if(!Number.isInteger(quantity)||quantity<1)throw new Error(`กรุณาใส่จำนวน ${check.value} ให้ถูกต้อง`);
    goods.push({name:check.value,quantity,unit_price:0});
  }
  if(!goods.length)throw new Error('กรุณาติ๊กเลือกของที่ส่งอย่างน้อย 1 รายการ');
  return goods;
}
document.querySelectorAll('#deliveryGoods input[type="checkbox"]').forEach(box=>box.addEventListener('change',()=>{
  const qty=box.closest('label').querySelector('.goods-qty');qty.disabled=!box.checked;
  if(!box.checked)qty.value='';else qty.focus();
}));
async function submitGangDelivery(){
  const title=document.getElementById('delivery-title').value.trim();
  const details=document.getElementById('delivery-details').value.trim();
  const member_ids=Array.from(document.querySelectorAll('#deliveryMembers input:checked')).map(x=>x.value);
  if(!title){alert('กรุณากรอกชื่อกิจกรรม / ลูป');return;}
  if(!member_ids.length){alert('กรุณาติ๊กสมาชิกที่มาในลูปอย่างน้อย 1 คน');return;}
  let goods;try{goods=selectedDeliveryGoods();}catch(e){alert(e.message);return;}
  try{
    const photo_url=await uploadSelectedImage('delivery-photo');
    await apiPost('/api/gang-delivery',{title,details,member_ids,goods,photo_url});
    document.getElementById('delivery-title').value='';document.getElementById('delivery-details').value='';
    document.getElementById('delivery-photo').value='';
    document.querySelectorAll('#deliveryGoods input[type="checkbox"]').forEach(x=>{x.checked=false;const q=x.closest('label').querySelector('.goods-qty');q.value='';q.disabled=true;});
    document.querySelectorAll('#deliveryMembers input:checked').forEach(x=>x.checked=false);
    const zone=document.getElementById('delivery-photo').nextElementSibling;if(zone?.classList.contains('paste-image-zone'))zone.textContent='📋 คลิกตรงนี้ แล้วกด Ctrl+V เพื่อวางรูปภาพได้เลย (ไม่ต้องค้นหาไฟล์)';
    await refresh();alert('บันทึกการส่งของแก๊งเรียบร้อยแล้ว');
  }catch(e){alert(e.message);}
}
document.getElementById('submitDelivery').addEventListener('click',submitGangDelivery);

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
  const checkinSignature=JSON.stringify({members:data.members||[],gang_deliveries:data.gang_deliveries||[],attendance:data.attendance||{},event_photos:data.event_photos||{},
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
  const file=document.getElementById(inputId)?.files?.[0];if(!file)throw new Error('กรุณาคลิกพื้นที่แนบรูป แล้วกด Ctrl+V เพื่อวางรูปภาพ');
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
  // Do not rebuild report inputs while an administrator is typing. The dashboard
  // refreshes frequently; rebuilding the DOM was resetting number fields to 0.
  const active=document.activeElement;
  if(active && active.matches('.weekly-price-input')) return;
  const deliveries=data.gang_deliveries||[];const weeks={};
  for(const row of deliveries){
    const week=row.week||'ไม่ระบุสัปดาห์';weeks[week]??={loops:0,members:{},goods:{},gross:0,gang:0,attendances:0};
    const info=weeks[week];info.loops++;
    const gross=Number(row.gross_total??(row.goods||[]).reduce((n,g)=>n+Number(g.total_price??Number(g.quantity||0)*Number(g.unit_price||0)),0));
    info.gross+=gross;info.gang+=Number(row.gang_amount??gross*Number(row.gang_percent??50)/100);info.attendances+=(row.member_ids||[]).length;
    for(const item of (row.goods||[])){const name=item.name;info.goods[name]??={quantity:0,total:0};info.goods[name].quantity+=Number(item.quantity||0);info.goods[name].total+=Number(item.total_price??Number(item.quantity||0)*Number(item.unit_price||0));}
    const players=Math.max(1,Number(row.player_count||(row.member_ids||[]).length||1));
    const perPlayer=Number(row.per_player??((gross-Number(row.gang_amount??gross*Number(row.gang_percent??50)/100))/players));
    (row.member_ids||[]).forEach((mid,i)=>{info.members[mid]??={name:(row.member_names||[])[i]||mid,count:0,loops:[],share:0};info.members[mid].count++;info.members[mid].loops.push(row.title);info.members[mid].share+=perPlayer;});
  }
  const money=n=>Number(n||0).toLocaleString('th-TH',{maximumFractionDigits:2})+' ฿';
  const allGross=deliveries.reduce((n,r)=>n+Number(r.gross_total??(r.goods||[]).reduce((x,g)=>x+Number(g.total_price??Number(g.quantity||0)*Number(g.unit_price||0)),0)),0);
  const allGang=deliveries.reduce((n,r)=>{const gross=Number(r.gross_total??(r.goods||[]).reduce((x,g)=>x+Number(g.total_price??Number(g.quantity||0)*Number(g.unit_price||0)),0));return n+Number(r.gang_amount??gross*Number(r.gang_percent??50)/100);},0);
  const totalPeople=deliveries.reduce((n,r)=>n+(r.member_ids||[]).length,0);
  host.innerHTML=[['จำนวนรอบกิจกรรม',String(deliveries.length)],['ยอดขายรวม',money(allGross)],['เงินเข้าแก๊ง',money(allGang)],['สมาชิกเข้าร่วมสะสม',`${totalPeople} ครั้ง`]].map(([k,v])=>`<div class="record-card"><div class="muted">${k}</div><div class="countdown">${v}</div></div>`).join('');
  const weekly=document.getElementById('weeklyAttendance');if(!weekly)return;
  const members=data.members||[];
  weekly.innerHTML=Object.keys(weeks).sort().reverse().map(week=>{
    const info=weeks[week];
    const goodsRows=Object.entries(info.goods).map(([name,g])=>`<tr><td>${escapeHtml(name)}</td><td>${g.quantity.toLocaleString('th-TH')}</td><td>${money(g.total)}</td></tr>`).join('');
    const rows=members.map(m=>{const rec=info.members[m.id];return `<tr><td>${escapeHtml(m.name)}</td><td>${rec?rec.count:0} รอบ</td><td>${rec?money(rec.share):money(0)}</td><td>${rec?escapeHtml(rec.loops.join(', ')):'—'}</td></tr>`;}).join('');
    const weekRows=deliveries.filter(r=>(r.week||'ไม่ระบุสัปดาห์')===week);
    const goodsTypes=['ปูน','น้ำมัน','อคิลิค','ซ่อมไฟ','เงินแดง','แท่งสแตนเลส'];
    const latestPrices={};
    for(const type of goodsTypes){const found=weekRows.flatMap(r=>r.goods||[]).find(g=>g.name===type&&Number(g.unit_price)>0);latestPrices[type]=found?Number(found.unit_price):'';}
    const accountingEditor=data.admin?`<div class="module-editor" style="display:block"><h4>ตั้งราคาประจำสัปดาห์ · เฉพาะแอดมิน</h4><p class="muted">ใส่ราคาทั้ง 6 ชนิดในหน้าเดียว ระบบจะนำราคาไปคำนวณทุกรอบของสัปดาห์นี้ โดยนับสมาชิกจากแท็กอัตโนมัติ</p><div class="structured-form">${goodsTypes.map(type=>`<label>${type} · ราคา/หน่วย<input class="field weekly-price-input" type="text" inputmode="decimal" autocomplete="off" data-week="${escapeHtml(week)}" data-good="${type}" value="${latestPrices[type]}"></label>`).join('')}</div><button class="action-btn" onclick="saveWeeklyPrices(${JSON.stringify(week)})">บันทึกราคาและคำนวณทั้งสัปดาห์</button><p class="muted">${weekRows.length} รอบกิจกรรม · คำนวณยอดขาย เงินเข้าแก๊ง 50% และเงินแบ่งสมาชิกให้ใหม่ทั้งหมด</p></div>`:'';
    return `<section class="structured-card"><h3>รายงานส่งของประจำสัปดาห์ · ${escapeHtml(week)}</h3><div class="record-grid"><div class="record-card"><div class="muted">จำนวนรอบกิจกรรม</div><div class="countdown">${info.loops}</div></div><div class="record-card"><div class="muted">ยอดขายรวม</div><div class="countdown">${money(info.gross)}</div></div><div class="record-card"><div class="muted">เงินเข้าแก๊ง</div><div class="countdown">${money(info.gang)}</div></div><div class="record-card"><div class="muted">สมาชิกเข้าร่วมสะสม</div><div class="countdown">${info.attendances} ครั้ง</div></div></div><h3>สรุปแยกตามชนิดของ</h3><table class="member-table"><thead><tr><th>ชนิดของ</th><th>จำนวน</th><th>มูลค่ารวม</th></tr></thead><tbody>${goodsRows||'<tr><td colspan="3">ไม่มีข้อมูล</td></tr>'}</tbody></table><h3>สรุปรายสมาชิก</h3><table class="member-table"><thead><tr><th>สมาชิก</th><th>เข้าร่วม</th><th>เงินแบ่งเฉลี่ย*</th><th>กิจกรรม / ลูป</th></tr></thead><tbody>${rows||'<tr><td colspan="4">ไม่มีสมาชิก</td></tr>'}</tbody></table><p class="muted">*คำนวณจากเงินแบ่งต่อคนของแต่ละรอบที่สมาชิกมีชื่อเข้าร่วม</p>${accountingEditor}</section>`;
  }).join('')||'<div class="empty-small">ยังไม่มีข้อมูลส่งของรายสัปดาห์</div>';
}
async function saveWeeklyPrices(week){
  if(!latestData?.admin){alert('เฉพาะแอดมินเท่านั้น');return;}
  const types=['ปูน','น้ำมัน','อคิลิค','ซ่อมไฟ','เงินแดง','แท่งสแตนเลส'];
  const inputs=[...document.querySelectorAll('.weekly-price-input')].filter(el=>el.dataset.week===week);
  const prices={};
  for(const type of types){const input=inputs.find(el=>el.dataset.good===type);const raw=(input?.value??'').trim();if(raw===''){prices[type]=null;continue;}const value=Number(raw);if(!Number.isFinite(value)||value<0||!Number.isInteger(value)){alert(`กรุณาตรวจสอบราคาของ ${type} (ใส่จำนวนเต็มตั้งแต่ 0 ขึ้นไป)`);input?.focus();return;}prices[type]=value;}
  const rows=(latestData.gang_deliveries||[]).filter(r=>(r.week||'ไม่ระบุสัปดาห์')===week);
  if(!rows.length){alert('สัปดาห์นี้ยังไม่มีรายการส่งของ');return;}
  const updates=rows.filter(r=>(r.goods||[]).some(g=>prices[g.name]!==null&&prices[g.name]!==undefined));
  if(!updates.length){alert('ยังไม่มีราคาที่กรอกตรงกับรายการของในสัปดาห์นี้');return;}
  const button=document.activeElement;if(button?.tagName==='BUTTON'){button.disabled=true;button.textContent='กำลังคำนวณ...';}
  try{
    await Promise.all(updates.map(row=>{const goods=(row.goods||[]).map(g=>({name:g.name,quantity:Number(g.quantity),unit_price:prices[g.name]??Number(g.unit_price||0)}));return apiPost(`/api/gang-delivery/${encodeURIComponent(row.id)}/accounting`,{goods});}));
    await refresh();alert(`บันทึกราคาและคำนวณแล้ว ${updates.length} รอบกิจกรรม`);
  }catch(e){alert(e.message||'บันทึกไม่สำเร็จ กรุณาลองใหม่');}
  finally{if(button?.tagName==='BUTTON'){button.disabled=false;button.textContent='บันทึกราคาและคำนวณทั้งสัปดาห์';}}
}
function exportReportCsv(){
  if(!latestData?.admin){alert('เฉพาะแอดมินเท่านั้น');return;}
  const rows=[['รอบสรุป (อาทิตย์ 18:00)','กิจกรรม / ลูป','ผู้ส่ง','สมาชิกที่มา','จำนวนสมาชิกจากแท็ก','รายการของ / จำนวน / ราคาต่อหน่วย','ยอดขายรวม','เปอร์เซ็นต์เข้าแก๊ง','เงินเข้าแก๊ง','เงินแบ่งต่อคน','รายละเอียด','รูปหลักฐาน','วันที่ส่ง']];
  for(const r of (latestData.gang_deliveries||[]))rows.push([r.week,r.title,r.submitter_name,(r.member_names||[]).join(', '),r.player_count||'',(r.goods||[]).map(g=>`${g.name} ${g.quantity} × ${g.unit_price||0}`).join(' / '),r.gross_total||0,r.gang_percent??50,r.gang_amount||0,r.per_player||0,r.details,r.photo_url,r.created_at]);
  const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='unknown-gang-deliveries-weekly.csv';a.click();URL.revokeObjectURL(a.href);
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
