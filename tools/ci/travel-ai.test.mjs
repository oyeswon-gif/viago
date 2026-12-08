// tools/ci/travel-ai.test.mjs — v70 여행 도우미 엔진 단위 테스트
//   node tools/ci/travel-ai.test.mjs
//   확인: ① 여행지→통화(나고야 JPY·발리 IDR·프라하 CZK·부다페스트 HUF·유럽 EUR)
//        ② Coinbase 실시간 응답 파싱(문자열 비율·필수 통화·불량 응답 거부)
//        ③ ExchangeRate-API 백업 파싱(실패 응답 거부)
//        ④ CZK·HUF·EUR 환산(엔화만 있던 계산 확장)과 0·음수·문자 방어
//        ⑤ Gemini 영수증 정리(합계·상호·통화·카테고리·거스름/잔액 제외)
//        ⑥ 메뉴판·제품·플랜 B 응답 정리(빈 값·중복·3곳 상한)
import { createRequire } from 'node:module';
import { report } from './lib.mjs';

const require = createRequire(import.meta.url);
const ai = require('../../viago-travel-ai.js');
let ok = true;
const check = (name, cond, detail = '') => { ok = report(name, cond, detail) && ok; };

// A1 — 여행지별 통화
check('A1 여행지 통화: 나고야·오사카·도쿄 → JPY',
  ai.currencyForDestination('나고야') === 'JPY' && ai.currencyForDestination('오사카') === 'JPY' && ai.currencyForDestination('도쿄') === 'JPY',
  ai.currencyForDestination('나고야'));
check('A1b 여행지 통화: 발리 → IDR, 프라하·체코 → CZK, 부다페스트·헝가리 → HUF',
  ai.currencyForDestination('발리') === 'IDR' && ai.currencyForDestination('체코 프라하') === 'CZK' && ai.currencyForDestination('헝가리 부다페스트') === 'HUF',
  [ai.currencyForDestination('발리'), ai.currencyForDestination('체코 프라하'), ai.currencyForDestination('헝가리 부다페스트')].join(','));
check('A1c 여행지 통화: 유럽·파리 → EUR, 미국 → USD, 서울 → KRW, 모르는 곳 → JPY',
  ai.currencyForDestination('유럽') === 'EUR' && ai.currencyForDestination('파리') === 'EUR' &&
  ai.currencyForDestination('뉴욕') === 'USD' && ai.currencyForDestination('서울') === 'KRW' && ai.currencyForDestination('어딘가') === 'JPY');
check('A1d 여행에 고른 통화가 있으면 여행지 이름보다 우선한다(유럽 여행 → CZK 선택)',
  ai.currencyForTrip({ destination: '유럽', currency: 'CZK' }) === 'CZK' &&
  ai.currencyForTrip({ destination: '유럽' }) === 'EUR' &&
  ai.currencyForTrip({ destination: '나고야', currency: '엔' }) === 'JPY');
check('A1e 통화 목록 7개 · 상징(¥ ·€ ·Kč ·Ft ·Rp ·$)',
  ai.TRIP_CURRENCIES.join(',') === 'JPY,EUR,CZK,HUF,IDR,USD,KRW' &&
  ai.currencySymbol('CZK') === 'Kč' && ai.currencySymbol('HUF') === 'Ft' && ai.currencySymbol('EUR') === '€');

// A2 — Coinbase 실시간 응답 (실제 모양: 문자열 비율, base=KRW)
const coinbase = {
  data: {
    currency: 'KRW',
    rates: { JPY: '0.1093', EUR: '0.000641', CZK: '0.01618', HUF: '0.002603', IDR: '12.15', USD: '0.000688', BTC: '0.00000001', KRW: '1' }
  }
};
const cb = ai.parseCoinbase(coinbase);
check('A2 Coinbase: 문자열 비율을 숫자로 읽고 7개 통화를 남긴다(BTC 등 미지원 통화는 버린다)',
  !!cb && cb.provider === 'Coinbase' && Math.abs(cb.rates.JPY - 0.1093) < 1e-9 && cb.rates.BTC === undefined && cb.rates.KRW === 1,
  cb ? JSON.stringify(cb.rates) : 'null');
