const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const workDir = __dirname;
const rootDir = path.resolve(workDir, '..');
const indexPath = path.join(workDir, 'index.html');
const formOutPath = path.join(rootDir, 'outputs', 'Portfolio-Form.html');
const txtOutPath = path.join(rootDir, 'outputs', 'Portfolio-Prompt.txt');

const indexHtml = fs.readFileSync(indexPath, 'utf8');
const outHtml = fs.readFileSync(formOutPath, 'utf8');
const outTxtRaw = fs.readFileSync(txtOutPath, 'utf8');

// 1. Sync & integrity checks
assert.equal(indexHtml, outHtml, 'outputs/Portfolio-Form.html must match work/index.html');
assert.equal(/%%[A-Z0-9_]+%%/.test(indexHtml), false, 'HTML must not contain unresolved %%...%% placeholders');
assert.equal(outTxtRaw.startsWith('\ufeff'), true, 'Portfolio-Prompt.txt must start with UTF-8 BOM');
assert.equal(outTxtRaw.includes('\r\n'), true, 'Portfolio-Prompt.txt must use CRLF line endings');

const outTxt = outTxtRaw.slice(1).replace(/\r\n/g, '\n');

// 2. Minimal DOM harness to execute the real app script end-to-end
function createMockDom() {
  const byId = new Map();
  const allElements = [];

  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    add(...cls) { cls.forEach(c => this.set.add(c)); }
    remove(...cls) { cls.forEach(c => this.set.delete(c)); }
    toggle(c, force) {
      if (force === undefined) {
        if (this.set.has(c)) { this.set.delete(c); return false; }
        this.set.add(c); return true;
      }
      if (force) this.set.add(c); else this.set.delete(c);
      return Boolean(force);
    }
    contains(c) { return this.set.has(c); }
  }

  class MockElement {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.id = '';
      this.className = '';
      this.dataset = {};
      this.attributes = {};
      this.style = {};
      this.children = [];
      this.listeners = {};
      this.value = '';
      this.textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.onclick = null;
      this.classList = new MockClassList(this);
      allElements.push(this);
    }
    set innerHTML(val) {
      if (val === '') this.children = [];
      this._innerHTML = val;
    }
    get innerHTML() { return this._innerHTML || ''; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; }
    remove() {
      if (this.parentNode) {
        this.parentNode.children = this.parentNode.children.filter(c => c !== this);
      }
    }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return this.attributes[k]; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    dispatchEvent(type, eventObj = {}) {
      (this.listeners[type] || []).forEach(fn => fn({ target: this, ...eventObj }));
    }
    click() {
      if (typeof this.onclick === 'function') return this.onclick();
    }
    focus() { this._focused = true; }
    select() { this._selected = true; }
    scrollIntoView() {}
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      const results = [];
      const walk = node => {
        for (const ch of node.children) {
          if (matchesSelector(ch, sel)) results.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return results;
    }
  }

  function matchesSelector(el, sel) {
    if (sel.startsWith('.')) {
      const m = sel.match(/^\.([a-z0-9_-]+)(?:\[data-([a-z0-9_-]+)\])?$/i);
      if (m) {
        const clsOk = el.className.split(/\s+/).includes(m[1]) || el.classList.contains(m[1]);
        if (!clsOk) return false;
        if (m[2]) return el.dataset[m[2]] !== undefined;
        return true;
      }
    }
    const attrEq = sel.match(/^\[data-([a-z0-9_-]+)="([^"]+)"\]$/i);
    if (attrEq) return el.dataset[attrEq[1]] === attrEq[2];
    const attrHas = sel.match(/^\[data-([a-z0-9_-]+)\]$/i);
    if (attrHas) return el.dataset[attrHas[1]] !== undefined;
    if (/^[a-z]+$/i.test(sel)) return el.tagName === sel.toUpperCase();
    return false;
  }

  function register(tag, id, extra = {}) {
    const el = new MockElement(tag);
    if (id) { el.id = id; byId.set(id, el); }
    Object.assign(el, extra);
    if (extra.dataset) el.dataset = { ...extra.dataset };
    return el;
  }

  const body = register('body', '');
  const form = register('form', 'portfolioForm');
  body.appendChild(form);

  // Register static UI controls & inputs matching work/index.html
  [
    'progressBadge', 'scrollBar', 'heroOrb', 'guidePanel', 'workList', 'workLimitNote',
    'skillChips', 'effectChips', 'langChips', 'presetGrid', 'readinessBar',
    'ready-name', 'ready-work', 'ready-contact', 'status', 'previewBox', 'previewStats',
    'preview', 'toast', 'toastText', 'toastUndo', 'sec-home', 'sec-about', 'sec-work',
    'sec-contact', 'sec-style', 'sec-output', 'hint-email', 'hint-instagram', 'hint-facebook'
  ].forEach(id => body.appendChild(register('div', id)));

  [
    'btnStart', 'btnSample', 'btnGuide', 'btnClear', 'btnAddWork',
    'tabFull', 'tabData', 'btnTogglePreview', 'btnCopy', 'btnSave'
  ].forEach(id => body.appendChild(register('button', id)));

  const fieldSpecs = [
    ['f-fullname', 'fullname'], ['f-nickname', 'nickname'], ['f-slogan', 'slogan'], ['f-portrait', 'portrait'],
    ['f-school', 'school'], ['f-program', 'program'], ['f-interests', 'interests'], ['f-goals', 'goals'],
    ['f-skills', 'skills'], ['f-awards', 'awards'],
    ['f-email', 'email'], ['f-instagram', 'instagram'], ['f-facebook', 'facebook'], ['f-other-contact', 'otherContact'],
    ['f-colors', 'colors'], ['f-language', 'language'], ['f-mood', 'mood'], ['f-extra', 'extra']
  ];
  fieldSpecs.forEach(([id, key]) => {
    form.appendChild(register('input', id, { dataset: { key } }));
  });

  ['home', 'about', 'work', 'contact', 'style'].forEach(sec => {
    body.appendChild(register('span', '', { dataset: { count: sec } }));
    body.appendChild(register('a', '', { className: 'nav-pill', dataset: { nav: 'sec-' + sec } }));
  });

  const downloads = [];
  let copiedText = '';
  let failClipboard = false;

  const document = {
    body,
    documentElement: { scrollHeight: 2000, clientHeight: 800 },
    getElementById: id => byId.get(id) || null,
    createElement: tag => {
      const el = new MockElement(tag);
      if (tag === 'a') {
        el.click = () => downloads.push({ href: el.href, download: el.download });
      }
      return el;
    },
    querySelector: sel => allElements.find(el => matchesSelector(el, sel)) || null,
    querySelectorAll: sel => allElements.filter(el => matchesSelector(el, sel)),
    addEventListener: () => {},
    execCommand: () => true
  };

  const window = {
    scrollY: 0,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: () => {},
    matchMedia: () => ({ matches: false })
  };

  let blobData = null;
  class MockBlob {
    constructor(parts, opts) { this.parts = parts; this.opts = opts; blobData = parts.join(''); }
  }

  const sandbox = {
    document,
    window,
    navigator: {
      clipboard: {
        writeText: async txt => {
          if (failClipboard) throw new Error('denied');
          copiedText = txt;
        }
      }
    },
    URL: {
      createObjectURL: () => 'blob:mock-url',
      revokeObjectURL: () => {}
    },
    Blob: MockBlob,
    setTimeout: fn => { fn; return 1; },
    clearTimeout: () => {},
    console
  };

  const script = indexHtml.split('<script>')[1].split('</script>')[0];
  vm.runInNewContext(script, sandbox);

  return {
    api: window.__PORTFOLIO_STUDIO__,
    byId,
    downloads,
    getCopied: () => copiedText,
    setFailClipboard: v => { failClipboard = v; },
    getBlobData: () => blobData
  };
}

