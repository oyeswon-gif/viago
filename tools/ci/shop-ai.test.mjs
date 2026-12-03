// tools/ci/shop-ai.test.mjs — 쇼핑 규칙 파서 단위 테스트 (v45)
//   node tools/ci/shop-ai.test.mjs
//   사전 매칭·퍼지(오인식)·`한국어(원어)` 표기·수량 구분·가격 읽기를 실제 함수로 확인한다.
import { createRequire } from 'node:module';
import { report } from './lib.mjs';

const require = createRequire(import.meta.url);
const ai = require('../../viago-shop-ai.js');
let ok = true;
const check = (name, cond, detail = '') => { ok = report(name, cond, detail) && ok; };
const parse = (text, opts = {}) => ai.parseShopText(text, opts);

// A1 — 실제 오인식 문자열(`フェビブクsテーラ剤`)이 퍼지 단서로 페이타스가 된다
const fz = parse('フェビブクsテーラ剤', { ocr: true });
check('A1 오인식 `フェビブクsテーラ剤` → 히사미츠 페이타스 Z 5.0 10매(フェイタスZ 5.0 10枚)',
  fz.match === 'feitas-z5' && fz.matchKind === 'clue' && fz.name === '히사미츠 페이타스 Z 5.0 10매(フェイタスZ 5.0 10枚)', fz.name);
check('A1b 오인식에서도 예상 가격 980엔·매장·카테고리를 채운다',
  fz.priceJpy === 980 && fz.priceFrom === 'estimate' && fz.store === '마츠모토키요시' && fz.category === '드럭', `${fz.priceJpy} / ${fz.store}`);

// A2 — 50매와 Z 5.0 10매를 수량으로 구분하고, 사진에 찍힌 가격이 사전가를 이긴다
const fifty = parse('フェイタス5.0\n50枚\n1.980円', { ocr: true });
const ten = parse('フェイタスZ 5.0\n10枚\n980円', { ocr: true });
check('A2 50枚 는 페이타스 50매(3,300엔)로, 10枚 는 Z 5.0 10매(980엔)로 구분한다',
  fifty.match === 'feitas-50' && ten.match === 'feitas-z5' && fifty.priceJpy === 1980 && ten.priceJpy === 980,
  `${fifty.name} / ${ten.name}`);
check('A2b `1.980円` 같은 천 단위 마침표를 1,980으로 읽는다', fifty.priceJpy === 1980 && fifty.priceFrom === 'yen', String(fifty.priceJpy));

// A3 — 사전에 없는 일본어는 원어 그대로 남겨 화면이 무료 번역으로 넘길 수 있게 한다
const unknown = parse('サッポロ一番 みそラーメン 5食', { ocr: true });
check('A3 사전에 없는 일본어는 원어 이름으로 남고 filled=true', unknown.match === undefined && /みそラーメン/.test(unknown.name) && unknown.filled === true, unknown.name);

// A4 — 퓨지 이름 유사도: 한 글자 틀린 브랜드도 잡는다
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

// A8 — 오탐 방지: 브랜드 없는 일반 테이프·립스틱을 페이타스/립밤으로 만들지 않는다
check('A8 브랜드 없는 `鎮痛消炎テープ 50枚入` 은 페이타스가 아니다', parse('第2類医薬品 鎮痛消炎テープ 50枚入', { ocr: true }).match === undefined);
check('A8b `マキアージュ リップ` 은 립밤이 아니다', parse('資生堂 マキアージュ リップ', { ocr: true }).match === undefined);

console.log(ok ? '\n쇼핑 파서 단위 테스트 통과' : '\n실패한 쇼핑 파서 단위 테스트가 있습니다.');
process.exit(ok ? 0 : 1);
