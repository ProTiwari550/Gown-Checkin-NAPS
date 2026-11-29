{
const CFG = window.GOWN_CONFIG || {};
const EVENT = CFG.EVENT || 'NAPS';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const HOODS = {
  'Bachelor of Business': {name:'Pillar box red', img:'hoods/business.jpg', dot:'#d2122e'},
  'Bachelor of Information Technology': {name:'Royal blue', img:'hoods/it.jpg', dot:'#1c9ad6'},
  'Master of Information Technology': {name:'Red with blue trim', img:'hoods/mit.jpg', dot:'linear-gradient(90deg,#d2122e 50%,#1c9ad6 50%)'}
};
const hoodOf = co => { const k = Object.keys(HOODS).find(k => String(co).startsWith(k)); return k ? HOODS[k] : null; };
const MB = {S:'52cm or under',M:'53–55cm',L:'56–58cm',XL:'59cm or above'};
const mbSize = m => { const k = String(m).trim().split(/[\s\-—–]/)[0].toUpperCase(); return MB[k] ? k : String(m); };
const shortCourse = c => String(c).replace('Bachelor of Business','B. Business').replace('Bachelor of Information Technology','B. IT').replace('Master of Information Technology','M. IT');
const fmtPhone = p => { const d = String(p||'').replace(/\D/g,''); return d.length===10 && d[0]==='0' ? d.slice(0,4)+' '+d.slice(4,7)+' '+d.slice(7) : String(p||''); };
const fmtTime = t => t ? new Date(t).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}) : '';
const who = e => e ? String(e).split('@')[0] : '';

let sb = null, me = null, chan = null;
let rows = {};   // sid -> row from database
let filter = 'all', course = 'all', selected = null, lastUndo = null, loadedOnce = false;

const students = () => Object.values(rows);
const st = id => (rows[id] && rows[id].status) || 'none';
const find = id => rows[id];

/* ---------- status line ---------- */
function setSync(cls, t){ $('sync').className='sync '+cls; $('syncTxt').textContent=t; }
function showWarn(t){ const w=$('warn'); w.textContent=t; w.hidden=!t; }

/* ---------- writes ---------- */
const queues = {};
function writeRow(id, patch, prevRow){
  const run = async () => {
    setSync('','Saving…');
    const {data, error} = await sb.from('students').update({...patch, updated_by: me && me.email, updated_at: new Date().toISOString()})
      .eq('event', EVENT).eq('sid', id).select();
    if(error || !data || !data.length){
      if(prevRow) rows[id] = prevRow;
      render();
      setSync('bad','Not saved');
      showWarn('That change did NOT save'+(error && error.message ? ' ('+error.message+')' : '')+'. Check your internet and try again.');
      return false;
    }
    rows[id] = data[0]; setSync('ok','Saved · live'); showWarn(''); render(); return true;
  };
  queues[id] = (queues[id] || Promise.resolve()).then(run, run);
  return queues[id];
}
function act(id, kind){
  const s = find(id); if(!s) return;
  const prev = {...s}, now = new Date().toISOString();
  let patch, msg;
  if(kind==='collect'){ patch={status:'out', collected_at:now, returned_at:null}; msg=s.name+' — marked collected'; }
  else if(kind==='return'){ patch={status:'ret', returned_at:now}; msg=s.name+' — marked returned'; }
  else if(kind==='reset'){ patch={status:'none', collected_at:null, returned_at:null}; msg=s.name+' — reset to not collected'; }
  else if(kind==='unreturn'){ patch={status:'out', returned_at:null}; msg=s.name+' — back to not returned'; }
  rows[id] = {...s, ...patch}; render();
  writeRow(id, patch, prev);
  lastUndo = {id, patch:{status:prev.status, collected_at:prev.collected_at, returned_at:prev.returned_at}};
  toast(msg);
  if(kind==='collect' || kind==='return'){ $('q').value=''; renderList(); if(innerWidth>860) $('q').focus(); }
}
let tt;
function toast(m){ $('toastTxt').textContent=m; $('toast').classList.add('show'); clearTimeout(tt); tt=setTimeout(()=>$('toast').classList.remove('show'),6000); }
$('undoBtn').onclick = () => { if(!lastUndo) return; const {id, patch}=lastUndo; const prev={...rows[id]}; rows[id]={...rows[id], ...patch}; writeRow(id, patch, prev); selected=id; lastUndo=null; $('toast').classList.remove('show'); render(); };

