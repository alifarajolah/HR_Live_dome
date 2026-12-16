/* سرور اتوماسیون اداری — بدون وابستگی خارجی (Node 22.13 به بالا)
 *   node server.js                      اجرا روی http://127.0.0.1:3000
 *   node server.js --reset <username>   گذرواژه موقت تازه برای یک کاربر
 *   node server.js --backup             نسخه پشتیبان از دیتابیس
 * متغیرهای محیطی: PORT ، HOST ، DATA_DIR ، TLS_CERT ، TLS_KEY
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {DatabaseSync} = require('node:sqlite');
const BPMN = require('./workflow.js');

const {UNITS, TYPES, REJECT, stepsOf} = BPMN;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const dataArg = process.argv.find(a => a.startsWith('--data='))?.slice(7);
const DATA = path.resolve(dataArg || process.env.DATA_DIR || path.join(__dirname, 'data'));
const TLS = process.env.TLS_CERT && process.env.TLS_KEY;
const SESSION_MS = 12 * 3600e3;
const SLA_HOURS = {LV:24, PR:72, PY:48, AC:8, CN:96, EM:72, IT:8};

/* ---------- دیتابیس ---------- */
fs.mkdirSync(DATA, {recursive: true});
const db = new DatabaseSync(path.join(DATA, 'office.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 4000;
  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff', salt TEXT NOT NULL, hash TEXT NOT NULL,
    must_change INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS letters(
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, year TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
    urgent INTEGER NOT NULL, steps TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'queued',
    rejected INTEGER NOT NULL DEFAULT 0, assignee_id INTEGER REFERENCES users(id), created_by INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL, step_since INTEGER NOT NULL, due_at INTEGER NOT NULL, closed_at INTEGER);
  CREATE TABLE IF NOT EXISTS events(
    id INTEGER PRIMARY KEY, letter_id INTEGER NOT NULL REFERENCES letters(id), at INTEGER NOT NULL, event TEXT NOT NULL,
    activity TEXT NOT NULL, node TEXT NOT NULL, unit TEXT NOT NULL, user_id INTEGER NOT NULL, user_name TEXT NOT NULL,
    to_unit TEXT, note TEXT, duration_ms INTEGER);
  CREATE INDEX IF NOT EXISTS events_letter ON events(letter_id);
`);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const get = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

/* ---------- گذرواژه و کاربران ---------- */
// ارقام فارسی و عربی با ارقام لاتین یکسان در نظر گرفته می‌شوند
const latinDigits = s => s.replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15));
const hashPassword = (password, salt) => crypto.scryptSync(latinDigits(password), salt, 64).toString('hex');
const DEFAULT_ADMIN_PASSWORD = '1234';
const tempPassword = () => crypto.randomBytes(9).toString('base64url');
function setPassword(userId, password, mustChange) {
  const salt = crypto.randomBytes(16).toString('hex');
  run('UPDATE users SET salt=?, hash=?, must_change=? WHERE id=?', salt, hashPassword(password, salt), mustChange ? 1 : 0, userId);
  run('DELETE FROM sessions WHERE user_id=?', userId);
}
function addUser(username, name, unit, role, password) {
  const {lastInsertRowid: id} = run('INSERT INTO users(username,name,unit,role,salt,hash,created_at) VALUES(?,?,?,?,?,?,?)', username, name, unit, role, '', '', Date.now());
  setPassword(id, password, true);
  return Number(id);
}
function writeSecret(file, text) {
  const target = path.join(DATA, file);
  fs.writeFileSync(target, text, {encoding: 'utf8', mode: 0o600});
  return target;
}
function seed() {
  if (get('SELECT 1 FROM users LIMIT 1')) return;
  const list = [['admin','مدیر سامانه','sec','admin'], ['ceo','مدیرعامل','ceo'], ['sec','کارشناس دبیرخانه','sec'], ['hr','کارشناس منابع انسانی','hr'],
    ['fin','کارشناس امور مالی','fin'], ['it','کارشناس فناوری اطلاعات','it'], ['buy','کارشناس تدارکات','buy'], ['legal','کارشناس امور حقوقی','legal']];
  const lines = list.map(([u, name, unit, role = 'staff']) => {
    const p = u === 'admin' ? DEFAULT_ADMIN_PASSWORD : tempPassword();
    const id = addUser(u, name, unit, role, p);
    if (u === 'admin') run('UPDATE users SET must_change=0 WHERE id=?', id);
    return `${u}\t${p}\t${name}`;
  });
  const file = writeSecret('initial-accounts.txt', 'نام کاربری\tگذرواژه موقت\tنقش\n' + lines.join('\n') + '\n');
  console.log(`حساب‌های اولیه ساخته شد. گذرواژه‌های موقت: ${file}\nپس از توزیع، این فایل را حذف کنید.`);
}

/* ---------- ابزار HTTP ---------- */
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};
function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(status, {...SECURITY, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra});
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type']).startsWith('application/json')) return reject(new HttpError(415, 'نوع درخواست پذیرفته نیست'));
    const chunks = [];
    let size = 0;
    req.on('data', c => { size += c.length; if (size > 65536) { reject(new HttpError(413, 'درخواست بیش از حد بزرگ است')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        v && typeof v === 'object' ? resolve(v) : reject(new HttpError(400, 'داده نامعتبر'));
      } catch { reject(new HttpError(400, 'داده نامعتبر')); }
    });
    req.on('error', reject);
  });
}
const text = (v, max, label, required = true) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) fail(400, `${label} الزامی است`);
  if (s.length > max) fail(400, `${label} نباید بیش از ${max} نویسه باشد`);
  return s;
};

/* ---------- نشست ---------- */
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const cookieToken = req => /(?:^|;\s*)sid=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '')?.[1];
const cookie = (value, age) => `sid=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${TLS ? '; Secure' : ''}`;
function currentUser(req) {
  const t = cookieToken(req);
  return t && get('SELECT u.id,u.username,u.name,u.unit,u.role,u.must_change FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1', sha(t), Date.now());
}
const attempts = new Map(); // محدودیت تلاش ورود
function throttle(key) {
  const now = Date.now(), list = (attempts.get(key) || []).filter(t => now - t < 10 * 60e3);
  if (list.length >= 8) fail(429, 'تلاش‌های ناموفق زیاد بود؛ ده دقیقه دیگر امتحان کنید');
  return () => attempts.set(key, [...list, now]);
}

/* ---------- گردش کار ---------- */
const seesAll = u => u.role === 'admin' || u.unit === 'ceo';
const canSee = (u, L) => seesAll(u) || L.created_by === u.id || JSON.parse(L.steps).some(s => s[0] === u.unit);
const persianYear = () => new Intl.DateTimeFormat('en-US-u-ca-persian', {year: 'numeric'}).format(new Date()).replace(/\D/g, '');

const LETTER_SQL = `SELECT l.*, c.name AS creator, a.name AS assignee FROM letters l
  JOIN users c ON c.id=l.created_by LEFT JOIN users a ON a.id=l.assignee_id`;
function view(L) {
  const steps = JSON.parse(L.steps), [unit, activity, node] = steps[L.step];
  return {id: L.id, no: `${L.year}/${L.code}/${L.id}`, code: L.code, title: TYPES.find(T => T.code === L.code)?.title ?? L.code,
    subject: L.subject, body: L.body, urgent: !!L.urgent, steps, step: L.step, unit, activity, node, status: L.status,
    rejected: !!L.rejected, assigneeId: L.assignee_id, assignee: L.assignee, creator: L.creator,
    createdAt: L.created_at, stepSince: L.step_since, dueAt: L.due_at, closedAt: L.closed_at};
}
const visibleLetters = u => all(`${LETTER_SQL} ORDER BY (l.closed_at IS NOT NULL), l.urgent DESC, l.step_since DESC`).filter(L => canSee(u, L)).slice(0, 600).map(view);

function record(L, user, event, extra = {}) {
  const [unit, activity, node] = JSON.parse(L.steps)[L.step];
  run('INSERT INTO events(letter_id,at,event,activity,node,unit,user_id,user_name,to_unit,note,duration_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    L.id, Date.now(), event, activity, node, unit, user.id, user.name, extra.to ?? null, extra.note || null, extra.duration ?? null);
}

function createLetter(user, body) {
  const T = TYPES.find(t => t.code === body.code) || fail(400, 'نوع درخواست نامعتبر است');
  const subject = text(body.subject, 150, 'موضوع'), content = text(body.body, 4000, 'متن نامه');
  return tx(() => {
    const now = Date.now();
    const {lastInsertRowid: id} = run('INSERT INTO letters(code,year,subject,body,urgent,steps,created_by,created_at,step_since,due_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      T.code, persianYear(), subject, content, body.urgent ? 1 : 0, JSON.stringify(stepsOf(T)), user.id, now, now, now + SLA_HOURS[T.code] * 3600e3 / (body.urgent ? 2 : 1));
    const L = get('SELECT * FROM letters WHERE id=?', id);
    record(L, user, 'ایجاد');
    record(L, user, 'دریافت در کارتابل');
    return Number(id);
  });
}

function act(user, id, action, body) {
  return tx(() => {
    const L = get('SELECT * FROM letters WHERE id=?', id);
    if (!L || !canSee(user, L)) fail(404, 'نامه پیدا نشد');
    if (L.closed_at) fail(409, 'این نامه مختومه شده است');
    if (body.step !== L.step) fail(409, 'نامه تغییر کرده است؛ صفحه به‌روز شد، دوباره بررسی کنید');
    const steps = JSON.parse(L.steps), unit = steps[L.step][0], note = text(body.note, 1000, 'یادداشت', false);
    const mine = L.assignee_id === user.id;

    if (action === 'release') {
      if (L.status !== 'working' || !(mine || user.role === 'admin')) fail(403, 'اجازه بازگرداندن این نامه را ندارید');
      run("UPDATE letters SET status='queued', assignee_id=NULL WHERE id=?", id);
      return record(L, user, 'بازگشت به صف', {note});
    }
    if (user.unit !== unit || (user.role === 'admin' && action !== 'start' && !mine)) fail(403, 'این نامه در کارتابل واحد شما نیست');
    if (action === 'start') {
      if (unit === 'ceo' || L.status !== 'queued') fail(409, 'امکان شروع اقدام وجود ندارد');
      run("UPDATE letters SET status='working', assignee_id=? WHERE id=?", user.id, id);
      return record(L, user, 'شروع اقدام');
    }

    let next = steps;
    if (action === 'approve' || action === 'reject') {
      if (unit !== 'ceo') fail(409, 'این مرحله نیاز به تأیید مدیر ندارد');
      if (action === 'reject') {
        if (!note) fail(400, 'برای رد نامه، دلیل را بنویسید');
        next = [...steps.slice(0, L.step + 1), REJECT];
      }
      record(L, user, action === 'approve' ? 'تأیید' : 'رد', {note});
    } else if (action === 'complete') {
      if (unit === 'ceo' || L.status !== 'working' || !mine) fail(403, 'ابتدا باید خودتان اقدام روی این نامه را شروع کنید');
    } else fail(404, 'عملیات ناشناخته');

    const now = Date.now(), rejected = action === 'reject' ? 1 : L.rejected;
    record(L, user, 'پایان اقدام', {note, duration: now - L.step_since});
    if (L.step === next.length - 1) {
      run('UPDATE letters SET status=?, closed_at=?, assignee_id=NULL WHERE id=?', rejected ? 'rejected' : 'done', now, id);
      return record(L, user, rejected ? 'مختومه (رد شده)' : 'مختومه', {duration: now - L.created_at});
    }
    record(L, user, 'ارسال', {to: next[L.step + 1][0], note});
    run("UPDATE letters SET steps=?, step=?, status='queued', rejected=?, assignee_id=NULL, step_since=? WHERE id=?", JSON.stringify(next), L.step + 1, rejected, now, id);
    record({...L, steps: JSON.stringify(next), step: L.step + 1}, user, 'دریافت در کارتابل');
  });
}

function eventRows(user, {letter, q, unit, event, limit = 300}) {
  const where = [], params = [];
  if (letter) { where.push('e.letter_id=?'); params.push(letter); }
  if (unit) { where.push('(e.unit=? OR e.to_unit=?)'); params.push(unit, unit); }
  if (event) { where.push('e.event=?'); params.push(event); }
  if (q) { where.push("(l.year||'/'||l.code||'/'||l.id LIKE ? OR l.subject LIKE ?)"); params.push(`%${q}%`, `%${q}%`); }
  if (!seesAll(user)) { // فقط نامه‌هایی که به واحد یا خود کاربر مربوط است
    where.push('(l.created_by=? OR l.steps LIKE ?)');
    params.push(user.id, `%["${user.unit}",%`);
  }
  return all(`SELECT e.*, l.code, l.year, l.subject FROM events e JOIN letters l ON l.id=e.letter_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.id DESC LIMIT ${Number(limit)}`, ...params)
    .map(e => ({id: e.id, letterId: e.letter_id, no: `${e.year}/${e.code}/${e.letter_id}`, subject: e.subject, at: e.at, event: e.event,
      activity: e.activity, unit: e.unit, user: e.user_name, to: e.to_unit, note: e.note, duration: e.duration_ms}));
}
function csv(rows) {
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const head = ['event_no', 'case_id', 'subject', 'activity', 'event', 'timestamp', 'unit', 'resource', 'to_unit', 'note', 'duration_min'];
  return '﻿' + [head.join(','), ...rows.reverse().map(e => [e.id, e.no, e.subject, e.activity, e.event, new Date(e.at).toISOString(),
    UNITS[e.unit], e.user, e.to ? UNITS[e.to] : '', e.note, e.duration == null ? '' : Math.round(e.duration / 60000)].map(cell).join(','))].join('\r\n');
}

/* ---------- اعلان زنده (SSE) ---------- */
const streams = new Set();
const notify = () => { for (const s of streams) s.res.write('data: changed\n\n'); };
setInterval(() => {
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  for (const s of streams) {
    if (currentUser(s.req)) s.res.write(': ping\n\n'); else s.res.end();
  }
}, 25e3).unref();

/* ---------- مسیرها ---------- */
const STATIC = {
  '/entry.js': ['entry.js', 'text/javascript'], '/entry.css': ['entry.css', 'text/css'], '/mail.svg': ['mail.svg','image/svg+xml'],
  '/': ['public/index.html', 'text/html'], '/app.css': ['public/app.css', 'text/css'], '/app.js': ['public/app.js', 'text/javascript'],
  '/workflow.js': ['workflow.js', 'text/javascript'], '/floor.js': ['floor.js', 'text/javascript'],
};
const userList = () => all('SELECT id,username,name,unit,role,active,must_change FROM users ORDER BY id');

async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (req.method !== 'GET') {
    const origin = req.headers.origin;
    // پشت پراکسی (مثل Codespaces) نشانی اصلی در X-Forwarded-Host است
    if (origin && ![req.headers.host, req.headers['x-forwarded-host']].includes(new URL(origin).host)) fail(403, 'مبدأ درخواست مجاز نیست');
  }
  if (route === 'POST /api/register') {
    const b = await readBody(req);
    throttle('signup|' + req.socket.remoteAddress)();
    const username = text(b.username, 40, 'نام کاربری').toLowerCase();
    const name = text(b.name, 80, 'نام'), password = text(b.password, 200, 'گذرواژه');
    if (!/^[a-z0-9._-]{3,}$/.test(username)) fail(400, 'نام کاربری نامعتبر است');
    if (password.length < 10) fail(400, 'گذرواژه کوتاه است');
    if (b.unit === 'ceo' || !Object.hasOwn(UNITS, b.unit)) fail(400, 'واحد نامعتبر است');
    tx(() => {
      if (get('SELECT 1 FROM users WHERE username=?', username)) fail(409, 'نام کاربری قبلاً ثبت شده است');
      const id = addUser(username, name, b.unit, 'staff', password);
      run('UPDATE users SET active=0, must_change=0 WHERE id=?', id);
    });
    return send(res, 201, {ok:true});
  }
  if (route === 'POST /api/login') {
    const b = await readBody(req), username = text(b.username, 40, 'نام کاربری').toLowerCase(), password = text(b.password, 200, 'گذرواژه');
    const failed = throttle(`${req.socket.remoteAddress}|${username}`);
    const u = get('SELECT * FROM users WHERE username=? AND active=1', username);
    const hash = Buffer.from(hashPassword(password, u?.salt ?? 'x'), 'hex');
    if (!u || !crypto.timingSafeEqual(hash, Buffer.from(u.hash, 'hex'))) { failed(); fail(401, 'نام کاربری یا گذرواژه نادرست است'); }
    const token = crypto.randomBytes(32).toString('base64url');
    run('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)', sha(token), u.id, Date.now() + SESSION_MS);
    return send(res, 200, {ok: true}, undefined, {'Set-Cookie': cookie(token, SESSION_MS / 1000)});
  }

  const user = currentUser(req) || fail(401, 'ابتدا وارد شوید');
  if (route === 'POST /api/logout') {
    run('DELETE FROM sessions WHERE token=?', sha(cookieToken(req)));
    return send(res, 200, {ok: true}, undefined, {'Set-Cookie': cookie('', 0)});
  }
  if (route === 'POST /api/password') {
    const b = await readBody(req), full = get('SELECT * FROM users WHERE id=?', user.id);
    if (hashPassword(text(b.current, 200, 'گذرواژه فعلی'), full.salt) !== full.hash) fail(400, 'گذرواژه فعلی نادرست است');
    const next = text(b.next, 200, 'گذرواژه جدید');
    if (next.length < 10 || next === b.current) fail(400, 'گذرواژه جدید باید متفاوت و دست‌کم ۱۰ نویسه باشد');
    setPassword(user.id, next, false);
    return send(res, 200, {ok: true}, undefined, {'Set-Cookie': cookie('', 0)});
  }
  if (route === 'GET /api/me') return send(res, 200, {user});
  if (user.must_change) fail(403, 'ابتدا گذرواژه موقت را تغییر دهید');

  if (route === 'GET /api/stream') {
    res.writeHead(200, {...SECURITY, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'});
    res.write('retry: 3000\n\n');
    const s = {req, res};
    streams.add(s);
    return req.on('close', () => streams.delete(s));
  }
  if (route === 'GET /api/state')
    return send(res, 200, {user, letters: visibleLetters(user), events: eventRows(user, {limit: 12})});
  if (route === 'GET /api/events' || route === 'GET /api/events.csv') {
    const f = Object.fromEntries(url.searchParams), isCsv = url.pathname.endsWith('.csv');
    const rows = eventRows(user, {letter: Number(f.letter) || 0, q: f.q, unit: f.unit, event: f.event, limit: isCsv ? 100000 : 300});
    return isCsv ? send(res, 200, csv(rows), 'text/csv; charset=utf-8', {'Content-Disposition': 'attachment; filename="event-log.csv"'})
                 : send(res, 200, {events: rows});
  }
  if (route === 'POST /api/letters') {
    const id = createLetter(user, await readBody(req));
    notify();
    return send(res, 201, {id});
  }
  let m = /^\/api\/letters\/(\d+)\/(start|complete|approve|reject|release)$/.exec(url.pathname);
  if (m && req.method === 'POST') {
    act(user, Number(m[1]), m[2], await readBody(req));
    notify();
    return send(res, 200, {ok: true});
  }

  if (url.pathname.startsWith('/api/users')) {
    if (user.role !== 'admin') fail(403, 'فقط مدیر سامانه');
    if (route === 'GET /api/users') return send(res, 200, {users: userList()});
    if (route === 'POST /api/users') {
      const b = await readBody(req);
      const username = text(b.username, 40, 'نام کاربری').toLowerCase(), name = text(b.name, 80, 'نام');
      if (!/^[a-z0-9._-]{3,}$/.test(username)) fail(400, 'نام کاربری: دست‌کم ۳ نویسه لاتین، عدد، نقطه یا خط تیره');
      if (!Object.hasOwn(UNITS, b.unit)) fail(400, 'واحد نامعتبر است');
      if (get('SELECT 1 FROM users WHERE username=?', username)) fail(409, 'این نام کاربری قبلاً ثبت شده است');
      const password = tempPassword();
      addUser(username, name, b.unit, b.role === 'admin' ? 'admin' : 'staff', password);
      return send(res, 201, {username, password});
    }
    m = /^\/api\/users\/(\d+)\/(reset|toggle)$/.exec(url.pathname);
    if (m && req.method === 'POST') {
      await readBody(req);
      const target = get('SELECT * FROM users WHERE id=?', Number(m[1])) || fail(404, 'کاربر پیدا نشد');
      if (target.id === user.id) fail(400, 'روی حساب خودتان این کار ممکن نیست');
      if (m[2] === 'reset') {
        const password = tempPassword();
        setPassword(target.id, password, true);
        return send(res, 200, {username: target.username, password});
      }
      tx(() => {
        run('UPDATE users SET active=? WHERE id=?', target.active ? 0 : 1, target.id);
        run('DELETE FROM sessions WHERE user_id=?', target.id);
        // کارهای نیمه‌تمام کاربر غیرفعال به صف واحد برمی‌گردد
        for (const L of all("SELECT * FROM letters WHERE assignee_id=? AND status='working'", target.id)) {
          run("UPDATE letters SET status='queued', assignee_id=NULL WHERE id=?", L.id);
          record(L, user, 'بازگشت به صف', {note: 'غیرفعال شدن کاربر'});
        }
      });
      notify();
      return send(res, 200, {ok: true});
    }
  }
  fail(404, 'پیدا نشد');
}

async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://local');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const file = req.method === 'GET' && Object.hasOwn(STATIC, url.pathname) && STATIC[url.pathname];
    if (!file) fail(404, 'پیدا نشد');
    send(res, 200, fs.readFileSync(path.join(__dirname, file[0])), file[1] + '; charset=utf-8');
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, {error: e.status ? e.message : 'خطای داخلی سرور'});
  }
}

const [flag, arg] = process.argv.slice(2);
if (flag === '--backup') {
  const target = path.join(DATA, `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  console.log('نسخه پشتیبان: ' + target);
} else if (flag === '--reset') {
  const u = get('SELECT * FROM users WHERE username=?', arg || '');
  if (!u) { console.error('کاربر پیدا نشد'); process.exit(1); }
  const password = tempPassword();
  setPassword(u.id, password, true);
  run('UPDATE users SET active=1 WHERE id=?', u.id);
  console.log('گذرواژه موقت در فایل زیر نوشته شد:\n' + writeSecret(`reset-${u.username}.txt`, `${u.username}\t${password}\n`));
} else {
  seed();
  const server = TLS ? https.createServer({cert: fs.readFileSync(process.env.TLS_CERT), key: fs.readFileSync(process.env.TLS_KEY)}, handler) : http.createServer(handler);
  server.listen(PORT, HOST, () => {
    console.log(`سامانه آماده است:  ${TLS ? 'https' : 'http'}://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    const admin = get("SELECT salt, hash FROM users WHERE username='admin' AND active=1");
    if (HOST !== '127.0.0.1' && admin && hashPassword(DEFAULT_ADMIN_PASSWORD, admin.salt) === admin.hash)
      console.warn('هشدار: گذرواژه مدیر سامانه هنوز پیش‌فرض است و سامانه روی شبکه در دسترس است.');
    if (HOST !== '127.0.0.1' && !TLS) console.warn('هشدار: بدون TLS، گذرواژه‌ها روی شبکه رمز نمی‌شوند.');
  });
}
