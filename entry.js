'use strict';
const Portal = (() => {
  const paths = {
    letters:'M2 5h20v14H2z M2 6l10 8 10-8',
    users:'M16 21v-2a6 6 0 0 0-12 0v2 M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M18 6v6m-3-3h6',
    lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3',
    eye:'M2 12Q12 -3 22 12Q12 27 2 12 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    dash:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    log:'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l4 2',
    inbox:'M2 14l4-10h12l4 10v6H2z M2 14h6l2 3h4l2-3h6',
    bpmn:'M9 2h6v5H9z M2 17h6v5H2z M16 17h6v5h-6z M12 7v5M5 17v-5h14v5',
    done:'M3 12l6 6L21 5', reject:'M5 5l14 14M5 19L19 5',
    add:'M12 4v16M4 12h16', exit:'M10 3H4v18h6M9 12h13m-5-5 5 5-5 5',
    next:'M21 12H3m6-6-6 6 6 6', graph:'M4 19v-7m8 7V4m8 15V8'
  };
  const icon = key => `<svg class="glyph" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`;
  const byId = id => document.getElementById(id);
  const demo = !!byId('demo');
  const field = (label,name,symbol,attrs) => `<label>${label}<span class="field">${icon(symbol)}<input name="${name}" required ${attrs}></span></label>`;
  const user = field('نام کاربری','username','users','dir="ltr" autocomplete="username" maxlength="40"');
  const password = (name,label) => field(label,name,'lock',`type="password" dir="ltr" maxlength="200" autocomplete="${name==='current'?'current':'new'}-password"`);
  const submit = title => `<p class="error" role="alert"></p><button class="btn primary wide">${title} ${icon('next')}</button>`;
  const units = Object.entries(BPMN.UNITS).filter(([id])=>id!=='ceo').map(([id,title])=>`<option value="${id}">${title}</option>`).join('');
  byId('login').insertAdjacentHTML('afterbegin',`
    <div class="gateway">
      <div class="access">
        <h1><span>${icon('letters')}</span>دبیرخانه هوشمند</h1>
        <div id="switcher"><button data-form="login">${icon('lock')} ورود</button><button data-form="register">${icon('users')} ثبت‌نام</button></div>
        <p id="notice" role="status"></p>
        <form id="loginForm">
          ${user}${field('گذرواژه','password','lock','type="password" dir="ltr" maxlength="200" autocomplete="current-password"')}
          ${submit('ورود به سامانه')}
          ${demo?'<button class="guest" type="button" id="guest">'+icon('dash')+' ورود مهمان</button>':''}
        </form>
        <form id="registerForm" hidden>
          ${field('نام و نام خانوادگی','name','users','autocomplete="name" maxlength="80"')}
          ${user}
          ${demo?'':'<label>واحد سازمانی<select name="unit" required><option value="">انتخاب واحد</option>'+units+'</select></label>'}
          ${password('password','گذرواژه (حداقل ۱۰ نویسه)')}${password('again','تکرار گذرواژه')}
          ${submit(demo?'ساخت حساب':'درخواست عضویت')}
        </form>
        <small>${demo?'نسخهٔ نمایشی · فقط در این مرورگر · از رمز آزمایشی استفاده کنید':'دسترسی سازمانی · با تأیید مدیر'}</small>
      </div>
      <div class="art" aria-hidden="true"></div>
    </div>`);
  if (byId('passForm')) document.querySelector('.access small').before(byId('passForm'));
  for (const input of document.querySelectorAll('#login .field input[type=password]')) {
    const eye = document.createElement('button');
    eye.type = 'button';
    eye.innerHTML = icon('eye');
    eye.setAttribute('aria-label','نمایش گذرواژه');
    eye.onclick = () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      eye.setAttribute('aria-pressed',String(input.type === 'text'));
    };
    input.after(eye);
  }
  function show(key,message='') {
    byId('notice').textContent = message;
    byId('switcher').hidden = key === 'pass';
    for (const btn of byId('switcher').children) btn.setAttribute('aria-pressed',String(btn.dataset.form===key));
    for (const form of document.querySelectorAll('#login form')) {
      form.hidden = form.id !== key+'Form';
      form.querySelector('.error').textContent = '';
      if(form.hidden) {
        form.reset();
        for(const input of form.querySelectorAll('[type=text][autocomplete$="-password"]')) input.type='password';
        for(const eye of form.querySelectorAll('.field button')) eye.setAttribute('aria-pressed','false');
      }
    }
  }
  for (const btn of byId('switcher').children) btn.onclick = () => show(btn.dataset.form);
  show('login');
  function validate(f) {
    f.username = f.username.trim().toLowerCase();
    f.name = f.name.trim();
    if (!f.name) throw Error('نام را وارد کنید');
    if (!/^[a-z0-9._-]{3,40}$/.test(f.username)) throw Error('نام کاربری حداقل ۳ حرف لاتین یا عدد باشد');
    if (f.password.trim().length<10) throw Error('گذرواژه کوتاه است');
    if (f.password !== f.again) throw Error('گذرواژه‌ها یکسان نیستند');
  }
  return {icon,show,validate};
})();