/* ---------- rendering ---------- */
function renderStats(){
  const all=students(); let none=0,out=0,ret=0;
  for(const s of all){ const x=s.status; if(x==='out') out++; else if(x==='ret') ret++; else none++; }
  const total=all.length;
  $('sTotal').textContent=total; $('sTodo').textContent=none; $('sColl').textContent=out+ret; $('sOut').textContent=out; $('sRet').textContent=ret;
  $('bRet').style.width=(total?ret/total*100:0)+'%'; $('bOut').style.width=(total?out/total*100:0)+'%';
  document.querySelectorAll('.stat').forEach(b=>b.classList.toggle('on', b.dataset.f===filter));
}
function renderChips(){
  const all=students(), cs=[...new Set(all.map(s=>s.course))].sort();
  const n = co => all.filter(s=>s.course===co).length;
  $('courseChips').innerHTML = [['all','All courses ('+all.length+')'], ...cs.map(c=>[c, shortCourse(c)+' ('+n(c)+')'])]
    .map(([v,l])=>`<button type="button" class="chip${course===v?' on':''}" data-c="${esc(v)}">${esc(l)}</button>`).join('');
}
const norm = s => String(s??'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
function hl(text, q){
  text=String(text??''); if(!q) return esc(text);
  const i = norm(text).indexOf(q); if(i<0) return esc(text);
  return esc(text.slice(0,i))+'<mark>'+esc(text.slice(i,i+q.length))+'</mark>'+esc(text.slice(i+q.length));
}
function matches(){
  const q = norm($('q').value.trim());
  const list = students().filter(s=>{
    const x = s.status || 'none';
    if(filter==='none' && x!=='none') return false;
    if(filter==='out' && x!=='out') return false;
    if(filter==='ret' && x!=='ret') return false;
    if(filter==='collected' && x==='none') return false;
    if(course!=='all' && s.course!==course) return false;
    if(!q) return true;
    return norm(s.name).includes(q) || norm(s.sid).includes(q) || q.split(/\s+/).every(w=>norm(s.name).includes(w));
  });
  list.sort((a,b)=>{
    if(q){ const as=norm(a.sid).startsWith(q)||norm(a.name).startsWith(q), bs=norm(b.sid).startsWith(q)||norm(b.name).startsWith(q); if(as!==bs) return as?-1:1; }
    return String(a.name).localeCompare(String(b.name));
  });
  return {list, q};
}
const PILL = {none:['p-none','To collect'], out:['p-out','Collected · out'], ret:['p-ret','Returned']};
function renderList(){
  if(!loadedOnce){ $('list').innerHTML='<div class="empty">Loading students…</div>'; return; }
  const {list, q} = matches();
  if(!list.length){ $('list').innerHTML = students().length ? `<div class="empty">No students match${q?' “'+esc($('q').value.trim())+'”':''}. Check the spelling, clear the filters, or use “+ Add student” for a walk-in.</div>` : `<div class="empty">No students found for event “${esc(EVENT)}”. Check that the student list was loaded into Supabase (setup step 2).</div>`; return; }
  $('list').innerHTML = list.map(s=>{ const [c,l]=PILL[s.status||'none']||PILL.none; const h=hoodOf(s.course);
    return `<div class="row${s.sid===selected?' sel':''}" role="option" tabindex="0" data-id="${esc(s.sid)}">
      <div class="nm">${hl(s.name,q)}</div><span class="pill ${c}">${l}</span>
      <div class="meta">${hl(s.sid,q)} · ${h?`<span class="hd" style="background:${h.dot}"></span>`:''}${esc(shortCourse(s.course))} · Gown ${esc(s.gown_size)} · Cap ${esc(mbSize(s.mortarboard))}${s.walkin?' · walk-in':''}</div></div>`; }).join('');
}
function renderCard(){
  const card=$('card'), s = selected && find(selected);
  if(!s){ card.classList.remove('open'); card.innerHTML='<div class="placeholder">Search for a student and pick them from the list to see their order.</div>'; return; }
  const x=s.status||'none', hood=hoodOf(s.course), mk=mbSize(s.mortarboard), by=s.updated_by?' · by '+who(s.updated_by):'';
  let box, main='', minor='';
  if(x==='none'){ box=`<div class="status" style="background:var(--claretbg);color:var(--claret)">Not collected yet</div>`; main=`<button class="btn big" data-act="collect" type="button">Mark as collected</button>`; }
  else if(x==='out'){ box=`<div class="status" style="background:var(--amberbg);color:var(--amber)">Collected — gown still out<small>Collected ${esc(fmtTime(s.collected_at))}${esc(by)}</small></div>`; main=`<button class="btn big ret" data-act="return" type="button">Mark as returned</button>`; minor=`<button class="linkbtn" data-act="reset" type="button">Undo collection</button>`; }
  else { box=`<div class="status" style="background:var(--tealbg);color:var(--teal)">Returned — all done<small>Collected ${esc(fmtTime(s.collected_at))} · Returned ${esc(fmtTime(s.returned_at))}${esc(by)}</small></div>`; minor=`<button class="linkbtn" data-act="unreturn" type="button">Undo return</button>`; }
  card.innerHTML = `
    <button class="btn ghost close" type="button" data-closecard>Close</button>
    <h2>${esc(s.name)}</h2><div class="sid">${esc(s.sid)}${s.walkin?' · added as walk-in':''}</div>
    <div class="hoodbox">${hood?`<img src="${hood.img}" alt="${esc(hood.name)} hood">`:'<div></div>'}<div><span>Hood</span><b>${hood?esc(hood.name):'No hood listed for this course'}</b><small style="color:var(--mute)">${esc(s.course)}</small></div></div>
    <div class="sizes">
      <div class="sz"><span>Gown</span><b>${esc(s.gown_size)}</b><small>${esc(s.gown_type)}</small></div>
      <div class="sz"><span>Mortarboard</span><b>${esc(mk)}</b><small>${esc(MB[mk]||'')}</small></div>
    </div>
    <dl>
      <dt>Course</dt><dd>${esc(s.course)}</dd>
      <dt>Phone</dt><dd>${esc(fmtPhone(s.phone))||'—'}</dd>
      <dt>Email</dt><dd>${esc(s.email)||'—'}</dd>
      <dt>Campus</dt><dd>${esc(s.campus)||'—'}</dd>
    </dl>
    ${box}${main}
    <div class="acts">${minor}</div>
    <label class="l" for="note">Notes (size swaps, damage…)</label>
    <textarea id="note" data-id="${esc(s.sid)}" placeholder="e.g. Swapped to L gown">${esc(s.note||'')}</textarea>`;
}
function render(){ renderStats(); renderChips(); renderList(); const a=document.activeElement; if(a && a.id==='note' && a.dataset.id===selected) return; renderCard(); }
function select(id){ selected=id; render(); if(innerWidth<=860) $('card').classList.add('open'); }

/* ---------- events ---------- */
$('q').addEventListener('input', renderList);
$('q').addEventListener('keydown', e=>{ if(e.key==='Enter'){ e.preventDefault(); const {list}=matches(); if(list[0]) select(list[0].sid); } });
document.addEventListener('keydown', e=>{ if(e.key==='/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){ e.preventDefault(); $('q').focus(); $('q').select(); } if(e.key==='Escape' && $('card').classList.contains('open')) $('card').classList.remove('open'); });
$('list').addEventListener('click', e=>{ const r=e.target.closest('.row'); if(r) select(r.dataset.id); });
$('list').addEventListener('keydown', e=>{ const r=e.target.closest('.row'); if(r && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); select(r.dataset.id); } });
$('stats').addEventListener('click', e=>{ const b=e.target.closest('.stat'); if(b){ filter = filter===b.dataset.f ? 'all' : b.dataset.f; renderStats(); renderList(); } });
$('courseChips').addEventListener('click', e=>{ const b=e.target.closest('.chip'); if(b){ course=b.dataset.c; renderChips(); renderList(); } });
$('card').addEventListener('click', e=>{
  const a=e.target.closest('[data-act]'); if(a){ act(selected, a.dataset.act); return; }
  if(e.target.closest('[data-closecard]')) $('card').classList.remove('open');
});
let noteT;
$('card').addEventListener('input', e=>{
  if(e.target.id!=='note') return;
  const id=e.target.dataset.id, v=e.target.value; clearTimeout(noteT);
  noteT=setTimeout(()=>{ const prev={...rows[id]}; rows[id]={...rows[id], note:v}; writeRow(id, {note:v}, prev); }, 800);
});
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('addBtn').onclick=()=>{
  const cs=[...new Set([...students().map(s=>s.course), ...Object.keys(HOODS)])].sort();
  $('aC').innerHTML=cs.map(c=>`<option>${esc(c)}</option>`).join('');
  $('addForm').reset(); $('addErr').textContent=''; $('addDlg').showModal(); $('aN').focus();
};
$('addForm').addEventListener('submit', async e=>{
  e.preventDefault();
  const id=$('aI').value.trim().toUpperCase();
  if(!/^[A-Z0-9._-]{2,40}$/.test(id)){ $('addErr').textContent='Student ID can only use letters, numbers, dots, dashes and underscores.'; return; }
  if(find(id)){ $('addErr').textContent='A student with ID '+id+' is already on the list.'; return; }
  const row={event:EVENT, sid:id, name:$('aN').value.trim(), email:$('aE').value.trim(), phone:$('aP').value.trim(), campus:'Sydney', course:$('aC').value, gown_size:$('aG').value, mortarboard:$('aM').value, gown_type:$('aT').value, walkin:true, updated_by: me && me.email};
  $('addErr').textContent='Saving…';
  const {data, error} = await sb.from('students').insert(row).select();
  if(error || !data || !data.length){ $('addErr').textContent='Could not add: '+(error && error.message || 'unknown error'); return; }
  rows[id]=data[0]; $('addDlg').close(); $('q').value=''; select(id); toast(row.name+' added');
});
$('expBtn').onclick=()=>{
  const cell=v=>{ const t=String(v??''); return /[",\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t; };
  const label={none:'Not collected',out:'Collected - not returned',ret:'Returned'};
  const out=[['Student Name','Student ID','Email','Phone','Course','Hood','Gown Size','Mortarboard','Gown Type','Status','Collected at','Returned at','Last changed by','Notes','Walk-in']];
  for(const s of students().sort((a,b)=>String(a.name).localeCompare(String(b.name))))
    out.push([s.name,s.sid,s.email,fmtPhone(s.phone),s.course,(hoodOf(s.course)||{}).name||'',s.gown_size,mbSize(s.mortarboard),s.gown_type,label[s.status||'none'],fmtTime(s.collected_at),fmtTime(s.returned_at),s.updated_by||'',s.note||'',s.walkin?'Yes':'']);
  const csv='﻿'+out.map(r=>r.map(cell).join(',')).join('\r\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  a.download=EVENT.toLowerCase()+'-gown-collection-'+new Date().toISOString().slice(0,10)+'.csv';
  document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};
addEventListener('resize', ()=>{ if(innerWidth>860) $('card').classList.remove('open'); });

/* ---------- data loading + live updates ---------- */
async function loadAll(){
  const {data, error} = await sb.from('students').select('*').eq('event', EVENT).limit(5000);
  if(error){ setSync('bad','Offline'); showWarn('Could not load students ('+error.message+'). Check your internet connection.'); return; }
  const n={}; for(const r of data) n[r.sid]=r; rows=n; loadedOnce=true; setSync('ok','Saved · live'); showWarn(''); render();
}
function subscribe(){
  if(chan) sb.removeChannel(chan);
  chan = sb.channel('students-'+EVENT)
    .on('postgres_changes', {event:'*', schema:'public', table:'students', filter:'event=eq.'+EVENT}, p=>{
      if(p.eventType==='DELETE'){ if(p.old && p.old.sid) delete rows[p.old.sid]; }
      else if(p.new && p.new.sid){ rows[p.new.sid]=p.new; }
      render();
    })
    .subscribe(status=>{ if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') setSync('bad','Reconnecting…'); else if(status==='SUBSCRIBED') setSync('ok','Saved · live'); });
}
// Phones drop live connections when the screen locks: reload everything when the page comes back.
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible' && me) loadAll(); });
addEventListener('online', ()=>{ if(me){ loadAll(); subscribe(); } });
addEventListener('offline', ()=>{ setSync('bad','Offline'); showWarn('You are offline. Changes will NOT save until you reconnect.'); });

/* ---------- login ---------- */
function showApp(on){ $('login').hidden=on; $('app').hidden=!on; }
async function startSession(session){
  me = session && session.user;
  if(!me){ showApp(false); return; }
  $('meTxt').textContent = me.email || '';
  showApp(true); render(); await loadAll(); subscribe();
}
$('loginForm').addEventListener('submit', async e=>{
  e.preventDefault(); $('loginErr').textContent='Signing in…';
  const {data, error} = await sb.auth.signInWithPassword({email:$('lEmail').value.trim(), password:$('lPass').value});
  if(error){ $('loginErr').textContent = /invalid/i.test(error.message) ? 'Wrong email or password.' : error.message; return; }
  $('loginErr').textContent=''; $('lPass').value=''; startSession(data.session);
});
$('outBtn').onclick=async()=>{ await sb.auth.signOut(); me=null; rows={}; loadedOnce=false; selected=null; if(chan){ sb.removeChannel(chan); chan=null; } showApp(false); };

(async()=>{
  if(!window.supabase || !CFG.SUPABASE_URL || !CFG.SUPABASE_KEY || /PASTE/.test(CFG.SUPABASE_URL+CFG.SUPABASE_KEY)){
    showApp(false); $('loginForm').hidden=true;
    $('loginErr').textContent = !window.supabase ? 'Could not load the login service. Check your internet connection and refresh.' : 'Setup not finished: open config.js and paste in your Supabase Project URL and key (setup guide, step 4).';
    return;
  }
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
  const {data} = await sb.auth.getSession();
  startSession(data.session);
  sb.auth.onAuthStateChange((ev, session)=>{ if(ev==='SIGNED_OUT'){ me=null; showApp(false); } });
})();
}
