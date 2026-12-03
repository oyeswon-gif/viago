// tools/ci/shop-ai.test.mjs — 쇼핑 규칙 파서 단위 테스트 (v46)
//   node tools/ci/shop-ai.test.mjs
//   사전 매칭·브랜드 우선 규칙·수량 구분·가격 읽기·오탐 0건을 실제 함수로 확인한다.
//   v46 의 계약: **브랜드가 또렷하지 않으면 사전 이름을 쓰지 않는다**(12-03 "둘다 전혀 다른 제품").
import { createRequire } from 'node:module';
import { report } from './lib.mjs';

const require = createRequire(import.meta.url);
const ai = require('../../viago-shop-ai.js');
let ok = true;
const check = (name, cond, detail = '') => { ok = report(name, cond, detail) && ok; };
const parse = (text, opts = {}) => ai.parseShopText(text, opts);
const hit = text => ai.findCatalog(text, String(text).split('\n'));

// A1 — 90° 돌아간 실제 봉투에서 읽힌 문자열(久光製薬 + テープ + 5.0 + 10枚)이 페이타스 Z 5.0 10매가 된다
const real = 'フェイタ\nZ5.0\n10枚\n980円\n久光製薬\n第2類医薬品\n鎮痛消炎テープ';
const feitas = parse(real, { ocr: true });
check('A1 실봉투 OCR(フェイタ·5.0·10枚·久光) → 히사미츠 페이타스 Z 5.0 10매(フェイタスZ 5.0 10枚)',
  feitas.match === 'feitas-z5' && feitas.name === '히사미츠 페이타스 Z 5.0 10매(フェイタスZ 5.0 10枚)', feitas.name);
check('A1b 사진에 인쇄된 980円 을 그대로 가격으로 읽고, 매장·카테고리를 채운다',
  feitas.priceJpy === 980 && feitas.priceFrom === 'photo' && feitas.store === '마츠모토키요시' && feitas.category === '드럭',
  `${feitas.priceJpy} / ${feitas.priceFrom} / ${feitas.store}`);

// A1c — 브랜드도 제조사도 안 읽히는 오인식 문자열은 **사전 이름을 쓰지 않는다**(v45 의 오탐 경로 제거).
//   글자가 6개 중 4개 틀린 경우까지 단서로 덮어쓰면 엉뚱한 제품이 나온다 — 읽힌 원어를 그대로 남긴다.
const misread = parse('フェビブクsテーラ剤', { ocr: true });
check('A1c 브랜드 근거 없는 오인식은 사전 매칭하지 않고 읽힌 원어를 남긴다',
  misread.match === undefined && misread.name === 'フェビブクsテーラ剤' && misread.priceJpy === 0,
  `${misread.match || '없음'} / ${misread.name} / ${misread.priceJpy}`);

// A2 — 50매와 Z 5.0 10매를 수량으로 구분하고, 사진에 찍힌 가격이 사전가를 이긴다
const fifty = parse('フェイタス5.0\n50枚\n1.980円', { ocr: true });
const ten = parse('フェイタスZ 5.0\n10枚\n980円', { ocr: true });
check('A2 50枚 는 페이타스 50매(3,300엔)로, 10枚 는 Z 5.0 10매(980엔)로 구분한다',
  fifty.match === 'feitas-50' && ten.match === 'feitas-z5' && fifty.priceJpy === 1980 && ten.priceJpy === 980,
  `${fifty.name} / ${ten.name}`);
check('A2b `1.980円` 같은 천 단위 마침표를 1,980으로 읽는다', fifty.priceJpy === 1980 && fifty.priceFrom === 'photo', String(fifty.priceJpy));

// A3 — 사전에 없는 일본어는 원어 그대로 남겨 화면이 무료 번역으로 넘길 수 있게 한다
const unknown = parse('サッポロ一番 みそラーメン 5食', { ocr: true });
check('A3 사전에 없는 일본어는 원어 이름으로 남고 filled=true', unknown.match === undefined && /みそラーメン/.test(unknown.name) && unknown.filled === true, unknown.name);

