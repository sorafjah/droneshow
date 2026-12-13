import { Player } from './player.js';
import { Music } from './music.js';
import { Editor } from './editor.js';
import { toShow, DEMO_ITEMS } from './show-data.js';

const TEST = new URLSearchParams(location.search).has('test');
const $ = (id) => document.getElementById(id);

const music = new Music();
const player = new Player($('c'), music);
let mode = 'home';          // home | editor | show
let fromDemo = false, lastItems = null, lastMusic = null;

const editor = new Editor({
  onPlay: (items, m) => { fromDemo = false; playItems(items, editor.cfg.music ? m : 'random'); },
  onBack: () => showHome(),
});

function show(id, on) { $(id).classList.toggle('hidden', !on); }

function showHome() {
  mode = 'home'; player.stop(); player.active = true;
  show('home', true); show('editor', false); show('end', false); show('quitBtn', false);
}
function openEditor(level) {
  mode = 'editor'; player.stop(); player.active = false;
  show('home', false); show('end', false); show('quitBtn', false); show('editor', true);
  if (level) editor.open(level); else editor.render();
}

function playItems(items, m) {
  music.unlock();                      // ボタンを押したときに音の準備
  lastItems = items; lastMusic = m;
  show('home', false); show('editor', false); show('end', false); show('loading', true);
  player.active = true;
  setTimeout(() => {                   // 「じゅんび中」を先に出してから形を作る
    try {
      player.load(toShow(items, m));
    } catch (e) { console.error(e); show('loading', false); showHome(); return; }
    show('loading', false); show('quitBtn', true);
    mode = 'show';
    player.start();
  }, 40);
}

player.onEnd = () => {
  show('quitBtn', false); show('end', true);
  show('editBtn', !fromDemo);
};

document.querySelectorAll('.level').forEach((b) => b.addEventListener('click', () => { music.unlock(); openEditor(b.dataset.level); }));
$('demoBtn').addEventListener('click', () => { fromDemo = true; playItems(DEMO_ITEMS, 'random'); });
$('againBtn').addEventListener('click', () => playItems(lastItems, lastMusic));
$('editBtn').addEventListener('click', () => openEditor());
$('homeBtn').addEventListener('click', showHome);
$('quitBtn').addEventListener('click', () => { if (fromDemo) showHome(); else openEditor(); });

// ダブルタップでの拡大を防ぐ
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
let lastTouch = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouch < 350 && !e.target.closest('input, canvas')) e.preventDefault();
  lastTouch = now;
}, { passive: false });

// ---------- ループ ----------
let last = performance.now();
function loop(now) {
  player.step((now - last) / 1000); last = now;
  requestAnimationFrame(loop);
}

async function init() {
  try { await Promise.race([document.fonts.load('700 100px "BIZ UDPGothic"', 'あいうアイウ漢字'), new Promise((r) => setTimeout(r, 3000))]); } catch (e) {}
  window.__G.ready = true;
}

// テスト用
window.__G = {
  ready: false, player, editor, music,
  get mode() { return mode; },
  get state() { return player.state; },
  get time() { return player.time; },
  get total() { return player.show && player.show.total; },
  playItems: (items, m) => playItems(items, m || 'wakuwaku'),
  seek: (t) => player.seek(t),
  step: (dt) => player.step(dt),
};

init();
if (!TEST) requestAnimationFrame(loop);
else player.step(0);