async function runTests() {
  const ctx = createMockDom();
  const { api, byId } = ctx;

  // Check PROMPT_SPEC parity with Portfolio-Prompt.txt
  assert.equal(api.PROMPT_SPEC.sections.length, 5);
  const specFieldCount = api.PROMPT_SPEC.sections.reduce((n, s) => n + s.fields.length, 0);
  const txtSlotCount = (outTxt.slice(outTxt.indexOf('ส่วนที่ 1')).match(/\[ \]/g) || []).length;
  assert.equal(specFieldCount, txtSlotCount, 'Field count in PROMPT_SPEC must match [ ] slots in .txt');
  assert.equal(
    outTxt.endsWith(api.PROMPT_SPEC.ending),
    true,
    'Portfolio-Prompt.txt must end with exact Canva AI design instructions'
  );

  // Initial empty state omits all blank fields
  const emptyPrompt = api.generateFullPrompt();
  assert.equal(emptyPrompt.startsWith(api.PROMPT_SPEC.start), true);
  assert.equal(emptyPrompt.endsWith(api.PROMPT_SPEC.ending), true);
  assert.equal(emptyPrompt.includes('ส่วนที่ 1'), false);
  assert.equal(api.getWorks().length, 2, 'Starts with 2 work item cards');

  // Fill fields + test Instagram @handle auto-fix (including handle with dots!)
  byId.get('f-fullname').value = 'ชื่อ ทดสอบ';
  byId.get('f-instagram').value = '@nattapon.frames';
  api.syncAll();
  const igHint = byId.get('hint-instagram');
  assert.equal(igHint.className.includes('warn'), true, 'Missing https:// shows warning');
  const fixBtn = igHint.children.find(c => c.tagName === 'BUTTON');
  assert.ok(fixBtn, 'Auto-fix button should be present');
  fixBtn.click();
  assert.equal(
    byId.get('f-instagram').value,
    'https://instagram.com/nattapon.frames',
    '@handle with dot must resolve to instagram.com/<handle>'
  );

  // Test Skill chip toggle (add then remove)
  const firstSkillChip = byId.get('skillChips').children[0];
  firstSkillChip.click();
  assert.equal(byId.get('f-skills').value, 'Canva');
  firstSkillChip.click();
  assert.equal(byId.get('f-skills').value, '');

  // Test Theme Preset selection & Effect chip consistency
  const cyberCard = byId.get('presetGrid').children.find(c => c.dataset.presetId === 'cyber');
  cyberCard.click();
  assert.equal(byId.get('f-colors').value.includes('#00F5A0'), true);
  const effectChip = byId.get('effectChips').children[0];
  effectChip.click();
  assert.equal(byId.get('f-mood').value.includes('วงแหวนแสงสามมิติ'), true);
  effectChip.click();
  assert.equal(byId.get('f-mood').value.includes('วงแหวนแสงสามมิติ'), false);

  // Test dynamic work items + renumbering when item 1 is blank & item 2, 3 filled
  api.addWork();
  assert.equal(api.getWorks().length, 3);
  api.getWorks()[1].title = 'โปรเจกต์ A';
  api.getWorks()[1].tools = 'Figma';
  api.getWorks()[2].title = 'โปรเจกต์ B';
  api.getWorks()[2].result = 'ชนะประกวด';
  api.syncAll();

  const generated = api.generateFullPrompt();
  assert.equal(generated.includes('ชื่อ–นามสกุลที่ต้องการแสดง — ชื่อ ทดสอบ'), true);
  assert.equal(generated.includes('Instagram — https://instagram.com/nattapon.frames'), true);
  assert.equal(generated.includes('ผลงานหรือกิจกรรมที่ 1 — ชื่อ: โปรเจกต์ A | เครื่องมือ: Figma'), true);
  assert.equal(generated.includes('ผลงานหรือกิจกรรมที่ 2 — ชื่อ: โปรเจกต์ B | ผลลัพธ์: ชนะประกวด'), true);
  assert.equal(generated.includes('LINE หรือช่องทางอื่น —'), false, 'Empty fields must be omitted');

  // Test Copy handler (Clipboard API)
  await byId.get('btnCopy').click();
  assert.equal(ctx.getCopied(), generated);

  // Test Copy fallback when Clipboard API rejects
  ctx.setFailClipboard(true);
  await byId.get('btnCopy').click();
  assert.equal(byId.get('preview')._selected, true, 'Fallback selects preview textarea');
  ctx.setFailClipboard(false);

  // Test Download handler
  byId.get('btnSave').click();
  assert.equal(ctx.downloads.length, 1);
  assert.equal(ctx.downloads[0].download, 'Portfolio-Prompt-ชื่อ-ทดสอบ.txt');
  assert.equal(ctx.getBlobData().startsWith('\ufeff'), true);
  assert.equal(ctx.getBlobData().includes('\r\n'), true);

  // Test Sample Data + Clear + Undo
  byId.get('btnSample').click();
  assert.equal(byId.get('f-fullname').value, 'ณัฐพล วัฒนกุล');
  assert.equal(api.getWorks().length, 3);

  byId.get('btnClear').click();
  assert.equal(byId.get('f-fullname').value, '');
  assert.equal(api.getWorks().length, 2);

  byId.get('toastUndo').click();
  assert.equal(byId.get('f-fullname').value, 'ณัฐพล วัฒนกุล');
  assert.equal(api.getWorks().length, 3);

  // Test Preview tabs
  byId.get('tabData').click();
  assert.equal(byId.get('preview').value.includes('คำสั่งออกแบบสำหรับ Canva AI'), false);
  byId.get('tabFull').click();
  assert.equal(byId.get('preview').value.includes('คำสั่งออกแบบสำหรับ Canva AI'), true);

  console.log('ALL TESTS PASSED: sync, BOM/CRLF, dynamic works, presets, chips, URL autofix, copy/fallback, download, sample & undo.');
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