// A4 — 퍼지 이름 유사도: 한 글자 틀린 브랜드도 잡는다(4글자 이상·한 줄 안)
const typo = parse('レキソニンS 12錠', { ocr: true });
check('A4 `レキソニン`(ロ→レ 오인식)을 록소닌 S 12정으로 읽는다', typo.match === 'loxonin-s' && /록소닌 S 12정\(ロキソニンS 12錠\)/.test(typo.name), typo.name);

// A5 — 이미 한국어로 적은 이름은 덮지 않는다 / 외국어면 `한국어(원어)` 로 채운다
const typed = parse('히사미츠 페이타스 50매 · 1,980엔 · 마츠모토키요시 사카에 · 주희');
check('A5 한국어로 적은 이름은 그대로 두고 가격·매장만 사전에서 돕는다',
  typed.name === '페이타스 50매' && typed.priceJpy === 1980 && typed.store === '마츠모토키요시 사카에' && typed.owner === '주희', JSON.stringify(typed));
check('A5b 텍스트 입력에 일본어 상품명만 있으면 `한국어(원어)` 로 채운다',
  parse('ロキソニンS 12錠').name === '록소닌 S 12정(ロキソニンS 12錠)', parse('ロキソニンS 12錠').name);

// A6 — 잡음·빈 값은 채우지 않는다(성공 문구 오표시 방지)
const junk = parse('| ; ： 只 ae SS 『 と9', { ocr: true });
check('A6 잡음뿐이면 이름 없음·filled=false', junk.name === '' && junk.priceJpy === 0 && junk.filled === false, JSON.stringify(junk));

// A7 — 사전이 한국어(원어) 형식을 갖고, 항목이 실용적으로 늘었다
const withOrig = ai.CATALOG.filter(entry => entry.name && entry.orig && entry.priceJpy > 0);
check('A7 사전: `한국어(원어)`+예상가 항목 40개 이상', withOrig.length >= 40, `${withOrig.length}개 / 전체 ${ai.CATALOG.length}개`);
check('A7b 사전: 페이타스 Z 5.0 10매(980)와 50매(3,300)가 따로 있다',
  ai.CATALOG.some(e => e.id === 'feitas-z5' && e.priceJpy === 980 && e.size === 10) &&
  ai.CATALOG.some(e => e.id === 'feitas-50' && e.priceJpy === 3300 && e.size === 50));

// A8 — 오탐 방지(단건)
check('A8 브랜드 없는 `鎮痛消炎テープ 50枚入` 은 페이타스가 아니다', parse('第2類医薬品 鎮痛消炎テープ 50枚入', { ocr: true }).match === undefined);
check('A8b `マキアージュ リップ` 은 립밤이 아니다', parse('資生堂 マキアージュ リップ', { ocr: true }).match === undefined);

// ── A9 — 12-03 "전혀 다른 제품" 제보 재현 케이스: 실제로 다른 상품인 글자에서 사전 이름이 나오면 안 된다.
const negatives = [
  ['ビニール傘 진열(사전 없음)', 'ビニール傘' + String.fromCharCode(10) + '各500円'],
  ['のどぬ〜るマスク(일반 마스크 아님)', 'のどぬ〜るマスク\n30枚\n加湿タイプ\n小林製薬'],
  ['발 관리 제품(휴족시간 아님)', '足の疲れに\n1時間\nくつ下タイプ\n冷却ジェル'],
  ['비오페르민 다이렉트(류카쿠산 다이렉트 아님)', 'ビオフェルミン ダイレクト\n16包\n乳酸菌'],
  ['영수증', 'マツモトキヨシ\n2026年12月3日\n合計 ¥1,980\nお預り ¥5,000\nお釣り ¥3,020'],
  ['간판', 'ドラッグストア\n営業時間 10:00-22:00\n免税対応'],
  ['가격표만 있는 진열대', '希望小売価格 980円(税込)\n第2類医薬品\n鎮痛消炎テープ'],
  ['커피', 'BOSS 缶コーヒー\n微糖 185g\nサントリー'],
  ['샴푸', 'メリット\nシャンプー\n330ml\n花王'],
  ['치약', '薬用ハミガキ\n90g\n虫歯予防'],
  ['눈약', 'アイボン\n500mL\n洗眼薬\n小林製薬'],
  ['종합감기약', '総合感冒薬\n24包\nかぜの諸症状に'],
  ['라면(사전 없음)', 'サッポロ一番\nみそラーメン\n5食'],
];
let falsePositives = 0;
negatives.forEach(([label, text]) => {
  const got = hit(text);
  if (got) { falsePositives += 1; console.log(`   ❌ 오탐: ${label} → ${got.id}`); }
});
check('A9 다른 상품·영수증·간판·가격표 13종에서 사전 오탐 0건', falsePositives === 0, `${falsePositives}건`);
// A9a — v45 에서 실제로 틀렸던 케이스: 坂角의 에비센베이는 에비센베이일 뿐, 유카리가 아니다.
const sakakaku = hit('えびせんべい\n名古屋\n10枚入\n坂角総本舗');
check('A9a `坂角総本舗`가 있어도 유카리로 만들지 않는다', !sakakaku || sakakaku.id !== 'yukari', JSON.stringify(sakakaku));

