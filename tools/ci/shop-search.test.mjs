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

// ── R1g — v64: 한국어 별명 → 일본 정식 상품명 (12-04 재원 님 "동전파스를 검색하면 동전파스가 안나온다") ──
check('R1g 동전파스 → ロイヒつぼ膏 를 첫 검색어로(한글을 그대로 보내지 않는다)', q('동전파스')[0] === 'ロイヒつぼ膏', JSON.stringify(q('동전파스')));
check('R1g2 띄어 써도·수량이 붙어도 별명을 알아본다(동전 파스 156매 → ロイヒつぼ膏 156枚)', q('동전 파스 156매')[0] === 'ロイヒつぼ膏 156枚', JSON.stringify(q('동전 파스 156매')));
const ALIAS_CASES = [
  ['샤론파스', 'サロンパス'], ['카베진', 'キャベジンコーワα'], ['오타이산', '太田胃散'], ['이브', 'イブA錠'],
  ['파브론', 'パブロンゴールドA'], ['안약', 'ロート リセ'], ['로토', 'ロート リセ'], ['구내염 패치', 'トラフルダイレクト'],
  ['복숭아물', 'いろはす もも'], ['곤약젤리', 'オリヒロ ぷるんと蒟蒻ゼリー'], ['퍼펙트휩', '専科 パーフェクトホイップ'],
  ['멜라노CC', 'メラノCC'], ['하또무기', 'ハトムギ化粧水'], ['시루콧토', 'シルコット'], ['훈와리메이진', 'ふんわり名人'],
  ['킷캣', 'キットカット'], ['도쿄바나나', '東京ばな奈'], ['시로이코이비토', '白い恋人'], ['자가포클', 'じゃがポックル'],
  ['이치란', '一蘭 ラーメン'], ['휴족시간', '休足時間'], ['페이타스', 'フェイタス']
];
const aliasMisses = ALIAS_CASES.filter(([ko, ja]) => q(ko).indexOf(ja) < 0).map(([ko, ja]) => `${ko}→${JSON.stringify(q(ko))}`);
check('R1g3 한국인이 별명으로 찾는 쇼핑템 21종이 사전의 일본 정식 상품명으로 바뀌다', aliasMisses.length === 0, aliasMisses.join(' / '));
check('R1g3b 사전 상품은 원어+수량이 첫 검색어고, 별명은 그다음 후보로도 남는다(0건일 때를 위해)',
  q('샤론파스')[0] === 'サロンパスA 20枚' && q('샤론파스').indexOf('サロンパス') > 0 && q('동전파스')[0] === 'ロイヒつぼ膏',
  JSON.stringify([q('샤론파스'), q('동전파스')]));
check('R1g4 첫 검색어에는 일본어가 들어 있고 수량만 남은 검색어·한글 검색어는 만들지 않는다',
  ['동전파스', '안약', '곤약젤리', '복숭아물', '훈와리메이진'].every(t => /[\u3040-\u30ff\u4e00-\u9fff]/.test(q(t)[0]) && !/[\uac00-\ud7a3]/.test(q(t)[0])) &&
  q('동전 파스 156매').every(v => /[a-z\u3040-\u30ff\u4e00-\u9fff]/i.test(v)),
  JSON.stringify([q('동전파스'), q('동전 파스 156매')]));
check('R1g5 사전에도 낱말 대응표에도 없는 한국어는 검색어를 만들지 않는다(라쿠텐이 글자로 흩어 맞히는 것을 막는다)',
  q('없는상품이름').length === 0 && q('아무거나 사고싶은것').length === 0, JSON.stringify(q('없는상품이름')));

// ── R1h — v66: 사전에 없는 한국어도 일본어로 바꾼다(검색을 막지 않는다) — 12-04 재원 님 "루이비통 넥터이 검색이 안 된다" ──
const kq = text => ai.koreanQuery(text);
check('R1h 브랜드+품목을 낱말 표로 일본어까지 바꿘다(루이비통 넥타이 → ルイヴィトン ネクタイ)',
  (() => { const r = kq('루이비통 넥타이'); return r && r.exact === true && r.query === 'ルイヴィトン ネクタイ'; })(), JSON.stringify(kq('루이비통 넥타이')));
check('R1h2 한 글자 오타는 마지막 폴백으로만 바로잡는다(루이비통 넥터이 → typoQuery ルイヴィトン ネクタイ, 기본은 번역에 맡김)',
  (() => { const r = kq('루이비통 넥터이'); return r && r.exact === false && r.typoQuery === 'ルイヴィトン ネクタイ' && !/[가-힣]/.test(r.query); })(),
  JSON.stringify(kq('루이비통 넥터이')));
