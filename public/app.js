'use strict';
const {UNITS, TYPES, toSVG, toXML} = BPMN;
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const fa = n => Number(n).toLocaleString('fa-IR', {useGrouping:false});
const dt = t => new Date(t).toLocaleString('fa-IR-u-ca-persian', {month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit'});
const span = ms => ms < 3600e3 ? fa(Math.max(1, Math.round(ms / 60e3))) + ' دقیقه' : ms < 48 * 3600e3 ? fa(Math.round(ms / 3600e3)) + ' ساعت' : fa(Math.round(ms / 86400e3)) + ' روز';
const num = no => `<span class="no">${esc(no)}</span>`;

const LOOK = {
  ceo:{shirt:'#22305a', skin:'#f2c29b', hair:'#8b8f9c'}, sec:{shirt:'#d9703a', skin:'#ffd3b0', hair:'#4a2c1d'},
  hr:{shirt:'#c4527f', skin:'#f7c6a3', hair:'#2b1d17'}, fin:{shirt:'#2a9a74', skin:'#e8b48c', hair:'#26211f'},
  it:{shirt:'#3d86cc', skin:'#ffd0ad', hair:'#6b3f22'}, buy:{shirt:'#c08a2c', skin:'#dca57e', hair:'#1f1a18'},
  legal:{shirt:'#62739a', skin:'#fbcfae', hair:'#3a2418'},
};
const DEPTS = Object.fromEntries(Object.entries(UNITS).map(([k, name]) => [k, {name, ...LOOK[k]}]));

let me = null, letters = [], recent = [], page = 'dash', openId = null, stream = null, floorReady = false;
const flights = [];

/* ---------- ارتباط با سرور ---------- */
async function api(url, body) {
  const res = await fetch(url, body === undefined ? {} : {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && me && url !== '/api/login') showLogin();
    throw new Error(data.error || 'خطا در ارتباط با سرور');
  }
  return data;
}
function toast(message, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = message;
  $('toasts').appendChild(t);
  setTimeout(() => t.remove(), 4500);
}

/* ---------- ورود ---------- */
function showLogin() {
  me = null; letters = []; openId = null;
  stream?.close(); stream = null;
  $('app').hidden = true; $('drawer').hidden = true; $('newDialog').close();
  $('secret').hidden = true; $('secret').textContent = '';
  $('login').hidden = false; Portal.show('login');
}
async function start() {
  try { me = (await api('/api/me')).user; } catch { return showLogin(); }
  if (me.must_change) {
    $('app').hidden = true; $('login').hidden = false; Portal.show('pass');
    return;
  }
  $('login').hidden = true; $('app').hidden = false;
  if (!floorReady) { Floor.init($('office'), DEPTS); floorReady = true; }
  page = 'dash';
  await load(true);
  show(page);
  stream = new EventSource('/api/stream');
  stream.onopen = () => { $('live').textContent = 'به‌روزرسانی زنده'; $('live').className = 'live on'; load(); };
  stream.onmessage = () => load();
  stream.onerror = () => { $('live').textContent = 'ارتباط قطع شد'; $('live').className = 'live'; api('/api/me').catch(() => {}); };
}
function onSubmit(form, fn) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const button = form.querySelector('button.primary'), error = form.querySelector('.error');
    button.disabled = true;
    if (error) error.textContent = '';
    try { await fn(Object.fromEntries(new FormData(form))); }
    catch (err) { error ? error.textContent = err.message : toast(err.message, true); }
    button.disabled = false;
  });
}
onSubmit($('registerForm'), async f => {
  Portal.validate(f);
  await api('/api/register', {username:f.username, name:f.name, unit:f.unit, password:f.password});
  Portal.show('login','درخواست ثبت شد. پس از تأیید مدیر وارد شوید.');
  $('loginForm').elements.username.value = f.username;
});
onSubmit($('loginForm'), async f => { await api('/api/login', f); $('loginForm').reset(); await start(); });
onSubmit($('passForm'), async f => {
  if (f.next !== f.again) throw new Error('تکرار گذرواژه یکسان نیست');
  await api('/api/password', f);
  $('passForm').reset();
  showLogin();
  toast('گذرواژه تغییر کرد؛ با گذرواژه جدید وارد شوید');
});