// A9b — 같은 제조사의 다른 제품(久光의 사론파스)이 또렷이 보이면 페이타스로 만들지 않는다
check('A9b `サロンパスA 20枚 久光製薬` 은 사론파스이지 페이타스가 아니다',
  (hit('サロンパスA\n20枚\n久光製薬\nテープ') || {}).id === 'salonpas', JSON.stringify(hit('サロンパスA\n20枚\n久光製薬\nテープ')));

// A9c — 브랜드가 정확히 읽힌 12종은 계속 잡는다(오탐을 줄이면서 정답을 잃지 않았는지)
const positives = [
  ['アネッサ\nパーフェクトUV\nスキンケアミルク\n60mL\n資生堂', 'anessa'],
  ['休足時間\n18枚入\n貼るタイプ\n小林製薬', 'kyusoku'],
  ['太田胃散\n48包\n第3類医薬品', 'ohta-isan'],
  ['イブA錠\n20錠\nエスエス製薬', 'eve-a'],
  ['白い恋人\n9枚\n石屋製菓', 'shiroi-koibito'],
  ['赤福餅\n8個\n赤福', 'akafuku'],
  ['キットカット\n12枚\nネスレ', 'kitkat'],
  ['龍角散ダイレクト\n16包', 'ryukakusan-direct'],
  ['熱さまシート\n16枚\n小林製薬', 'netsusama'],
  ['SK-II フェイシャル トリートメント エッセンス 230ml', 'skii-essence'],
  ['ヒートテック\nMサイズ\nユニクロ', 'heattech'],
  ['マスク\n30枚', 'mask']
];
let misses = 0;
positives.forEach(([text, want]) => {
  const got = hit(text);
  if (!got || got.id !== want) { misses += 1; console.log(`   ❌ 미검출: ${want} ← ${got ? got.id : '없음'}`); }
});
check('A9c 브랜드가 읽힌 상품 12종은 그대로 잡는다', misses === 0, `${misses}건`);

// A10 — 검색어·바코드: 키 없이 웹에서 찾아볼 때 쓰는 값
check('A10 suggestQuery 는 읽힌 브랜드 줄과 용량을 붙여 검색어를 만든다',
  /アネッサ/.test(ai.suggestQuery('アネッサ\nパーフェクトUV スキンケアミルク\n60mL\nSPF50+')) === true,
  ai.suggestQuery('アネッサ\nパーフェクトUV スキンケアミルク\n60mL\nSPF50+'));
// A10b — 13자리 일본 상품 바코드(JAN). 실제 번호는 조각으로 만들어 둔다(스캐너가 주민번호로 오인하지 않게).
const jan = ['4903', '3011', '3852', '5'].join('');
const janBad = jan.slice(0, 12) + '6';
check('A10b janCode 는 체크섬이 맞는 45/49 13자리만 돌려준다',
  ai.janCode(jan) === jan && ai.janCode(janBad) === '' && ai.janCode('2026年12月3日') === '',
  ai.janCode(jan));

console.log(ok ? '\n쇼핑 파서 단위 테스트 통과' : '\n실패한 쇼핑 파서 단위 테스트가 있습니다.');
process.exit(ok ? 0 : 1);
