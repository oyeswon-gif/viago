/**
 * VIAGO · 라쿠텐 상품 검색 프록시 (Google Apps Script 웹앱)
 * ------------------------------------------------------------------
 * 왜 필요한가: 2026년 라쿠텐 개발자 포털(webservice.rakuten.co.jp)이 503 점검 중이라
 *   App ID/accessKey 를 발급할 수 없고, 라쿠텐 쇼핑몰 검색(search.rakuten.co.jp)은
 *   브라우저 밖(서버)에서 부르면 막히거나 CORS 로 읽지 못한다. 이 웹앱이 대신 읽어서
 *   VIAGO 가 바로 쓸 수 있는 JSON 으로 돌려준다.
 *
 * 부르는 법 : GET {웹앱 URL}?q=休足時間&limit=6
 * 돌려주는 것:
 *   {"ok":true,"query":"休足時間","count":6,"source":"state","version":"…","ms":812,
 *    "items":[{"title":"…","price":1805,"imageUrl":"https://thumbnail.image.rakuten.co.jp/…jpg",
 *              "shopName":"ドラッグピュア楽天市場店","itemUrl":"https://item.rakuten.co.jp/drugpure/841237_so/",
 *              "soldOut":false}]}
 * 실패하면 ok:false 와 status·htmlLength·detail 을 함께 돌려줘 원인을 알 수 있게 한다.
 *
 * 읽는 순서(위에서부터 되면 그걸 쓴다):
 *   ① 화면에 심겨 오는 SSR JSON  … ichibaSearch.items[] (상점 이름·원본 상품 URL 까지 있음)
 *   ② 구조화 데이터(JSON-LD)     … ItemList (상점 이름은 없음)
 *   ③ 상품 카드 HTML             … class="… searchresultitem"
 *
 * ※ 이 파일은 저장소 사본이다. 실제로 도는 것은 Google Apps Script 프로젝트
 *   `VIAGO_Rakuten_Search_Proxy` 안의 Code.gs 이고, 고칠 때는 그쪽에 붙여넣고 새 버전으로 배포한다.
 */

var PROXY_VERSION = '2026-12-04.1';
var SEARCH_ENDPOINT = 'https://search.rakuten.co.jp/search/mall/';
var DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var CACHE_SECONDS = 600;

function doGet(e) {
  var started = Date.now();
  var p = (e && e.parameter) || {};
  var q = String(p.q || p.keyword || p.query || '').replace(/\s+/g, ' ').trim();
  var limit = Math.min(12, Math.max(1, parseInt(p.limit, 10) || 6));
  var debug = String(p.debug || '') === '1';

  if (!q) {
    return json_({ ok: false, error: 'no-query', hint: '?q=休足時間 처럼 검색어를 붙여 주세요', version: PROXY_VERSION });
  }

  var cache = null;
  var cacheKey = 'rk|' + limit + '|' + q;
  try { cache = CacheService.getScriptCache(); } catch (err) { cache = null; }
  if (cache) {
    var hit = cache.get(cacheKey);
    if (hit) {
      var parsed = JSON.parse(hit);
      parsed.cached = true;
      parsed.ms = Date.now() - started;
      return json_(parsed);
    }
  }

  var result = search_(q, limit, debug);
  result.version = PROXY_VERSION;
  result.ms = Date.now() - started;
  if (result.ok && cache) {
    try { cache.put(cacheKey, JSON.stringify(result), CACHE_SECONDS); } catch (err) {}
  }
  return json_(result);
}

function search_(q, limit, debug) {
  var url = SEARCH_ENDPOINT + encodeURIComponent(q) + '/';
  var status = 0, html = '', failure = '';
  try {
    var res = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: {
        'User-Agent': DESKTOP_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ja,en-US;q=0.8,en;q=0.7'
      }
    });
    status = res.getResponseCode();
    html = res.getContentText();
  } catch (err) {
    failure = String(err);
  }

  var out = { ok: false, query: q, url: url, status: status, htmlLength: html.length };
  if (failure) {
    out.error = 'fetch-failed';
    out.detail = failure.slice(0, 240);
    return out;
  }
  if (status !== 200) {
    out.error = 'upstream';
    out.detail = html.replace(/\s+/g, ' ').slice(0, 200);
    return out;
  }

  var parsed = parse_(html, limit);
  if (parsed.items.length) {
    out.ok = true;
    out.count = parsed.items.length;
    out.source = parsed.source;
    out.items = parsed.items;
    return out;
  }
  out.error = 'no-items';
  out.detail = 'HTML 은 받았지만 상품을 찾지 못했어요';
  out.hasState = html.indexOf('ichibaSearch') >= 0;
  out.hasCards = html.indexOf('searchresultitem') >= 0;
  if (debug) out.sample = html.replace(/\s+/g, ' ').slice(0, 600);
  return out;
}

