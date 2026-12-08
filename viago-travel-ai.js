// viago-travel-ai.js — v70 여행 도우미 공용 엔진 (2026-12-08)
// ─────────────────────────────────────────────────────────────
// 이 파일이 맡는 것 (화면 없이 돌아가는 순수 함수만):
//   ① 여행지별 통화: 여행지 이름 → 기본 통화(JPY·EUR·CZK·HUF·IDR·USD·KRW)
//   ② 실시간 환율: Coinbase(`/v2/exchange-rates?currency=KRW`) 1순위 · ExchangeRate-API 백업 응답 파싱
//   ③ 통화 환산(엔화만 있던 v69 계산을 7개 통화로) — 기준(base) 1단위당 값 표를 그대로 쓴다
//   ④ Gemini Vision 응답 정리: 영수증 · 메뉴판 · 제품 뒷면 · 플랜 B 추천
//
// 왜 별도 파일인가:
//   index.html 은 화면 코드라 테스트에서 부르기 어렵다. 여기 있는 함수는 모두 순수 함수라
//   `tools/ci/travel-ai.test.mjs` 가 실제 응답 모양(코인베이스·에라피아이·제미나이 JSON)으로
//   그대로 검증한다. 화면은 이 결과만 그린다.
//
// 지키는 선:
//   · 키는 여기 없다. Gemini 호출은 index.html 이 `localStorage` 의 사용자 키로만 한다.
//   · 모르는 값은 지어내지 않는다(가격 0·통화 빈 값·추천 없음).
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ViagoTravelAI = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── 통화 ──────────────────────────────────────────────────
  const TRIP_CURRENCIES = ['JPY', 'EUR', 'CZK', 'HUF', 'IDR', 'USD', 'KRW'];
  const CURRENCY_INFO = {
    JPY: { symbol: '¥', name: '일본 엔', decimals: 0 },
    KRW: { symbol: '₩', name: '대한민국 원', decimals: 0 },
    EUR: { symbol: '€', name: '유로', decimals: 2 },
    CZK: { symbol: 'Kč', name: '체코 코루나', decimals: 0 },
    HUF: { symbol: 'Ft', name: '헝가리 포린트', decimals: 0 },
    IDR: { symbol: 'Rp', name: '인도네시아 루피아', decimals: 0 },
    USD: { symbol: '$', name: '미국 달러', decimals: 2 }
  };
  // 여행지 이름에서 통화를 고른다. 체코·헝가리는 유로가 아니라 자국 통화를 쓴다(현지 결제 기준).
  const DESTINATION_RULES = [
    [/(체코|프라하|prague|praha|cz)/i, 'CZK'],
    [/(헝가리|부다페스트|budapest|hu)/i, 'HUF'],
    [/(발리|인도네시아|자카르타|bali|indonesia|id)/i, 'IDR'],
    [/(나고야|도쿄|오사카|교토|삿포로|후쿠오카|오키나와|니코|일본|japan|tokyo|osaka|kyoto|nagoya|sapporo|fukuoka|okinawa|jp)/i, 'JPY'],
    [/(미국|뉴욕|로스앤젤레스|라스베이거스|시애틀|usa|united states|new york|los angeles|us)/i, 'USD'],
    [/(서울|부산|제주|한국|대한민국|korea|seoul|busan|kr)/i, 'KRW'],
    [/(유럽|파리|로마|밀라노|베네치아|피렌체|바르셀로나|마드리드|베를린|뮌헨|빈|암스테르담|브뤼셀|리스본|취리히|프랑스|이탈리아|스페인|독일|오스트리아|네덜란드|포르투갈|europe|paris|rome|milan|venice|florence|barcelona|madrid|berlin|munich|vienna|amsterdam|brussels|lisbon|zurich)/i, 'EUR']
  ];

  function normalizeCurrency(code) {
    const up = String(code == null ? '' : code).trim().toUpperCase();
    return TRIP_CURRENCIES.indexOf(up) >= 0 ? up : '';
  }
  // 저장된 통화(사용자가 고른 값) → 없으면 여행지 이름으로 자동 판단 → 그래도 모르면 JPY(기존 나고야 기준).
  function currencyForTrip(trip) {
    const saved = normalizeCurrency(trip && trip.currency);
    if (saved) return saved;
    return currencyForDestination(trip && trip.destination);
  }
  function currencyForDestination(destination) {
    const text = String(destination == null ? '' : destination).trim();
    if (!text) return 'JPY';
    for (const [pattern, code] of DESTINATION_RULES) {
      if (pattern.test(text)) return code;
    }
    return 'JPY';
  }
  function currencySymbol(code) {
    const info = CURRENCY_INFO[normalizeCurrency(code)];
    return info ? info.symbol : '';
  }
  function currencyName(code) {
    const info = CURRENCY_INFO[normalizeCurrency(code)];
    return info ? info.name : '';
  }
  // 기준(base) 1단위당 값 표(예: {KRW:1, JPY:0.11}) — 1 JPY = 1/0.11 KRW.
  function convert(amount, from, to, rates) {
    const value = Number(amount);
    const f = normalizeCurrency(from) || String(from || '').toUpperCase();
    const t = normalizeCurrency(to) || String(to || '').toUpperCase();
    if (!Number.isFinite(value) || !f || !t) return null;
    if (f === t) return value;
    const rf = Number(rates && rates[f]);
    const rt = Number(rates && rates[t]);
    if (!(rf > 0) || !(rt > 0)) return null;
    return value / rf * rt;
  }

  // ── 환율 제공사 ───────────────────────────────────────────
  // 두 제공사 모두 base=KRW 의 '1 KRW = x' 표를 준다. 그래서 앱의 환산식(amount/rates[from]*rates[to])을 그대로 쓴다.
  const REQUIRED_RATE_CODES = ['JPY', 'EUR', 'CZK', 'HUF', 'IDR', 'USD', 'KRW'];

  function collectRates(raw, base) {
    const rates = { KRW: 1 };
    if (!raw || typeof raw !== 'object') return null;
    Object.keys(raw).forEach(function (code) {
      const up = String(code || '').toUpperCase();
      if (TRIP_CURRENCIES.indexOf(up) < 0) return;
      const value = Number(raw[code]);
      // 0·음수·문자는 환산 사고를 만든다 — 버린다.
      if (Number.isFinite(value) && value > 0) rates[up] = value;
    });
    // 기준 통화는 항상 1 이다. 제공사가 다른 기준이면 계산이 어긋나므로 받지 않는다.
    const declared = String(base || 'KRW').toUpperCase();
    if (declared !== 'KRW') return null;
    const missing = REQUIRED_RATE_CODES.filter(function (code) { return !(rates[code] > 0); });
    return { rates: rates, missing: missing };
  }
  // Coinbase: { data: { currency: 'KRW', rates: { JPY: '0.109…', … } } } — 키·서버 없이 CORS 열림, 비용 0원.
  function parseCoinbase(json) {
    const data = json && json.data;
    if (!data) return null;
    const collected = collectRates(data.rates, data.currency || 'KRW');
    if (!collected) return null;
    // 7개 통화 중 빠진 것이 있으면 이번 응답은 쓰지 않고 백업(ExchangeRate-API)으로 넘어간다.
    if (collected.missing.length) return null;
    if (!(collected.rates.JPY > 0) || !(collected.rates.EUR > 0)) return null;
    return {
      rates: collected.rates,
      missing: collected.missing,
      base: 'KRW',
      provider: 'Coinbase',
      source: 'Coinbase (api.coinbase.com)',
      providerUpdatedAt: null,     // 코인베이스는 기준 시각을 주지 않는다 — 받은 시각으로 표시한다.
      providerNextUpdateAt: null
    };
  }
  // ExchangeRate-API: { result:'success', base_code:'KRW', rates:{…}, time_last_update_utc:'…' }
  function parseErApi(json) {
    if (!json || json.result !== 'success') return null;
    const collected = collectRates(json.rates, json.base_code || 'KRW');
    if (!collected) return null;
    if (!(collected.rates.JPY > 0)) return null;
    const last = json.time_last_update_utc ? new Date(json.time_last_update_utc) : null;
    return {
      rates: collected.rates,
      missing: collected.missing,
      base: 'KRW',
      provider: 'ExchangeRate-API',
      source: 'ExchangeRate-API (open.er-api.com)',
      providerUpdatedAt: last && !Number.isNaN(last.getTime()) ? last.toISOString() : null,
      providerNextUpdateAt: json.time_next_update_utc && !Number.isNaN(new Date(json.time_next_update_utc).getTime()) ? new Date(json.time_next_update_utc).toISOString() : null
    };
  }

  // ── Gemini 응답 정리 ──────────────────────────────────────
  //   모델이 뱉은 모양이 조금씩 달라도(숫자 문자열·'¥1,980'·빈 배열) 화면이 쓸 수 있는 값으로 맞춘다.
  const EXPENSE_CATS = ['식비', '교통', '쇼핑', '관광'];
  function toAmount(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.round(value));
    const text = String(value == null ? '' : value).replace(/[^0-9.,-]/g, '');
    if (!text) return 0;
    // 유럽식 1.234,50 / 1,234.50 둘 다 받는다. '12,40' 처럼 쉼표 뒤 두 자리만 있으면 소수 쉼표로 본다
    //   (유로·코루나 영수증에서 흔함). '1,980' 처럼 세 자리는 천 단위다.
    let normalized = text;
    if (/^\d{1,3},\d{2}$/.test(text)) normalized = text.replace(',', '.');
    else if (/,\d{2}$/.test(text) && /\./.test(text)) normalized = text.replace(/\./g, '').replace(',', '.');
    else normalized = text.replace(/,/g, '');
    const number = Number(normalized);
    return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
  }
  function cleanText(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 80);
  }
  function isoDate(value) {
    const text = String(value == null ? '' : value).trim();
    const matched = /(\d{4})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})/.exec(text);
    if (!matched) return '';
    const month = String(Number(matched[2])).padStart(2, '0');
    const day = String(Number(matched[3])).padStart(2, '0');
    return matched[1] + '-' + month + '-' + day;
  }
  function isoTime(value) {
    const matched = /(\d{1,2})\s*[:시]\s*(\d{2})/.exec(String(value == null ? '' : value));
    if (!matched) return '';
    const hour = Number(matched[1]);
    const minute = Number(matched[2]);
    if (hour > 23 || minute > 59) return '';
    return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
  }
  // 영수증: 합계·상호·통화·카테고리 중심 1건. 항목별 상세는 화면이 다루지 않으므로 합계만 쓴다.
  function receiptFrom(data, options) {
    const opts = options || {};
    const parsed = data && typeof data === 'object' ? data : {};
    const currency = normalizeCurrency(parsed.currency) || normalizeCurrency(opts.currency) || 'JPY';
    const title = cleanText(parsed.store || parsed.merchant || parsed.title, 40);
    const total = toAmount(parsed.total != null ? parsed.total : parsed.amount);
    const lines = Array.isArray(parsed.items) ? parsed.items : [];
    const lineSum = lines.reduce(function (sum, line) {
      return sum + toAmount(line && (line.amount != null ? line.amount : line.price));
    }, 0);
    const amount = total > 0 ? total : lineSum;
    const category = EXPENSE_CATS.indexOf(parsed.category) >= 0 ? parsed.category : '식비';
    return {
      title: title,
      amount: amount,
      currency: currency,
      category: category,
      date: isoDate(parsed.date) || (opts.date || ''),
      time: isoTime(parsed.time) || '',
      confidence: ['high', 'medium', 'low'].indexOf(parsed.confidence) >= 0 ? parsed.confidence : (amount > 0 ? 'medium' : 'low'),
      kind: 'receipt'
    };
  }
  function menuFrom(data) {
    const parsed = data && typeof data === 'object' ? data : {};
    const rows = Array.isArray(parsed.items) ? parsed.items : [];
    const items = rows.map(function (row) {
      if (!row || typeof row !== 'object') return null;
      const nameKo = cleanText(row.nameKo || row.name, 40);
      if (!nameKo) return null;
      const price = toAmount(row.price);
      return {
        nameKo: nameKo,
        nameOriginal: cleanText(row.nameOriginal || row.original, 40),
        price: price,
        currency: normalizeCurrency(row.currency) || normalizeCurrency(parsed.currency) || '',
        note: cleanText(row.note, 40),
        recommended: !!row.recommended
      };
    }).filter(Boolean).slice(0, 12);
    return {
      title: cleanText(parsed.title || parsed.store, 40),
      items: items,
      tip: cleanText(parsed.tip || parsed.recommendation, 160),
      category: cleanText(parsed.category, 20)
    };
  }
  function productFrom(data) {
    const parsed = data && typeof data === 'object' ? data : {};
    const listOf = function (value) {
      const rows = Array.isArray(value) ? value : (value ? [value] : []);
      return rows.map(function (row) { return cleanText(row, 80); }).filter(Boolean).slice(0, 8);
    };
    return {
      nameKo: cleanText(parsed.nameKo || parsed.name, 60),
      nameOriginal: cleanText(parsed.nameOriginal || parsed.original, 60),
      purpose: cleanText(parsed.purpose, 200),
      usage: listOf(parsed.usage),
      cautions: listOf(parsed.cautions || parsed.warnings),
      ingredients: listOf(parsed.ingredients),
      note: cleanText(parsed.note, 160)
    };
  }
  function planBFrom(data) {
    const parsed = data && typeof data === 'object' ? data : {};
    const rows = Array.isArray(parsed.suggestions) ? parsed.suggestions : (Array.isArray(parsed.items) ? parsed.items : []);
    const seen = {};
    const suggestions = rows.map(function (row) {
      if (!row || typeof row !== 'object') return null;
      const name = cleanText(row.name || row.place, 40);
      if (!name) return null;
      const key = name.replace(/\s+/g, '');
      if (seen[key]) return null;
      seen[key] = true;
      return {
        name: name,
        why: cleanText(row.why || row.reason, 120),
        where: cleanText(row.area || row.where, 40),
        indoor: row.indoor === true || String(row.indoor || '') === '실내',
        minutes: Math.max(0, Math.min(240, Math.round(Number(row.minutes) || 0))),
        note: cleanText(row.note, 80)
      };
    }).filter(Boolean).slice(0, 3);
    return { suggestions: suggestions, searched: parsed.searched !== false };
  }

  return {
    TRIP_CURRENCIES: TRIP_CURRENCIES,
    CURRENCY_INFO: CURRENCY_INFO,
    EXPENSE_CATS: EXPENSE_CATS,
    normalizeCurrency: normalizeCurrency,
    currencyForTrip: currencyForTrip,
    currencyForDestination: currencyForDestination,
    currencySymbol: currencySymbol,
    currencyName: currencyName,
    convert: convert,
    parseCoinbase: parseCoinbase,
    parseErApi: parseErApi,
    toAmount: toAmount,
    receiptFrom: receiptFrom,
    menuFrom: menuFrom,
    productFrom: productFrom,
    planBFrom: planBFrom,
    isoDate: isoDate,
    isoTime: isoTime
  };
});
