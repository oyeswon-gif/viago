// tests/e2e/shop-search.mjs — 제품명 검색 → 이미지·가격 자동 등록 (v58)
// 실행: node tests/e2e/shop-search.mjs   (로컬 서버 + Playwright · 라쿠텐은 모의 응답)
// 확인: ① `AI · 검색 설정`에서 라쿠텐 applicationId·accessKey 저장(이 기기에만)
//       ② `연결 확인`이 라쿠텐 호출 결과를 상태줄에 적는다
//       ③ 한국어 제품명(휴족시간) → 일본어 검색어(休足時間)로 요청, accessKey 는 헤더로
//       ④ 후보 목록(이미지·이름·엔화 가격) → 한 장 탭 → 사진·이름(한국어(원어))·가격·매장·종류 채움
//       ⑤ 저장하면 카드에 라쿠텐 사진과 가격이 붙는다
//       ⑥ 키가 없으면 지어내지 않고 사전·웹 검색 링크로 폴백 ⑦ 오류(잘못된 키)를 문장으로 안내
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.join(ROOT, 'tests/e2e/shots');
const PORT = Number(process.env.PORT || 8937);
const FIXTURE_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/rakuten-items.json'), 'utf8'));
const PROXY_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/rakuten-proxy-items.json'), 'utf8'));
const IMAGE = path.join(ROOT, 'tests/fixtures/hana-capture.png');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const results = [];
const rec = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail: String(detail) }); console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${detail ? ' :: ' + detail : ''}`); return !!ok; };

const RATE = { rates: { KRW: 1, JPY: 1 / 8.36 }, base: 'KRW', provider: 'ExchangeRate-API', providerUpdatedAt: new Date().toISOString(), fetchedAt: Date.now(), live: true };
const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/demo-trip.json'), 'utf8')).trips;
seed[0].destination = '나고야';
seed[0].name = '나고야 여행';
seed[0].start = '2026-12-10';
seed[0].end = '2026-12-13';
seed[0].expenses = [];
seed[0].shopping = [];

const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
  r.end(fs.readFileSync(f));
});

const yen = value => '¥' + new Intl.NumberFormat('ko-KR').format(Math.round(value));
// v66 — 명품(루이비통) 검색은 라쿠텐 후보도 명품 쪽이다. `ルイヴィトン` 이 들어간 검색에는 이 응답을 준다.
const LV_JSON = { ok: true, count: 2, items: [
  { title: '【極美品】ルイ・ヴィトン LOUIS VUITTON ネクタイ モノグラム メンズ シルク ネイビー【中古】', price: 17280, imageUrl: 'https://thumbnail.image.rakuten.co.jp/@0_mall/modestlord/cabinet/lv-tie-1.jpg', shopName: 'MODEST LORD 仙台 楽天市場店', itemUrl: 'https://item.rakuten.co.jp/modestlord/lv-tie-1/' },
  { title: 'ルイヴィトン ネクタイ クラヴァット シルク100％ モノグラム ダミエ', price: 22800, imageUrl: 'https://thumbnail.image.rakuten.co.jp/@0_mall/f-and-s/cabinet/lv-tie-2.jpg', shopName: 'ブランド古着のF&S', itemUrl: 'https://item.rakuten.co.jp/f-and-s/lv-tie-2/' }
] };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise(res => srv.listen(PORT, '127.0.0.1', res));
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Tokyo' });

  const state = { rakuten: [], proxy: [], translate: null, translateCalls: [], gemini: [], geminiReply: null, error: null };
  await ctx.route('**/*', route => {
    const req = route.request();
    const u = new URL(req.url());
    const host = u.hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.continue();
    // 기본 무료 검색 서버(VIAGO Apps Script 프록시) — 요청을 기록하고 모의 응답을 준다.
    if (/^script\.google\.com$/.test(host) || /^script\.googleusercontent\.com$/.test(host)) {
      state.proxy.push({ url: u.href, q: u.searchParams.get('q') || '', limit: u.searchParams.get('limit') || '' });
      const reply = /ルイヴィトン|ルイ・ヴィトン/.test(u.searchParams.get('q') || '') ? LV_JSON : PROXY_JSON;
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) });
    }
    // 라쿠텐 상품 검색 — 요청을 기록하고 모의 응답을 준다.
    if (/openapi\.rakuten\.co\.jp|app\.rakuten\.co\.jp/.test(host)) {
      state.rakuten.push({ url: u.href, keyword: u.searchParams.get('keyword') || '', appId: u.searchParams.get('applicationId') || '', header: req.headers()['accesskey'] || '' });
      if (state.error) return route.fulfill({ status: state.error.status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(state.error.body) });
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }, body: JSON.stringify(FIXTURE_JSON) });
    }
    // 상품 사진(CDN) — 실제 이미지를 돌려줘 카드·썸네일이 그려지는지 본다.
    if (/thumbnail\.image\.rakuten\.co\.jp/.test(host)) return route.fulfill({ status: 200, headers: { 'content-type': 'image/png' }, body: fs.readFileSync(IMAGE) });
    // 무료 번역(번역이 필요한 후보에서만) — 사전에 있는 상품은 번역을 부르지 않는다.
    if (/^(clients5\.google\.com|translate\.googleapis\.com|api\.mymemory\.translated\.net)$/.test(host)) {
      state.translateCalls.push(u.href);
      if (!state.translate) return route.abort();
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }, body: JSON.stringify(state.translate) });
    }
    // Gemini — 검색어 변환(v64)·사진 정리에서만 부른다. 무엇을 물었는지 기록하고 모의 답을 준다.
    if (/^generativelanguage\.googleapis\.com$/.test(host)) {
      state.gemini.push({ url: u.href, body: req.postData() || '' });
      if (!state.geminiReply) return route.abort();
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(state.geminiReply) }] }, groundingMetadata: {} }] }) });
    }
    return route.abort();
  });

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(([trips, rate]) => {
    localStorage.setItem('journey-note-trips', JSON.stringify(trips));
    localStorage.setItem('journey-note-current-trip', 'demo-trip');
    localStorage.setItem('journey-note-voter', '재원');
    localStorage.setItem('journey-note-exchange-rate', JSON.stringify(rate));
  }, [seed, RATE]);

  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#dateTabs button', { timeout: 45000 });
  await page.waitForTimeout(1500);
  await page.locator('.nav-item[data-view="shop"]').click();
  await page.waitForTimeout(500);
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(400);

  // T1 — 시트 안 검색 UI
  const ui = await page.evaluate(() => ({
    open: document.querySelector('#shopSheet').open,
    input: !!document.querySelector('#shopSearchInput'),
    button: document.querySelector('#shopSearchGo')?.textContent.trim(),
    status: document.querySelector('#shopSearchStatus')?.textContent || '',
    settings: document.querySelector('#shopAiKeyLink')?.textContent.trim(),
    h: Math.round(document.querySelector('#shopSearchGo').getBoundingClientRect().height),
    typed: document.querySelector('#shopSearchInput')?.getAttribute('enterkeyhint')
  }));
  rec('T1 시트에 제품명 검색칸·버튼이 있고 44px 터치 타겟', ui.open && ui.input && ui.button === '이미지·가격 찾기' && ui.h >= 44 && ui.typed === 'search', JSON.stringify(ui));
  rec('T1b 설정 링크 이름이 AI · 검색 설정으로 바뀌었다', ui.settings === 'AI · 검색 설정', ui.settings);

  // T2 — 키가 없을 때: 기본 무료 검색(프록시)으로 바로 찾는다
  await page.fill('#shopSearchInput', '휴족시간');
  await page.locator('#shopSearchGo').click();
  await page.waitForSelector('#shopSearchResults:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(400);
  const noKey = await page.evaluate(() => ({
    status: document.querySelector('#shopSearchStatus').textContent,
    shown: !document.querySelector('#shopSearchResults').hidden,
    count: document.querySelectorAll('#shopSearchResults .shop-result').length,
    first: document.querySelector('#shopSearchResults .shop-result strong')?.textContent || '',
    meta: document.querySelector('#shopSearchResults .shop-result em')?.textContent || '',
    img: document.querySelector('#shopSearchResults .shop-result img')?.getAttribute('src') || '',
    web: !document.querySelector('#shopWebLink').hidden
  }));
  rec('T2 키가 없어도 기본 무료 검색으로 라쿠텐 후보를 받아 온다', state.proxy.length === 1 && noKey.shown && noKey.count === 2 && state.rakuten.length === 0, `프록시 ${state.proxy.length}회 · 후보 ${noKey.count}건 · API ${state.rakuten.length}회`);
  rec('T2b 무료 검색에는 일본어 검색어(q)와 limit 만 보낸다(내 데이터 없음)', /休足時間/.test(state.proxy[0].q) && state.proxy[0].limit === '6' && !/journey|token|key/i.test(state.proxy[0].url), state.proxy[0] ? state.proxy[0].url.slice(0, 120) : 'no call');
  rec('T2c 기본 무료 검색 후보도 사진·이름·엔화 가격으로 보인다', noKey.count === 2 && /휴족시간/.test(noKey.first) && /¥980/.test(noKey.meta) && /thumbnail\.image\.rakuten\.co\.jp/.test(noKey.img), `${noKey.first} / ${noKey.meta}`);

  // T2f — v64: 한국어 별명(동전파스) → 일본 정식 상품명(ロイヒつぼ膏)으로 묻는다
  state.proxy = [];
  await page.fill('#shopSearchInput', '동전파스');
  await page.locator('#shopSearchGo').click();
  await page.waitForSelector('#shopSearchResults:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(300);
  const alias = await page.evaluate(() => ({
    status: document.querySelector('#shopSearchStatus').textContent,
    count: document.querySelectorAll('#shopSearchResults .shop-result').length
  }));
  rec('T2f 동전파스 검색은 한글이 아니라 ロイヒつぼ膏 로 라쿠텐에 묻는다(엉뚱한 상품이 오지 않게)',
    state.proxy.length === 1 && state.proxy[0].q === 'ロイヒつぼ膏' && !/[가-힣]/.test(state.proxy[0].q) && alias.count === 2,
    `q=${state.proxy[0] ? state.proxy[0].q : 'no call'} · 후보 ${alias.count}`);

  // T2d — 키가 없을 때 AI · 검색 설정: "기본 무료 일본 상품 검색 연결됨" + 연결 확인이 프록시로 시험
  await page.locator('#shopAiKeyLink').click();
  await page.waitForTimeout(250);
  const keylessSettings = await page.evaluate(() => ({
    open: document.querySelector('#shopKeyDialog').open,
    state: document.querySelector('#shopRakutenState').textContent
  }));
  rec('T2d 키가 없어도 설정 창이 기본 무료 검색 연결됨을 보여 준다', keylessSettings.open && /기본 무료 일본 상품 검색이 연결/.test(keylessSettings.state), keylessSettings.state.slice(0, 50));
  state.proxy = [];
  await page.locator('#shopKeyTest').click();
  await page.waitForTimeout(1600);
  const proxyTest = await page.evaluate(() => document.querySelector('#shopRakutenState').textContent);
  rec('T2e 연결 확인이 무료 검색 서버를 한 번 시험한다', /기본 무료 검색 정상/.test(proxyTest) && state.proxy.length === 1, proxyTest.slice(0, 60));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // T3 — 설정 시트: 라쿠텐 applicationId·accessKey 저장(이 기기에만)
  await page.locator('#shopAiKeyLink').click();
  await page.waitForTimeout(250);
  const settings = await page.evaluate(() => ({
    open: document.querySelector('#shopKeyDialog').open,
    title: document.querySelector('#shopKeyTitle').textContent,
    id: !!document.querySelector('#shopRakutenId'),
    key: document.querySelector('#shopRakutenKey')?.type,
    state: document.querySelector('#shopRakutenState').textContent,
    link: document.querySelector('#shopKeyForm a[href*="webservice.rakuten.co.jp"]') ? true : false
  }));
  rec('T3 설정 창이 AI · 검색 설정이고 라쿠텐 두 칸(비밀번호 입력)과 발급 안내가 있다', settings.open && settings.title === 'AI · 검색 설정' && settings.id && settings.key === 'password' && settings.link && /기본 무료 일본 상품 검색이 연결/.test(settings.state), JSON.stringify(settings));
  await page.fill('#shopRakutenId', '11111111-2222-3333-4444-555555555555');
  await page.fill('#shopRakutenKey', 'pk_test_access_key');
  await page.screenshot({ path: path.join(SHOTS, 'shop-search-settings-390.png') });
  await page.locator('#shopKeySave').click();
  await page.waitForTimeout(400);
  const stored = await page.evaluate(() => ({
    id: localStorage.getItem('journey-note-shop-rakuten-appid'),
    key: localStorage.getItem('journey-note-shop-rakuten-accesskey'),
    inCode: /pk_test_access_key|11111111-2222/.test(document.documentElement.innerHTML)
  }));
  rec('T3b 두 값이 이 기기(localStorage)에만 저장되고 화면 코드에는 남지 않는다', stored.id === '11111111-2222-3333-4444-555555555555' && stored.key === 'pk_test_access_key' && stored.inCode === false, JSON.stringify({ id: !!stored.id, key: !!stored.key, inCode: stored.inCode }));

  // T4 — 연결 확인: 라쿠텐을 실제로 한 번 불러 본다
  await page.locator('#shopAiKeyLink').click();
  await page.waitForTimeout(200);
  state.rakuten = [];
  await page.locator('#shopKeyTest').click();
  await page.waitForTimeout(1800);
  const tested = await page.evaluate(() => document.querySelector('#shopRakutenState').textContent);
  rec('T4 연결 확인이 새 엔드포인트로 검색해 키 상태를 알려 준다', /키 정상 · 신 엔드포인트/.test(tested) && state.rakuten.length === 1 && /20260701/.test(state.rakuten[0].url), tested);
  rec('T4b accessKey 는 주소가 아니라 헤더로 나간다', state.rakuten[0] && state.rakuten[0].header === 'pk_test_access_key' && !/pk_test_access_key/.test(state.rakuten[0].url), state.rakuten[0] ? 'header OK' : 'no call');
  await page.keyboard.press('Escape');   // 설정 창만 닫는다(`키 지우기`·`저장` 버튼은 누르지 않는다)
  await page.waitForTimeout(300);

  // T5 — 한국어 제품명 검색 → 후보 → 탭해서 채우기
  if (!(await page.evaluate(() => document.querySelector('#shopSheet').open))) { await page.locator('#shopAiOpen').click(); await page.waitForTimeout(400); }
  state.rakuten = [];
  await page.fill('#shopSearchInput', '휴족시간');
  await page.locator('#shopSearchGo').click();
  await page.waitForSelector('#shopSearchResults:not([hidden])', { timeout: 10000 });
  await page.waitForTimeout(500);
  const found = await page.evaluate(() => ({
    items: [...document.querySelectorAll('#shopSearchResults .shop-result')].map(b => ({
      label: b.querySelector('strong').textContent,
      meta: b.querySelector('em').textContent,
      img: b.querySelector('img')?.getAttribute('src') || ''
    })),
    status: document.querySelector('#shopSearchStatus').textContent,
    h: Math.round(document.querySelector('.shop-result').getBoundingClientRect().height)
  }));
  rec('T5 휴족시간 → 일본어 검색어(休足時間)로 라쿠텐에 묻는다', state.rakuten.length === 1 && /休足時間/.test(state.rakuten[0].keyword) && state.rakuten[0].appId === '11111111-2222-3333-4444-555555555555', state.rakuten[0] ? state.rakuten[0].keyword : 'no call');
  rec('T5b 후보가 사진·이름·엔화 가격으로 보인다', found.items.length === 2 && found.items[0].label === '휴족시간 18매' && /¥980/.test(found.items[0].meta) && /thumbnail\.image\.rakuten\.co\.jp/.test(found.items[0].img) && found.h >= 44, JSON.stringify(found.items[0]));
  rec('T5c 후보 사진은 카드용 320px 로 받는다', /_ex=320x320/.test(found.items[0].img), found.items[0].img);
  await page.screenshot({ path: path.join(SHOTS, 'shop-search-results-390.png') });

  await page.locator('#shopSearchResults .shop-result').first().click();
  await page.waitForTimeout(700);
  const picked = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    price: document.querySelector('#shopPrice').value,
    won: document.querySelector('#shopPriceWon').textContent,
    store: document.querySelector('#shopStore').value,
    cat: document.querySelector('#shopCatChips .shop-chip.active')?.textContent,
    img: document.querySelector('#shopPhotoPreview img')?.getAttribute('src') || '',
    status: document.querySelector('#shopAiStatus').textContent,
    resultsHidden: document.querySelector('#shopSearchResults').hidden
  }));
  rec('T5d 고른 후보로 사진·이름(한국어(원어))·가격·매장·종류가 채워진다',
    /휴족시간 18매\(休足時間 18枚\)/.test(picked.name) && picked.price === '980' && /마츠모토키요시/.test(picked.store) && picked.cat === '드럭', JSON.stringify(picked));
  rec('T5e 시트 사진칸에 라쿠텐 상품 사진이 들어가고 후보 목록은 접힌다', /thumbnail\.image\.rakuten\.co\.jp/.test(picked.img) && picked.resultsHidden === true, picked.img.slice(0, 70));
  rec('T5f 어디서 가져왔는지 상태줄에 적는다', /라쿠텐에서 가져왔어요/.test(picked.status) && /¥980/.test(picked.status), picked.status.slice(0, 50));
  rec('T5g 사전에 있는 상품은 무료 번역을 부르지 않는다', state.translateCalls.length === 0, String(state.translateCalls.length));
  await page.screenshot({ path: path.join(SHOTS, 'shop-search-filled-390.png') });

  // T6 — 저장하면 카드에 사진·가격이 붙는다
  await page.locator('#shopSave').click();
  await page.waitForTimeout(800);
  const card = await page.evaluate(() => {
    const el = document.querySelector('#shopGrid .shop-card');
    return {
      name: el?.querySelector('.shop-card-name')?.textContent || '',
      img: el?.querySelector('.shop-thumb img')?.getAttribute('src') || '',
      price: el?.querySelector('.shop-card-price')?.textContent || '',
      total: document.querySelector('#shopTotalJpy').textContent,
      stored: (JSON.parse(localStorage.getItem('journey-note-trips'))[0].shopping || [])[0] || null
    };
  });
  rec('T6 저장하면 카드에 라쿠텐 사진과 엔화 가격이 붙는다', /휴족시간/.test(card.name) && /thumbnail\.image\.rakuten\.co\.jp/.test(card.img) && card.price.includes(yen(980)) && card.total === yen(980), `${card.name} / ${card.price} / ${card.total}`);
  rec('T6b 저장된 항목은 사진 주소(짧은 문자열)와 가격만 갖는다(용량 부담 없음)', card.stored && /^https:/.test(card.stored.image) && String(card.stored.image).length < 200 && card.stored.priceJpy === 980, card.stored ? `${String(card.stored.image).length}자` : 'none');

  // T7 — 잘못된 키: 오류를 문장으로 안내하고 지어내지 않는다
  state.error = { status: 403, body: { errors: { errorCode: 403, errorMessage: 'Invalid Access Key' } } };
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(400);
  await page.fill('#shopSearchInput', '휴족시간');
  await page.locator('#shopSearchGo').click();
  await page.waitForTimeout(900);
  const failed = await page.evaluate(() => ({
    status: document.querySelector('#shopSearchStatus').textContent,
    shown: !document.querySelector('#shopSearchResults').hidden,
    name: document.querySelector('#shopName').value
  }));
  rec('T7 잘못된 키는 그 사실을 문장으로 알려 준다(빈 결과를 채우지 않는다)', /Access Key가 올바르지 않아요/.test(failed.status) && !failed.shown && failed.name === '', failed.status);
  state.error = null;

  // T7b — 2026년 개편 뒤에는 App ID 만으로는 안 된다(액세스 키 없이 보내면 구 엔드포인트가 'specify valid applicationId').
  await page.evaluate(() => localStorage.removeItem('journey-note-shop-rakuten-accesskey'));
  state.error = { status: 400, body: { error: 'wrong_parameter', error_description: 'specify valid applicationId' } };
  await page.fill('#shopSearchInput', '휴족시간');
  await page.locator('#shopSearchGo').click();
  await page.waitForTimeout(900);
  const idOnly = await page.evaluate(() => document.querySelector('#shopSearchStatus').textContent);
  rec('T7b App ID 만 넣었으면 액세스 키도 필요하다고 알려 준다', /Access Key와 함께/.test(idOnly), idOnly.slice(0, 60));
  state.error = null;
  await page.evaluate(() => localStorage.setItem('journey-note-shop-rakuten-accesskey', 'pk_test_access_key'));

  // T8 — 검색 결과 0건
  state.rakuten = [];
  await ctx.route('**/*', route => route.request().url().includes('openapi.rakuten.co.jp') ? route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ Items: [] }) }) : route.fallback());
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.fill('#shopSearchInput', 'ゼンゼン無い商品XYZ');
  await page.locator('#shopSearchGo').click();
  await page.waitForTimeout(900);
  const empty = await page.evaluate(() => ({ status: document.querySelector('#shopSearchStatus').textContent, web: !document.querySelector('#shopWebLink').hidden }));
  rec('T8 결과가 없으면 없다고 말하고 웹 검색으로 넘긴다', /상품이 없어요/.test(empty.status) && empty.web, empty.status.slice(0, 60));
  await page.screenshot({ path: path.join(SHOTS, 'shop-search-empty-390.png') });

  // T10 — v64: 사전에 없는 한국어 이름은 **한글 그대로 라쿠텐에 보내지 않는다** (글자로 흩어 맞혀 엉뚱한 상품이 왔다)
  await page.evaluate(() => {
    localStorage.removeItem('journey-note-shop-rakuten-appid');
    localStorage.removeItem('journey-note-shop-rakuten-accesskey');
    localStorage.removeItem('journey-note-shop-ai-key');
  });
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  state.proxy = []; state.gemini = [];
  await page.fill('#shopSearchInput', '없는상품이름');
  await page.locator('#shopSearchGo').click();
  await page.waitForTimeout(700);
  const unknownKo = await page.evaluate(() => ({
    status: document.querySelector('#shopSearchStatus').textContent,
    web: !document.querySelector('#shopWebLink').hidden,
    shown: !document.querySelector('#shopSearchResults').hidden
  }));
  rec('T10 사전에 없는 한국어는 한글 그대로 라쿠텐에 보내지 않고, 번역까지 실패했을 때만 안내한다',
    /이름을 일본어로 바꾸지 못했어요/.test(unknownKo.status) && state.proxy.length === 0 && state.gemini.length === 0 && unknownKo.web && !unknownKo.shown,
    `${unknownKo.status.slice(0, 50)} · 프록시 ${state.proxy.length}회 · AI ${state.gemini.length}회`);

  // T11 — v64: 사전에 없는 한국어 + Gemini 키 = '일본 정식 상품명'으로 바꿔 찾는다(직역 금지)
  state.geminiReply = { query: 'ロイヒつぼ膏' };
  state.proxy = []; state.gemini = [];
  await page.evaluate(() => localStorage.setItem('journey-note-shop-ai-key', 'test-gemini-key'));
  await page.fill('#shopSearchInput', '무릎에 붙이는 파스');
  await page.locator('#shopSearchGo').click();
  await page.waitForSelector('#shopSearchResults:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(400);
  const viaAi = await page.evaluate(() => ({
    status: document.querySelector('#shopSearchStatus').textContent,
    count: document.querySelectorAll('#shopSearchResults .shop-result').length
  }));
  rec('T11 사전에 없는 한국어 이름은 Gemini 에게 직역이 아닌 일본 정식 상품명으로 물어본다',
    state.gemini.length === 1 && /직역하지 마라/.test(state.gemini[0].body) && /동전파스=ロイヒつぼ膏/.test(state.gemini[0].body) && state.proxy.length === 1 && state.proxy[0].q === 'ロイヒつぼ膏' && viaAi.count === 2,
    `AI ${state.gemini.length}회 · q=${state.proxy[0] ? state.proxy[0].q : 'no call'} · 후보 ${viaAi.count}`);
  await page.evaluate(() => localStorage.removeItem('journey-note-shop-ai-key'));
  state.geminiReply = null;

  // T12 — v66: 사전에 없는 한국어도 브랜드·품목 낱말 표로 일본어가 되면 **번역 API 없이** 바로 찾는다
  //   재원 님 12-04: `루이비통 넥터이` 를 찾으니 "사전에 없는 이름이에요" 로 막혔다.
  state.proxy = []; state.gemini = []; state.translateCalls = []; state.translate = null;
  await page.evaluate(() => { const b = document.querySelector('#shopSearchResults'); b.hidden = true; b.innerHTML = ''; });
  await page.fill('#shopSearchInput', '루이비통 넥타이');
  await page.locator('#shopSearchGo').click();
  await page.waitForSelector('#shopSearchResults:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(400);
  const lv = await page.evaluate(() => ({
    status: document.querySelector('#shopSearchStatus').textContent,
    count: document.querySelectorAll('#shopSearchResults .shop-result').length,
    first: document.querySelector('#shopSearchResults .shop-result strong')?.textContent || '',
    meta: document.querySelector('#shopSearchResults .shop-result em')?.textContent || '',
    img: document.querySelector('#shopSearchResults .shop-result img')?.getAttribute('src') || ''
  }));
  rec('T12 루이비통 넥타이 → ルイヴィトン ネクタイ 로 라쿠텐에서 찾는다(한글 직송·안내 문구 없음)',
    state.proxy.length === 1 && state.proxy[0].q === 'ルイヴィトン ネクタイ' && lv.count === 2 && !/사전에 없는/.test(lv.status),
    `q=${state.proxy[0] ? state.proxy[0].q : 'no call'} · 후보 ${lv.count} · ${lv.status.slice(0, 40)}`);
  rec('T12b 바꿔서 찾은 일본어 검색어를 상태줄에 보여 준다(무엇으로 찾았는지)',
    /ルイヴィトン ネクタイ/.test(lv.status) && /찾았어요/.test(lv.status), lv.status.slice(0, 60));
  rec('T12c 후보가 사진·엔화 가격으로 보인다', lv.count === 2 && /¥17,280/.test(lv.meta) && /thumbnail\.image\.rakuten\.co\.jp/.test(lv.img), `${lv.first} / ${lv.meta}`);
  rec('T12d 낱말 표로 온전히 바뀌면 무료 번역·Gemini 를 부르지 않는다', state.translateCalls.length === 0 && state.gemini.length === 0,
    `번역 ${state.translateCalls.length}회 · AI ${state.gemini.length}회`);

  // T12e — 한 글자 오타(재원 님이 실제로 적은 `넥터이`)도 사전에서 바로잡아 같은 검색어로 간다
  state.proxy = []; state.translateCalls = [];
  await page.evaluate(() => { const b = document.querySelector('#shopSearchResults'); b.hidden = true; b.innerHTML = ''; });
  await page.fill('#shopSearchInput', '루이비통 넥터이');
  await page.locator('#shopSearchGo').click();
  await page.waitForSelector('#shopSearchResults:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(300);
  rec('T12e 한 글자 오타(루이비통 넥터이)도 번역이 막히면 사전으로 바로잡아 ルイヴィトン ネクタイ 로 찾는다',
    state.proxy.length === 1 && state.proxy[0].q === 'ルイヴィトン ネクタイ' && !/[가-힣]/.test(state.proxy[0].q),
    `q=${state.proxy[0] ? state.proxy[0].q : 'no call'} · 번역 ${state.translateCalls.length}회`);

  // T12f — 후보를 누르면 이름이 `한국어(원어)` 로 채워진다(번역 모의: ルイ・ヴィトン … → 루이비통 넥타이)
  state.translate = [[['루이비통 넥타이', 'ルイ・ヴィトン ネクタイ モノグラム メンズ シルク ネイビー']]];
  await page.locator('#shopSearchResults .shop-result').first().click();
  await page.waitForTimeout(700);
  const lvPicked = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    price: document.querySelector('#shopPrice').value,
    img: document.querySelector('#shopPhotoPreview img')?.getAttribute('src') || '',
    status: document.querySelector('#shopAiStatus').textContent
  }));
  rec('T12f 고른 명품 후보가 한국어(원어) 이름·엔화 가격·사진으로 채워진다',
    /^루이비통 넥타이\(/.test(lvPicked.name) && /ルイ・ヴィトン/.test(lvPicked.name) && /17,?280/.test(lvPicked.price) && /thumbnail\.image\.rakuten\.co\.jp/.test(lvPicked.img),
    `${lvPicked.name.slice(0, 50)} / ${lvPicked.price}`);
  await page.screenshot({ path: path.join(SHOTS, 'shop-search-lv-filled-390.png') });
  state.translate = null;

  // T13 — 낱말 표에 없는 한국어는 무료 번역(ko→ja)으로 바꾼 뒤 라쿠텐에 묻는다(키 없이)
  state.proxy = []; state.translateCalls = []; state.translate = [[['白いスニーカー', '흰색 스니커즈 신발']]];
  await page.evaluate(() => { const b = document.querySelector('#shopSearchResults'); b.hidden = true; b.innerHTML = ''; });
  await page.locator('#shopSearchInput').fill('흰색 스니커즈 신발');
  await page.locator('#shopSearchGo').click();
  await page.waitForSelector('#shopSearchResults:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(300);
  const viaFree = await page.evaluate(() => ({
    status: document.querySelector('#shopSearchStatus').textContent,
    count: document.querySelectorAll('#shopSearchResults .shop-result').length
  }));
  rec('T13 사전에 일부만 걸린 한국어는 무료 번역(ko→ja)으로 바꿔 찾는다',
    state.translateCalls.length >= 1 && /langpair=ko\|ja|tl=ja/.test(state.translateCalls[0]) && state.proxy.length === 1 && state.proxy[0].q === '白いスニーカー' && viaFree.count === 2,
    `번역 ${state.translateCalls.length}회 · q=${state.proxy[0] ? state.proxy[0].q : 'no call'} · 후보 ${viaFree.count}`);
  state.translate = null;

  // T13b — 번역까지 완전히 실패했을 때만 안내를 띄우고, 한글은 보내지 않는다
  state.proxy = [];
  await page.evaluate(() => { const b = document.querySelector('#shopSearchResults'); b.hidden = true; b.innerHTML = ''; });
  await page.locator('#shopSearchInput').fill('흰색 스니커즈 신발');
  await page.evaluate(() => localStorage.removeItem('journey-note-shop-tr-ja'));
  await page.locator('#shopSearchGo').click();
  await page.waitForTimeout(2600);
  const allFailed = await page.evaluate(() => ({ status: document.querySelector('#shopSearchStatus').textContent, web: !document.querySelector('#shopWebLink').hidden }));
  // T13b — 번역이 실패해도 낱말 표로 바뀐 부분이 있으면 그것으로 찾는다(한글 직송은 여전히 금지)
  rec('T13b 번역이 실패해도 낱말 표로 바뀐 부분이 있으면 그것으로 찾는다(한글 직송 없음)',
    state.proxy.length === 1 && state.proxy[0].q === 'スニーカー 靴' && !/[가-힣]/.test(state.proxy[0].q) && allFailed.web === false,
    `q=${state.proxy[0] ? state.proxy[0].q : 'no call'} · 프록시 ${state.proxy.length}회 · ${allFailed.status.slice(0, 40)}`);

  rec('T9 콘솔 오류 없이 동작한다', errors.length === 0, errors.slice(0, 3).join(' | ') || '0건');
  await browser.close();
  srv.close();
  const passed = results.filter(r => r.ok).length;
  fs.writeFileSync(path.join(SHOTS, 'shop-search-last-run.json'), JSON.stringify(results, null, 2));
  console.log(`\n${passed}/${results.length} 통과`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); srv.close(); process.exit(1); });