check('R1h2b 오타 교정은 위험하게 하지 않는다(여권 케이스 → ケーブル 같은 오교정 금지)',
  kq('여권 케이스').query === 'パスポート ケース' && kq('케이스').query === 'ケース', JSON.stringify(kq('여권 케이스')));
const BRAND_CASES = [
  ['샤넬 가방', 'シャネル バッグ'], ['구찌 지갑', 'グッチ 財布'], ['에르메스 향수', 'エルメス 香水'],
  ['디올 향수', 'ディオール 香水'], ['프라다 가방', 'プラダ バッグ'], ['셀린느 가방', 'セリーヌ バッグ'],
  ['꼼데가르송 셔츠', 'コムデギャルソン シャツ'], ['스투시 티셔츠', 'ステューシー Tシャツ'],
  ['슈프림 후드', 'シュプリーム パーカ'], ['바오바오 가방', 'バオバオ バッグ'],
  ['루이비통 지갑', 'ルイヴィトン 財布'], ['가방', 'バッグ'], ['지갑', '財布'], ['향수', '香水'], ['넥타이', 'ネクタイ']
];
const brandMisses = BRAND_CASES.filter(([ko, ja]) => { const r = kq(ko); return !r || r.query !== ja || !r.exact; })
  .map(([ko]) => `${ko}→${JSON.stringify(kq(ko))}`);
check('R1h3 주요 명품 브랜드·품목 15종이 낱말 표만으로 온전히 일본어가 된다(번역 API 없이)', brandMisses.length === 0, brandMisses.join(' / '));
check('R1h4 별명·사전 상품이 먼저다(동전파스·휴족시간 정확도 유지)',
  kq('동전파스').query === 'ロイヒつぼ膏' && kq('동전파스').source === 'nickname' &&
  kq('동전파스 156매').query === 'ロイヒつぼ膏 156枚' && kq('휴족시간').query === '休足時間',
  JSON.stringify([kq('동전파스'), kq('동전파스 156매'), kq('휴족시간')]));
check('R1h5 일부만 바뀌면 exact=false 로 돌려줘 화면이 번역을 부르게 한다(번역문에 쓸 일본어는 남긴다)',
  (() => { const r = kq('루이비통 한정판 넥타이'); return r && r.exact === false && r.query === 'ルイヴィトン ネクタイ' && r.leftover === '한정판'; })(),
  JSON.stringify(kq('루이비통 한정판 넥타이')));
check('R1h6 일본어로 이미 적혔거나 뜻을 모르는 한국어는 null/빈 검색어(지어내지 않는다)',
  kq('白い恋人 9枚') === null && kq('없는상품이름').exact === false && kq('없는상품이름').query === '' && kq('없는상품이름').typoQuery === '',
  JSON.stringify([kq('白い恋人 9枚'), kq('없는상품이름')]));
check('R1h8 여행 준비물 낱말이 표에 있다(캐리어·목베개·보조배터리 → 번역 없이 일본어)',
  kq('여행용 캐리어').query === '旅行用 キャリーケース' && kq('목베개').query === 'ネックピロー' && kq('보조배터리').query === 'モバイルバッテリー',
  JSON.stringify([kq('여행용 캐리어'), kq('목베개'), kq('보조배터리')]));
check('R1h7 한글이 섞인 검색어는 만들지 않는다(라쿠텐이 글자로 흩어 맞힌다)',
  ['루이비통 넥타이', '샤넬 가방', '루이비통 한정판 넥타이'].every(t => !/[가-힣]/.test(kq(t).query)));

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
const roihi = ai.nameForTitle('≪スーパーSALE≫【第3類医薬品】ロイヒつぼ膏 RT156 156枚 ×2個');
check('R3f 동전파스 검색 결과(로이히츠보코)는 사전 이름 "동전파스" 로 붙는다',
  roihi && roihi.id === 'roihi-tsuboko' && /^동전파스/.test(roihi.name) && roihi.store === '마츠모토키요시', JSON.stringify(roihi));
check('R3g 사전에 수량이 없는 상품은 제목의 수량을 붙여 후보 카드를 구분한다(동전파스 156매 / 78매)',
  roihi.name === '동전파스 156매(ロイヒつぼ膏 156枚)' &&
  ai.nameForTitle('【第3類医薬品】ロイヒつぼ膏 RT78 78枚').name === '동전파스 78매(ロイヒつぼ膏 78枚)',
  JSON.stringify([roihi.name, ai.nameForTitle('【第3類医薬品】ロイヒつぼ膏 RT78 78枚').name]));

console.log(ok ? '\n✅ 쇼핑 제품명 검색 도우미 검사 통과' : '\n❌ 쇼핑 제품명 검색 도우미 검사 실패');
process.exit(ok ? 0 : 1);
