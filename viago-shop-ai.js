// viago-shop-ai.js — 쇼핑 리스트 'AI 정리' 규칙 엔진 + 상품 사전 (v36, 2026-12-03)
// ─────────────────────────────────────────────────────────────
// 왜 서버가 아니라 여기인가:
//   VIAGO 는 GitHub Pages 정적 앱이고, 저장소는 공개다. API 키를 코드에 넣을 수 없고
//   별도 서버 프록시도 없다(기존 '링크에서 장소 찾기'도 microlink 메타데이터만 읽는다).
//   그래서 'AI 정리'는 두 단계다.
//     ① 이 파일: 기기 안에서 도는 결정적 파서 — 상품명·엔화 가격·매장·카테고리·담당을 뽑고,
//        사전에 있는 상품이면 예상 가격·추천 매장을 채운다. 네트워크 0건·오프라인 동작.
//     ② (선택) 사용자가 이 기기에만 넣어 둔 Gemini 키가 있으면 index.html 이 Gemini 를 부른다.
//        키는 localStorage 에만 있고 저장소·서버에 없다.
//   파서는 순수 함수라 테스트에서 require 로 바로 부를 수 있다.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ViagoShopAI = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CATS = ['백화점', '드럭', '편의점', '기념품', '기타'];
  var OWNERS = ['재원', '주희', '선물', '공용'];

  // 매장 사전 — 별칭(정규식) → 화면에 쓸 이름·기본 카테고리
  var STORES = [
    { re: /히사미츠|ヒサミツ|hisamitsu/i, name: '히사미츠', category: '드럭' },
    { re: /마츠모토키요시|마쓰모토키요시|マツモトキヨシ|마츠키요|松本清/i, name: '마츠모토키요시', category: '드럭' },
    { re: /다이코쿠\s*약|다이코쿠|ダイコク/i, name: '다이코쿠 약', category: '드럭' },
    { re: /스기\s*약|스기드럭|スギ薬局|スギ/i, name: '스기 약', category: '드럭' },
    { re: /돈키호테|돈키|ドン・?キホーテ|donki/i, name: '돈키호테', category: '기타' },
    { re: /미츠코시|미쓰코시|三越/i, name: '미츠코시', category: '백화점' },
    { re: /다카시마야|타카시마야|高島屋/i, name: '다카시마야', category: '백화점' },
    { re: /파르코|parco/i, name: '파르코', category: '백화점' },
    { re: /미드랜드|ミッドランド/i, name: '미드랜드 스퀘어', category: '백화점' },
    { re: /로프트|loft/i, name: '로프트', category: '기타' },
    { re: /도큐핸즈|도큐\s*핸즈|hands/i, name: '도큐핸즈', category: '기타' },
    { re: /무인양품|무지|無印/i, name: '무인양품', category: '기타' },
    { re: /빅카메라|ビックカメラ|bic\s*camera/i, name: '빅카메라', category: '기타' },
    { re: /요도바시|ヨドバシ|yodobashi/i, name: '요도바시', category: '기타' },
    { re: /유니클로|ユニクロ|uniqlo/i, name: '유니클로', category: '기타' },
    { re: /나고야\s*역|名古屋駅/i, name: '나고야역', category: '기념품' },
    { re: /나고야\s*공항|츄부\s*국제공항|セントレア/i, name: '나고야 공항', category: '기념품' },
    { re: /세븐일레븐|세븐일레븐|セブン|7-?eleven/i, name: '세븐일레븐', category: '편의점' },
    { re: /로손|lawson|ローソン/i, name: '로손', category: '편의점' },
    { re: /패밀리마트|훼미리마트|ファミリーマート|famima/i, name: '패밀리마트', category: '편의점' }
  ];
  var BRANCHES = ['사카에', '나고야역', '오스', '미드랜드', '긴샤치', '야바초', '후시미', '나고야성', '츄부'];

  // 상품 사전 — 이름이 걸리면 예상 엔화·추천 매장·카테고리를 채운다(가격을 모를 때만).
  var CATALOG = [
    { re: /페이타스|フェイタ|패이타스|ヒサミツ|久光|feitas/i, name: '히사미츠 페이타스 50매', priceJpy: 1980, store: '마츠모토키요시', category: '드럭' },
    { re: /ロキソニン|록소닌|로키소닌/i, name: '록소닌 테이프 7매', priceJpy: 980, category: '드럭' },
    { re: /休足時間|휴족시간/i, name: '휴족시간 18매', priceJpy: 1200, category: '드럭' },
    { re: /龍角散|龙角散|용각산/i, name: '용각산 과립', priceJpy: 800, category: '드럭' },
    { re: /시로이코이비토|しろいこいびと/i, name: '시로이코이비토 8개입', priceJpy: 1300, category: '기념품' },
    { re: /에비센|えびせん|에비센베이/i, name: '에비센', priceJpy: 1000, category: '기념품' },
    { re: /넥타이|ネクタイ/i, name: '넥타이', priceJpy: 37400, category: '백화점' },
    { re: /히트텍|ヒートテック|heattech/i, name: '유니클로 히트텍', priceJpy: 990, category: '기타' },
    { re: /콘택트|コンタクト/i, name: '콘택트렌즈', priceJpy: 3000, category: '드럭' },
    { re: /마스크|マスク/i, name: '마스크', priceJpy: 600, category: '드럭' },
    { re: /립\s*밤|リップ/i, name: '립밤', priceJpy: 500, category: '드럭' },
    { re: /선크림|日焼け止め/i, name: '선크림', priceJpy: 1200, category: '드럭' },
    { re: /비타민|ビタミン/i, name: '비타민', priceJpy: 1500, category: '드럭' },
    { re: /도장|하루|ハンコ|はんこ/i, name: '이름 도장', priceJpy: 3000, category: '기념품' },
    { re: /엽서|마그넷|자석|ポストカード/i, name: '기념품 엽서', priceJpy: 400, category: '기념품' },
    { re: /우산|傘|かさ/i, name: '접이식 우산', priceJpy: 1100, category: '편의점' },
    { re: /생수|お茶|녹차|ペットボトル/i, name: '음료', priceJpy: 160, category: '편의점' },
    { re: /과자|오미야게|お菓子|오카시/i, name: '기념품 과자', priceJpy: 1200, category: '기념품' }
  ];

  var CAT_HINTS = [
    ['드럭', /드럭|약국|의약|화장품|립|선크림|비타민|콘택트|페이타스|フェイタ|마스크|상비약|히사미츠|마츠모토키요시|다이코쿠|스기\s*약|医薬品|药品|藥品|化粧品|ドラッグ/i],
    ['편의점', /편의점|로손|세븐|패밀리마트|훼미리마트|lawson|famima/i],
    ['백화점', /백화점|미츠코시|미쓰코시|다카시마야|타카시마야|파르코|parco|미드랜드|루이비통|명품|넥타이|화장품\s*코너/i],
    ['기념품', /기념품|오미야게|시로이코이비토|에비센|하루|도장|엽서|마그넷|자석|과자|오카시/i]
  ];

  function num(value) {
    var raw = String(value == null ? '' : value).replace(/[^0-9.,']/g, '').replace(/'/g, '');
    if (!raw) return 0;
    // 일본 가격표는 천 단위를 `1,980` 으로도 `1.980` 으로도 찍는다 — `1.980` 을 1.98엔으로 읽으면 안 된다.
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(raw)) raw = raw.replace(/[.,]/g, '');
    else if (raw.indexOf(',') >= 0) raw = raw.replace(/,/g, '');
    else raw = raw.replace(/\.(?=\d{3}$)/, '');
    var n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }
  // Tesseract 이 작은 글씨에서 쏟아 내는 잡음(`i AEN! ig ny`, `aa EI`)을 걸러 낸다.
  function noisy(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return true;
    var letters = (s.match(/[0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g) || []).length;
    var symbols = (s.match(/[^0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3\s]/g) || []).length;
    if (letters < 2) return true;
    if (symbols / (letters + symbols) > 0.15) return true;
    var words = s.split(/\s+/).filter(Boolean);
    var short = words.filter(function (word) { return word.replace(/[^0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g, '').length <= 2; }).length;
    if (words.length >= 3 && short >= Math.ceil(words.length / 2)) return true;
    return words.every(function (word) { return word.replace(/[^0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g, '').length <= 2; });
  }
  // 사진 이름 후보 점수 — 짧은 한자·가나·한글 낱말이 상품명, `净含量 150g`·`50枚入` 같은 규격줄은 뒤로 보낸다.
  function nameScore(seg) {
    var s = String(seg == null ? '' : seg);
    var cjk = (s.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g) || []).length;
    var latin = (s.match(/[A-Za-z]/g) || []).length;
    var digits = (s.match(/[0-9]/g) || []).length;
    var score = cjk * 2 + latin + Math.min(digits, 4) * 0.2;
    if (/含量|容量|净重|淨重|規格|规格|数量|數量|사이즈|중량|용량|^(?:\d+\s*)?(?:枚|매|개|입|入)|\dg\b|\dml\b/i.test(s)) score -= 3;
    if (findStore(s)) score -= 4;   // 매장 이름 줄(빅카메라·ドンキホーテ)은 상품명이 아니다
    return score;
  }
  function clean(value, max) {
    var out = String(value == null ? '' : value)
      .replace(/[「」『』"“”'']/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[-–—·|:,\/]+|[-–—·|:,\/]+$/g, '')
      .trim();
    return max ? out.slice(0, max) : out;
  }
  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // 엔/원 표기만 가격으로 본다. '50매' 같은 수량은 건드리지 않는다.
  function parseShopPrice(text, rate) {
    var r = Number(rate) > 0 ? Number(rate) : 8.37;
    var yen = /(?:[¥￥]\s*([0-9][0-9,]*(?:\.[0-9]+)?))|(?:([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:엔|円|yen|jpy))/i.exec(String(text || ''));
    if (yen) {
      var v = num(yen[1] || yen[2]);
      if (v > 0) return { priceJpy: Math.round(v), from: 'yen', match: yen[0] };
    }
    var won = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:원|₩|krw)/i.exec(String(text || ''));
    if (won) {
      var w = num(won[1]);
      if (w > 0) return { priceJpy: Math.max(1, Math.round(w / r)), from: 'won', match: won[0] };
    }
    return { priceJpy: 0, from: '', match: '' };
  }

  function findStore(text) {
    var best = null;
    for (var i = 0; i < STORES.length; i++) {
      var m = STORES[i].re.exec(text);
      if (m && (!best || m[0].length > best.match.length)) best = { entry: STORES[i], match: m[0] };
    }
    return best;
  }

  /**
   * 자유 문장 → 쇼핑 아이템 초안.
   * @param {string} input  예: "히사미츠 페이타스 50매 · 1,980엔 · 마츠모토키요시 사카에 · 주희"
   * @param {{rate?:number, owner?:string, ocr?:boolean}} options  ocr=true 면 사진에서 읽은 글자로 보고 잡음 조각을 빼며 사전 이름을 우선한다
   * @returns {{name:string,priceJpy:number,priceFrom:string,store:string,category:string,owner:string,note:string,source:string}}
   */
  function parseShopText(input, options) {
    var opts = options || {};
    var rate = Number(opts.rate) > 0 ? Number(opts.rate) : 8.37;
    var defaultOwner = OWNERS.indexOf(opts.owner) >= 0 ? opts.owner : '재원';
    var text = String(input == null ? '' : input)
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/\uFFE5/g, '¥')
      .trim();
    var result = { name: '', priceJpy: 0, priceFrom: '', store: '', category: '기타', owner: defaultOwner, note: '', source: 'rule' };
    if (!text) return result;

    // 1) 가격 — 문장 어디에 있든 하나만
    var price = parseShopPrice(text, rate);
    if (price.priceJpy > 0) {
      result.priceJpy = price.priceJpy;
      result.priceFrom = price.from;
      text = text.replace(price.match, ' ');
    }

    // 2) 조각으로 나눠 담당·매장·나머지를 가른다
    var segments = text.split(/[·・|,;\n\/]+/).map(function (s) { return clean(s); }).filter(Boolean);

    segments = segments.map(function (seg) {
      var words = seg.split(/\s+/);
      var owner = null;
      for (var i = 0; i < words.length; i++) if (OWNERS.indexOf(words[i]) >= 0) { owner = words[i]; break; }
      if (owner) {
        result.owner = owner;
        return clean(words.filter(function (w) { return w !== owner; }).join(' '));
      }
      return seg;
    }).filter(Boolean);

    // 매장 후보를 모두 모아 고른다 — 브랜드명(히사미츠)과 매장명(마츠모토키요시)이 함께 있으면
    //   짧은 조각(매장만 적은 조각)을 먼저, 같으면 뒤에 나온 쪽을 매장으로 본다.
    var storeHits = [];
    segments.forEach(function (seg, order) {
      var hit = findStore(seg);
      if (hit) storeHits.push({ hit: hit, segLen: clean(seg.replace(new RegExp(escapeRe(hit.match), 'i'), ' ')).length, order: order });
    });
    if (storeHits.length) {
      storeHits.sort(function (a, b2) { return a.segLen === b2.segLen ? b2.order - a.order : a.segLen - b2.segLen; });
      var chosen = storeHits[0].hit;
      result.store = chosen.entry.name;
      if (chosen.entry.category && result.category === '기타') result.category = chosen.entry.category;
    }
    segments = segments.map(function (seg) {
      var hit = findStore(seg);
      if (!hit) return seg;
      return clean(seg.replace(new RegExp(escapeRe(hit.match), 'i'), ' '));
    }).filter(Boolean);

    // 3) 지점(사카에·나고야역 …)은 매장 이름 뒤에 붙이고 문장에서 뺀다
    for (var b = 0; b < BRANCHES.length; b++) {
      var branch = BRANCHES[b];
      var hasBranch = segments.some(function (seg) { return seg.indexOf(branch) >= 0; }) || String(input || '').indexOf(branch) >= 0;
      if (!hasBranch) continue;
      if (result.store && result.store.indexOf(branch) < 0) result.store = clean(result.store + ' ' + branch);
      segments = segments.map(function (seg) {
        return clean(seg.split(branch).join(' ').replace(/에서\s*$/,'').replace(/점\s*$/,''));
      }).filter(Boolean);
      break;
    }

    // 4) 카테고리 힌트
    if (result.category === '기타') {
      for (var h = 0; h < CAT_HINTS.length; h++) {
        if (CAT_HINTS[h][1].test(text)) { result.category = CAT_HINTS[h][0]; break; }
      }
    }

    // 5) 상품 사전 — 이름이 비었거나 가격·매장을 모를 때만 채운다(사용자가 적은 값을 덮지 않는다)
    var catalog = null;
    for (var c = 0; c < CATALOG.length; c++) if (CATALOG[c].re.test(text)) { catalog = CATALOG[c]; break; }
    if (catalog) {
      if (result.category === '기타') result.category = catalog.category;
      if (!result.priceJpy && catalog.priceJpy) { result.priceJpy = catalog.priceJpy; result.priceFrom = 'estimate'; }
      if (!result.store && catalog.store) result.store = catalog.store;
    }

    // 6) 이름 — 남은 조각 중 가장 긴 것, 나머지는 메모.
    //    사진에서 읽은 글자(ocr)는 잡음 조각(`i AEN! ig ny`)을 빼고, 사전에 걸린 상품이면 사전 이름을 쓴다.
    var CAT_WORDS = /^(?:전체|백화점|드럭|드러그|편의점|기념품|기타|선물)$/;
    segments = segments.map(function (seg) {
      var kept = seg.split(/\s+/).filter(function (w, i, all) { return !(all.length > 1 && CAT_WORDS.test(w)); }).join(' ');
      return clean(kept
        .replace(/(?:에서|에|으로|로)?\s*(?:구매|사기|삼|삽니다)$/g, '')
        .replace(/^(?:구매|사기)\s*/, '')
        .replace(/^(?:에서|에|으로|로|의)\s+/, ''));
    }).filter(Boolean);
    var usable = opts.ocr ? segments.filter(function (seg) { return !noisy(seg); }) : segments;
    if (catalog && opts.ocr) {
      // 사진에서 사전 상품이 확인되면 이름·가격·매장은 사전이 정본이다.
      //   남은 줄(용량·효능·규격)은 OCR 잡음이 섞여 메모를 어지럽히므로 넣지 않는다.
      result.name = catalog.name;
    } else if (usable.length) {
      // 점수가 비슷하면 사진 위쪽(먼저 나온) 줄을 상품명으로 본다 — 상표가 보통 맨 위에 있다.
      var ranked = usable.map(function (seg, order) { return { seg: seg, score: nameScore(seg), order: order }; });
      ranked.sort(function (a, b2) {
        if (Math.abs(b2.score - a.score) > 0.5) return b2.score - a.score;
        return a.order - b2.order;
      });
      result.name = clean(ranked[0].seg, 60);
      result.note = clean(ranked.slice(1).map(function (entry) { return entry.seg; }).join(' · '), 80);
    }
    if (result.note && noisy(result.note)) result.note = '';
    // 사진에서 읽은 이름이 짧은 라틴 잡음(`Pal`, `LOK`)뿐이면 이름으로 쓰지 않는다.
    //   일본 상품 라벨은 한자·가나가 있고, 짧은 라틴 조각은 거의 OCR 잡음이다(실측).
    if (opts.ocr && result.name && !/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/.test(result.name) && result.name.replace(/\s+/g, '').length <= 4) result.name = catalog ? catalog.name : '';
    // 이름이 비면 사전 이름·매장 이름까지만 채운다. `새 쇼핑 아이템` 같은 껍데기 이름을 넣으면
    //   화면이 "채웠다"고 착각해 빈 값인데도 `AI가 채운 값이에요`를 띄운다(12-03 제보).
    //   filled 는 화면이 정말 무언가를 뽑았는지 판단하는 값이다.
    if (!result.name) result.name = catalog ? catalog.name : (result.store || '');
    result.filled = !!(result.name || result.priceJpy > 0 || result.store);
    return result;
  }

  // 화면에 보여줄 한 줄 요약(플로팅 바 미리보기)
  function shopItemLine(item) {
    if (!item) return '';
    var parts = [item.name || '새 쇼핑 아이템'];
    if (Number(item.priceJpy) > 0) parts.push('¥' + new Intl.NumberFormat('ko-KR').format(Math.round(Number(item.priceJpy))));
    if (item.store) parts.push(item.store);
    return parts.join(' · ');
  }

  return {
    CATS: CATS,
    OWNERS: OWNERS,
    STORES: STORES,
    CATALOG: CATALOG,
    parseShopText: parseShopText,
    parseShopPrice: parseShopPrice,
    shopItemLine: shopItemLine,
    noisy: noisy
  };
});