check('A2b Coinbase: 기준 통화가 KRW 가 아니거나 필수 통화가 없으면 받지 않는다(백업으로 넘어감)',
  ai.parseCoinbase({ data: { currency: 'USD', rates: coinbase.data.rates } }) === null &&
  ai.parseCoinbase({ data: { currency: 'KRW', rates: { JPY: '0.1', EUR: '0.0006' } } }) === null &&
  ai.parseCoinbase(null) === null && ai.parseCoinbase({}) === null);
check('A2c Coinbase: 0·음수·문자 비율은 버린다(환산 사고 방지) — 통화가 하나라도 빠지면 이번 응답을 쓰지 않는다',
  ai.parseCoinbase({ data: { currency: 'KRW', rates: { JPY: '0.1', EUR: '0.0006', CZK: '0', HUF: '-3', IDR: 'abc', USD: '0.0007' } } }) === null &&
  ai.parseCoinbase({ data: { currency: 'KRW', rates: { JPY: '0.1', EUR: '0.0006', CZK: '0.016', HUF: '0.0026', IDR: '12', USD: '0.0007' } } }).rates.CZK === 0.016);

// A3 — ExchangeRate-API 백업
const er = ai.parseErApi({
  result: 'success', base_code: 'KRW',
  time_last_update_utc: 'Mon, 08 Dec 2026 00:02:31 +0000',
  time_next_update_utc: 'Tue, 09 Dec 2026 00:02:31 +0000',
  rates: { KRW: 1, JPY: 0.1146, EUR: 0.00063, CZK: 0.016, HUF: 0.0026, IDR: 11.9, USD: 0.00069 }
});
check('A3 ExchangeRate-API: 백업 응답의 비율·기준 시각을 읽는다',
  !!er && er.provider === 'ExchangeRate-API' && er.rates.JPY === 0.1146 && /^2026-12-08T00:02:31/.test(er.providerUpdatedAt || ''),
  er ? er.providerUpdatedAt : 'null');
check('A3b ExchangeRate-API: result!=success 또는 JPY 없음이면 받지 않는다',
  ai.parseErApi({ result: 'error', rates: { JPY: 0.1 } }) === null &&
  ai.parseErApi({ result: 'success', base_code: 'KRW', rates: { KRW: 1, EUR: 0.0006 } }) === null);

// A4 — 환산 (CZK·HUF·EUR 로 확장 + 방어)
const rates = { KRW: 1, JPY: 0.11, EUR: 0.00065, CZK: 0.016, HUF: 0.0026, IDR: 11.5, USD: 0.0007 };
check('A4 환산: 1,000엔 → 9,090원대 (기존 엔화 계산과 같다)',
  Math.round(ai.convert(1000, 'JPY', 'KRW', rates)) === 9091, String(ai.convert(1000, 'JPY', 'KRW', rates)));
check('A4b 환산: 체코 500 Kč → 31,250원 · 헝가리 10,000 Ft → 3,846,153원대',
  Math.round(ai.convert(500, 'CZK', 'KRW', rates)) === 31250 &&
  Math.abs(ai.convert(10000, 'HUF', 'KRW', rates) - 3846153.8) < 2,
  `${Math.round(ai.convert(500, 'CZK', 'KRW', rates))} / ${Math.round(ai.convert(10000, 'HUF', 'KRW', rates))}`);
check('A4c 환산: 100유로 → 153,846원대 · 같은 통화는 그대로',
  Math.abs(ai.convert(100, 'EUR', 'KRW', rates) - 153846.15) < 1 && ai.convert(250, 'CZK', 'CZK', rates) === 250);
check('A4d 환산: 환율이 없거나 금액이 숫자가 아니면 null(0원으로 둔갑하지 않는다)',
  ai.convert(100, 'CZK', 'KRW', { KRW: 1 }) === null && ai.convert('abc', 'EUR', 'KRW', rates) === null && ai.convert(100, 'XXX', 'KRW', rates) === null);

