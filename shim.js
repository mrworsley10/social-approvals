/* Little Lighthouse Digital: runs the Social Hub outside Claude, on Supabase. */
(function(){
const SUPABASE_URL = "https://gviqqwnajwglygwrcwla.supabase.co";
const SUPABASE_KEY = "sb_publishable_G0tIVFSShm88bctxOeFL1Q_p1xnbIrt";
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
/* Instant AI is off for now: "Ask for changes" is saved and Claude makes the change on the next scheduled run. Set to true once ANTHROPIC_API_KEY is added in Supabase. */
const AI_INSTANT = false;
const LS = (()=>{ try{ return window.localStorage; }catch(e){ return null; } })();

let readyResolve; const ready = new Promise(r => readyResolve = r);
const ctx = { user:null, isAdmin:false, preview:false, client:null, clients:[] };

/* ---------- sign-in gate ---------- */
const gate = document.createElement('div');
gate.id = 'llGate'; gate.className = 'quiet';
gate.innerHTML = `<style>
#llGate{position:fixed;inset:0;z-index:100;background:#EDF1F4;display:flex;align-items:center;justify-content:center;padding:20px;font-family:"Nunito Sans",system-ui,sans-serif;color:#1E2328}
#llGate .box{background:#fff;border:1px solid #D5DDE5;border-radius:16px;padding:26px;max-width:420px;width:100%}
#llGate h2{font-family:"Bebas Neue",Impact,sans-serif;font-weight:400;font-size:34px;margin:6px 0 4px;letter-spacing:.02em}
#llGate p{margin:0 0 14px;color:#5E6A76}
#llGate,#llGate *{color-scheme:light}
#llGate input{width:100%;font:inherit;padding:11px 14px;border:1px solid #D5DDE5;border-radius:999px;background:#fff;color:#1E2328;-webkit-text-fill-color:#1E2328}
#llGate input::placeholder{color:#8A96A3;-webkit-text-fill-color:#8A96A3}
#llGate button{margin-top:12px;font:inherit;font-weight:800;border:0;border-radius:999px;padding:11px 18px;background:#4E7294;color:#fff;cursor:pointer;width:100%}
#llGate button[disabled]{opacity:.6}
#llGate .brand{display:flex;gap:10px;align-items:center;font-weight:800;font-size:13px;color:#5E6A76}
#llGate .msg{margin-top:12px;font-size:14px}
#llGate .code{margin-top:10px;display:none}
#llGate.hide{display:none}
#llGate.quiet{background:transparent;pointer-events:none}#llGate.quiet .box{display:none}
</style>
<div class="box">
  <div class="brand"><svg width="28" height="28" viewBox="0 0 40 40"><circle cx="20" cy="20" r="19" fill="#1f4a6b"/><path d="M16 33h8l-1.4-15h-5.2z" fill="#fff"/><rect x="15.5" y="13" width="9" height="5" rx="1" fill="#f2a93b"/><path d="M14.5 13h11l-5.5-5z" fill="#fff"/></svg>Little Lighthouse Digital</div>
  <div id="llLoading"><p style="margin-top:14px">Loading…</p></div>
  <div id="llLogin" style="display:none">
    <h2>Your Social Hub</h2>
    <p>Pop in your email and we'll send you a sign-in link. No password needed.</p>
    <form id="llForm"><input type="email" id="llEmail" required placeholder="you@yourbusiness.co.uk" autocomplete="email"><button id="llSend">Email me a sign-in link</button></form>
    <form id="llCodeForm" class="code"><p style="margin:14px 0 8px">Or type the code from the email:</p><input id="llCode" inputmode="numeric" autocomplete="one-time-code" placeholder="12345678"><button>Sign in with code</button></form>
    <div class="msg" id="llMsg"></div>
  </div>
  <div id="llNo" style="display:none"><h2>No posts here yet</h2><p>You're signed in as <b id="llWho"></b>, but that email isn't linked to a business. Try another email, or let us know.</p><button id="llOut2">Sign out</button></div>
</div>`;
document.addEventListener('DOMContentLoaded', () => document.body.appendChild(gate));
if (document.body) document.body.appendChild(gate);
const g = id => gate.querySelector('#'+id);
function gateShow(which){ ['llLoading','llLogin','llNo'].forEach(i => g(i).style.display = i===which ? '' : 'none'); gate.classList.remove('hide','quiet'); }

g('llForm').addEventListener('submit', async e => {
  e.preventDefault(); const email = g('llEmail').value.trim(); if (!email) return;
  g('llSend').disabled = true;
  const { error } = await sb.auth.signInWithOtp({ email, options:{ emailRedirectTo: location.origin + location.pathname } });
  g('llSend').disabled = false;
  g('llMsg').textContent = error ? error.message : '✉️ Link sent. Open the email and tap the link, or type the code below. Check your junk folder too.';
  if (!error) g('llCodeForm').style.display = 'block';
});
g('llCodeForm').addEventListener('submit', async e => {
  e.preventDefault();
  const { error } = await sb.auth.verifyOtp({ email: g('llEmail').value.trim(), token: g('llCode').value.trim(), type: 'email' });
  if (error) g('llMsg').textContent = error.message;
});
g('llOut2').onclick = () => sb.auth.signOut().then(()=>location.reload());

let started = false;
async function begin(session){
  if (started || !session) return; started = true;
  ctx.user = session.user;
  if (location.hash || /[?&](code|token)/.test(location.search)) history.replaceState(null, '', location.pathname);
  const [a, c] = await Promise.all([ sb.rpc('sm_is_admin'), sb.from('sm_clients').select('id,name,slug,metricool_blog_id,settings').order('name') ]);
  ctx.isAdmin = a.data === true; ctx.clients = c.data || [];
  if (!ctx.clients.length){ g('llWho').textContent = ctx.user.email; gateShow('llNo'); return; }
  const want = new URLSearchParams(location.search).get('c') || (LS && LS.getItem('llClient'));
  ctx.client = ctx.clients.find(x => x.slug===want || x.id===want) || ctx.clients[0];
  try{ LS && LS.setItem('llClient', ctx.client.slug); }catch(e){}
  await store.init();
  gate.classList.add('hide');
  ctx.client.settings = Object.assign({ name: ctx.client.name }, ctx.client.settings || {});
  const nm = ctx.client.settings.name || ctx.client.name;
  const setName = () => { const e = document.getElementById('bizName'); if (e) e.textContent = nm; else setTimeout(setName, 50); }; setName();
  setMark();
  document.title = nm + ' · Social Hub';
  addBar();
  readyResolve();
}
(async () => {
  sb.auth.onAuthStateChange((ev, s) => { if (ev === 'SIGNED_IN') begin(s); if (ev === 'SIGNED_OUT') location.reload(); });
  const { data:{ session } } = await sb.auth.getSession();
  if (session) begin(session); else gateShow('llLogin');
})();

/* small bar: who's signed in, switch client (admin), sign out */
function addBar(){
  const bar = document.createElement('div');
  bar.style.cssText = 'max-width:1120px;margin:0 auto 10px;display:flex;gap:10px;align-items:center;justify-content:flex-end;font-size:12.5px;color:var(--muted,#5E6A76);flex-wrap:wrap';
  const sel = ctx.clients.length > 1 ? `<select id="llClientSel" style="font:inherit;border:1px solid var(--line,#D5DDE5);border-radius:999px;padding:3px 10px;background:var(--surface,#fff);color:inherit">${ctx.clients.map(c=>`<option value="${c.slug}" ${c.id===ctx.client.id?'selected':''}>${c.name.replace(/</g,'&lt;')}</option>`).join('')}</select>` : '';
  bar.innerHTML = `${sel}<span>${ctx.user.email.replace(/</g,'&lt;')}${ctx.isAdmin?' · admin':''}</span><button id="llOut" style="font:inherit;font-weight:700;border:1px solid var(--line,#D5DDE5);background:var(--surface,#fff);color:inherit;border-radius:999px;padding:3px 10px;cursor:pointer">Sign out</button>`;
  document.body.insertBefore(bar, document.body.firstChild);
  bar.querySelector('#llOut').onclick = () => sb.auth.signOut();
  const s = bar.querySelector('#llClientSel'); if (s) s.onchange = () => switchClient(s.value);
}

/* ---------- document store on Supabase (same shape as the hub's db) ---------- */
function setMark(){
  const m = document.getElementById('bizMark'); if (!m) return setTimeout(setMark, 50);
  if (!m.dataset.orig) m.dataset.orig = m.innerHTML;
  const st = (ctx.client && ctx.client.settings) || {};
  if (ctx.client && ctx.client.slug === 'the-doodle-knot') { m.innerHTML = m.dataset.orig; return; }
  const ini = (st.initials || (st.name || ctx.client.name || '?').split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w)).slice(0,2).map(w => w[0]).join('')).toUpperCase().slice(0,3);
  m.innerHTML = '<span style="color:var(--surface);font-family:var(--display);font-size:22px;letter-spacing:.04em">' + ini.replace(/</g,'') + '</span>';
}
async function switchClient(slug){
  const next = ctx.clients.find(c => c.slug === slug || c.id === slug); if (!next || next.id === ctx.client.id) return;
  try{ LS && LS.setItem('llClient', next.slug); }catch(e){}
  const fresh = adminState.clients.find(c => c.id === next.id); if (fresh) Object.assign(next, fresh);
  ctx.client = next;
  ctx.client.settings = Object.assign({ name: next.name }, next.settings || {});
  const nm = ctx.client.settings.name || next.name;
  const e = document.getElementById('bizName'); if (e) e.textContent = nm; document.title = nm + ' · Social Hub';
  setMark();
  const sel = document.getElementById('llClientSel'); if (sel) sel.value = next.slug;
  await store.switchTo();
}
const store = {
  docs: new Map(),            // path -> data
  docSubs: new Map(),         // path -> Set(cb)
  collSubs: new Map(),        // coll -> Set(cb)
  channel: null,
  async switchTo(){
    if (this.channel){ try{ await sb.removeChannel(this.channel); }catch(e){} this.channel = null; }
    const old = [...this.docs.keys()];
    this.docs = new Map();
    window.__hubReset && window.__hubReset();
    await this.init(true);
    const paths = new Set([...old, ...this.docs.keys(), ...this.docSubs.keys()]);
    const colls = new Set([...this.collSubs.keys()]);
    paths.forEach(p => (this.docSubs.get(p) || []).forEach(cb => { try{ cb(this.docSnap(p)); }catch(e){} }));
    colls.forEach(c => (this.collSubs.get(c) || []).forEach(cb => { try{ cb(this.collSnap(c)); }catch(e){} }));
  },
  async init(again){
    let from = 0; const page = 500;
    for(;;){
      const { data, error } = await sb.from('sm_docs').select('path,data').eq('client_id', ctx.client.id).range(from, from+page-1);
      if (error) throw error;
      data.forEach(r => this.docs.set(r.path, r.data));
      if (data.length < page) break; from += page;
    }
    this.channel = sb.channel('docs-'+ctx.client.id)
      .on('postgres_changes', { event:'*', schema:'public', table:'sm_docs', filter:'client_id=eq.'+ctx.client.id }, ev => {
        const row = ev.new && ev.new.path ? ev.new : null;
        const path = row ? row.path : (ev.old && ev.old.path);
        if (!path) return;
        if (ev.eventType === 'DELETE') this.docs.delete(path);
        else if (row && row.data) this.docs.set(path, row.data);
        else { this.refetch(path); return; }
        this.notify(path);
      })
      .subscribe();
    if (!again) document.addEventListener('visibilitychange', () => { if (!document.hidden) this.resync(); });
  },
  async refetch(path){
    const { data } = await sb.from('sm_docs').select('data').eq('client_id', ctx.client.id).eq('path', path).maybeSingle();
    if (data) this.docs.set(path, data.data); else this.docs.delete(path);
    this.notify(path);
  },
  async resync(){
    const fresh = new Map(); let from = 0;
    for(;;){ const { data, error } = await sb.from('sm_docs').select('path,data').eq('client_id', ctx.client.id).range(from, from+499); if (error) return; data.forEach(r=>fresh.set(r.path, r.data)); if (data.length < 500) break; from += 500; }
    const changed = new Set([...this.docs.keys(), ...fresh.keys()].filter(p => JSON.stringify(this.docs.get(p)) !== JSON.stringify(fresh.get(p))));
    this.docs = fresh; changed.forEach(p => this.notify(p));
  },
  notify(path){
    const coll = path.split('/')[0];
    (this.docSubs.get(path) || []).forEach(cb => { try{ cb(this.docSnap(path)); }catch(e){ console.error(e); } });
    (this.collSubs.get(coll) || []).forEach(cb => { try{ cb(this.collSnap(coll)); }catch(e){ console.error(e); } });
  },
  docSnap(path){ const d = this.docs.get(path); const id = path.split('/').slice(1).join('/'); return { id, exists: d !== undefined, data: () => d === undefined ? undefined : structuredClone(d), metadata:{fromCache:false} }; },
  collSnap(coll){
    const docs = [...this.docs.entries()].filter(([p]) => p.split('/')[0] === coll).map(([p]) => this.docSnap(p));
    return { docs, size: docs.length, empty: !docs.length, metadata:{fromCache:false} };
  },
  async write(path, data){
    const prev = this.docs.get(path);
    this.docs.set(path, data); this.notify(path);
    const cid = ctx.client.id;
    let { error } = prev !== undefined
      ? await sb.from('sm_docs').update({ data }).eq('client_id', cid).eq('path', path)
      : await sb.from('sm_docs').insert({ client_id: cid, path, data });
    if (error && error.code === '23505') ({ error } = await sb.from('sm_docs').update({ data }).eq('client_id', cid).eq('path', path));
    if (error){ if (prev === undefined) this.docs.delete(path); else this.docs.set(path, prev); this.notify(path); throw Object.assign(new Error(error.message), { code:'write_failed' }); }
  },
  async remove(path){
    const prev = this.docs.get(path);
    this.docs.delete(path); this.notify(path);
    const { error } = await sb.from('sm_docs').delete().eq('client_id', ctx.client.id).eq('path', path);
    if (error){ if (prev !== undefined) this.docs.set(path, prev); this.notify(path); throw Object.assign(new Error(error.message), { code:'write_failed' }); }
  }
};
const clean = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
function applyPatch(base, patch){
  const out = structuredClone(base || {});
  for (const [k, v] of Object.entries(patch || {})){
    if (k.includes('.')){ const ks = k.split('.'); let o = out; ks.slice(0,-1).forEach(x => { if (typeof o[x] !== 'object' || o[x] === null) o[x] = {}; o = o[x]; }); if (v === undefined) delete o[ks.at(-1)]; else o[ks.at(-1)] = clean(v); }
    else if (v === undefined) delete out[k];
    else out[k] = clean(v);
  }
  return out;
}
function docRef(path){
  const id = path.split('/').slice(1).join('/');
  return {
    id, path,
    async get(){ return store.docSnap(path); },
    async set(data, opts){ const d = opts && opts.merge ? applyPatch(store.docs.get(path), data) : clean(data); await store.write(path, d); },
    async update(patch){ if (!store.docs.has(path)) throw Object.assign(new Error('Not found'), { code:'not_found' }); await store.write(path, applyPatch(store.docs.get(path), patch)); },
    async delete(){ await store.remove(path); },
    onSnapshot(cb, err){ if (!store.docSubs.has(path)) store.docSubs.set(path, new Set()); store.docSubs.get(path).add(cb); setTimeout(() => cb(store.docSnap(path)), 0); return () => store.docSubs.get(path).delete(cb); }
  };
}
function collRef(coll){
  return {
    id: coll,
    doc(id){ return docRef(coll + '/' + (id || newId())); },
    async add(data){ const id = newId(); await store.write(coll+'/'+id, clean(data)); return docRef(coll+'/'+id); },
    async get(){ return store.collSnap(coll); },
    onSnapshot(cb, err){ if (!store.collSubs.has(coll)) store.collSubs.set(coll, new Set()); store.collSubs.get(coll).add(cb); setTimeout(() => cb(store.collSnap(coll)), 0); return () => store.collSubs.get(coll).delete(cb); }
  };
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const db = Object.freeze({
  doc(path){ return docRef(path); },
  collection(path){ return collRef(path); }
});

/* ---------- AI (instead of Claude's sample) ---------- */
async function blobToB64(b){ const buf = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i+0x8000)); return { media_type: b.type || 'image/jpeg', data: btoa(s) }; }
async function sample(input, opts={}){
  const images = opts.images ? await Promise.all(opts.images.map(blobToB64)) : [];
  const { data, error } = await sb.functions.invoke('sm-ai', { body: { input, images, quick: opts.modelTier === 'quick' } });
  if (error){
    let msg = 'AI is unavailable right now', code = 'ai_error';
    try{ const j = await error.context.json(); msg = j.error || msg; code = j.code || code; }catch(e){}
    throw { code, message: msg };
  }
  if (opts.onText) try{ opts.onText({ text: data.text, delta: data.text }); }catch(e){}
  return { text: data.text, truncated: !!data.truncated };
}
sample.json = async (input, opts={}) => { const r = await sample(input, opts); const t = r.text.replace(/^```(?:json)?\s*|\s*```\s*$/g, '').trim(); const m = t.match(/[\[{][\s\S]*[\]}]/); return JSON.parse(m ? m[0] : t); };
sample.limits = async () => ({ images: true });