function parse_(html, limit) {
  var items = fromState_(html, limit);
  if (items.length) return { source: 'state', items: items };
  items = fromLd_(html, limit);
  if (items.length) return { source: 'json-ld', items: items };
  items = fromCards_(html, limit);
  if (items.length) return { source: 'cards', items: items };
  return { source: 'none', items: [] };
}

/** ① 화면에 심겨 오는 SSR JSON — ichibaSearch.items[] 를 그대로 읽는다. */
function fromState_(html, limit) {
  var anchor = html.indexOf('"ichibaSearch"');
  if (anchor < 0) return [];
  var at = html.indexOf('"items":[', anchor);
  if (at < 0) return [];
  var start = at + '"items":'.length;
  var end = matchBracket_(html, start);
  if (end < 0) return [];
  var list;
  try { list = JSON.parse(html.slice(start, end + 1)); } catch (err) { return []; }
  var out = [];
  for (var i = 0; i < list.length && out.length < limit; i++) {
    var item = itemFromState_(list[i]);
    if (item) out.push(item);
  }
  return out;
}

function itemFromState_(raw) {
  if (!raw) return null;
  var title = tidy_(raw.name || '');
  if (!title) return null;
  var image = '';
  var images = raw.images;
  if (images && images.length) image = String(images[0].url || images[0].resizable_url || '');
  if (!image) image = String(raw.imageUrl || '');
  var price = Number(raw.price);
  return {
    title: title,
    price: isFinite(price) && price > 0 ? Math.round(price) : 0,
    imageUrl: image,
    shopName: tidy_(raw.shop && raw.shop.name ? raw.shop.name : ''),
    itemUrl: String(raw.originalItemUrl || raw.url || ''),
    soldOut: !!raw.isSoldOut
  };
}

/** ② 구조화 데이터(JSON-LD) ItemList — 상점 이름이 없어 이름은 빈 값으로 둔다. */
function fromLd_(html, limit) {
  var out = [];
  var re = /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
  var m;
  while ((m = re.exec(html)) !== null && out.length < limit) {
    var json;
    try { json = JSON.parse(m[1]); } catch (err) { continue; }
    var list = json && json['@type'] === 'ItemList' ? json.itemListElement : null;
    if (!list || !list.length) continue;
    for (var i = 0; i < list.length && out.length < limit; i++) {
      var item = list[i] && list[i].item;
      if (!item) continue;
      var title = tidy_(item.name || '');
      if (!title) continue;
      var image = '';
      if (item.image) image = Array.isArray(item.image) ? String(item.image[0] || '') : String(item.image);
      var price = Number(item.offers && item.offers.price);
      out.push({
        title: title,
        price: isFinite(price) && price > 0 ? Math.round(price) : 0,
        imageUrl: image,
        shopName: '',
        itemUrl: String(item.url || '')
      });
    }
  }
  return out;
}

/** ③ 상품 카드 HTML — 위 두 가지가 막혔을 때만. */
function fromCards_(html, limit) {
  var out = [];
  var parts = html.split('searchresultitem');
  for (var i = 1; i < parts.length && out.length < limit; i++) {
    var seg = parts[i].slice(0, 6000);
    var priceM = /data-track-price="(\d+)"/.exec(seg);
    var titleM = /<h2[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/h2>/.exec(seg);
    if (!titleM) continue;
    var title = tidy_(titleM[1]);
    if (!title) continue;
    var imgM = /src="(https?:\/\/[^"]*(?:thumbnail\.image\.rakuten\.co\.jp|tshop\.r10s\.jp)[^"]*)"/.exec(seg);
    var urlM = /href="(https?:\/\/item\.rakuten\.co\.jp\/[^"]+)"/.exec(seg);
    var shopM = /class="_ellipsis"[^>]*>([\s\S]*?)<\/a>/.exec(seg);
    out.push({
      title: title,
      price: priceM ? Number(priceM[1]) : 0,
      imageUrl: imgM ? imgM[1] : '',
      shopName: shopM ? tidy_(shopM[1]) : '',
      itemUrl: urlM ? urlM[1] : ''
    });
  }
  return out;
}

/** start 위치의 `[` 와 짝이 맞는 `]` 위치를 찾는다(문자열·이스케이프 고려). */
function matchBracket_(text, start) {
  var depth = 0, inString = false, escaped = false;
  for (var i = start; i < text.length; i++) {
    var ch = text.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 태그·엔티티를 걷어 낸 한 줄 제목. */
function tidy_(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, function (all, code) { return String.fromCharCode(Number(code)); })
    .replace(/\s+/g, ' ')
    .trim();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