// A5 — Gemini 영수증 정리
const receipt = ai.receiptFrom({
  store: 'ドン・キホーテ 新宿店', date: '2026/12/10', time: '19:42',
  total: '¥1,670', currency: 'jpy', category: '쇼핑', confidence: 'high',
  items: [{ amount: '980' }, { amount: '690' }]
}, { currency: 'JPY' });
check('A5 영수증: 상호·날짜·합계·통화·카테고리를 한 건으로 정리한다',
  receipt.title === 'ドン・キホーテ 新宿店' && receipt.amount === 1670 && receipt.currency === 'JPY' &&
  receipt.category === '쇼핑' && receipt.date === '2026-12-10' && receipt.time === '19:42',
  JSON.stringify(receipt));
check('A5b 영수증: 합계가 없으면 지출 줄을 더하고, 통화를 모르면 고른 여행 통화로 둔다',
  (() => {
    const draft = ai.receiptFrom({ store: 'Billa', total: 0, items: [{ amount: '12,40' }, { amount: '3,60' }], category: '식비' }, { currency: 'CZK' });
    return draft.amount === 16 && draft.currency === 'CZK';
  })());
check('A5c 영수증: 유럽식 소수 쉼표(1.234,50)와 1.980 같은 천 단위를 숫자로 읽는다',
  ai.toAmount('1.234,50') === 1235 && ai.toAmount('1,980') === 1980 && ai.toAmount('¥ 1 670') === 1670);
check('A5d 영수증: 금액을 못 읽으면 amount 0 · confidence low (지어내지 않는다)',
  (() => { const blank = ai.receiptFrom({ store: '?' }); return blank.amount === 0 && blank.confidence === 'low'; })());

// A6 — 메뉴판·제품 정리
const menu = ai.menuFrom({
  title: 'すし処', currency: 'JPY',
  items: [
    { nameKo: '참치 초밥', nameOriginal: 'まぐろにぎり', price: '¥320', note: '2贯', recommended: true },
    { nameKo: '', nameOriginal: '가격만' },
    { nameKo: '우동', nameOriginal: 'うどん', price: 450 }
  ],
  tip: '런치 세트가 저렴해요'
});
check('A6 메뉴: 가격을 숫자로, 이름 없는 줄은 버리고 추천 표시를 남긴다',
  menu.items.length === 2 && menu.items[0].price === 320 && menu.items[0].recommended === true && menu.items[1].price === 450,
  JSON.stringify(menu.items));
const product = ai.productFrom({
  nameKo: '히사미츠 페이타스 Z 5.0', nameOriginal: 'フェイタスZ 5.0',
  purpose: '근육통·관절통 완화용 진통소염 테이프',
  usage: ['1일 1~2회 환부에 붙인다'], cautions: ['알레르기 체질은 상담', ''], ingredients: 'メントール'
});
check('A6b 제품: 용도·복용법·주의사항을 배열로 — 빈 줄은 빼고 성분 문자열은 배열로 받는다',
  product.purpose.indexOf('근육통') >= 0 && product.usage.length === 1 && product.cautions.length === 1 && product.ingredients[0] === 'メントール',
  JSON.stringify(product));
const planb = ai.planBFrom({
  suggestions: [
    { name: '오아시스21', why: '지금 사카에에서 도보 5분, 비 안 맞는 실내', area: '사카에', indoor: true, minutes: '7', note: '10:00–21:00' },
    { name: '오아시스21', why: '중복' },
    { name: '' },
    { name: '미드랜드 스퀘어', why: '같은 블록', indoor: true, minutes: 3 },
    { name: '나고야성', why: '실외', indoor: false, minutes: 20 },
    { name: '네 번째', why: '상한 밖' }
  ]
});
check('A6c 플랜 B: 빈 이름·중복을 빼고 3곳까지만, 실내·도보 시간을 숫자로 남긴다',
  planb.suggestions.length === 3 && planb.suggestions[0].name === '오아시스21' &&
  planb.suggestions[0].indoor === true && planb.suggestions[0].minutes === 7 && planb.suggestions[2].minutes === 20,
  JSON.stringify(planb.suggestions.map(item => item.name)));

console.log(ok ? '\n✅ 여행 도우미 엔진 검사 통과' : '\n❌ 여행 도우미 엔진 검사 실패');
process.exit(ok ? 0 : 1);
