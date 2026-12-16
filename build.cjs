const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const workDir = __dirname;
const rootDir = path.resolve(workDir, '..');
const outputsDir = path.join(rootDir, 'outputs');
const indexPath = path.join(workDir, 'index.html');

const html = fs.readFileSync(indexPath, 'utf8');

if (/%%[A-Z0-9_]+%%/.test(html)) {
  throw new Error('work/index.html still contains unresolved %%...%% template placeholders.');
}

const specMatch = html.match(/\/\* PROMPT_SPEC_START \*\/([\s\S]*?)\/\* PROMPT_SPEC_END \*\//);
if (!specMatch) {
  throw new Error('Could not locate PROMPT_SPEC block in work/index.html.');
}

const specSandbox = {};
vm.runInNewContext(specMatch[1] + '\nthis.__SPEC__ = PROMPT_SPEC;', specSandbox);
const spec = specSandbox.__SPEC__;

const txtHeader = [
  'วิธีใช้สำหรับผู้กรอก',
  'กรอกแทน [ ] เฉพาะข้อมูลที่ต้องการเผยแพร่ ช่องไหนไม่ใช้ให้เว้นว่าง ใส่ลิงก์ติดต่อจริงอย่างน้อยหนึ่งช่องทาง',
  'แต่ละผลงานให้ใส่ชื่อ สิ่งที่ทำเอง เครื่องมือ ผลลัพธ์ และรูปหรือลิงก์ถ้ามี เพิ่มผลงานได้โดยคัดลอกบรรทัดเดิม',
  'คัดลอกตั้งแต่คำว่า “สร้างเว็บไซต์” จนจบไฟล์ไปวางใน Canva AI / Canva Code แนบรูปจริงแยกต่างหากหรือใส่ภายหลัง',
  '',
  '──────── เริ่มคัดลอกด้านล่าง ────────',
  ''
].join('\n');

const templateBody = spec.sections
  .map(section => section.title + '\n' + section.fields.map(f => f.label + '  [ ]').join('\n'))
  .join('\n\n');

const fullTxt = (
  txtHeader +
  '\n' +
  spec.start +
  '\n\n' +
  templateBody +
  '\n\n' +
  spec.ending
).replace(/\r?\n/g, '\r\n');

fs.mkdirSync(outputsDir, { recursive: true });

const formOutPath = path.join(outputsDir, 'Portfolio-Form.html');
const txtOutPath = path.join(outputsDir, 'Portfolio-Prompt.txt');

fs.writeFileSync(formOutPath, html, 'utf8');
fs.writeFileSync(txtOutPath, '\ufeff' + fullTxt, 'utf8');

console.log('Built successfully:');
console.log(' - ' + formOutPath + ' (' + Buffer.byteLength(html, 'utf8') + ' bytes)');
console.log(' - ' + txtOutPath + ' (' + Buffer.byteLength('\ufeff' + fullTxt, 'utf8') + ' bytes)');