/* ---------- داده ---------- */
let loading = 0;
async function load(first) {
  const ticket = ++loading;
  let data;
  try { data = await api('/api/state'); } catch (e) { return me && toast(e.message, true); }
  if (ticket !== loading || !me) return;
  const before = new Map(letters.map(L => [L.id, L]));
  letters = data.letters; recent = data.events;
  if (!first) for (const L of letters) {
    const old = before.get(L.id);
    if (old && old.step !== L.step) fly(L, old.unit, L.unit);
    if (mine(L) && (!old || old.step !== L.step)) toast(`نامه جدید در کارتابل شما: ${L.subject}`);
  }
  render();
}
const open = L => !L.closedAt;
const late = L => (L.closedAt || Date.now()) > L.dueAt;
const mine = L => open(L) && L.unit === me.unit && (L.status === 'queued' || L.assigneeId === me.id);

function statusTags(L) {
  const s = L.status === 'done' ? '<span class="tag done">مختومه</span>' : L.status === 'rejected' ? '<span class="tag rej">رد شده</span>'
    : L.status === 'working' ? `<span class="tag">در دست ${esc(L.assignee)}</span>` : '<span class="tag wait">در انتظار اقدام</span>';
  return s + (L.urgent ? ' <span class="tag rej">فوری</span>' : '') + (late(L) ? ' <span class="tag late">دیرکرد</span>' : '');
}
const empty = m => `<div class="empty">${m}</div>`;

/* ---------- صفحه‌ها ---------- */
function pages() {
  const list = [['dash','داشبورد'], ['inbox','کارتابل من'], ['letters','نامه‌ها'], ['log','سوابق و ردگیری'], ['bpmn','مدل فرایند']];
  if (me.role === 'admin') list.push(['users','کاربران']);
  return list;
}
function show(p) {
  page = p;
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== 'p-' + p;
  $('pageTitle').textContent = pages().find(x => x[0] === p)[1];
  render();
  if (p === 'log') loadLog();
  if (p === 'users') loadUsers();
}
function setHTML(el, html) { if (el._html !== html) el.innerHTML = el._html = html; }

