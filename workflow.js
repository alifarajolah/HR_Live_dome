/* تعریف فرایندها و مدل BPMN — منبع واحد برای برنامه و فایل‌های ‎.bpmn */
(function (root) {
  const UNITS = {ceo:'مدیرعامل', sec:'دبیرخانه', hr:'منابع انسانی', fin:'امور مالی', it:'فناوری اطلاعات', buy:'تدارکات', legal:'امور حقوقی'};
  const CEO = 'تأیید مدیرعامل';

  // هر گام: [واحد، فعالیت] — sla به دقیقه کاری
  const TYPES = [
    {code:'LV', title:'درخواست مرخصی استحقاقی', sla:45, steps:[['sec','ثبت و شماره‌گذاری'],['hr','بررسی مانده مرخصی'],['ceo',CEO],['hr','صدور حکم مرخصی'],['sec','ابلاغ و بایگانی']]},
    {code:'PR', title:'درخواست خرید تجهیزات', sla:60, steps:[['sec','ثبت و شماره‌گذاری'],['buy','استعلام قیمت'],['fin','تأمین اعتبار'],['ceo',CEO],['buy','صدور سفارش خرید'],['sec','ابلاغ و بایگانی']]},
    {code:'PY', title:'پرداخت صورتحساب پیمانکار', sla:50, steps:[['sec','ثبت و شماره‌گذاری'],['fin','کنترل اسناد مالی'],['ceo',CEO],['fin','صدور دستور پرداخت'],['sec','ابلاغ و بایگانی']]},
    {code:'AC', title:'درخواست دسترسی به سامانه', sla:30, steps:[['hr','تأیید هویت و سمت'],['it','ایجاد دسترسی'],['sec','ابلاغ و بایگانی']]},
    {code:'CN', title:'بررسی پیش‌نویس قرارداد', sla:60, steps:[['sec','ثبت و شماره‌گذاری'],['legal','بررسی حقوقی'],['fin','بررسی مالی'],['ceo',CEO],['legal','نهایی‌سازی قرارداد'],['sec','ابلاغ و بایگانی']]},
    {code:'EM', title:'حکم استخدام نیروی جدید', sla:55, steps:[['hr','تشکیل پرونده پرسنلی'],['ceo',CEO],['fin','ثبت در حقوق و دستمزد'],['it','ایجاد حساب کاربری'],['sec','ابلاغ و بایگانی']]},
    {code:'IT', title:'گزارش خرابی رایانه', sla:30, steps:[['sec','ثبت و شماره‌گذاری'],['it','رفع خرابی'],['sec','ابلاغ و بایگانی']]},
  ];
  const REJECT = ['sec', 'بایگانی درخواست ردشده', 'Task_reject'];
  const stepsOf = T => T.steps.map(([unit, act], i) => [unit, act, 'Task_' + i]);

  /* ---------- چیدمان ---------- */
  const COL = 150, LEFT = 170, ROW = 110, TOP = 10;
  function model(T) {
    const steps = stepsOf(T);
    const hasCeo = steps.some(s => s[0] === 'ceo');
    const units = [...new Set(steps.map(s => s[0]))];
    let y = TOP;
    const lanes = units.map(u => {
      const h = hasCeo && u === REJECT[0] ? ROW * 2 : ROW;
      const lane = {id:'Lane_' + T.code + '_' + u, unit:u, y, h};
      y += h;
      return lane;
    });
    const laneOf = u => lanes.find(l => l.unit === u);
    const nodes = [], flows = [];
    const add = (type, id, name, unit, col, w, h, row = 0) => {
      const n = {type, id, name, unit, w, h, cx: LEFT + col * COL, cy: laneOf(unit).y + ROW / 2 + row * ROW};
      nodes.push(n);
      return n;
    };
    const link = (a, b, name) => flows.push({id:`Flow_${a.id}_${b.id}`, from:a, to:b, name});

    let col = 0;
    let prev = add('startEvent', 'Start', 'دریافت درخواست', steps[0][0], col++, 36, 36);
    let label;
    for (const [unit, act, id] of steps) {
      const task = add('userTask', id, act, unit, col++, 110, 70);
      link(prev, task, label);
      prev = task; label = undefined;
      if (unit === 'ceo') {
        const gw = add('exclusiveGateway', 'Gateway_' + id, 'تأیید شد؟', 'ceo', col, 50, 50);
        link(task, gw);
        const rej = add('userTask', REJECT[2], REJECT[1], REJECT[0], col, 110, 70, 1);
        link(gw, rej, 'رد');
        const end = add('endEvent', 'End_reject', 'رد شد', REJECT[0], col + 1, 36, 36, 1);
        link(rej, end);
        col++;
        prev = gw; label = 'تأیید';
      }
    }
    link(prev, add('endEvent', 'End', 'مختومه', steps[steps.length - 1][0], col, 36, 36));

    for (const f of flows) {
      const a = f.from, b = f.to;
      if (a.cx === b.cx) {
        const d = b.cy > a.cy ? 1 : -1;
        f.points = [[a.cx, a.cy + d * a.h / 2], [b.cx, b.cy - d * b.h / 2]];
      } else {
        const x1 = a.cx + a.w / 2, x2 = b.cx - b.w / 2, mid = (x1 + x2) / 2;
        f.points = a.cy === b.cy ? [[x1, a.cy], [x2, b.cy]] : [[x1, a.cy], [mid, a.cy], [mid, b.cy], [x2, b.cy]];
      }
    }
    return {T, lanes, nodes, flows, width: LEFT + col * COL + 60, height: y + TOP};
  }

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* ---------- خروجی استاندارد BPMN 2.0 ---------- */
  function toXML(T) {
    const m = model(T), pid = 'Process_' + T.code, part = 'Participant_' + T.code;
    const nodes = m.nodes.map(n => {
      const io = m.flows.filter(f => f.to === n).map(f => `      <bpmn:incoming>${f.id}</bpmn:incoming>\n`).join('') +
                 m.flows.filter(f => f.from === n).map(f => `      <bpmn:outgoing>${f.id}</bpmn:outgoing>\n`).join('');
      return `    <bpmn:${n.type} id="${n.id}" name="${esc(n.name)}">\n${io}    </bpmn:${n.type}>`;
    }).join('\n');
    const flows = m.flows.map(f => `    <bpmn:sequenceFlow id="${f.id}" sourceRef="${f.from.id}" targetRef="${f.to.id}"${f.name ? ` name="${esc(f.name)}"` : ''} />`).join('\n');
    const lanes = m.lanes.map(l => `      <bpmn:lane id="${l.id}" name="${esc(UNITS[l.unit])}">\n${
      m.nodes.filter(n => n.unit === l.unit).map(n => `        <bpmn:flowNodeRef>${n.id}</bpmn:flowNodeRef>`).join('\n')
    }\n      </bpmn:lane>`).join('\n');
    const bounds = (x, y, w, h) => `<dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" />`;
    const shapes = [
      `      <bpmndi:BPMNShape id="${part}_di" bpmnElement="${part}" isHorizontal="true">${bounds(0, TOP, m.width, m.height - 2 * TOP)}</bpmndi:BPMNShape>`,
      ...m.lanes.map(l => `      <bpmndi:BPMNShape id="${l.id}_di" bpmnElement="${l.id}" isHorizontal="true">${bounds(30, l.y, m.width - 30, l.h)}</bpmndi:BPMNShape>`),
      ...m.nodes.map(n => `      <bpmndi:BPMNShape id="${n.id}_di" bpmnElement="${n.id}">${bounds(n.cx - n.w / 2, n.cy - n.h / 2, n.w, n.h)}</bpmndi:BPMNShape>`),
      ...m.flows.map(f => `      <bpmndi:BPMNEdge id="${f.id}_di" bpmnElement="${f.id}">${f.points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join('')}</bpmndi:BPMNEdge>`),
    ].join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_${T.code}" targetNamespace="http://example.local/office-automation">
  <bpmn:collaboration id="Collaboration_${T.code}">
    <bpmn:participant id="${part}" name="${esc(T.title)}" processRef="${pid}" />
  </bpmn:collaboration>
  <bpmn:process id="${pid}" name="${esc(T.title)}" isExecutable="false">
    <bpmn:laneSet id="LaneSet_${T.code}">
${lanes}
    </bpmn:laneSet>
${nodes}
${flows}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_${T.code}">
    <bpmndi:BPMNPlane id="Plane_${T.code}" bpmnElement="Collaboration_${T.code}">
${shapes}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
  }

  /* ---------- نمایش داخل برنامه؛ marks: {nodeId: 'done' | 'now'}، badges: {nodeId: تعداد} ---------- */
  function toSVG(T, marks = {}, badges = {}) {
    const m = model(T);
    const fill = id => marks[id] === 'done' ? '#d5f3e5' : marks[id] === 'now' ? '#ffe9a8' : '#fff';
    const text = (x, y, s, size = 11, extra = '') => `<text x="${x}" y="${y}" text-anchor="middle" font-size="${size}" fill="#26324b" ${extra}>${esc(s)}</text>`;
    const wrap = (n) => {
      const lines = [''];
      for (const w of n.name.split(' ')) {
        const last = lines[lines.length - 1];
        if (last && (last + ' ' + w).length > 17) lines.push(w); else lines[lines.length - 1] = last ? last + ' ' + w : w;
      }
      return lines.map((l, i) => text(n.cx, n.cy + 4 + (i - (lines.length - 1) / 2) * 16, l)).join('');
    };
    const node = n => {
      const st = `fill="${fill(n.id)}" stroke="#26324b"`;
      let s;
      if (n.type === 'userTask') s = `<rect x="${n.cx - 55}" y="${n.cy - 35}" width="110" height="70" rx="10" ${st} stroke-width="2"/>${wrap(n)}`;
      else if (n.type === 'exclusiveGateway') s = `<path d="M${n.cx},${n.cy - 25}l25,25l-25,25l-25,-25z" ${st} stroke-width="2"/><path d="M${n.cx - 7},${n.cy - 7}l14,14m0,-14l-14,14" stroke="#26324b" stroke-width="3"/>${text(n.cx - 40, n.cy - 22, n.name)}`;
      else s = `<circle cx="${n.cx}" cy="${n.cy}" r="18" ${st} stroke-width="${n.type === 'endEvent' ? 4 : 2}"/>${text(n.cx, n.cy + 34, n.name)}`;
      if (badges[n.id]) s += `<circle cx="${n.cx + n.w / 2}" cy="${n.cy - n.h / 2}" r="11" fill="#e0525c"/>${text(n.cx + n.w / 2, n.cy - n.h / 2 + 4, badges[n.id].toLocaleString('fa-IR'), 12, 'style="fill:#fff;font-weight:800"')}`;
      return s;
    };
    return `<svg viewBox="0 0 ${m.width} ${m.height}" width="${m.width}" height="${m.height}" direction="ltr" style="display:block;max-width:none">
      <defs><marker id="arw" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#26324b"/></marker></defs>
      ${m.lanes.map((l, i) => `<rect x="1" y="${l.y}" width="${m.width - 2}" height="${l.h}" fill="${i % 2 ? '#f6f8fd' : '#fdfdff'}" stroke="#9aa6c4"/>${text(55, l.y + l.h / 2 + 4, UNITS[l.unit], 12, 'style="font-weight:700"')}`).join('')}
      ${m.flows.map(f => {
        const [a, b] = f.points;
        const vertical = a[0] === b[0];
        return `<polyline points="${f.points.join(' ')}" fill="none" stroke="#26324b" stroke-width="1.6" marker-end="url(#arw)"/>${f.name ? text(vertical ? a[0] + 18 : a[0] + 16, vertical ? (a[1] + b[1]) / 2 : a[1] - 6, f.name) : ''}`;
      }).join('')}
      ${m.nodes.map(node).join('')}
    </svg>`;
  }

  const api = {UNITS, TYPES, REJECT, stepsOf, model, toXML, toSVG};
  if (typeof module !== 'undefined') module.exports = api; else root.BPMN = api;
})(this);