/* ---------- other capabilities ---------- */
const user = {
  async id(){ return ctx.user.id; },
  async me(){ return { id: ctx.user.id, name: ctx.user.email, email: ctx.user.email }; },
  isOwner(){ return ctx.isAdmin; }, canEdit(){ return true; },
  async can(){ return true; },
  async profiles(ids){ return Object.fromEntries((ids||[]).map(i => [i, { name: i === ctx.user.id ? ctx.user.email : '' }])); }
};
const downloads = { async save({ filename, data }){ const b = data instanceof Blob ? data : new Blob([data]); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); return true; } };

window.claude = { use: async name => {
  await ready;
  if (name === 'db') return db;
  if (name === 'sample') return AI_INSTANT ? sample : null;
  if (name === 'user') return user;
  if (name === 'downloads') return downloads;
  return null;   // mcp etc: Drive and Metricool are handled by the scheduled tasks
}};

/* ---------- photo uploads (instead of Google Drive) ---------- */
async function shrink(file, max=2048){
  if (!/^image\//.test(file.type)) return file;
  const bmp = await createImageBitmap(file); const s = Math.min(1, max/Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width*s); c.height = Math.round(bmp.height*s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
}
async function thumbOf(blob){
  const bmp = await createImageBitmap(blob); const s = Math.min(1, 420/Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.max(1,Math.round(bmp.width*s)); c.height = Math.max(1,Math.round(bmp.height*s));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.78);
}

/* ---------- Admin tab (only littlelighthousedigital@gmail.com) ---------- */
const escH = v => String(v ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const adminState = { editing:null, loaded:false, busy:false, clients:[], logins:[], counts:{}, msg:'' };
async function adminLoad(){
  const [c, u, o] = await Promise.all([
    sb.from('sm_clients').select('id,name,slug,metricool_blog_id,settings,created_at').order('name'),
    sb.from('sm_client_users').select('id,client_id,email').order('email'),
    sb.rpc('sm_admin_overview')
  ]);
  adminState.clients = c.data || []; adminState.logins = u.data || []; adminState.counts = {};
  (o.data || []).forEach(r => { (adminState.counts[r.client_id] ||= {})[r.status] = Number(r.n); });
  adminState.loaded = true;
}
function adminToast(el, m){ adminState.msg = m; renderAdmin(el); setTimeout(() => { if (adminState.msg === m){ adminState.msg=''; renderAdmin(el); } }, 3500); }

function settingsForm(c){
  const s = c.settings || {}; const v = k => escH(s[k] ?? '');
  const f = (k, label, ph='', type='text') => `<label class="field" style="flex:1 1 220px">${label}<input type="${type}" data-set="${k}" value="${v(k)}" placeholder="${escH(ph)}"></label>`;
  const chk = (k, label, def=false) => `<label class="checks"><input type="checkbox" data-set="${k}" ${(s[k] ?? def) ? 'checked' : ''}> ${label}</label>`;
  return `<div class="tweak-box" id="setbox-${c.id}">
    <div class="row" style="display:flex;flex-wrap:wrap;gap:10px">
      ${f('name','Business name', c.name)}${f('initials','Initials for previews','e.g. BB')}${f('handle','Instagram name','e.g. barkandbath')}
      ${f('address','Address to include in posts','e.g. 12 High Street, Northwich')}${f('website','Website','e.g. barkandbath.co.uk')}${f('approver','Who approves posts','e.g. Sam')}
      <label class="field" style="flex:1 1 220px">Metricool brand id<input type="text" data-set="_metricool" value="${escH(c.metricool_blog_id||'')}" placeholder="from Metricool"></label>
      ${f('driveFolder','Google Drive folder id (optional)','')}
    </div>
    <label class="field">What the business does (one sentence, used by Claude)<input type="text" data-set="description" value="${v('description')}" placeholder="e.g. a dog grooming salon in Northwich run by Sam, open Tue–Sat"></label>
    <label class="field">Words to never use (comma separated)<input type="text" data-set="banned" value="${escH((s.banned||[]).join(', '))}" placeholder="e.g. cheap, Brand X"></label>
    <div style="display:flex;flex-wrap:wrap;gap:16px">${chk('noPrices','No prices in posts')}${chk('noClosing','Never sound like a closing-down sale', true)}${chk('consent','Ask for owner/customer consent on photos')}</div>
    ${f('consentText','Consent box wording','e.g. The customer is happy for this photo to go online')}
    <label class="field">House rules for Claude (tone, products, hashtags; leave blank for the standard rules)<textarea data-set="houseRules" style="min-height:140px">${v('houseRules')}</textarea></label>
    <div class="field" style="margin-top:6px">Automatic drafts</div>
    <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end">${chk('autoDraft','Claude drafts posts every Monday and Thursday')}
      <label class="field" style="flex:0 1 160px">Posts each time<input type="number" min="1" max="3" data-set="postsPerRun" value="${v('postsPerRun')||2}"></label>
      <label class="field" style="flex:0 1 200px">Max posts a month (blank = no limit)<input type="number" min="1" max="200" data-set="monthlyLimit" value="${v('monthlyLimit')}" placeholder="e.g. 20 on Metricool Free"></label>
      <label class="field" style="flex:0 1 200px">Don't draft before<input type="date" data-set="draftFrom" value="${v('draftFrom')}"></label></div>
    <label class="field">What to post about, and what to avoid (used for drafts)<textarea data-set="draftingNotes" style="min-height:110px" placeholder="e.g. Mostly real customer cakes and behind-the-scenes; seasonal bakes; never mention competitors">${v('draftingNotes')}</textarea></label>
    <div class="actions"><button class="btn small primary" data-adm="savesettings" data-id="${c.id}">Save settings</button><button class="btn small ghost" data-adm="settings" data-id="${c.id}">Close</button></div>
  </div>`;
}
async function renderAdmin(el){
  if (!el) return;
  if (!adminState.loaded){ el.innerHTML = '<div class="panel"><span class="busy">Loading clients…</span></div>'; await adminLoad(); }
  const n = (cid, ...st) => st.reduce((a, s) => a + ((adminState.counts[cid]||{})[s] || 0), 0);
  el.innerHTML = `
    <div class="list-head"><h2>Admin</h2><span class="actions">
      <button class="btn small" data-adm="preview">👀 View as customer</button>
      <button class="btn small ghost" data-adm="reload">Refresh</button></span></div>
    ${adminState.msg ? `<div class="banner">${escH(adminState.msg)}</div>` : ''}
    <div class="tiles">
      <div class="tile"><b>${adminState.clients.length}</b><span>Clients</span></div>
      <div class="tile"><b>${adminState.clients.reduce((a,c)=>a+n(c.id,'needs_changes'),0)}</b><span>Changes asked</span></div>
      <div class="tile"><b>${adminState.clients.reduce((a,c)=>a+n(c.id,'draft'),0)}</b><span>Waiting for OK</span></div>
      <div class="tile"><b>${adminState.clients.reduce((a,c)=>a+n(c.id,'approved','scheduled'),0)}</b><span>Approved / booked</span></div>
    </div>
    ${adminState.clients.map(c => {
      const us = adminState.logins.filter(u => u.client_id === c.id);
      const here = ctx.client && ctx.client.id === c.id;
      return `<div class="panel" style="display:flex;flex-direction:column;gap:10px">
        <div class="list-head"><h2 style="font-size:24px">${escH(c.name)}${here?' <span class="pill p-approved">Open now</span>':''}</h2>
          <span class="actions"><button class="btn small" data-adm="settings" data-id="${c.id}">⚙️ Settings</button>${here?'':`<button class="btn small primary" data-adm="open" data-slug="${escH(c.slug)}">Open hub</button>`}</span></div>
        ${adminState.editing===c.id?settingsForm(c):''}
        <div class="statline"><span><b>${n(c.id,'needs_changes')}</b> changes asked</span><span><b>${n(c.id,'draft')}</b> waiting for OK</span><span><b>${n(c.id,'approved')}</b> approved</span><span><b>${n(c.id,'scheduled')}</b> booked</span></div>
        <div class="field">Who can sign in</div>
        <div class="links">${us.map(u => `<span class="link-chip">${escH(u.email)}<button type="button" data-adm="rmlogin" data-id="${u.id}" aria-label="Remove ${escH(u.email)}">✕</button></span>`).join('') || '<span class="note">No one yet</span>'}</div>
        <div class="paste-row"><input type="email" id="adm-email-${c.id}" placeholder="their@email.co.uk" aria-label="Add a login email"><button class="btn small" data-adm="addlogin" data-id="${c.id}">Add login</button></div>
        <div class="note">Metricool brand: ${c.metricool_blog_id ? escH(c.metricool_blog_id) : 'not set yet (ask Claude to connect it)'}</div>
      </div>`; }).join('')}
    <form class="theme-form" id="admNewClient">
      <label class="field" style="flex:2 1 220px">New client: business name<input id="adm-cname" type="text" maxlength="80" placeholder="e.g. Bark & Bath Grooming"></label>
      <label class="field" style="flex:2 1 220px">Their login email<input id="adm-cemail" type="email" placeholder="owner@business.co.uk"></label>
      <button class="btn primary" type="submit">Add client</button>
    </form>
    <p class="note">A new client starts with an empty hub. They sign in at this same address with the email above. Ask Claude to connect their Metricool and Drive and to start drafting their posts.</p>`;
  el.querySelector('#admNewClient').onsubmit = async e => {
    e.preventDefault();
    const name = el.querySelector('#adm-cname').value.trim(), email = el.querySelector('#adm-cemail').value.trim().toLowerCase();
    if (!name) return;
    const slug = name.toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || ('client-'+Date.now());
    const { data, error } = await sb.from('sm_clients').insert({ name, slug }).select('id').single();
    if (error){ adminToast(el, error.message.includes('duplicate') ? 'A client with that name already exists.' : error.message); return; }
    if (email && /^\S+@\S+\.\S+$/.test(email)) await sb.from('sm_client_users').insert({ client_id: data.id, email });
    await adminLoad(); adminToast(el, `${name} added.`);
  };
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-adm]'); if (!b || !ctx.isAdmin) return;
  const el = document.getElementById('adminBody');
  const a = b.dataset.adm;
  if (a === 'settings'){ adminState.editing = adminState.editing === b.dataset.id ? null : b.dataset.id; renderAdmin(el); return; }
  if (a === 'savesettings'){
    const box = document.getElementById('setbox-'+b.dataset.id); const c = adminState.clients.find(x => x.id === b.dataset.id); if (!box || !c) return;
    const s = Object.assign({}, c.settings || {}); let metricool = c.metricool_blog_id;
    box.querySelectorAll('[data-set]').forEach(i => { const k = i.dataset.set;
      if (k === '_metricool'){ metricool = i.value.trim() || null; return; }
      if (i.type === 'checkbox') s[k] = i.checked;
      else if (i.type === 'number') { if (i.value === '') delete s[k]; else s[k] = Number(i.value); }
      else if (k === 'banned') s[k] = i.value.split(',').map(x => x.trim()).filter(Boolean);
      else { const val = i.value.trim(); if (val) s[k] = val; else delete s[k]; } });
    if (s.address && !s.addressMatch) s.addressMatch = s.address.split(',')[0].replace(/^\d+\s*/, '').trim();
    if (s.address && s.addressMatch && !s.address.toLowerCase().includes(s.addressMatch.toLowerCase())) s.addressMatch = s.address.split(',')[0].replace(/^\d+\s*/, '').trim();
    const name = s.name || c.name;
    const { error } = await sb.from('sm_clients').update({ settings: s, name, metricool_blog_id: metricool }).eq('id', c.id);
    if (error){ adminToast(el, error.message); return; }
    adminState.editing = null; await adminLoad(); adminToast(el, 'Settings saved. Reload to see them in the hub.');
    if (ctx.client.id === c.id) ctx.client.settings = s;
    return;
  }
  if (a === 'reload'){ adminState.loaded = false; renderAdmin(el); }
  if (a === 'open'){ await switchClient(b.dataset.slug); adminState.loaded = false; renderAdmin(el); }
  if (a === 'preview'){ ctx.preview = true; document.getElementById('tab-plan')?.click(); setPreviewBar(); }
  if (a === 'addlogin'){
    const inp = document.getElementById('adm-email-'+b.dataset.id); const email = (inp.value||'').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)){ adminToast(el, "That email doesn't look right."); return; }
    const { error } = await sb.from('sm_client_users').insert({ client_id: b.dataset.id, email });
    if (error){ adminToast(el, error.message.includes('duplicate') ? 'Already added.' : error.message); return; }
    await adminLoad(); adminToast(el, `${email} can sign in now.`);
  }
  if (a === 'rmlogin'){
    if (b.dataset.sure !== '1'){ b.dataset.sure = '1'; b.textContent = 'Sure?'; setTimeout(() => { if (b.isConnected){ b.dataset.sure=''; b.textContent='✕'; } }, 3000); return; }
    await sb.from('sm_client_users').delete().eq('id', b.dataset.id); await adminLoad(); adminToast(el, 'Login removed.');
  }
});
function setPreviewBar(){
  let bar = document.getElementById('llPreview');
  if (!ctx.preview){ bar && bar.remove(); return; }
  if (!bar){ bar = document.createElement('div'); bar.id = 'llPreview';
    bar.style.cssText = 'position:sticky;top:0;z-index:50;background:#F8EBCF;color:#9A6206;font-weight:800;font-size:14px;padding:8px 14px;border-radius:10px;display:flex;gap:10px;align-items:center;justify-content:space-between;max-width:1120px;margin:0 auto 10px';
    bar.innerHTML = '<span>👀 You\'re seeing what the customer sees</span><button style="font:inherit;font-weight:800;border:1px solid currentColor;background:#fff;color:inherit;border-radius:999px;padding:3px 12px;cursor:pointer">Back to admin</button>';
    bar.querySelector('button').onclick = () => { ctx.preview = false; setPreviewBar(); document.getElementById('tab-admin')?.click(); };
    document.body.insertBefore(bar, document.body.children[1] || null); }
}