function render() {
  if (!me) return;
  const count = letters.filter(mine).length;
  setHTML($('nav'), pages().map(([k, t]) => `<button data-page="${k}" class="${k === page ? 'on' : ''}">${Portal.icon(k)}${t}${k === 'inbox' && count ? `<i>${fa(count)}</i>` : ''}</button>`).join(''));
  setHTML($('me'), `<div><b>${esc(me.name)}</b><small>${UNITS[me.unit]}${me.role === 'admin' ? ' · مدیر سامانه' : ''}</small></div><button class="btn sm" data-chpass>تغییر گذرواژه</button><button class="btn sm" data-logout>خروج</button>`);
  $('today').textContent = new Date().toLocaleDateString('fa-IR-u-ca-persian', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
  if (page === 'dash') renderDash();
  if (page === 'inbox') renderInbox();
  if (page === 'letters') renderLetters();
  if (page === 'bpmn') renderDiagram();
  if (openId) renderDrawer();
}

function renderDash() {
  const openList = letters.filter(open), done = letters.filter(L => L.status === 'done').length,
    rej = letters.filter(L => L.status === 'rejected').length, lateCount = openList.filter(late).length;
  const stat = (v, t, c, symbol) => `<div class="stat" style="--c:${c}">${Portal.icon(symbol)}<b>${fa(v)}</b><span>${t}</span></div>`;
  setHTML($('stats'), stat(letters.filter(mine).length, 'در کارتابل من', '#3157d5', 'inbox') + stat(openList.length, 'در جریان', '#6a4fd8', 'letters')
    + stat(done, 'مختومه', '#168a62', 'done') + stat(lateCount, 'دیرکرد', '#c27c12', 'log') + stat(rej, 'رد شده', '#c73e4a', 'reject'));

  const parts = [['در جریان (در مهلت)', openList.length - lateCount, '#3157d5'], ['دیرکرد', lateCount, '#c27c12'], ['مختومه', done, '#168a62'], ['رد شده', rej, '#c73e4a']];
  const total = letters.length || 1;
  let offset = 25;
  const rings = parts.map(([, v, c]) => {
    const p = v / total * 100, s = `<circle cx="21" cy="21" r="15.9" fill="none" stroke="${c}" stroke-width="5" stroke-dasharray="${p} ${100 - p}" stroke-dashoffset="${offset}"/>`;
    offset -= p;
    return s;
  }).join('');
  setHTML($('donut'), `<svg viewBox="0 0 42 42"><circle cx="21" cy="21" r="15.9" fill="none" stroke="#edf0f8" stroke-width="5"/>${rings}<text x="21" y="24" text-anchor="middle" font-size="9" font-weight="800" fill="#101b36">${fa(letters.length)}</text></svg>
    <ul>${parts.map(([t, v, c]) => `<li style="--c:${c}">${t}<span></span><b>${fa(v)}</b></li>`).join('')}</ul>`);

  setHTML($('feed'), recent.map(e => `<li data-letter="${e.letterId}"><b>${esc(e.event)}</b> — ${esc(e.subject)}<small>${num(e.no)} · ${esc(e.user)} · ${dt(e.at)}</small></li>`).join('') || empty('هنوز رویدادی ثبت نشده'));

  const load = Object.keys(UNITS).map(k => [k, openList.filter(L => L.unit === k).length]);
  const max = Math.max(1, ...load.map(x => x[1]));
  setHTML($('load'), load.map(([k, n]) => `<button data-dept="${k}"><div class="bar"><i style="height:${n / max * 100}%"></i></div><b>${fa(n)}</b><small>${UNITS[k]}</small></button>`).join(''));

  const status = {};
  for (const [k, n] of load) {
    const busy = openList.some(L => L.unit === k && (L.status === 'working' || k === 'ceo'));
    status[k] = {count:n, busy, waiting:openList.some(L => L.unit === k && late(L)), progress:0};
  }
  Floor.update(status);
}

function renderInbox() {
  const list = letters.filter(mine).sort((a, b) => b.urgent - a.urgent || a.dueAt - b.dueAt);
  setHTML($('inbox'), list.map(L => {
    const used = Math.min(1, Math.max(0, (Date.now() - L.createdAt) / (L.dueAt - L.createdAt)));
    return `<button class="card" data-letter="${L.id}">
      <div class="row">${statusTags(L)}</div><h4>${esc(L.subject)}</h4>
      <div class="muted">${num(L.no)} · ${esc(L.title)} · ${esc(L.creator)}</div>
      <div><b>${esc(L.activity)}</b></div>
      <div class="meter ${late(L) ? 'late' : used > .75 ? 'warn' : ''}"><i style="width:${(used * 100).toFixed(0)}%"></i></div>
      <div class="muted">${late(L) ? span(Date.now() - L.dueAt) + ' از مهلت گذشته' : span(L.dueAt - Date.now()) + ' تا پایان مهلت'}</div>
    </button>`;
  }).join('') || empty('کارتابل شما خالی است'));
}

function renderLetters() {
  const q = latin($('fText').value), unit = $('fUnit').value, status = $('fStatus').value;
  const list = letters.filter(L => (!q || latin(L.no + ' ' + L.subject).includes(q)) && (!unit || L.unit === unit)
    && (!status || (status === 'open' ? open(L) : status === 'late' ? open(L) && late(L) : L.status === status)));
  setHTML($('letters'), list.length ? `<table><thead><tr><th>شماره</th><th>موضوع</th><th>نوع</th><th>مرحله فعلی</th><th>وضعیت</th><th>ثبت</th></tr></thead><tbody>${
    list.map(L => `<tr data-letter="${L.id}" tabindex="0"><td>${num(L.no)}</td><td><b>${esc(L.subject)}</b></td><td>${esc(L.title)}</td><td>${esc(L.activity)}<br><small class="muted">${UNITS[L.unit]}</small></td><td>${statusTags(L)}</td><td>${dt(L.createdAt)}</td></tr>`).join('')
  }</tbody></table>` : empty('نامه‌ای پیدا نشد'));
}
const latin = x => x.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).toLowerCase().trim();

