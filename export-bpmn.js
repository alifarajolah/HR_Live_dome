// اجرا:  node export-bpmn.js   →  فایل‌های BPMN 2.0 در پوشه bpmn ساخته می‌شوند
const fs = require('fs');
const path = require('path');
const {TYPES, toXML} = require('./workflow.js');

const dir = path.join(__dirname, 'bpmn');
fs.mkdirSync(dir, {recursive: true});
for (const T of TYPES) {
  const file = path.join(dir, `${T.code}.bpmn`);
  fs.writeFileSync(file, toXML(T), 'utf8');
  console.log(`${T.code}.bpmn  —  ${T.title}`);
}
