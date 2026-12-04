// tools/ci/shop-search.test.mjs — 제품명 검색(라쿠텐·기본 무료 검색) 도우미 단위 테스트 (v58, v63)
//   node tools/ci/shop-search.test.mjs
//   확인: ① 한국어 제품명 → 일본어 검색어(사전 원어·낱말 대응·수량 단위)
//        ② 라쿠텐 응답 정리(구/신 응답 모양·이미지 크기·문자열 가격·빈 상품 제외)
//        ③ 기본 무료 검색(Apps Script 프록시) 응답 정리 — 키 없이도 사진·가격
//        ④ 상품 제목 → 사전 `한국어(원어)` 이름, 매장 단서
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, report } from './lib.mjs';

const require = createRequire(import.meta.url);
const ai = require('../../viago-shop-ai.js');
let ok = true;
const check = (name, cond, detail = '') => { ok = report(name, cond, detail) && ok; };
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/rakuten-items.json'), 'utf8'));
const proxyFixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/rakuten-proxy-items.json'), 'utf8'));

// ── R1 검색어 만들기 ─────────────────────────────────────────────
const q = text => ai.rakutenQueries(text);
check('R1 사전 상품 한국어 이름 → 원어(브랜드+수량)를 첫 검색어로', q('휴족시간')[0] === '休足時間 18枚', JSON.stringify(q('휴족시간')));
check('R1b 사전에 없어도 낱말 대응표로 일본어를 만든다(자바라 노도아메)', q('자바라 노도아메').some(v => /じゃばら/.test(v) && /のど飴/.test(v)), JSON.stringify(q('자바라 노도아메')));
check('R1c 한국어 수량 단위를 일본어로(10매 → 10枚)', q('페이타스 10매').some(v => /10枚/.test(v)), JSON.stringify(q('페이타스 10매')));
check('R1d 사전 한국어 이름의 앞부분만 적어도 찾는다(휴족)', q('휴족').some(v => v.indexOf('休足時間') >= 0), JSON.stringify(q('휴족')));
check('R1e 일본어로 적으면 적은 문장 그대로도 후보에 남는다(사전 원어가 먼저여도)', (() => { const r = q('白い恋人 9枚 北海道 土産 限定'); return r.indexOf('白い恋人 9枚 北海道 土産 限定') >= 0 && r.length <= 3; })(), JSON.stringify(q('白い恋人 9枚 北海道 土産 限定')));
check('R1f 빈 값·기호만은 검색어가 없다', q('  ').length === 0 && q('·').length === 0);

// ── R2 응답 정리 ────────────────────────────────────────────────
const items = ai.rakutenItems(fixture);
check('R2 상품 3건 중 이름 없는 1건은 버린다', items.length === 2, String(items.length));
check('R2b 가격·상점·주소·후기 수를 읽는다', items[0].priceJpy === 980 && /楽天24/.test(items[0].shop) && /item\.rakuten\.co\.jp/.test(items[0].url) && items[0].reviews === 1287, JSON.stringify(items[0]));
check('R2c 썸네일 128px → 카드용 320px 로 크기만 바꾼다(주소 유지)', /\?_ex=320x320$/.test(items[0].image) && items[0].imageLarge ? /\?_ex=640x640$/.test(items[0].imageLarge) : false, items[0].image);
check('R2d 문자로 온 가격("1960")도 숫자로, mediumImageUrls 가 비면 smallImageUrls 로 대신', items[1].priceJpy === 1960 && /_ex=320x320$/.test(items[1].image), JSON.stringify(items[1]));
check('R2e formatVersion=2 모양({Items:[{itemName…}]})도 읽는다', ai.rakutenItems({ Items: [{ itemName: 'テスト商品', itemPrice: 1200, mediumImageUrl: 'https://thumbnail.image.rakuten.co.jp/x.jpg' }] }).length === 1);
check('R2f 신 응답의 items/소문자 키도 읽고, 배열이 아니면 빈 배열', ai.rakutenItems({ items: [{ itemName: 'テスト', itemPrice: 100 }] }).length === 1 && ai.rakutenItems({}).length === 0 && ai.rakutenItems(null).length === 0);
check('R2g 이미지 주소가 없으면 빈 문자열(카드가 깨지지 않게)', ai.rakutenImage('', 320) === '' && ai.rakutenItems({ Items: [{ itemName: '사진없음', itemPrice: 100 }] })[0].image === '');

// ── R4 기본 무료 검색(프록시) 응답 정리 ─────────────────────────
const free = ai.proxyItems(proxyFixture);
check('R4 무료 검색 응답에서 이름 없는 항목은 버린다', free.length === 2, String(free.length));
check('R4b 제목·엔화 가격·상점·상품 주소를 그대로 읽는다', free[0].title.indexOf('休足時間') >= 0 && free[0].priceJpy === 980 && /楽天24/.test(free[0].shop) && /item\.rakuten\.co\.jp/.test(free[0].url), JSON.stringify(free[0]));
check('R4c 사진은 카드용 320px 로 크기만 바꾼다', /\?_ex=320x320$/.test(free[0].image) && /_ex=640x640$/.test(free[0].imageLarge), free[0].image);
check('R4d 문자로 온 가격("1960")도 숫자로 읽는다', free[1].priceJpy === 1960, String(free[1].priceJpy));
check('R4e 실패 응답·빈 응답은 빈 목록(화면을 채우지 않는다)', ai.proxyItems({ ok: false }).length === 0 && ai.proxyItems({}) .length === 0 && ai.proxyItems(null).length === 0);
check('R4f 라쿠텐 API 모양(itemName·itemPrice)도 같은 함수로 읽는다', ai.proxyItems({ items: [{ itemName: 'テスト', itemPrice: 300 }] })[0].priceJpy === 300);

// ── R3 제목 → 사전 이름·매장 ────────────────────────────────────
const named = ai.nameForTitle('【第2類医薬品】休足時間 18枚 貼るタイプ');
check('R3 상품 제목의 브랜드로 사전 이름을 만든다', named && named.id === 'kyusoku' && named.name === '휴족시간 18매(休足時間 18枚)', JSON.stringify(named));
check('R3b 사전에 없는 제목은 null(이름을 지어내지 않는다)', ai.nameForTitle('サッポロ一番 みそラーメン 5食') === null);
check('R3c 상점 이름에서 매장·카테고리 단서를 읽는다', ai.storeForRakuten('マツモトキヨシ 楽天市場店').store === '마츠모토키요시' && ai.storeForRakuten('マツモトキヨシ').category === '드럭', JSON.stringify(ai.storeForRakuten('マツモトキヨシ 楽天市場店')));
check('R3d 모르는 상점은 빈 값', ai.storeForRakuten('サンプル商店').store === '');
const short = ai.shortTitle('【送料無料】休足時間 18枚 貼るタイプ');
check('R3e 후보 목록용 짧은 이름은 광고 괄호를 걷어 낸다', short.indexOf('【') < 0 && /休足時間/.test(short), short);

console.log(ok ? '\n✅ 쇼핑 제품명 검색 도우미 검사 통과' : '\n❌ 쇼핑 제품명 검색 도우미 검사 실패');
process.exit(ok ? 0 : 1);