const logQuery = () => new URLSearchParams({q:latin($('lText').value), unit:$('lUnit').value, event:$('lEvent').value}).toString();
let logTimer;
async function loadLog() {
  $('csv').href = '/api/events.csv?' + logQuery();
  try {
    const {events} = await api('/api/events?' + logQuery());
    setHTML($('log'), events.length ? `<table><thead><tr><th>تاریخ و ساعت</th><th>شماره نامه</th><th>رویداد</th><th>فعالیت</th><th>واحد / کاربر</th><th>گیرنده</th><th>مدت</th></tr></thead><tbody>${
      events.map(e => `<tr data-letter="${e.letterId}"><td>${dt(e.at)}</td><td>${num(e.no)}</td><td><span class="tag">${esc(e.event)}</span></td><td>${esc(e.activity)}</td><td>${UNITS[e.unit]}<br><small class="muted">${esc(e.user)}</small></td><td>${e.to ? UNITS[e.to] : '—'}</td><td>${e.duration == null ? '—' : span(e.duration)}</td></tr>`).join('')
    }</tbody></table>` : empty('رویدادی پیدا نشد'));
  } catch (e) { toast(e.message, true); }
}

function renderDiagram() {
  const T = TYPES[$('bType').value || 0], badges = {};
  letters.filter(L => open(L) && L.code === T.code).forEach(L => badges[L.node] = (badges[L.node] || 0) + 1);
  setHTML($('diagram'), toSVG(T, {}, badges));
}

/* ---------- پرونده نامه ---------- */
let drawerKey = '';
function openLetter(id) { openId = id; drawerKey = ''; $('drawer').hidden = false; renderDrawer(); }
function closeDrawer() { openId = null; $('drawer').hidden = true; }

async function renderDrawer() {
  const L = letters.find(x => x.id === openId);
  if (!L) return closeDrawer();
  const key = [L.id, L.step, L.status, L.assigneeId].join('|');
  if (key === drawerKey) return;   // متن در حال نوشتن کاربر حفظ می‌شود
  drawerKey = key;
  $('dHead').innerHTML = `<div><h3>${esc(L.subject)}</h3><div>${num(L.no)} · ${esc(L.title)}</div></div><button class="btn" data-close aria-label="بستن">✕</button>`;
  const T = TYPES.find(x => x.code === L.code), marks = {Start:'done'};
  L.steps.forEach((s, i) => { if (i < L.step || L.closedAt) marks[s[2]] = 'done'; else if (i === L.step) marks[s[2]] = 'now'; });
  L.steps.forEach(s => { if (s[0] === 'ceo' && marks[s[2]] === 'done') marks['Gateway_' + s[2]] = 'done'; });
  if (L.closedAt) marks[L.rejected ? 'End_reject' : 'End'] = 'done';
  $('dInfo').innerHTML = `<div class="panel"><div class="row">${statusTags(L)}</div>
      <p class="muted">ثبت‌کننده: ${esc(L.creator)} · ${dt(L.createdAt)} · مهلت: ${dt(L.dueAt)}</p><p class="text">${esc(L.body)}</p></div>
    <div class="diagram">${toSVG(T, marks)}</div>`;

  let buttons = '';
  if (open(L) && L.unit === me.unit) {
    if (L.unit === 'ceo') buttons = '<button class="btn ok" data-act="approve">تأیید و ارسال</button><button class="btn no" data-act="reject">رد درخواست</button>';
    else if (L.status === 'queued') buttons = '<button class="btn primary" data-act="start">شروع اقدام</button>';
    else if (L.assigneeId === me.id) buttons = `<button class="btn ok" data-act="complete">${L.step === L.steps.length - 1 ? 'مختومه کردن' : 'انجام شد، ارسال به ' + UNITS[L.steps[L.step + 1][0]]}</button>`;
  }
  if (L.status === 'working' && (L.assigneeId === me.id || me.role === 'admin')) buttons += '<button class="btn ghost" data-act="release">بازگرداندن به صف</button>';
  $('dAct').innerHTML = buttons ? `<div class="panel action"><h3>${esc(L.activity)}</h3><textarea id="note" rows="3" maxlength="1000" placeholder="یادداشت / دستور (برای رد الزامی است)"></textarea><div class="row">${buttons}</div></div>` : '';

  try {
    const {events} = await api('/api/events?letter=' + L.id);
    if (openId !== L.id) return;
    $('dHistory').innerHTML = `<div class="panel"><div class="panel-head"><h3>تاریخچه</h3><a class="btn sm" href="/api/events.csv?letter=${L.id}">خروجی CSV</a></div>
      <ul class="timeline">${events.reverse().map(e => `<li><b>${esc(e.event)}</b> — ${esc(e.activity)} ${e.to ? '← ' + UNITS[e.to] : ''}
        <div class="muted">${esc(e.user)} · ${UNITS[e.unit]} · ${dt(e.at)}${e.duration == null ? '' : ' · مدت: ' + span(e.duration)}</div>
        ${e.note && e.event !== 'ارسال' && !(e.event === 'پایان اقدام' && events.some(x => x !== e && x.note === e.note && (x.event === 'تأیید' || x.event === 'رد'))) ? `<blockquote>${esc(e.note)}</blockquote>` : ''}</li>`).join('')}</ul></div>`;
  } catch (e) { toast(e.message, true); }
}

