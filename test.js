// آزمون سرتاسری سرور روی یک دیتابیس موقت:  node test.js
const {spawn} = require('child_process');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-test-'));
const PORT = 3999, base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ['--no-warnings', path.join(__dirname, 'server.js')], {env: {...process.env, PORT, DATA_DIR: dir}});

async function call(who, url, body, headers = {}) {
  const res = await fetch(base + url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {Cookie: who?.cookie || '', ...(body === undefined ? {} : {'Content-Type': 'application/json'}), ...headers},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await res.text();
  let data = raw;
  try { data = JSON.parse(raw); } catch {}
  return {status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0]};
}
const passwords = {};
async function login(name) {
  const first = await call(null, '/api/login', {username: name, password: passwords[name]});
  assert.equal(first.status, 200, 'login ' + name);
  assert.equal((await call(first, '/api/state')).status, 403, 'temporary password must be changed first');
  const next = 'Test-' + require('crypto').randomBytes(9).toString('hex');
  assert.equal((await call(first, '/api/password', {current: passwords[name], next})).status, 200);
  assert.equal((await call(first, '/api/me')).status, 401, 'old session is revoked');
  const again = await call(null, '/api/login', {username: name, password: next});
  return {cookie: again.cookie, password: next};
}

(async () => {
  await new Promise((ok, no) => { server.stdout.on('data', d => String(d).includes('http://') && ok()); server.on('exit', no); });
  for (const line of fs.readFileSync(path.join(dir, 'initial-accounts.txt'), 'utf8').trim().split('\n').slice(1)) {
    const [u, p] = line.split('\t');
    passwords[u] = p;
  }
  assert.equal((await call(null, '/api/state')).status, 401);
  assert.equal((await call(null, '/api/login', {username: 'hr', password: 'wrong'})).status, 401);
  for (const url of ['/data/office.db', '/server.js', '/../server.js']) assert.equal((await call(null, url)).status, 404, url);

  const signed = await call(null, '/api/login', {username: 'admin', password: '۱۲۳۴'});
  assert.equal((await call(signed, '/api/users')).status, 200, 'default admin signs in directly');
  const [admin, ceo, sec, hr, it] = [signed, await login('ceo'), await login('sec'), await login('hr'), await login('it')];

  const signup = {username:'newstaff', password:'ExamplePass2026', name:'آزمایشی', unit:'hr', role:'admin'};
  const register = body => call(null,'/api/register',body);
  assert.equal((await register({...signup,unit:'ceo'})).status,400);
  assert.equal((await register({...signup,password:'123'})).status,400);
  assert.equal((await register(signup)).status,201);
  assert.equal((await register(signup)).status,409);
  assert.equal((await call(null,'/api/login',signup)).status,401);
  const added = (await call(admin,'/api/users')).data.users.find(u => u.username===signup.username);
  assert.equal(added.role,'staff');
  assert.equal((await call(hr,'/api/users/'+added.id+'/toggle',{})).status,403);
  assert.equal((await call(admin,'/api/users/'+added.id+'/toggle',{})).status,200);
  const member = await call(null,'/api/login',signup);
  assert.equal((await call(member,'/api/state')).status,200);
  assert.equal((await call(member,'/api/users')).status,403);
  for (const asset of ['/entry.js','/entry.css','/mail.svg']) assert.equal((await call(null,asset)).status,200);

  // گردش کامل مرخصی:  دبیرخانه ← منابع انسانی ← مدیر ← منابع انسانی ← دبیرخانه
  const {data: {id}} = await call(hr, '/api/letters', {code: 'LV', subject: '=HYPERLINK("x")', body: '<img src=x onerror=alert(1)>', urgent: false});
  const act = (who, action, step, note) => call(who, `/api/letters/${id}/${action}`, {step, note});
  assert.equal((await act(it, 'start', 0)).status, 404, 'unrelated unit cannot see the letter');
  assert.equal((await act(hr, 'start', 0)).status, 403, 'not in this unit inbox');
  assert.equal((await act(sec, 'complete', 0)).status, 403, 'must start first');
  assert.equal((await act(sec, 'start', 0)).status, 200);
  assert.equal((await act(admin, 'complete', 0)).status, 403, 'admin cannot finish another user\'s work');
  assert.equal((await act(sec, 'complete', 0)).status, 200);
  assert.equal((await act(sec, 'complete', 0)).status, 409, 'stale step');
  await act(hr, 'start', 1); await act(hr, 'complete', 1);
  assert.equal((await act(hr, 'approve', 2)).status, 403, 'only the CEO approves');
  assert.equal((await act(ceo, 'reject', 2, '')).status, 400, 'rejection needs a reason');
  assert.equal((await act(ceo, 'approve', 2, 'موافقت شد')).status, 200);
  await act(hr, 'start', 3); await act(hr, 'complete', 3);
  await act(sec, 'start', 4); await act(sec, 'complete', 4);
  let letter = (await call(ceo, '/api/state')).data.letters.find(l => l.id === id);
  assert.equal(letter.status, 'done');
  assert.equal((await call(it, '/api/state')).data.letters.length, 0);
  assert.equal((await call(it, '/api/events?letter=' + id)).data.events.length, 0, 'log respects access');
  const csv = (await call(ceo, '/api/events.csv')).data;
  assert.ok(csv.includes(`"'=HYPERLINK`), 'CSV formula is neutralised');

  // رد درخواست
  const {data: {id: second}} = await call(hr, '/api/letters', {code: 'EM', subject: 'استخدام', body: 'متن', urgent: true});
  await call(hr, `/api/letters/${second}/start`, {step: 0});
  await call(hr, `/api/letters/${second}/complete`, {step: 0});
  assert.equal((await call(ceo, `/api/letters/${second}/reject`, {step: 1, note: 'بودجه نداریم'})).status, 200);
  await call(sec, `/api/letters/${second}/start`, {step: 2});
  await call(sec, `/api/letters/${second}/complete`, {step: 2});
  letter = (await call(ceo, '/api/state')).data.letters.find(l => l.id === second);
  assert.equal(letter.status, 'rejected');

  // مدیریت کاربران و حفاظت‌ها
  assert.equal((await call(hr, '/api/users')).status, 403);
  const made = await call(admin, '/api/users', {username: 'new.user', name: 'کاربر آزمایشی', unit: 'hr', role: 'staff'});
  assert.equal(made.status, 201);
  const users = (await call(admin, '/api/users')).data.users;
  assert.ok(!JSON.stringify(users).includes('hash'));
  await call(admin, `/api/users/${users.find(u => u.username === 'it').id}/toggle`, {});
  assert.equal((await call(it, '/api/me')).status, 401, 'disabled user is signed out');
  assert.equal((await call(hr, '/api/letters', {}, {Origin: 'http://evil.example'})).status, 403, 'cross-origin write');
  for (let i = 0; i < 8; i++) await call(null, '/api/login', {username: 'buy', password: 'no'});
  assert.equal((await call(null, '/api/login', {username: 'buy', password: passwords.buy})).status, 429, 'login throttling');

  console.log('همه آزمون‌ها موفق بود');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => {
  server.on('exit', () => fs.rmSync(dir, {recursive: true, force: true}));
  server.kill();
});
