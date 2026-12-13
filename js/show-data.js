// ショーのデータ形式（あとで「文章でお願い」版もこの形式を作る）
//
// scenes: 場面のならび
//   shape:  形
//     { kind:'stamp', id:'car' }        … スタンプ（立体の点描）
//     { kind:'text',  text:'ありがとう' } … 文字（平らな点描）
//   enter:  前の形からの移り方  'rise' | 'fly' | 'wind' | 'spiral'
//   motion: 形になってからの動き 'none' | 'spin' | 'beat' | 'wave' | 'sway'
//   hold:   形を見せる秒数
export const DEMO_SHOW = {
  version: 1,
  title: 'しさく',
  music: 'wakuwaku',
  scenes: [
    { shape: { kind: 'stamp', id: 'car' },          enter: 'rise',   motion: 'spin', hold: 9 },
    { shape: { kind: 'stamp', id: 'heart' },        enter: 'wind',   motion: 'beat', hold: 7 },
    { shape: { kind: 'text', text: 'ありがとう' },   enter: 'spiral', motion: 'wave', hold: 8 },
  ],
};