async function doAction(action, button) {
  const L = letters.find(x => x.id === openId);
  if (!L) return;
  button.disabled = true;
  try {
    await api(`/api/letters/${L.id}/${action}`, {step:L.step, note:$('note')?.value || ''});
    toast({start:'اقدام آغاز شد', complete:'ثبت و ارسال شد', approve:'تأیید شد', reject:'درخواست رد شد', release:'به صف بازگشت'}[action]);
    drawerKey = '';
    await load();
  } catch (e) { toast(e.message, true); button.disabled = false; await load(); }
}

/* ---------- کاربران ---------- */
async function loadUsers() {
  try {
    const {users} = await api('/api/users');
    setHTML($('users'), `<table><thead><tr><th>نام</th><th>نام کاربری</th><th>واحد</th><th>نقش</th><th>وضعیت</th><th></th></tr></thead><tbody>${
      users.map(u => `<tr><td>${esc(u.name)}</td><td dir="ltr">${esc(u.username)}</td><td>${UNITS[u.unit]}</td><td>${u.role === 'admin' ? 'مدیر سامانه' : 'کاربر'}</td>
        <td><span class="tag ${u.active ? 'done' : 'rej'}">${u.active ? 'فعال' : 'در انتظار فعال‌سازی'}</span></td>
        <td>${u.id === me.id ? '' : `<button class="btn sm" data-user="${u.id}" data-op="reset">گذرواژه جدید</button> <button class="btn sm" data-user="${u.id}" data-op="toggle">${u.active ? 'غیرفعال کردن' : 'تأیید و فعال‌سازی'}</button>`}</td></tr>`).join('')
    }</tbody></table>`);
  } catch (e) { toast(e.message, true); }
}
function showSecret({username, password}) {
  $('secret').hidden = false;
  $('secret').innerHTML = `گذرواژه موقت <b>${esc(username)}</b>: <code>${esc(password)}</code><br><small>فقط همین یک بار نمایش داده می‌شود و کاربر باید در اولین ورود آن را تغییر دهد.</small>`;
}
onSubmit($('userForm'), async f => { showSecret(await api('/api/users', f)); $('userForm').reset(); loadUsers(); });

/* ---------- نامه جدید ---------- */
const option = (v, t) => `<option value="${v}">${t}</option>`;
const unitOptions = Object.entries(UNITS).map(([k, n]) => option(k, n)).join('');
$('fUnit').innerHTML = $('lUnit').innerHTML = option('', 'همه واحدها') + unitOptions;
$('uUnit').innerHTML = unitOptions;
$('lEvent').innerHTML = option('', 'همه رویدادها') + ['ایجاد','دریافت در کارتابل','شروع اقدام','پایان اقدام','ارسال','تأیید','رد','بازگشت به صف','مختومه','مختومه (رد شده)'].map(x => option(x, x)).join('');
$('nType').innerHTML = TYPES.map(T => option(T.code, T.title)).join('');
$('bType').innerHTML = TYPES.map((T, i) => option(i, T.title)).join('');
const showRoute = () => $('nRoute').textContent = 'مسیر: ' + TYPES.find(T => T.code === $('nType').value).steps.map(s => UNITS[s[0]]).join(' ← ');
$('nType').onchange = showRoute;
$('newBtn').onclick = () => { showRoute(); $('newDialog').showModal(); };
$('nCancel').onclick = () => $('newDialog').close();
onSubmit($('newForm'), async f => {
  const {id} = await api('/api/letters', {...f, urgent:!!f.urgent});
  $('newForm').reset();
  $('newDialog').close();
  toast('نامه ثبت و ارسال شد');
  await load();
  openLetter(id);
});

