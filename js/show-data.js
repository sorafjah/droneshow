// ショーのデータ形式（「文章でお願い」版もこの形式を作る）
//
// { version:1, music:'wakuwaku', scenes:[ 場面, ... ] }
// 場面:
//   shape:  形
//     { kind:'stamp', id:'car' }                         … スタンプ（立体の点描）
//     { kind:'text',  text:'ありがとう' }                  … 文字
//     { kind:'draw',  strokes:[{color,w,pts:[[x,y]..]}] }  … おえかき（x,yは0〜1）
//   enter:  前の形からの移り方  'fly'(ふわっと) | 'wind'(かぜ) | 'spiral'(うずまき) | 'auto'
//           ※さいしょの場面は、かならず列になって飛んでくる
//   motion: 形になってからの動き
//           'none' | 'spin'(くるくる) | 'swing'(ゆらゆら) | 'beat'(どきどき) | 'wave'(なみ)
//           | 'bank'(ひこうき) | 'swim'(およぐ) | 'auto'
//   len:    'short' | 'normal' | 'long'
import { defaultMotion } from './shapes.js';
import { MUSIC } from './music.js';

export const ENTERS = [
  { id: 'fly', label: 'ふわっと' },
  { id: 'wind', label: 'かぜ' },
  { id: 'spiral', label: 'うずまき' },
];
export const MOTIONS = [
  { id: 'auto', label: 'おまかせ' },
  { id: 'none', label: 'とまる' },
  { id: 'spin', label: 'くるくる' },
  { id: 'swing', label: 'ゆらゆら' },
  { id: 'beat', label: 'どきどき' },
  { id: 'wave', label: 'なみ' },
];
export const LENS = [
  { id: 'short', label: 'みじかい', mul: 0.65 },
  { id: 'normal', label: 'ふつう', mul: 1 },
  { id: 'long', label: 'ながい', mul: 1.5 },
];

export const TIMING = { firstEnter: 8.7, enter: 3.4, finale: 6 };   // firstEnter は目安（実際は形に合わせて決まる）

// 編集した内容から、再生用のデータを作る
export function toShow(items, music, opening) {
  const autoEnter = ['fly', 'wind', 'spiral'];
  const scenes = items.map((it, i) => ({
    shape: it.shape,
    enter: i === 0 ? 'stream' : it.enter && it.enter !== 'auto' ? it.enter : autoEnter[(i - 1) % 3],
    motion: it.motion && it.motion !== 'auto' ? (typeof it.motion === 'object' ? { ...it.motion } : it.motion) : defaultMotion(it.shape),
    mul: (LENS.find((l) => l.id === it.len) || LENS[1]).mul,
    fixedHold: Number.isFinite(it.hold) ? Math.min(15, Math.max(2.5, it.hold)) : 0,   // 秒数の指定があれば、それを使う
  }));
  // 全体が30秒〜1分になるように、場面の長さを決める
  const n = Math.max(1, scenes.length);
  const target = Math.min(60, Math.max(30, 16 + 8 * n));
  const fixed = TIMING.firstEnter + TIMING.enter * (n - 1) + TIMING.finale;
  const mulSum = scenes.reduce((s, x) => s + x.mul, 0) || 1;
  const per = Math.min(15, Math.max(3, (target - fixed) / mulSum));
  scenes.forEach((s) => { s.hold = s.fixedHold || Math.max(2.5, per * s.mul); });
  const m = music && music !== 'random' ? music : MUSIC[Math.floor(Math.random() * MUSIC.length)].id;
  return { version: 1, music: m, scenes, opening: opening || 'scatter' };   // opening: 'scatter'(三々五々) | 'lines'(列で)
}

export const DEMO_ITEMS = [
  { shape: { kind: 'stamp', id: 'plane' } },
  { shape: { kind: 'stamp', id: 'heart' } },
  { shape: { kind: 'stamp', id: 'cat' } },
  { shape: { kind: 'text', text: 'ありがとう' } },
];
