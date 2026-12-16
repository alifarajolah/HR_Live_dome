/* نقشه سه‌بعدی طبقه اداری (SVG، بدون کتابخانه) */
(function (root) {
  const NS = 'http://www.w3.org/2000/svg';
  const RW = 250, RD = 230, HALL = 70, W = RW * 4, D = RD * 2 + HALL;
  const ROOMS = [
    {id:'legal', col:0, row:0}, {id:'ceo', col:1, row:0}, {id:'meet', col:2, row:0, name:'اتاق جلسات'}, {id:'fin', col:3, row:0},
    {id:'sec', col:0, row:1}, {id:'hr', col:1, row:1}, {id:'buy', col:2, row:1}, {id:'it', col:3, row:1},
  ].map(r => {
    const x = -W / 2 + r.col * RW, y = -D / 2 + r.row * (RD + HALL);
    return {...r, x, y, cx: x + RW / 2, cy: y + RD / 2};
  });
  const room = id => ROOMS.find(r => r.id === id);

  let svg, depts, angle = -28, tilt = 36, focus = null, moved = 0;

  const rad = a => a * Math.PI / 180;
  function project(x, y, z = 0) {
    const a = rad(angle), t = rad(tilt);
    const rx = x * Math.cos(a) - y * Math.sin(a), ry = x * Math.sin(a) + y * Math.cos(a);
    return [rx, ry * Math.sin(t) - z * Math.cos(t), ry * Math.cos(t) + z * Math.sin(t)];
  }
  const pts = list => list.map(p => { const [x, y] = project(...p); return x.toFixed(1) + ',' + y.toFixed(1); }).join(' ');
  const shade = (hex, k) => '#' + [1, 3, 5].map(i => Math.min(255, Math.round(parseInt(hex.substr(i, 2), 16) * k)).toString(16).padStart(2, '0')).join('');

  function box(x, y, z, w, d, h, color, cls = '') {
    const a = rad(angle), x2 = x + w, y2 = y + d, z2 = z + h;
    const sides = [
      {n:[0, 1],  p:[[x, y2, z], [x2, y2, z], [x2, y2, z2], [x, y2, z2]]},
      {n:[0, -1], p:[[x2, y, z], [x, y, z], [x, y, z2], [x2, y, z2]]},
      {n:[1, 0],  p:[[x2, y2, z], [x2, y, z], [x2, y, z2], [x2, y2, z2]]},
      {n:[-1, 0], p:[[x, y, z], [x, y2, z], [x, y2, z2], [x, y, z2]]},
    ];
    let s = '';
    for (const f of sides) {
      const facing = f.n[0] * Math.sin(a) + f.n[1] * Math.cos(a);
      if (facing > 0.001) s += `<polygon points="${pts(f.p)}" fill="${shade(color, f.n[0] ? 0.72 : 0.84)}"/>`;
    }
    s += `<polygon class="${cls}" points="${pts([[x, y, z2], [x2, y, z2], [x2, y2, z2], [x, y2, z2]])}" fill="${color}"/>`;
    return {depth: project(x + w / 2, y + d / 2, z + h / 2)[2], s};
  }

  function person(items, x, y, suit, skin, hair, dept) {
    items.push(box(x - 12, y - 16, 0, 24, 6, 34, '#2b3446'));          // پشتی صندلی
    items.push(box(x - 12, y - 10, 0, 24, 20, 14, '#3a4459'));         // نشیمن
    items.push(box(x - 10, y - 6, 14, 20, 13, 26, suit));              // تنه
    const [hx, hy, depth] = project(x, y, 50);
    items.push({depth, s:`<g class="head" data-head="${dept}"><circle cx="${hx}" cy="${hy}" r="9" fill="${skin}"/><path d="M${hx - 9.5},${hy - 1}a9.5,9.5 0 0 1 19,0q-9,-5 -19,0z" fill="${hair}"/></g>`});
  }

  function workstation(items, x, y, who, dept) {
    person(items, x, y - 24, who.shirt, who.skin, who.hair, dept);
    items.push(box(x - 34, y - 4, 0, 4, 28, 24, '#8d96a8'));
    items.push(box(x + 30, y - 4, 0, 4, 28, 24, '#8d96a8'));
    items.push(box(x - 38, y - 8, 24, 76, 36, 4, '#d8c3a0'));           // میز
    items.push(box(x - 16, y + 12, 28, 30, 3, 20, '#1d2536'));          // نمایشگر
    items.push(box(x - 14, y + 11, 30, 26, 1, 16, '#7fb4ec', 'screen scr-' + dept));
    items.push(box(x - 12, y - 2, 28, 24, 8, 1.5, '#eef1f6'));          // صفحه‌کلید
  }

  function plant(items, x, y) {
    items.push(box(x - 8, y - 8, 0, 16, 16, 16, '#8a6a52'));
    const [px, py, depth] = project(x, y, 30);
    items.push({depth, s:`<circle cx="${px}" cy="${py}" r="13" fill="#4f8a68"/><circle cx="${px - 5}" cy="${py - 6}" r="8" fill="#63a07c"/>`});
  }

  function furniture() {
    const items = [];
    const wall = (x, y, w, d) => {                 // دیوار کوتاه، تکه‌تکه برای ترتیب عمق درست
      const n = Math.ceil(Math.max(w, d) / 42);
      for (let i = 0; i < n; i++)
        items.push(w > d ? box(x + i * w / n, y, 0, w / n + .4, d, 30, '#e9ecf2') : box(x, y + i * d / n, 0, w, d / n + .4, 30, '#e9ecf2'));
    };
    for (const r of ROOMS) {
      const back = r.row === 0;
      wall(r.x + 4, back ? r.y : r.y + RD - 5, RW - 8, 5);
      wall(r.x, r.y + 4, 5, RD - 8);
      if (r.col === 3) wall(r.x + RW - 5, r.y + 4, 5, RD - 8);
      plant(items, r.x + 28, r.y + (back ? 28 : RD - 28));
      if (r.id === 'meet') {
        items.push(box(r.cx - 70, r.cy - 28, 0, 140, 56, 24, '#b99a74'));
        for (let i = -1; i <= 1; i++) for (const dy of [-52, 40])
          items.push(box(r.cx + i * 46 - 11, r.cy + dy, 0, 22, 14, 20, '#3a4459'));
        items.push(box(r.cx - 50, r.y + 12, 26, 100, 4, 46, '#1f3560'));
        continue;
      }
      const d = depts[r.id];
      if (r.id === 'ceo') {
        items.push(box(r.cx - 80, r.cy - 70, 0, 30, 14, 66, '#7a5c43'));   // کتابخانه
        items.push(box(r.cx + 50, r.cy - 70, 0, 30, 14, 66, '#7a5c43'));
        items.push(box(r.cx + 68, r.y + 22, 0, 4, 4, 70, '#9aa3b5'));
        items.push(box(r.cx + 72, r.y + 22, 46, 34, 2, 22, '#1f3560'));    // پرچم سازمانی
        workstation(items, r.cx, r.cy - 4, d, r.id);
        for (const dx of [-32, 32]) items.push(box(r.cx + dx - 12, r.cy + 58, 0, 24, 22, 20, '#6b3f3f'));
      } else {
        workstation(items, r.cx, r.cy - 36, d, r.id);
        workstation(items, r.cx - 58, r.cy + 62, {shirt:'#5d6b85', skin:'#e9bd97', hair:'#2b211c'}, r.id);
        workstation(items, r.cx + 58, r.cy + 62, {shirt:'#8792a8', skin:'#f4cba9', hair:'#4b3324'}, r.id);
      }
    }
    return items.sort((a, b) => a.depth - b.depth).map(i => i.s).join('');
  }

  function viewBox() {
    const r = focus && room(focus);
    const [x0, y0, w, d] = r ? [r.x - 10, r.y - 10, RW + 20, RD + 20] : [-W / 2 - 14, -D / 2 - 14, W + 28, D + 28];
    const p = [];
    for (const x of [x0, x0 + w]) for (const y of [y0, y0 + d]) for (const z of [0, 120]) p.push(project(x, y, z));
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    svg.setAttribute('viewBox', `${minX - 20} ${minY - 10} ${Math.max(...xs) - minX + 40} ${Math.max(...ys) - minY + 20}`);
  }

  function labels() {
    return ROOMS.map(r => {
      const name = r.name || depts[r.id].name;
      const [x, y] = project(r.cx, r.cy, 104);
      const w = name.length * 7.6 + 52;
      return `<g class="pill${r.name ? '' : ' live'}" ${r.name ? '' : `data-dept="${r.id}" tabindex="0" role="button" aria-label="سامانه ${name}"`} transform="translate(${x},${y}) scale(${focus ? .5 : 1})">
        <rect x="${-w / 2}" y="-14" width="${w}" height="28" rx="14" fill="#14223f" fill-opacity=".93"/>
        <circle class="dot" cx="${w / 2 - 14}" cy="0" r="4" fill="#9aa6c4"/>
        <text x="${r.name ? -6 : 6}" y="5" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${name}</text>
        ${r.name ? '' : `<text class="count" x="${-w / 2 + 16}" y="4" text-anchor="middle" font-size="12" fill="#b9c6e4">۰</text>
        <rect class="pbar" x="${-w / 2 + 12}" y="10" width="0" height="2.5" rx="1" fill="#5fd3a0"/>`}
      </g>`;
    }).join('');
  }

  function draw() {
    const floor = (x, y, w, d, fill, extra = '') => `<polygon points="${pts([[x, y, 0], [x + w, y, 0], [x + w, y + d, 0], [x, y + d, 0]])}" fill="${fill}" ${extra}/>`;
    svg.innerHTML = `
      ${box(-W / 2 - 14, -D / 2 - 14, -16, W + 28, D + 28, 16, '#cfd5e0').s}
      ${floor(-W / 2, -D / 2 + RD, W, HALL, '#e7e9ee')}
      ${ROOMS.map(r => floor(r.x, r.y, RW, RD, r.id === 'ceo' ? '#d9cbb4' : (r.col + r.row) % 2 ? '#c5ccda' : '#d3d9e4',
        `class="room" ${r.name ? '' : `data-dept="${r.id}"`}`)).join('')}
      <g id="furniture">${furniture()}</g>
      <g id="flying"></g>
      <g id="pills">${labels()}</g>`;
    viewBox();
  }

  root.Floor = {
    NS, project,
    point: id => { const r = room(id); return [r.cx, r.cy, 70]; },
    init(el, data) {
      svg = el; depts = data;
      draw();
      let last = null;
      svg.addEventListener('pointerdown', e => { last = e.clientX; moved = 0; });
      addEventListener('pointerup', () => last = null);
      addEventListener('pointermove', e => {
        if (last === null || tilt === 90) return;
        const dx = e.clientX - last;
        if (Math.abs(dx) < 3 && !moved) return;
        moved += Math.abs(dx); last = e.clientX;
        angle = Math.max(-65, Math.min(65, angle + dx * .3));
        this.redraw();
      });
      // کشیدن برای چرخاندن نباید به‌عنوان کلیک روی اتاق حساب شود
      svg.addEventListener('click', e => { if (moved > 6) e.stopPropagation(); });
    },
    redraw() { const fly = svg.querySelector('#flying'), kids = [...fly.children]; draw(); svg.querySelector('#flying').append(...kids); },
    setMode(mode) { [angle, tilt] = mode === '2d' ? [0, 90] : [-28, 36]; this.redraw(); },
    setFocus(id) { focus = id; this.redraw(); },
    update(status) {
      for (const g of svg.querySelectorAll('.pill.live')) {
        const s = status[g.dataset.dept], w = +g.querySelector('rect').getAttribute('width');
        g.querySelector('.count').textContent = s.count.toLocaleString('fa-IR');
        g.querySelector('.dot').setAttribute('fill', s.waiting || s.count > 3 ? '#ff7a7a' : s.busy ? '#5fd3a0' : '#9aa6c4');
        g.querySelector('.pbar').setAttribute('width', (w - 24) * s.progress);
      }
      for (const h of svg.querySelectorAll('.head')) h.classList.toggle('working', status[h.dataset.head].busy);
    },
  };
})(this);