/* ---------- پرواز نامه روی نقشه ---------- */
function fly(L, from, to) {
  if (page !== 'dash' || document.hidden) return;
  const g = document.createElementNS(Floor.NS, 'g');
  g.innerHTML = `<rect x="-18" y="-13" width="36" height="25" rx="3" fill="#fff" stroke="${L.urgent ? '#c73e4a' : '#101b36'}" stroke-width="2"/><path d="M-17,-12L0,2L17,-12" fill="none" stroke="#101b36" stroke-width="1.6"/>`;
  $('office').querySelector('#flying').appendChild(g);
  flights.push({g, from:Floor.point(from), to:Floor.point(to), start:performance.now()});
  if (flights.length === 1) requestAnimationFrame(animate);
}
function animate(now) {
  for (let i = flights.length - 1; i >= 0; i--) {
    const f = flights[i], t = Math.max(0, Math.min(1, (now - f.start) / 2200)), e = t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    const [x, y] = Floor.project(...f.from.map((v, k) => v + (f.to[k] - v) * e + (k === 2 ? Math.sin(Math.PI * e) * 170 : 0)));
    f.g.setAttribute('transform', `translate(${x},${y})`);
    if (t === 1) { f.g.remove(); flights.splice(i, 1); }
  }
  if (flights.length) requestAnimationFrame(animate);
}

/* ---------- رویدادها ---------- */
document.addEventListener('click', async e => {
  const q = s => e.target.closest(s);
  let el;
  if (q('[data-chpass]')) { $('app').hidden = true; $('login').hidden = false; Portal.show('pass'); }
  else if (q('[data-logout]')) { await api('/api/logout', {}).catch(() => {}); showLogin(); }
  else if (e.target === $('drawer') || q('[data-close]')) closeDrawer();
  else if (el = q('[data-act]')) doAction(el.dataset.act, el);
  else if (el = q('[data-page]')) show(el.dataset.page);
  else if (el = q('[data-letter]')) openLetter(+el.dataset.letter);
  else if (el = q('[data-dept]')) { $('fUnit').value = el.dataset.dept; $('fStatus').value = 'open'; $('fText').value = ''; show('letters'); }
  else if (el = q('[data-mode]')) {
    Floor.setMode(el.dataset.mode);
    for (const b of $('modes').children) b.classList.toggle('on', b === el);
    renderDash();
  } else if (el = q('[data-user]')) {
    try {
      const r = await api(`/api/users/${el.dataset.user}/${el.dataset.op}`, {});
      if (r.password) showSecret(r);
      loadUsers();
    } catch (err) { toast(err.message, true); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('newDialog').open) closeDrawer();
  if (e.key === 'Enter') {
    const el = e.target.closest?.('.pill.live, tr[data-letter]');
    if (el) el.dispatchEvent(new MouseEvent('click', {bubbles:true}));
  }
});
for (const id of ['fText', 'fUnit', 'fStatus']) $(id).addEventListener('input', renderLetters);
for (const id of ['lText', 'lUnit', 'lEvent']) $(id).addEventListener('input', () => { clearTimeout(logTimer); logTimer = setTimeout(loadLog, 250); });
$('bType').onchange = renderDiagram;
$('bDownload').onclick = () => {
  const T = TYPES[$('bType').value], a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toXML(T)], {type:'application/xml'}));
  a.download = T.code + '.bpmn';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
setInterval(() => { if (me && !me.must_change) { render(); if (page === 'log') loadLog(); } }, 30000);

start();
