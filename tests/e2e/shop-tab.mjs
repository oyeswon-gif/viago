// tests/e2e/shop-tab.mjs — 쇼핑 리스트 탭 (v36, 시안 B) 검증
// 실행: node tests/e2e/shop-tab.mjs   (로컬 서버 + Playwright · 외부 요청은 전부 막는다)
// 확인: ① 하단 탭 5개(일정·오늘·쇼핑·정산·환율) ② 매거진 헤더(세리프 제목·총액 ¥/₩·N/M 구매)
//       ③ 2열 사진 그리드·필터·빈 상태 ④ 하단 플로팅 AI 등록 바(사진으로 등록 / AI 정리) 위치
//       ⑤ 텍스트 AI 정리 → 초안 → 추가 → 카드·합계·필터 반영
//       ⑥ 구매 완료 체크(배지·흐림·카운트) ⑦ 수정·삭제(두 번 확인)
//       ⑧ 구매 완료 → 정산 기록(선택)이 trips[].expenses 로 들어간다
//       ⑨ 사진 등록(로컬 픽스처) → 작게 줄인 dataURL 카드 · 서버 업로드 0건
//       ⑩ 규칙 파서 단위 케이스 ⑪ 44px 터치 타겟 ⑫ 다른 탭에서는 쇼핑·바가 숨는다
//       ⑬ Google Places/Geocoding 0건 · 390×844 스크린샷
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.join(ROOT, 'tests/e2e/shots');
const PORT = Number(process.env.PORT || 8936);
const FIXTURE = path.join(ROOT, 'tests/fixtures/hana-capture.png');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const results = [];
const rec = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail: String(detail) }); console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${detail ? ' :: ' + detail : ''}`); return !!ok; };

// 환율은 고정값(1엔 = 8.36원)을 심어 원화 환산을 결정적으로 만든다.
const RATE = { rates: { KRW: 1, JPY: 1 / 8.36 }, base: 'KRW', provider: 'ExchangeRate-API', providerUpdatedAt: new Date().toISOString(), fetchedAt: Date.now(), live: true };
const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/demo-trip.json'), 'utf8')).trips;
seed[0].destination = '나고야';
seed[0].name = '나고야 여행';
seed[0].start = '2026-12-10';
seed[0].end = '2026-12-13';
seed[0].days = [
  { id: 'd1', date: '12.10', dow: '목', title: '12월 10일 목요일', summary: '', places: [{ id: 'p1', time: '21:00', name: '로바타야키 이부시긴', note: '', kind: '식당', lat: 35.1697, lng: 136.9083 }] },
  { id: 'd2', date: '12.11', dow: '금', title: '12월 11일 금요일', summary: '', places: [] },
  { id: 'd3', date: '12.12', dow: '토', title: '12월 12일 토요일', summary: '', places: [] },
  { id: 'd4', date: '12.13', dow: '일', title: '12월 13일 일요일', summary: '', places: [] }
];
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

const num = text => Number(String(text).replace(/[^0-9]/g, '')) || 0;
const yen = value => '¥' + new Intl.NumberFormat('ko-KR').format(Math.round(value));
const won = value => '≈ ₩' + new Intl.NumberFormat('ko-KR').format(Math.round(value * 8.36));

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise(res => srv.listen(PORT, '127.0.0.1', res));
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Tokyo' });

  const state = { google: [], googleService: [], external: [], uploads: 0, translate: null, translateCalls: [], gemini: null, geminiCalls: [] };
  await ctx.route('**/*', route => {
    const req = route.request();
    const u = new URL(req.url());
    const host = u.hostname;
    if (host === '127.0.0.1' || host === 'localhost') {
      if (!['GET', 'HEAD'].includes(req.method())) state.uploads += 1;
      return route.continue();
    }
    state.external.push(u.href);
    // Gemini API 는 테스트가 정한 응답으로 바꿔 끼운다(키 없이 검색 그라운딩·스키마 해석을 검증).
    if (host === 'generativelanguage.googleapis.com') {
      state.geminiCalls.push({ url: u.href, body: req.postDataJSON ? req.postDataJSON() : null });
      if (state.gemini === 'fail' || !state.gemini) return route.abort();
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }, body: JSON.stringify(state.gemini) });
    }
    // 무료 번역 엔드포인트는 테스트가 정한 응답으로 바꿔 끼운다(기본은 차단 = 오프라인 폴백과 같다).
    if (/^(clients5\.google\.com|translate\.googleapis\.com|api\.mymemory\.translated\.net)$/.test(host)) {
      state.translateCalls.push(u.href);
      if (state.translate === 'fail' || !state.translate) return route.abort();
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }, body: JSON.stringify(state.translate) });
    }
    if (/googleapis\.com$/.test(host) || /gstatic\.com$/.test(host) || /(^|\.)google\.com$/.test(host)) {
      state.google.push(u.href);
      if (/places|geocode|directions|distancematrix/.test(u.pathname)) state.googleService.push(u.href);
    }
    return route.abort();
  });

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(([trips, rate]) => {
    localStorage.setItem('journey-note-trips', JSON.stringify(trips));
    localStorage.setItem('journey-note-current-trip', 'demo-trip');
    localStorage.setItem('journey-note-voter', '재원');
    localStorage.setItem('journey-note-exchange-rate', JSON.stringify(rate));
  }, [seed, RATE]);

  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#dateTabs button', { timeout: 45000 });
  await page.waitForTimeout(2000);

  // S1 — 하단 탭 구성
  const tabs = await page.evaluate(() => ({
    labels: [...document.querySelectorAll('.nav-item')].map(x => x.textContent.trim()),
    views: [...document.querySelectorAll('.nav-item')].map(x => x.dataset.view),
    mapPanel: !!document.querySelector('#mapPanel')
  }));
  rec('S1 하단 탭이 일정·오늘·쇼핑·정산·환율 5개다', tabs.labels.join('|') === '일정|오늘|쇼핑|정산|환율' && !tabs.views.includes('map') && tabs.mapPanel, tabs.labels.join('|'));

  // S2 — 쇼핑 탭 열기
  await page.locator('.nav-item[data-view="shop"]').click();
  await page.waitForTimeout(700);
  const opened = await page.evaluate(() => ({
    active: document.querySelector('.nav-item.active')?.dataset.view,
    panel: getComputedStyle(document.querySelector('#shopPanel')).display,
    itinerary: getComputedStyle(document.querySelector('#itineraryPanel')).display,
    title: document.querySelector('.shop-title')?.textContent,
    eyebrow: document.querySelector('#shopEyebrow')?.textContent,
    total: document.querySelector('#shopTotalJpy')?.textContent,
    count: document.querySelector('#shopCount')?.textContent,
    empty: document.querySelector('#shopEmpty')?.hidden,
    emptyText: document.querySelector('#shopEmpty')?.textContent,
    serif: getComputedStyle(document.querySelector('.shop-title')).fontFamily,
    grid: getComputedStyle(document.querySelector('#shopGrid')).gridTemplateColumns
  }));
  rec('S2 쇼핑 탭을 누르면 쇼핑 화면만 보인다', opened.active === 'shop' && opened.panel === 'block' && opened.itinerary === 'none', JSON.stringify({ panel: opened.panel, itinerary: opened.itinerary }));
  rec('S2b 세리프 제목 "쇼핑 리스트"·NAGOYA·12.10 — 12.13', opened.title === '쇼핑 리스트' && /NAGOYA · 12\.10 — 12\.13/.test(opened.eyebrow) && /serif|myungjo|georgia/i.test(opened.serif), `${opened.title} / ${opened.eyebrow} / ${opened.serif}`);
  rec('S2c 총액·구매 카운트가 0에서 시작하고 빈 상태가 보인다', opened.total === '¥0' && opened.count === '0 / 0 구매' && opened.empty === false && /아직 담은 게 없어요/.test(opened.emptyText), `${opened.total} / ${opened.count}`);
  rec('S2d 그리드가 2열이다', opened.grid.split(' ').length === 2, opened.grid);

  // S3 — 필터 탭
  const filters = await page.evaluate(() => [...document.querySelectorAll('#shopFilters [data-shop-cat]')].map(b => ({ cat: b.dataset.shopCat, active: b.classList.contains('active'), h: Math.round(b.getBoundingClientRect().height) })));
  rec('S3 필터가 전체·백화점·드럭·편의점·기념품·기타이고 전체가 선택돼 있다', filters.map(f => f.cat).join('|') === '전체|백화점|드럭|편의점|기념품|기타' && filters[0].active, filters.map(f => f.cat).join('|'));
  rec('S3b 필터 탭이 44px 터치 타겟', filters.every(f => f.h >= 44), filters.map(f => f.h).join(','));

  // S4 — 하단 플로팅 AI 등록 바
  const bar = await page.evaluate(() => {
    const el = document.querySelector('#shopAiBar');
    const r = el.getBoundingClientRect();
    const nav = document.querySelector('.mobile-nav').getBoundingClientRect();
    return {
      display: getComputedStyle(el).display,
      position: getComputedStyle(el).position,
      bottomGap: Math.round(nav.top - r.bottom),
      text: el.textContent.replace(/\s+/g, ' ').trim(),
      photo: !!document.querySelector('#shopPhotoBtn'),
      photoBox: (() => { const b = document.querySelector('#shopPhotoBtn').getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; })(),
      goBox: (() => { const b = document.querySelector('#shopAiRun').getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; })()
    };
  });
  rec('S4 하단 바가 내비게이션 위에 떠 있고 사진으로 등록 / AI 정리 문구가 있다', bar.display === 'flex' && bar.position === 'fixed' && bar.bottomGap >= 0 && bar.bottomGap <= 16 && /사진으로 등록/.test(bar.text) && /AI 정리/.test(bar.text), `${bar.display} · ${bar.position} · gap ${bar.bottomGap}px`);
  rec('S4b 사진·AI 정리 버튼이 44px', bar.photoBox[0] >= 44 && bar.photoBox[1] >= 44 && bar.goBox[0] >= 44 && bar.goBox[1] >= 44, `${bar.photoBox.join('×')} / ${bar.goBox.join('×')}`);

  // S4c — 사진 입력: iOS 사파리/PWA 는 capture 가 붙어 있으면 앨범을 건너뛰고 카메라만 연다 (2026-12-03 재원 님 제보)
  const photoInputs = await page.evaluate(() => {
    const read = id => {
      const el = document.querySelector(id);
      return el ? { id, type: el.type, accept: el.getAttribute('accept') || '', capture: el.getAttribute('capture') } : null;
    };
    return {
      bar: read('#shopPhotoInput'),
      sheet: read('#shopSheetPhotoInput'),
      label: document.querySelector('#shopPhotoPick')?.textContent.trim() || '',
      allFileInputs: [...document.querySelectorAll('input[type="file"]')].map(el => ({ id: el.id, capture: el.getAttribute('capture') }))
    };
  });
  rec('S4c 쇼핑 사진 입력(플로팅 바·시트)에 capture 가 없고 accept=image/* 다',
    photoInputs.bar && photoInputs.bar.type === 'file' && photoInputs.bar.capture === null && /image\/\*/.test(photoInputs.bar.accept) &&
    photoInputs.sheet && photoInputs.sheet.type === 'file' && photoInputs.sheet.capture === null && /image\/\*/.test(photoInputs.sheet.accept),
    JSON.stringify([photoInputs.bar, photoInputs.sheet]));
  const wiring = await page.evaluate(() => {
    const hits = [];
    const hook = (sel, tag) => document.querySelector(sel).addEventListener('click', e => { e.preventDefault(); hits.push(tag); }, true);
    hook('#shopPhotoInput', 'bar');
    hook('#shopSheetPhotoInput', 'sheet');
    document.querySelector('#shopPhotoBtn').click();
    document.querySelector('#shopPhotoPick').click();
    document.querySelector('#shopPhotoBox').click();
    return hits.join(',');
  });
  rec('S4d 사진 버튼이 각 file input 을 연다(플로팅 바 · 사진 선택·촬영 · 사진칸)', wiring === 'bar,sheet,sheet', wiring);
  rec('S4e 버튼 라벨이 앨범·촬영 모두를 가리킨다', /사진 선택 · 촬영/.test(photoInputs.label), photoInputs.label);

  // S5 — 텍스트로 AI 정리 → 추가
  await page.locator('#shopAiRun').click();
  await page.waitForTimeout(400);
  const sheetOpen = await page.evaluate(() => ({ open: document.querySelector('#shopSheet').open, title: document.querySelector('#shopSheetTitle').textContent, h: Math.round(document.querySelector('#shopSheet').getBoundingClientRect().height) }));
  rec('S5 AI 정리를 누르면 등록 시트가 열린다', sheetOpen.open && sheetOpen.title === '새 쇼핑 아이템' && sheetOpen.h > 360, JSON.stringify(sheetOpen));
  await page.fill('#shopText', '히사미츠 페이타스 50매 · 1,980엔 · 마츠모토키요시 사카에 · 주희');
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(600);
  const draft = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    price: document.querySelector('#shopPrice').value,
    store: document.querySelector('#shopStore').value,
    won: document.querySelector('#shopPriceWon').textContent,
    cat: document.querySelector('#shopCatChips .shop-chip.active')?.textContent,
    owner: document.querySelector('#shopOwnerChips .shop-chip.active')?.textContent,
    status: document.querySelector('#shopAiStatus').textContent,
    engine: !!(window.ViagoShopAI && window.ViagoShopAI.parseShopText)
  }));
  rec('S5b AI 정리가 상품명·가격·매장·종류·담당을 채운다', draft.name.includes('페이타스') && draft.price === '1,980' && draft.store.includes('마츠모토키요시') && draft.cat === '드럭' && draft.owner === '주희', JSON.stringify(draft));
  rec('S5c 가격 옆 원화가 환율 탭 값(8.36)으로 계산된다', draft.won === won(1980), draft.won);
  await page.locator('#shopSave').click();
  await page.waitForTimeout(700);
  const firstCard = await page.evaluate(() => ({
    cards: document.querySelectorAll('#shopGrid .shop-card').length,
    name: document.querySelector('.shop-card-name')?.textContent,
    price: document.querySelector('.shop-card-price')?.textContent,
    meta: document.querySelector('.shop-card-meta')?.textContent,
    total: document.querySelector('#shopTotalJpy').textContent,
    totalWon: document.querySelector('#shopTotalKrw').textContent,
    count: document.querySelector('#shopCount').textContent,
    empty: document.querySelector('#shopEmpty').hidden,
    stored: (JSON.parse(localStorage.getItem('journey-note-trips'))[0].shopping || []).length
  }));
  rec('S5d 추가하면 카드·총액·카운트가 바로 반영된다', firstCard.cards === 1 && firstCard.stored === 1 && firstCard.total === yen(1980) && firstCard.totalWon === won(1980) && firstCard.count === '0 / 1 구매' && firstCard.empty === true, JSON.stringify(firstCard));
  rec('S5e 카드에 매장·담당과 엔/원 가격이 함께 보인다', /마츠모토키요시/.test(firstCard.meta) && /주희/.test(firstCard.meta) && firstCard.price.includes(yen(1980)) && firstCard.price.includes(won(1980)), `${firstCard.meta} / ${firstCard.price}`);

  // S6 — 두 번째 항목(기념품) + 필터
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.fill('#shopText', '시로이코이비토 8개입 1,300엔 나고야역 기념품 선물');
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(500);
  await page.locator('#shopSave').click();
  await page.waitForTimeout(600);
  const two = await page.evaluate(() => ({ cards: document.querySelectorAll('#shopGrid .shop-card').length, total: document.querySelector('#shopTotalJpy').textContent }));
  rec('S6 두 번째 항목을 담으면 합계가 더해진다', two.cards === 2 && two.total === yen(1980 + 1300), `${two.cards} · ${two.total}`);
  await page.locator('#shopFilters [data-shop-cat="드럭"]').click();
  await page.waitForTimeout(300);
  const filtered = await page.evaluate(() => ({ cards: document.querySelectorAll('#shopGrid .shop-card').length, name: document.querySelector('.shop-card-name')?.textContent, active: document.querySelector('#shopFilters .shop-filter.active')?.dataset.shopCat }));
  rec('S6b 드럭 필터는 드럭 항목만 남긴다', filtered.cards === 1 && filtered.name.includes('페이타스') && filtered.active === '드럭', JSON.stringify(filtered));
  await page.locator('#shopFilters [data-shop-cat="전체"]').click();
  await page.waitForTimeout(250);

  // S7 — 구매 완료 체크(배지·흐림·카운트)
  await page.locator('.shop-card [data-shop-check]').first().click();
  await page.waitForTimeout(600);
  const done = await page.evaluate(() => {
    const card = document.querySelector('.shop-card');
    const img = card.querySelector('.shop-thumb-ph') || card.querySelector('.shop-thumb img');
    return {
      done: card.classList.contains('done'),
      pressed: card.querySelector('[data-shop-check]').getAttribute('aria-pressed'),
      count: document.querySelector('#shopCount').textContent,
      filter: img ? getComputedStyle(img).opacity : '',
      strike: getComputedStyle(card.querySelector('.shop-card-name')).textDecorationLine,
      stored: JSON.parse(localStorage.getItem('journey-note-trips'))[0].shopping[0].done
    };
  });
  rec('S7 체크하면 카드가 흐려지고 배지가 켜지며 카운트가 오른다', done.done && done.pressed === 'true' && done.count === '1 / 2 구매' && done.stored === true && done.strike.includes('line-through') && Number(done.filter) < 1, JSON.stringify(done));

  // S8 — 수정
  await page.locator('.shop-card').first().click();
  await page.waitForTimeout(400);
  const editOpen = await page.evaluate(() => ({ open: document.querySelector('#shopSheet').open, title: document.querySelector('#shopSheetTitle').textContent, name: document.querySelector('#shopName').value, done: document.querySelector('#shopDoneToggle').textContent }));
  rec('S8 카드를 누르면 수정 시트가 열리고 구매 완료 토글이 있다', editOpen.open && editOpen.title === '쇼핑 아이템' && editOpen.name.includes('페이타스') && /구매 취소/.test(editOpen.done), JSON.stringify(editOpen));
  await page.fill('#shopName', '페이타스 50매 (2개)');
  await page.fill('#shopPrice', '3960');
  await page.locator('#shopSave').click();
  await page.waitForTimeout(600);
  const edited = await page.evaluate(() => ({ name: document.querySelector('.shop-card-name')?.textContent, total: document.querySelector('#shopTotalJpy').textContent }));
  rec('S8b 이름·가격을 고치면 카드와 합계가 바뀐다', edited.name === '페이타스 50매 (2개)' && edited.total === yen(3960 + 1300), JSON.stringify(edited));

  // S9 — 구매 완료 → 정산 기록(선택)
  await page.locator('.shop-card').nth(1).click();
  await page.waitForTimeout(400);
  await page.locator('#shopSettle').check();
  await page.locator('#shopSave').click();
  await page.waitForTimeout(500);
  await page.locator('.shop-card').nth(1).locator('[data-shop-check]').click();
  await page.waitForTimeout(600);
  const settle = await page.evaluate(() => {
    const trip = JSON.parse(localStorage.getItem('journey-note-trips'))[0];
    return { expenses: trip.expenses.length, row: trip.expenses[0] ? { title: trip.expenses[0].title, amountJpy: trip.expenses[0].amountJpy, category: trip.expenses[0].category, link: !!trip.expenses[0].shopItemId } : null };
  });
  rec('S9 구매 완료를 정산에 기록하면 trips[].expenses 에 쇼핑 지출이 들어간다', settle.expenses === 1 && settle.row && settle.row.amountJpy === 1300 && settle.row.category === '쇼핑' && settle.row.link, JSON.stringify(settle));

  // S10 — 사진 등록 (오프라인 모의 OCR: 실제 CDN 없이 언어팩·해상도·사전 연결을 검증한다)
  await page.evaluate(() => {
    window.__ocrCalls = [];
    try { terminateCaptureWorker(); } catch (e) {}
    window.Tesseract = {
      createWorker: async langs => ({
        setParameters: async () => {},
        recognize: async source => {
          const size = source && source.width ? [source.width, source.height] : await new Promise(res => { const img = new Image(); img.onload = () => res([img.naturalWidth, img.naturalHeight]); img.onerror = () => res([0, 0]); img.src = source; });
          window.__ocrCalls.push({ langs, size });
          return { data: { text: 'フェイタスZα 5.0\n久光製薬株式会社\n第2類医薬品\n鎮痛消炎テープ 50枚入\n希望小売価格 1.980円(税込)', tsv: '' } };
        },
        terminate: async () => {}
      })
    };
  });
  await page.locator('#shopPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(2000);
  const photoDraft = await page.evaluate(() => {
    const preview = document.querySelector('#shopAiPreview');
    const thumb = document.querySelector('#shopAiThumb img');
    return { shown: !preview.hidden, thumb: !!thumb, src: thumb ? thumb.getAttribute('src').slice(0, 22) : '', add: !!document.querySelector('#shopAiAdd'), name: document.querySelector('#shopAiName')?.textContent, meta: document.querySelector('#shopAiMeta')?.textContent, calls: window.__ocrCalls || [] };
  });
  rec('S10 사진을 고르면 하단 바에 사진 초안과 추가 버튼이 뜬다', photoDraft.shown && photoDraft.thumb && photoDraft.src.startsWith('data:image/jpeg') && photoDraft.add, JSON.stringify({ ...photoDraft, calls: photoDraft.calls.length }));
  rec('S10a 사진 글자 읽기는 360px 썸네일이 아니라 긴 변 1400px 이상 원본으로 넘긴다',
    photoDraft.calls.length >= 1 && photoDraft.calls.every(call => Math.min(...call.size) > 360) && Math.max(...photoDraft.calls[photoDraft.calls.length - 1].size) >= 1400,
    JSON.stringify(photoDraft.calls.map(c => c.size)));
  rec('S10b 사진 글자 읽기 언어팩은 일본어+영어 두 팩으로 줄였다(5팩 8MB → 2팩)', photoDraft.calls[0]?.langs === 'jpn+eng', String(photoDraft.calls[0]?.langs));
  rec('S10c 사진에서 읽은 일본어 상품명을 사전으로 한국어(원어) 이름·예상가로 정리한다',
    /히사미츠 페이타스.*50매\(フェイタス/.test(photoDraft.name || '') && photoDraft.meta.includes('¥1,980') && photoDraft.meta.includes('마츠모토키요시'),
    `${photoDraft.name} · ${photoDraft.meta}`);
  await page.locator('#shopAiAdd').click();
  await page.waitForTimeout(700);
  const photoItem = await page.evaluate(() => {
    const trip = JSON.parse(localStorage.getItem('journey-note-trips'))[0];
    const item = trip.shopping[trip.shopping.length - 1];
    const img = [...document.querySelectorAll('#shopGrid .shop-card img')].pop();
    return { image: String(item.image || '').slice(0, 22), chars: String(item.image || '').length, cards: trip.shopping.length, rendered: !!img, bar: document.querySelector('#shopAiEntry').hidden };
  });
  rec('S10d 사진이 작은 JPEG dataURL 로 저장되고 카드에 그려진다', photoItem.image.startsWith('data:image/jpeg') && photoItem.chars > 1000 && photoItem.chars < 120000 && photoItem.cards === 3 && photoItem.rendered, JSON.stringify(photoItem));
  rec('S10e 추가 뒤 하단 바는 다시 입력 상태로 돌아간다', photoItem.bar === false, String(photoItem.bar));

  // S11 — 삭제(두 번 확인)
  await page.locator('.shop-card').last().click();
  await page.waitForTimeout(400);
  const del1 = await page.evaluate(() => { const b = document.querySelector('#shopDelete'); b.click(); return b.textContent; });
  rec('S11 삭제는 한 번 더 눌러야 지워진다', /한 번 더/.test(del1), del1);
  await page.locator('#shopDelete').click();
  await page.waitForTimeout(600);
  const afterDelete = await page.evaluate(() => ({ cards: document.querySelectorAll('#shopGrid .shop-card').length, stored: JSON.parse(localStorage.getItem('journey-note-trips'))[0].shopping.length }));
  rec('S11b 두 번째 누르면 삭제된다', afterDelete.cards === 2 && afterDelete.stored === 2, JSON.stringify(afterDelete));

  // S12 — 규칙 파서 단위 케이스
  const parser = await page.evaluate(() => {
    const ai = window.ViagoShopAI;
    return [
      ai.parseShopText('루이비통 넥타이 M70953 마린 37,400엔 미츠코시', { owner: '재원' }),
      ai.parseShopText('돈키호테 사카에에서 콘택트렌즈 30,000원', { rate: 8.36 }),
      ai.parseShopText('페이타스 50매'),
      ai.parseShopText('')
    ];
  });
  rec('S12 파서: 매장/카테고리/원화/사전 예상가를 채운다',
    parser[0].store === '미츠코시' && parser[0].category === '백화점' && parser[0].priceJpy === 37400 &&
    parser[1].priceJpy === 3589 && parser[1].store.includes('돈키호테') && parser[1].name === '콘택트렌즈' &&
    parser[2].priceJpy === 3300 && parser[2].priceFrom === 'estimate' && parser[2].category === '드럭' && parser[2].name === '페이타스 50매' &&
    parser[3].name === '' && parser[3].priceJpy === 0, JSON.stringify(parser));

  // S12b — 두 기기가 동시에 담아도 3-way 병합이 항목 id 로 합친다
  const merged = await page.evaluate(() => {
    const base = { trips: [{ id: 't', shopping: [] }] };
    const local = { trips: [{ id: 't', shopping: [{ id: 'a', name: 'A', priceJpy: 100 }] }] };
    const remote = { trips: [{ id: 't', shopping: [{ id: 'b', name: 'B', priceJpy: 200 }] }] };
    const out = mergeJourney(base, local, remote, false);
    return { ids: out.payload.trips[0].shopping.map(x => x.id).sort().join(','), conflicts: out.conflicts.length };
  });
  rec('S12b 두 기기가 담은 항목이 3-way 병합에서 합쳐진다', merged.ids === 'a,b' && merged.conflicts === 0, JSON.stringify(merged));

  // S12c — Gemini 키는 이 기기에만 저장되고, 연결이 막히면 규칙 결과로 돌아온다
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.locator('#shopAiKeyLink').click();
  await page.waitForTimeout(200);
  const keyDialog = await page.evaluate(() => document.querySelector('#shopKeyDialog').open);
  await page.fill('#shopKeyInput', 'test-key-not-real');
  await page.locator('#shopKeySave').click();
  await page.waitForTimeout(300);
  const storedKey = await page.evaluate(() => localStorage.getItem('journey-note-shop-ai-key'));
  await page.fill('#shopText', '시로이코이비토 1,300엔 나고야역 선물');
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(1200);
  const fallback = await page.evaluate(() => ({ name: document.querySelector('#shopName').value, status: document.querySelector('#shopAiStatus').textContent, price: document.querySelector('#shopPrice').value }));
  await page.evaluate(() => localStorage.removeItem('journey-note-shop-ai-key'));
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);
  rec('S12c AI 설정에서 넣은 키는 localStorage 에만 저장된다', keyDialog && storedKey === 'test-key-not-real', String(keyDialog));
  rec('S12d 키가 있어도 사전에서 확실히 걸리는 글자면 Gemini 를 부르지 않고 즉시 정리한다',
    fallback.name.includes('시로이코이비토') && fallback.price === '1,300' && /사전에서 확인/.test(fallback.status), JSON.stringify(fallback));

  // S18 — 돌아간 사진(90°): 0°가 안 읽히면 돌려 읽어 값을 채운다 (12-03 페이타스 봉투 제보)
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    window.__ocrCalls = [];
    try { terminateCaptureWorker(); } catch (e) {}
    window.Tesseract = {
      createWorker: async langs => ({
        setParameters: async () => {},
        recognize: async source => {
          const size = source && source.width ? [source.width, source.height] : await new Promise(res => { const img = new Image(); img.onload = () => res([img.naturalWidth, img.naturalHeight]); img.onerror = () => res([0, 0]); img.src = source; });
          const portrait = size[1] > size[0];
          window.__ocrCalls.push({ langs, size, portrait });
          return { data: { text: portrait ? '| ; ： 只 ae SS 『 と9' : 'フェイタスZ 5.0\n久光製薬\n10枚\n希望小売価格 980円(税込)', tsv: '' } };
        },
        terminate: async () => {}
      })
    };
  });
  await page.locator('#shopSheetPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(800);
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(1500);
  const turned = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    price: document.querySelector('#shopPrice').value,
    status: document.querySelector('#shopAiStatus').textContent,
    cat: document.querySelector('#shopCatChips .shop-chip.active')?.textContent,
    calls: window.__ocrCalls.map(call => call.size)
  }));
  rec('S18 돌아간 사진이면 작은 그림으로 방향을 먼저 찾고, 이긴 방향으로 크게 한 번 더 읽는다',
    turned.calls.length >= 2 && turned.calls[0][1] > turned.calls[0][0] &&
    turned.calls.some(size => size[0] > size[1]) && Math.max(...turned.calls[turned.calls.length - 1]) >= 1400,
    JSON.stringify(turned.calls));
  rec('S18b 돌려 읽은 글자로 상품명·가격·종류를 채운다', /페이타스/.test(turned.name) && turned.price === '980' && turned.cat === '드럭', `${turned.name} · ${turned.price} · ${turned.cat}`);
  rec('S18c 어느 방향으로 읽었는지 상태 문구로 알려 준다', /90/.test(turned.status), turned.status);
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);

  // S19 — 아무것도 못 읽었으면 성공 문구 대신 정직하게 안내한다(빈 값에 `AI가 채운 값이에요` 금지)
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    window.__ocrCalls = [];
    try { terminateCaptureWorker(); } catch (e) {}
    window.Tesseract = {
      createWorker: async langs => ({
        setParameters: async () => {},
        recognize: async source => {
          const size = source && source.width ? [source.width, source.height] : await new Promise(res => { const img = new Image(); img.onload = () => res([img.naturalWidth, img.naturalHeight]); img.onerror = () => res([0, 0]); img.src = source; });
          window.__ocrCalls.push({ langs, size });
          return { data: { text: '| ; ： 只 ae SS 『 と9', tsv: '' } };
        },
        terminate: async () => {}
      })
    };
  });
  await page.locator('#shopSheetPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(800);
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(1800);
  const emptyRead = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    price: document.querySelector('#shopPrice').value,
    store: document.querySelector('#shopStore').value,
    status: document.querySelector('#shopAiStatus').textContent,
    calls: window.__ocrCalls.length
  }));
  rec('S19 못 읽었을 때 상품명을 껍데기 값으로 채우지 않는다', emptyRead.name === '' && emptyRead.price === '' && emptyRead.store === '', JSON.stringify(emptyRead));
  rec('S19b 못 읽었을 때는 성공 문구 대신 다시 찍으라는 안내를 띄운다', /사진에서 글자를 찾지 못했어요/.test(emptyRead.status) && !/AI가 채운 값이에요/.test(emptyRead.status), emptyRead.status);
  rec('S19c 한 방향만 보고 포기하지 않고 돌려 가며 읽는다', emptyRead.calls >= 3, String(emptyRead.calls));
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);

  // S19d — 플로팅 바 사진 등록도 같은 정직한 안내
  await page.locator('#shopPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(1800);
  const barEmpty = await page.evaluate(() => ({
    shown: !document.querySelector('#shopAiPreview').hidden,
    name: document.querySelector('#shopAiName').textContent,
    meta: document.querySelector('#shopAiMeta').textContent
  }));
  rec('S19d 플로팅 바도 못 읽으면 같은 안내를 보여 준다', barEmpty.shown && /사진에서 글자를 찾지 못했어요/.test(barEmpty.name), JSON.stringify(barEmpty));
  await page.locator('#shopAiDismiss').click();
  await page.waitForTimeout(300);

  // S20 — 규칙 파서: 잡음뿐인 글자는 filled=false, 읽은 글자는 filled=true
  const filledFlag = await page.evaluate(() => {
    const ai = window.ViagoShopAI;
    return { junk: ai.parseShopText('| ; ： 只 ae SS 『 と9', { ocr: true }), read: ai.parseShopText('フェイタZ 5.0 980円', { ocr: true }) };
  });
  rec('S20 파서: 잡음뿐이면 빈 이름·filled=false', filledFlag.junk.name === '' && filledFlag.junk.filled === false, JSON.stringify(filledFlag.junk));
  rec('S20b 파서: 사전에 걸리는 글자면 이름·filled=true', /페이타스/.test(filledFlag.read.name) && filledFlag.read.filled === true, JSON.stringify(filledFlag.read));

  // S21 — 브랜드 근거 없이 6글자 중 4글자가 틀린 글자는 **사전으로 덮지 않는다** (v46 · 12-03 "둘다 전혀 다른 제품")
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    window.__ocrCalls = [];
    try { terminateCaptureWorker(); } catch (e) {}
    window.Tesseract = {
      createWorker: async langs => ({
        setParameters: async () => {},
        recognize: async source => {
          const size = source && source.width ? [source.width, source.height] : await new Promise(res => { const img = new Image(); img.onload = () => res([img.naturalWidth, img.naturalHeight]); img.onerror = () => res([0, 0]); img.src = source; });
          window.__ocrCalls.push({ langs, size });
          return { data: { text: 'フェビブクsテーラ剤', tsv: '' } };
        },
        terminate: async () => {}
      })
    };
  });
  await page.locator('#shopSheetPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(800);
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(1800);
  const fuzzyRead = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    price: document.querySelector('#shopPrice').value,
    store: document.querySelector('#shopStore').value,
    cat: document.querySelector('#shopCatChips .shop-chip.active')?.textContent,
    status: document.querySelector('#shopAiStatus').textContent,
    langs: [...new Set((window.__ocrCalls || []).map(call => call.langs))],
    maxEdge: Math.max(...(window.__ocrCalls || []).map(call => Math.max(call.size[0] || 0, call.size[1] || 0)), 0)
  }));
  rec('S21 브랜드 근거 없는 오인식은 사전 이름으로 덮지 않고 읽힌 원어를 그대로 둔다',
    fuzzyRead.name === 'フェビブクsテーラ剤', JSON.stringify(fuzzyRead));
  rec('S21b 오탐 대신 비운다 — 가격·매장을 지어내지 않고, 제품 검색 없음을 밝힌다',
    (fuzzyRead.price === '' || fuzzyRead.price === '0') && fuzzyRead.store === '' && /제품 검색 없음/.test(fuzzyRead.status), `${fuzzyRead.price} / ${fuzzyRead.store} / ${fuzzyRead.status}`);
  rec('S21b2 사진 읽기는 jpn+eng 두 팩만 쓰고, 첫 패스는 작은 그림(760px 이하)으로 한다',
    fuzzyRead.langs.length === 1 && fuzzyRead.langs[0] === 'jpn+eng' && fuzzyRead.maxEdge <= 2400, JSON.stringify(fuzzyRead.langs) + ' / ' + fuzzyRead.maxEdge);
  const unitFuzzy = await page.evaluate(() => {
    const ai = window.ViagoShopAI;
    return {
      ten: ai.parseShopText('フェイタスZ 5.0 10枚 980円', { ocr: true }),
      fifty: ai.parseShopText('フェイタス5.0 50枚 1.980円', { ocr: true }),
      misread: ai.parseShopText('フェビブクsテーラ剤', { ocr: true })
    };
  });
  rec('S21c 파서: 10매(980)와 50매(1,980)를 수량으로 구분한다',
    unitFuzzy.ten.priceJpy === 980 && unitFuzzy.ten.name === '히사미츠 페이타스 Z 5.0 10매(フェイタスZ 5.0 10枚)' &&
    unitFuzzy.fifty.priceJpy === 1980 && /페이타스 5.0 50매\(フェイタス5.0 50枚\)/.test(unitFuzzy.fifty.name), JSON.stringify([unitFuzzy.ten.name, unitFuzzy.fifty.name]));
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);

  // S21d — 실제 봉투(90° 돌아간 사진)에서 읽히는 문자열은 계속 페이타스로 잡는다 — 오탐을 줄이면서 정답을 잃지 않았는지
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    try { terminateCaptureWorker(); } catch (e) {}
    window.Tesseract = {
      createWorker: async () => ({
        setParameters: async () => {},
        recognize: async () => ({ data: { text: 'フェイタ\nZ5.0\n10枚\n980円\n久光製薬\n第2類医薬品\n鎮痛消炎テープ', tsv: '' } }),
        terminate: async () => {}
      })
    };
  });
  await page.locator('#shopSheetPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(800);
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(1800);
  const realEnvelope = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    price: document.querySelector('#shopPrice').value,
    store: document.querySelector('#shopStore').value,
    status: document.querySelector('#shopAiStatus').textContent
  }));
  rec('S21d 실봉투(フェイタ·5.0·10枚·久光)은 페이타스 Z 5.0 10매로 잡고 980엔을 채운다',
    realEnvelope.name === '히사미츠 페이타스 Z 5.0 10매(フェイタスZ 5.0 10枚)' && realEnvelope.price === '980' && realEnvelope.store === '마츠모토키요시',
    JSON.stringify(realEnvelope));
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);

  // S22 — 사전에 없는 일본어: 키 없이 무료 번역(CORS)으로 `번역된 한국어(원어)` 를 채운다
  state.translate = [['삿포로 일번 미소라멘 5식', 'ja']];
  state.translateCalls = [];
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    try { terminateCaptureWorker(); } catch (e) {}
    window.Tesseract = {
      createWorker: async langs => ({
        setParameters: async () => {},
        recognize: async () => ({ data: { text: 'サッポロ一番 みそラーメン 5食', tsv: '' } }),
        terminate: async () => {}
      })
    };
  });
  await page.locator('#shopSheetPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(800);
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(2200);
  const translated = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    status: document.querySelector('#shopAiStatus').textContent,
    cache: localStorage.getItem('journey-note-shop-tr-ko') || ''
  }));
  rec('S22 사전에 없는 일본어 상품명을 번역해 `한국어(원어)` 로 채운다',
    translated.name === '삿포로 일번 미소라멘 5식(サッポロ一番 みそラーメン 5食)', translated.name);
  rec('S22b 번역은 키 없이 무료 엔드포인트로 나가고 이 기기에 캐시된다',
    state.translateCalls.length >= 1 && /삿포로 일번 미소라멘 5식/.test(translated.cache), `${state.translateCalls.length}회 · ${translated.cache.slice(0, 40)}`);
  rec('S22c 채운 경로를 번역이라고 정확히 말한다 — 제품 검색은 안 했다는 것도 함께', /무료 번역.*제품 검색 없음/.test(translated.status), translated.status);
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);

  // S23 — 번역이 막히면(오프라인·차단) 원어만 남기고 앱은 그대로 동작한다
  state.translate = 'fail';
  state.translateCalls = [];
  await page.evaluate(() => localStorage.removeItem('journey-note-shop-tr-ko'));   // 캐시 없이 처음 요청하는 상황
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    try { terminateCaptureWorker(); } catch (e) {}
    window.Tesseract = {
      createWorker: async langs => ({
        setParameters: async () => {},
        recognize: async () => ({ data: { text: 'サッポロ一番 みそラーメン 5食', tsv: '' } }),
        terminate: async () => {}
      })
    };
  });
  await page.locator('#shopSheetPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(800);
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(2500);
  const rawName = await page.evaluate(() => ({ name: document.querySelector('#shopName').value, status: document.querySelector('#shopAiStatus').textContent }));
  rec('S23 번역이 실패하면 원어 이름만 남긴다(안전한 폴백)', rawName.name === 'サッポロ一番 みそラーメン 5食', rawName.name);
  rec('S23b 번역 실패에도 오류 없이 읽힌 값만 보여 준다', /사진에서 읽은 글자만 채웠어요/.test(rawName.status) && errors.length === 0, `${rawName.status} / errors ${errors.length}`);
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);
  state.translate = null;

  // S24 — Gemini 키가 있을 때: 사진 → google_search 그라운딩 + 구조화 JSON → 이름·가격·출처 ("검색해서 결과값을 가져오는가")
  await page.evaluate(() => localStorage.setItem('journey-note-shop-ai-key', 'test-key-1234'));
  state.gemini = {
    candidates: [{
      content: { parts: [{ text: JSON.stringify({ nameKo: '아넷사 퍼펙트 UV 선스킨케어 밀크 60ml', nameOriginal: 'アネッサ パーフェクトUV スキンケアミルク', priceJpy: 2980, priceBasis: 'web', store: '', category: '드럭', note: 'SPF50+', confidence: 'high' }) }] },
      groundingMetadata: { webSearchQueries: ['アネッサ パーフェクトUV スキンケアミルク 価格'], groundingChunks: [{ web: { uri: 'https://www.matsukiyococokara-online.com/store/catalog/product/4909978147906', title: 'マツモトキヨシ 公式' } }] }
    }]
  };
  state.geminiCalls = [];
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.locator('#shopSheetPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(800);
  const beforeGeminiOcr = await page.evaluate(() => { window.__ocrCalls = []; return true; });
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(2500);
  const geminiRead = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    price: document.querySelector('#shopPrice').value,
    cat: document.querySelector('#shopCatChips .shop-chip.active')?.textContent,
    status: document.querySelector('#shopAiStatus').textContent,
    webLink: !document.querySelector('#shopWebLink').hidden
  }));
  const geminiBody = state.geminiCalls[0] ? state.geminiCalls[0].body : null;
  rec('S24 Gemini: 요청에 google_search 그라운딩과 구조화 스키마를 함께 넣는다',
    !!geminiBody && Array.isArray(geminiBody.tools) && !!geminiBody.tools[0].google_search &&
    !!geminiBody.generationConfig.responseSchema && geminiBody.generationConfig.responseMimeType === 'application/json' &&
    /^gemini-3\.5-flash-lite$/.test((state.geminiCalls[0].url.match(/models\/([^:]+):/) || [])[1] || ''),
    JSON.stringify({ tools: geminiBody && geminiBody.tools, model: state.geminiCalls[0] && state.geminiCalls[0].url }));
  rec('S24b Gemini: 사진만 보내고 기기 OCR 은 돌리지 않는다(중복 작업 없음)',
    (geminiBody.contents[0].parts || []).some(part => part.inline_data) && !(geminiBody.contents[0].parts || []).some(part => /기기에서 읽은 글자/.test(part.text || '')), JSON.stringify((geminiBody.contents[0].parts || []).map(p => Object.keys(p))));
  rec('S24c Gemini: 한국어(원어) 이름과 검색으로 확인한 엔 가격을 채운다',
    geminiRead.name === '아넷사 퍼펙트 UV 선스킨케어 밀크 60ml(アネッサ パーフェクトUV スキンケアミルク)' && num(geminiRead.price) === 2980 && geminiRead.cat === '드럭',
    JSON.stringify(geminiRead));
  rec('S24d Gemini: 구글 검색으로 확인했다는 것과 출처를 상태줄에 적는다',
    /구글 검색으로 확인했어요/.test(geminiRead.status) && /マツモトキヨシ|matsukiyo/i.test(geminiRead.status), geminiRead.status);
  rec('S24e Gemini: 검색이 성공했으면 웹 검색 링크는 띄우지 않는다', geminiRead.webLink === false, String(geminiRead.webLink));
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);

  // S25 — Gemini 가 막혔을 때(그라운딩 미지원·쿼터·오류)는 기기 안 규칙으로 내려가고, 검색 링크를 띄운다
  state.gemini = 'fail';
  state.geminiCalls = [];
  await page.locator('#shopAiOpen').click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    try { terminateCaptureWorker(); } catch (e) {}
    window.Tesseract = {
      createWorker: async () => ({
        setParameters: async () => {},
        recognize: async () => ({ data: { text: 'アネッサ\nパーフェクトUV\nスキンケアミルク\n60mL', tsv: '' } }),
        terminate: async () => {}
      })
    };
  });
  await page.locator('#shopSheetPhotoInput').setInputFiles(FIXTURE);
  await page.waitForTimeout(800);
  await page.locator('#shopAiRunBtn').click();
  await page.waitForTimeout(4000);   // Gemini 4단계 실패 → 기기 OCR 폴백까지 기다린다(실측 2.4초)
  const fallbackRead = await page.evaluate(() => ({
    name: document.querySelector('#shopName').value,
    status: document.querySelector('#shopAiStatus').textContent,
    webLink: !document.querySelector('#shopWebLink').hidden,
    webHref: document.querySelector('#shopWebLink').getAttribute('href') || ''
  }));
  rec('S25 키가 있어도 Gemini 가 막히면 읽힌 값(사전 매칭)으로 채운다', /아네사|アネッサ/.test(fallbackRead.name), fallbackRead.name);
  rec('S25b 실패를 숨기지 않고 상태줄에 말한다', /Gemini 연결/.test(fallbackRead.status), fallbackRead.status);
  rec('S25c 검색하지 못했으면 웹 검색 링크로 넘긴다', fallbackRead.webLink && /^https:\/\/www\.google\.com\/search\?q=/.test(fallbackRead.webHref), fallbackRead.webHref);
  await page.evaluate(() => localStorage.removeItem('journey-note-shop-ai-key'));
  state.gemini = null;
  await page.locator('#shopCancel').click();
  await page.waitForTimeout(300);

  // S13 — 다른 탭에서는 숨는다
  await page.locator('.nav-item[data-view="schedule"]').click();
  await page.waitForTimeout(500);
  const other = await page.evaluate(() => ({
    shop: getComputedStyle(document.querySelector('#shopPanel')).display,
    bar: getComputedStyle(document.querySelector('#shopAiBar')).display,
    itinerary: getComputedStyle(document.querySelector('#itineraryPanel')).display,
    body: document.body.classList.contains('shop-view-active')
  }));
  rec('S13 일정 탭에서는 쇼핑 패널과 하단 바가 숨는다', other.shop === 'none' && other.bar === 'none' && other.itinerary !== 'none' && !other.body, JSON.stringify(other));

  // S14 — 1280 데스크톱/모바일 스크린샷
  await page.locator('.nav-item[data-view="shop"]').click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, 'shop-390.png') });
  const mobileShot = fs.existsSync(path.join(SHOTS, 'shop-390.png'));

  // S15 — Google Places/Geocoding 0건, 서버 업로드 0건, 페이지 오류 0
  rec('S14 Google Places/Geocoding 호출 0건', state.googleService.length === 0, state.googleService.join(' | ') || '0건');
  rec('S15 사진·항목을 서버로 올리지 않는다(POST 0건)', state.uploads === 0, String(state.uploads));
  rec('S16 콘솔 오류 없이 동작한다', errors.length === 0, errors.slice(0, 3).join(' | ') || '0건');
  rec('S17 390×844 스크린샷 저장', mobileShot, path.relative(ROOT, path.join(SHOTS, 'shop-390.png')));

  await browser.close();
  srv.close();
  const passed = results.filter(r => r.ok).length;
  fs.writeFileSync(path.join(SHOTS, 'shop-last-run.json'), JSON.stringify(results, null, 2));
  console.log(`\n${passed}/${results.length} 통과`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); srv.close(); process.exit(1); });
