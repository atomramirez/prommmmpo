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

// 1. Sync & static HTML/JS integrity checks
assert.equal(indexHtml, outHtml, 'outputs/Portfolio-Form.html must match work/index.html');
assert.equal(/%%[A-Z0-9_]+%%/.test(indexHtml), false, 'HTML must not contain unresolved %%...%% placeholders');
assert.equal(outTxtRaw.startsWith('\ufeff'), true, 'Portfolio-Prompt.txt must start with UTF-8 BOM');
assert.equal(outTxtRaw.includes('\r\n'), true, 'Portfolio-Prompt.txt must use CRLF line endings');

const scriptStart = indexHtml.indexOf('<script>');
const scriptEnd = indexHtml.lastIndexOf('</script>');
assert(scriptStart > 0 && scriptEnd > scriptStart, 'index.html must contain a <script> block');
const markupOnly = indexHtml.slice(0, scriptStart).replace(/<!--[\s\S]*?-->/g, '');
const scriptCode = indexHtml.slice(scriptStart + '<script>'.length, scriptEnd);

// Verify every el('...') ID referenced in JS actually exists in the uncommented HTML!
const htmlIds = new Set(Array.from(markupOnly.matchAll(/\bid="([^"]+)"/g), m => m[1]));
const referencedIds = new Set(Array.from(scriptCode.matchAll(/\bel\('([^']+)'\)/g), m => m[1]));
for (const id of referencedIds) {
  assert(htmlIds.has(id), 'Referenced DOM id #' + id + ' is missing (or commented out) in work/index.html!');
}

// Verify every non-dynamic data-key exists in the uncommented HTML
const htmlDataKeys = new Set(Array.from(markupOnly.matchAll(/\bdata-key="([^"]+)"/g), m => m[1]));

const outTxt = outTxtRaw.slice(1).replace(/\r\n/g, '\n');

// 2. Interactive DOM harness executing the real script end-to-end
function createMockDom() {
  const byId = new Map();
  const allElements = [];

  class MockClassList {
    constructor() { this.set = new Set(); }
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
      this.files = [];
      this.classList = new MockClassList();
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
      (this.listeners[type] || []).forEach(fn => fn({ target: this, preventDefault() {}, ...eventObj }));
    }
    click() {
      if (typeof this.onclick === 'function') return this.onclick();
    }
    focus() { this._focused = true; }
    select() { this._selected = true; }
    setSelectionRange(a, b) { this._selectionRange = [a, b]; }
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

  // Register every ID found in the real HTML
  const fieldKeyById = new Map(
    Array.from(markupOnly.matchAll(/<(?:input|textarea)\b[^>]*\bid="([^"]+)"[^>]*\bdata-key="([^"]+)"/g), m => [m[1], m[2]])
  );
  for (const id of htmlIds) {
    if (id === 'portfolioForm' || byId.has(id)) continue;
    const key = fieldKeyById.get(id);
    if (key) {
      form.appendChild(register('input', id, { dataset: { key } }));
    } else {
      body.appendChild(register('div', id));
    }
  }

  ['home', 'about', 'work', 'contact', 'style'].forEach(sec => {
    body.appendChild(register('span', '', { dataset: { count: sec } }));
    body.appendChild(register('a', '', { className: 'nav-pill', dataset: { nav: 'sec-' + sec } }));
  });
  body.appendChild(register('a', '', { className: 'nav-pill', dataset: { nav: 'sec-output' } }));

  const downloads = [];
  let copiedText = '';
  let clipboardMode = 'ok'; // 'ok' | 'reject' | 'missing'
  const timers = new Map();
  let nextTimerId = 1;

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

  let lastBlobData = null;
  class MockBlob {
    constructor(parts, opts) { this.parts = parts; this.opts = opts; lastBlobData = parts.join(''); }
  }

  class MockFileReader {
    readAsText(file) {
      this.result = file._content;
      if (typeof this.onload === 'function') this.onload();
    }
  }

  const sandbox = {
    document,
    window,
    get navigator() {
      if (clipboardMode === 'missing') return {};
      return {
        clipboard: {
          writeText: async txt => {
            if (clipboardMode === 'reject') throw new Error('denied');
            copiedText = txt;
          }
        }
      };
    },
    URL: {
      createObjectURL: () => 'blob:mock-url',
      revokeObjectURL: () => {}
    },
    Blob: MockBlob,
    FileReader: MockFileReader,
    setTimeout: (fn) => {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: id => { timers.delete(id); },
    console
  };

  vm.runInNewContext(scriptCode, sandbox);

  return {
    api: window.__PORTFOLIO_STUDIO__,
    byId,
    downloads,
    getCopied: () => copiedText,
    setClipboardMode: m => { clipboardMode = m; },
    getLastBlob: () => lastBlobData,
    flushTimers: () => {
      const pending = Array.from(timers.entries());
      timers.clear();
      pending.forEach(([, fn]) => fn());
    }
  };
}

async function runTests() {
  const ctx = createMockDom();
  const { api, byId } = ctx;

  // Verify PROMPT_SPEC parity with HTML fields & Portfolio-Prompt.txt
  assert.equal(api.PROMPT_SPEC.sections.length, 5);
  for (const sec of api.PROMPT_SPEC.sections) {
    for (const f of sec.fields) {
      if (!f.dynamic) {
        assert(htmlDataKeys.has(f.key), 'Missing [data-key="' + f.key + '"] in work/index.html');
      }
    }
  }
  const specFieldCount = api.PROMPT_SPEC.sections.reduce((n, s) => n + s.fields.length, 0);
  const txtSlotCount = (outTxt.slice(outTxt.indexOf('ส่วนที่ 1')).match(/\[ \]/g) || []).length;
  assert.equal(specFieldCount, txtSlotCount, 'Field count in PROMPT_SPEC must match [ ] slots in .txt');
  assert.equal(outTxt.endsWith(api.PROMPT_SPEC.ending), true);

  // Initial empty state
  const emptyPrompt = api.generateFullPrompt();
  assert.equal(emptyPrompt.startsWith(api.PROMPT_SPEC.start), true);
  assert.equal(emptyPrompt.endsWith(api.PROMPT_SPEC.ending), true);
  assert.equal(emptyPrompt.includes('ส่วนที่ 1'), false);
  assert.equal(api.getWorks().length, 2);
  assert.equal(byId.get('readinessFill').style.width, '0%');

  // Test portrait & program quick chips
  byId.get('portraitChips').children[0].click();
  assert.equal(byId.get('f-portrait').value, 'รูปชุดนักเรียนสุภาพ ชิดขวา');
  byId.get('programChips').children[0].click();
  assert.equal(byId.get('f-program').value, 'วิทย์–คณิต');

  // Test contact quick-template chips
  byId.get('contactChips').children[0].click();
  assert.equal(byId.get('f-other-contact').value, 'GitHub: https://github.com/');

  // Test Instagram @handle with dot auto-fix
  byId.get('f-fullname').value = 'ชื่อ ทดสอบ';
  byId.get('f-instagram').value = '@nattapon.frames';
  api.syncAll();
  const fixBtn = byId.get('hint-instagram').children.find(c => c.tagName === 'BUTTON');
  assert.ok(fixBtn);
  fixBtn.click();
  assert.equal(byId.get('f-instagram').value, 'https://instagram.com/nattapon.frames');

  // Test Skill chip toggle (add then remove)
  const firstSkillChip = byId.get('skillChips').children[0];
  firstSkillChip.click();
  assert.equal(byId.get('f-skills').value, 'Canva');
  firstSkillChip.click();
  assert.equal(byId.get('f-skills').value, '');

  // Test Theme preset stays active after adding extra effect chip
  const cyberCard = byId.get('presetGrid').children.find(c => c.dataset.presetId === 'cyber');
  cyberCard.click();
  assert.equal(byId.get('f-colors').value.includes('#00F5A0'), true);
  byId.get('effectChips').children[0].click();
  assert.equal(byId.get('f-mood').value.includes('วงแหวนแสงสามมิติ'), true);
  assert.equal(cyberCard.classList.contains('is-active'), true, 'Preset remains active when adding effect chip');

  // Test dynamic work items: add, fill, reorder (promote #2 -> #1), remove with undo
  api.addWork();
  assert.equal(api.getWorks().length, 3);
  api.getWorks()[1].title = 'โปรเจกต์ A';
  api.getWorks()[1].tools = 'Figma';
  api.getWorks()[2].title = 'โปรเจกต์ B';
  api.getWorks()[2].result = 'ชนะประกวด';
  api.moveWork(2, 0); // Promote โปรเจกต์ B to #1 Featured!
  assert.equal(api.getWorks()[0].title, 'โปรเจกต์ B');

  const generated = api.generateFullPrompt();
  assert.equal(generated.includes('ผลงานหรือกิจกรรมที่ 1 — ชื่อ: โปรเจกต์ B | ผลลัพธ์: ชนะประกวด'), true);
  assert.equal(generated.includes('ผลงานหรือกิจกรรมที่ 2 — ชื่อ: โปรเจกต์ A | เครื่องมือ: Figma'), true);
  assert.equal(byId.get('readinessFill').style.width, '100%');

  // Remove filled work item -> undo restores it!
  api.removeWork(0);
  assert.equal(api.getWorks().length, 2);
  assert.equal(byId.get('toastUndo').hidden, false);
  byId.get('toastUndo').click();
  assert.equal(api.getWorks().length, 3);
  assert.equal(api.getWorks()[0].title, 'โปรเจกต์ B');

  // Test Live Visual Mini-Preview tab (including XSS safety via textContent)
  byId.get('f-slogan').value = '<script>alert(1)</script>';
  api.syncAll();
  byId.get('tabVisual').click();
  assert.equal(byId.get('preview').hidden, true);
  assert.equal(byId.get('visualPreview').hidden, false);
  assert.equal(byId.get('vpCanvas').children.length >= 3, true);
  assert.equal(byId.get('vpCanvas').style.background, '#07070C');

  // Test rapid double-click on Copy button resets back to exact default label
  await byId.get('btnCopy').click();
  await byId.get('btnCopy').click();
  assert.equal(ctx.getCopied(), generated.replace('ชื่อ–นามสกุลที่ต้องการแสดง — ชื่อ ทดสอบ\n', 'ชื่อ–นามสกุลที่ต้องการแสดง — ชื่อ ทดสอบ\nคำทักทายหรือสโลแกน — <script>alert(1)</script>\n'));
  ctx.flushTimers();
  assert.equal(byId.get('btnCopy').textContent, 'คัดลอก Prompt ทั้งหมด');

  // Test Copy fallback when navigator.clipboard is missing (e.g. file://)
  ctx.setClipboardMode('missing');
  byId.get('tabVisual').click();
  await byId.get('btnCopy').click();
  assert.equal(byId.get('preview').hidden, false, 'Fallback switches back to text preview');
  assert.equal(byId.get('preview')._selected, true);
  assert.equal(byId.get('tabFull').getAttribute('aria-selected'), 'true');
  ctx.setClipboardMode('ok');

  // Test Export TXT & Export/Import Draft JSON
  byId.get('btnSave').click();
  assert.equal(ctx.downloads[0].download, 'Portfolio-Prompt-ชื่อ-ทดสอบ.txt');
  assert.equal(ctx.getLastBlob().startsWith('\ufeff'), true);

  byId.get('btnExportDraft').click();
  assert.equal(ctx.downloads[1].download, 'Portfolio-Draft-ชื่อ-ทดสอบ.json');
  const exportedJson = ctx.getLastBlob();

  byId.get('btnClear').click();
  assert.equal(byId.get('f-fullname').value, '');

  const draftInput = byId.get('draftFileInput');
  draftInput.files = [{ name: 'draft.json', _content: exportedJson }];
  draftInput.dispatchEvent('change');
  assert.equal(byId.get('f-fullname').value, 'ชื่อ ทดสอบ');
  assert.equal(api.getWorks()[0].title, 'โปรเจกต์ B');

  // Invalid draft JSON does not crash
  draftInput.files = [{ name: 'bad.json', _content: '{not-valid-json' }];
  draftInput.dispatchEvent('change');
  assert.equal(byId.get('status').textContent.includes('ไม่ถูกต้อง'), true);

  // Sample data + Clear + Undo
  byId.get('btnSample').click();
  assert.equal(byId.get('f-fullname').value, 'ณัฐพล วัฒนกุล');
  assert.equal(api.getWorks().length, 3);
  byId.get('btnClear').click();
  assert.equal(byId.get('f-fullname').value, '');
  byId.get('toastUndo').click();
  assert.equal(byId.get('f-fullname').value, 'ณัฐพล วัฒนกุล');

  console.log('ALL TESTS PASSED: HTML ID integrity, sync, BOM/CRLF, dynamic works & reorder, presets, all chips, visual preview, copy/fallback/rapid-click, TXT & JSON draft export/import, sample & undo.');
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