window.__sm = {
  renderAdmin,
  uploadPrefix: SUPABASE_URL + '/storage/v1/object/public/sm-uploads/',
  async upload(file){
    await ready;
    const isVid = /^video\//.test(file.type);
    const blob = isVid ? file : await shrink(file);
    const key = crypto.randomUUID().replace(/-/g,'');
    const ext = isVid ? (file.name.split('.').pop() || 'mp4').toLowerCase() : 'jpg';
    const path = `${ctx.client.id}/${key}.${ext}`;
    const { error } = await sb.storage.from('sm-uploads').upload(path, blob, { contentType: isVid ? file.type : 'image/jpeg' });
    if (error) throw error;
    const id = 'up-' + key;
    if (!isVid) await store.write('thumbs/' + id, { url: await thumbOf(blob), createdAt: new Date().toISOString(), name: file.name });
    return { url: this.uploadPrefix + path, id, isVideo: isVid, name: file.name };
  },
  /* Delete one of this client's uploads by its public URL (used once a clip has been copied to Google Drive). */
  async removeUpload(url){
    await ready;
    const path = String(url||'').split('/sm-uploads/')[1]; if (!path || !path.startsWith(ctx.client.id + '/')) return false;
    const { error } = await sb.storage.from('sm-uploads').remove([path]);
    if (error) throw error; return true;
  },
  ctx
};
})();
