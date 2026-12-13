// つくる画面（かんたん・ふつう・じゆう）
import { STAMPS, renderStrokes } from './shapes.js';
import { MUSIC } from './music.js';
import { ENTERS, MOTIONS, LENS } from './show-data.js';

export const LEVELS = {
  kantan: { name: '★ かんたん', tabs: ['stamp'], max: 5, music: false, reorder: false, settings: false },
  futsu: { name: '★★ ふつう', tabs: ['stamp', 'text'], max: 6, music: true, reorder: true, settings: false },
  jiyu: { name: '★★★ じゆう', tabs: ['stamp', 'text', 'draw'], max: 8, music: true, reorder: true, settings: true },
  // てがき：えを1まい かいて ショー。2まいめも かける（いまの ペン か、ほそい ペン）
  tegaki: { name: '✏️ てがき', tabs: ['draw'], max: 2, music: true, reorder: false, settings: false, pen: true, auto: true, empty: '1まいめの えは ここに ならびます' },
};
const TAB_NAMES = { stamp: '⭐ スタンプ', text: '🔤 もじ', draw: '✏️ かく' };
const COLORS = ['#ff4b4b', '#ff9a3a', '#ffe14a', '#5fe07a', '#4fd8ff', '#4f7bff', '#b06bff', '#ff6fb5', '#ffffff'];
const STROKE_W = 0.045, THIN_W = 0.02;

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Editor {
  constructor({ onPlay, onBack }) {
    this.onPlay = onPlay; this.onBack = onBack;
    this.draft = { strokes: [], color: COLORS[2] };
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('droneshow.')) localStorage.removeItem(k); } catch (e) {}   // 以前の版が残したデータを消す
    $('backBtn').addEventListener('click', () => this.onBack());
    $('playBtn').addEventListener('click', () => { const a = this.playItems(); if (a.length) this.onPlay(a, this.st.music); });
  }

  // ショーにするもの（てがきモードは、いま かいている えも ふくめる）
  drawItem() {
    const d = this.draft;
    return { enter: 'auto', motion: 'auto', len: 'normal', shape: { kind: 'draw', strokes: d.strokes.map((s) => ({ ...s, pts: s.pts.map((q) => [+q[0].toFixed(3), +q[1].toFixed(3)]) })) } };
  }
  playItems() {
    const a = this.st.items.slice();
    if (this.cfg.auto && this.draft.strokes.length) a.push(this.drawItem());
    return a;
  }
  updatePlay() { $('playBtn').disabled = this.playItems().length === 0; }

  open(level) {
    this.level = level; this.cfg = LEVELS[level];
    this.st = { items: [], music: 'wakuwaku' };
    this.draft = { strokes: [], color: COLORS[2] };
    this.tab = this.cfg.tabs[0];
    this.sel = -1;
    $('levelName').textContent = this.cfg.name;
    this.render();
  }

  // ---------- 保存はしない（新しく始めるときは、前のデータが残らない） ----------
  save() {}

  // ---------- 表示 ----------
  render() {
    this.renderMusic(); this.renderTabs(); this.renderPanel(); this.renderStrip(); this.renderSettings();
    this.updatePlay();
  }

  renderMusic() {
    const row = $('musicRow'); row.innerHTML = '';
    if (!this.cfg.music) { row.classList.add('hidden'); return; }
    row.classList.remove('hidden');
    row.append(el('span', 'label', '🎵 きょく'));
    for (const m of MUSIC) {
      const b = el('button', 'chip' + (this.st.music === m.id ? ' on' : ''), `${m.icon} ${m.label}`);
      b.addEventListener('click', () => { this.st.music = m.id; this.save(); this.renderMusic(); });
      row.append(b);
    }
  }

  renderTabs() {
    const t = $('tabs'); t.innerHTML = '';
    if (this.cfg.tabs.length < 2) { t.classList.add('hidden'); return; }
    t.classList.remove('hidden');
    for (const id of this.cfg.tabs) {
      const b = el('button', 'tab' + (this.tab === id ? ' on' : ''), TAB_NAMES[id]);
      b.addEventListener('click', () => { this.tab = id; this.renderTabs(); this.renderPanel(); this.renderSettings(); });
      t.append(b);
    }
  }

  isFull() { return this.st.items.length >= this.cfg.max; }

  add(item) {
    if (this.isFull()) return;
    this.st.items.push({ enter: 'auto', motion: 'auto', len: 'normal', ...item });
    this.sel = this.cfg.reorder ? this.st.items.length - 1 : -1;
    this.save(); this.render();
    const s = $('strip'); s.scrollLeft = s.scrollWidth;
  }

  renderPanel() {
    const p = $('panel'); p.innerHTML = '';
    if (this.isFull()) p.append(el('p', 'full', `いっぱい！（${this.cfg.max}こ まで）`));
    if (this.tab === 'stamp') {
      const g = el('div', 'stampGrid');
      for (const s of STAMPS) {
        const b = el('button', 'stamp', `<span class="ic">${s.icon}</span><span class="lb">${s.label}</span>`);
        b.disabled = this.isFull();
        b.addEventListener('click', () => this.add({ shape: { kind: 'stamp', id: s.id } }));
        g.append(b);
      }
      p.append(g);
    } else if (this.tab === 'text') {
      const box = el('div', 'textBox');
      const inp = el('input'); inp.type = 'text'; inp.maxLength = 8; inp.placeholder = 'ここに もじ'; inp.enterKeyHint = 'done';
      const add = el('button', 'addBtn', '＋ いれる');
      const go = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } inp.blur(); this.add({ shape: { kind: 'text', text: v } }); };
      add.addEventListener('click', go);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) go(); });
      add.disabled = this.isFull();
      box.append(inp, el('p', 'hint', '8もじ まで（すくないほうが 大きく きれいに みえます）'), add);
      p.append(box);
    } else if (this.tab === 'draw') {
      this.renderDraw(p);
    }
  }

  // ---------- おえかき ----------
  renderDraw(p) {
    const wrap = el('div', 'drawWrap');
    const pad = el('div', 'drawPad'), cv = el('canvas');
    pad.append(cv);
    const tools = el('div', 'drawTools');
    const colors = el('div', 'colors');
    const d = this.draft;
    const redraw = () => {
      const r = cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = Math.max(10, Math.round(r.width * dpr));
      if (cv.width !== size) { cv.width = size; cv.height = size; }
      const g = cv.getContext('2d'); g.clearRect(0, 0, size, size);
      renderStrokes(g, d.strokes, size, true);
    };
    for (const c of COLORS) {
      const b = el('button', 'color' + (d.color === c ? ' on' : '')); b.style.background = c; b.setAttribute('aria-label', 'いろ');
      b.addEventListener('click', () => { d.color = c; colors.querySelectorAll('.color').forEach((x) => x.classList.remove('on')); b.classList.add('on'); });
      colors.append(b);
    }
    const undo = el('button', 'chip', '↩ もどす'), clear = el('button', 'chip', '🗑 ぜんぶけす');
    const add = el('button', 'addBtn', this.cfg.auto ? '＋ 2まいめを かく' : '＋ いれる');
    const pen = el('div', 'pen');
    undo.addEventListener('click', () => { d.strokes.pop(); redraw(); this.updatePlay(); refresh(); });
    clear.addEventListener('click', () => { d.strokes = []; redraw(); this.updatePlay(); refresh(); });
    add.addEventListener('click', () => {
      if (!d.strokes.length) return;
      this.add(this.drawItem());
      d.strokes = [];
    });
    const refresh = () => { add.disabled = this.cfg.auto ? this.st.items.length >= 1 || !d.strokes.length : this.isFull(); };
    refresh();
    if (this.cfg.pen) {                                   // ペンの ふとさ（いまの ふとさ / ほそい）
      pen.append(el('span', 'label', 'ふとさ'));
      for (const [id, label] of [['normal', 'ふつう'], ['thin', 'ほそい']]) {
        const b = el('button', 'chip' + ((d.thin ? 'thin' : 'normal') === id ? ' on' : ''), label);
        b.addEventListener('click', () => { d.thin = id === 'thin'; pen.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b)); });
        pen.append(b);
      }
      tools.append(colors, pen, undo, clear, add);
    } else tools.append(colors, undo, clear, add);
    wrap.append(pad, tools);
    p.append(wrap);

    let cur = null;
    const pt = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); cv.setPointerCapture(e.pointerId);
      cur = { color: d.color, w: d.thin ? THIN_W : STROKE_W, pts: [pt(e)] }; d.strokes.push(cur); redraw(); this.updatePlay(); refresh();
    });
    cv.addEventListener('pointermove', (e) => {
      if (!cur) return;
      const q = pt(e), l = cur.pts[cur.pts.length - 1];
      if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.006) { cur.pts.push(q); redraw(); }
    });
    const end = () => { cur = null; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    requestAnimationFrame(redraw);
    if (this.ro) this.ro.disconnect();
    this.ro = new ResizeObserver(redraw); this.ro.observe(pad);
  }

  // ---------- ならび ----------
  renderStrip() {
    const s = $('strip'); s.innerHTML = '';
    if (!this.st.items.length) s.append(el('div', 'empty', this.cfg.empty || '⬆ えらんだ ものが ここに ならびます'));
    this.st.items.forEach((it, i) => {
      if (i) s.append(el('span', 'arrow', '▶'));
      const c = el('button', 'card' + (this.sel === i ? ' on' : ''));
      c.append(el('span', 'num', String(i + 1)));
      const sh = it.shape;
      if (sh.kind === 'stamp') { const st = STAMPS.find((x) => x.id === sh.id); c.append(el('span', 'ic', st ? st.icon : '？')); }
      else if (sh.kind === 'text') c.append(el('span', 'tx', esc(sh.text)));
      else {
        const t = document.createElement('canvas'); t.width = t.height = 160;
        renderStrokes(t.getContext('2d'), sh.strokes, 160, true);
        const img = el('img'); img.src = t.toDataURL(); img.alt = 'え'; c.append(img);
      }
      if (this.cfg.reorder) this.enableDrag(c, i);
      c.addEventListener('click', () => {
        if (this.justDragged) return;
        this.sel = this.sel === i ? -1 : i;
        this.renderStrip(); this.renderSettings();
      });
      s.append(c);
    });
    const tools = $('stripTools'); tools.innerHTML = '';
    if (this.sel < 0 || this.sel >= this.st.items.length) return;
    const i = this.sel;
    const mk = (label, fn, dis) => { const b = el('button', 'chip', label); b.disabled = !!dis; b.addEventListener('click', fn); tools.append(b); };
    if (this.cfg.reorder) {
      mk('◀ まえへ', () => this.move(i, -1), i === 0);
      mk('うしろへ ▶', () => this.move(i, 1), i === this.st.items.length - 1);
    }
    mk('🗑 けす', () => { this.st.items.splice(i, 1); this.sel = -1; this.save(); this.render(); });
  }

  // カードをドラッグして順番を入れかえる（タッチは少し長押ししてから。ふつうにスワイプすると、ならびがスクロールする）
  enableDrag(c, i) {
    const strip = $('strip');
    c.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      const sx = e.clientX, sl = strip.scrollLeft, id = e.pointerId, touch = e.pointerType !== 'mouse';
      let on = false, to = i, timer = null, last = sx;
      const cards = () => [...strip.querySelectorAll('.card')];
      const begin = () => {
        on = true; clearTimeout(timer);
        try { c.setPointerCapture(id); } catch (err) {}
        c.classList.add('drag'); if (navigator.vibrate) navigator.vibrate(8);
      };
      const place = (x) => {
        last = x;
        c.style.transform = `translateX(${x - sx + (strip.scrollLeft - sl)}px) scale(1.08)`;
        const others = cards().filter((k) => k !== c);
        to = others.filter((k) => { const r = k.getBoundingClientRect(); return r.left + r.width / 2 < x; }).length;
        cards().forEach((k) => k.classList.remove('over'));
        const o = others[Math.min(to, others.length - 1)];
        if (o) o.classList.add(to >= others.length ? 'overR' : 'over');
        const r = strip.getBoundingClientRect();                  // はしにきたら、ならびを自動でスクロール
        if (x < r.left + 40) strip.scrollLeft -= 10; else if (x > r.right - 40) strip.scrollLeft += 10;
      };
      const mv = (ev) => {
        if (ev.pointerId !== id) return;
        if (!on) { if (!touch && Math.abs(ev.clientX - sx) > 6) begin(); else if (touch && Math.abs(ev.clientX - sx) > 10) cancel(); }
        if (on) { ev.preventDefault(); place(ev.clientX); }
      };
      const tm = (ev) => { if (on) ev.preventDefault(); };
      const cancel = () => { clearTimeout(timer); cleanup(); };
      const cleanup = () => { c.removeEventListener('pointermove', mv); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', cancel); c.removeEventListener('touchmove', tm); };
      const up = (ev) => {
        if (ev.pointerId !== id) return;
        clearTimeout(timer); cleanup();
        if (!on) return;
        this.justDragged = true; setTimeout(() => { this.justDragged = false; }, 60);
        const a = this.st.items, [it] = a.splice(i, 1); a.splice(Math.min(to, a.length), 0, it);
        this.sel = Math.min(to, a.length - 1); this.save(); this.renderStrip(); this.renderSettings();
      };
      c.addEventListener('pointermove', mv); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', cancel);
      c.addEventListener('touchmove', tm, { passive: false });
      if (touch) timer = setTimeout(begin, 280);
    });
  }

  move(i, d) {
    const a = this.st.items, j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]]; this.sel = j; this.save(); this.renderStrip(); this.renderSettings();
  }

  // ---------- じゆう：ひとつずつの設定 ----------
  renderSettings() {
    const box = $('settings'); box.innerHTML = '';
    if (!this.cfg.settings || this.tab === 'draw' || this.sel < 0 || this.sel >= this.st.items.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const it = this.st.items[this.sel];
    const group = (label, list, key, disabledNote) => {
      const row = el('div', 'row'); row.append(el('span', 'label', label));
      if (disabledNote) { row.append(el('span', 'label', disabledNote)); box.append(row); return; }
      for (const o of list) {
        const b = el('button', 'chip' + ((it[key] || list[0].id) === o.id ? ' on' : ''), o.label);
        b.addEventListener('click', () => { it[key] = o.id; this.save(); this.renderSettings(); });
        row.append(b);
      }
      box.append(row);
    };
    group(`${this.sel + 1}ばん　うつりかた`, [{ id: 'auto', label: 'おまかせ' }, ...ENTERS], 'enter', this.sel === 0 ? '（さいしょは れつで とんでくる）' : '');
    group('うごき', MOTIONS, 'motion');
    group('ながさ', LENS, 'len');
  }
}
