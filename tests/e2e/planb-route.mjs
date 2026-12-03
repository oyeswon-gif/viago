// tests/e2e/planb-route.mjs — 플랜 B 구글맵 경로 자동 입력(2026-12-03) 검증
// 실행: npm ci && npx playwright install chromium && node tests/e2e/planb-route.mjs
// 확인: ① 편집 화면의 '플랜 B 장소' 검색란 ② 저장하면 planBPlace{name,...} 로 보관(기존 planB 메모 유지)
//       ③ 카드 아래 플랜 B 를 누르면 '이전 일정 → 플랜 B 장소' 경로가 선택된다(origin/destination URL)
//       ④ 일반 일정(플랜 A) 클릭은 그대로 ⑤ '다음 일정 →' 링크는 플랜 B → 다음 일정
//       ⑥ 같은 플랜 B 를 다시 누르면 접힌다 ⑦ 플랜 B 가 메모뿐이면 장소를 고르도록 편집창을 연다
//       ⑧ 좌표가 있는 플랜 B 는 인라인 지도에 출발지·도착지 두 핀 ⑨ 페이지 오류·Places 호출 없음
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.join(ROOT, 'tests/e2e/shots');
const PORT = Number(process.env.PORT || 8934);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const results = [];
const rec = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail: String(detail) }); console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${detail ? ' :: ' + detail : ''}`); return !!ok; };

const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/demo-trip.json'), 'utf8')).trips;

const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
  r.end(fs.readFileSync(f));
});

const routeOf = url => { try { return new URL(url) } catch { return null } };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise(res => srv.listen(PORT, '127.0.0.1', res));
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Tokyo' });

  const state = { google: [], googleService: [] };
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    const host = u.hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.continue();
    if (/googleapis\.com$/.test(host) || /gstatic\.com$/.test(host) || /(^|\\.)google\\.com$/.test(host) || /tile\.openstreetmap/.test(host)) {
      state.google.push(u.href);
      if (/places|geocode|directions|distancematrix/.test(u.pathname)) state.googleService.push(u.href);
    }
    return route.abort();
  });

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(t => {
    if (localStorage.getItem('journey-note-e2e-seed') === 'v1') return;
    localStorage.setItem('journey-note-trips', JSON.stringify(t));
    localStorage.setItem('journey-note-current-trip', 'demo-trip');
    localStorage.setItem('journey-note-voter', '테스터');
    localStorage.setItem('journey-note-e2e-seed', 'v1');
  }, seed);

  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#dateTabs button', { timeout: 45000 });
  await page.waitForTimeout(1800);
  await page.locator('#dateTabs [data-i]').nth(0).click();
  await page.waitForTimeout(700);

  // ① 편집 화면의 '플랜 B 장소' 검색란
  await page.evaluate(() => openEditDialog(1));
  await page.waitForSelector('#editPlanB', { state: 'visible', timeout: 8000 });
  const field = await page.evaluate(() => {
    const place = document.querySelector('#editPlanBPlace'), list = document.querySelector('#editPlanBPlaceSuggestions');
    const wrap = place && place.closest('.field');
    return {
      exists: !!place, role: place && place.getAttribute('role'), list: !!list,
      hint: wrap ? [...wrap.querySelectorAll('small')].map(s => s.textContent).join(' ') : '',
      typed: place ? place.selectionPending !== undefined : false,
      dialogOpen: document.querySelector('#editDialog').open
    };
  });
  rec('R1 편집 화면에 ‘플랜 B 장소’ 검색란·추천 목록·안내가 있다', field.exists && field.role === 'combobox' && field.list && /Google 지도 경로/.test(field.hint) && field.dialogOpen, JSON.stringify({ ...field, hint: field.hint.slice(0, 40) }));

  // ② 저장 → planBPlace + 기존 planB 메모 유지
  await page.fill('#editPlanB', '비 오면 여기로 · 5분');
  await page.fill('#editPlanBPlace', '오아시스21');
  await page.click('#editConfirm');
  await page.waitForTimeout(900);
  const saved = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('journey-note-trips'))[0].days[0].places[1];
    const card = document.querySelectorAll('#timeline .place')[1];
    const block = card.querySelector('.place-planb');
    return {
      note: p.planB || '', place: p.planBPlace || null,
      blockText: block ? block.textContent.replace(/\s+/g, ' ').trim() : '',
      chip: block ? (block.querySelector('.planb-route') || {}).textContent || '' : '',
      others: JSON.parse(localStorage.getItem('journey-note-trips'))[0].days[0].places.filter((x, i) => i !== 1).every(x => x.planBPlace === undefined)
    };
  });
  rec('R2 플랜 B 장소가 planBPlace 로 저장되고 메모(planB)는 그대로 남는다', saved.place && saved.place.name === '오아시스21' && saved.note === '비 오면 여기로 · 5분' && saved.others, JSON.stringify(saved.place) + ' / ' + saved.note);
  rec('R3 카드의 플랜 B 에 장소명과 ‘경로 보기’가 보인다', /오아시스21/.test(saved.blockText) && saved.chip === '경로 보기', `${saved.blockText} | chip=${saved.chip}`);

  // ③ 카드 아래 플랜 B 를 누르면 이전 일정 → 플랜 B 장소 경로가 선택된다
  await page.evaluate(() => {
    const card = document.querySelectorAll('#timeline .place')[1];
    card.querySelector('.place-planb-btn').click();
  });
  await page.waitForTimeout(350);
  await page.evaluate(() => document.querySelectorAll('#timeline .place')[1].querySelector('.place-planb').click());
  await page.waitForTimeout(1200);
  const planb = await page.evaluate(() => {
    const card = document.querySelectorAll('#timeline .place')[1];
    const url = document.querySelector('#quickRouteBtn').dataset.url || '';
    const u = new URL(url);
    return {
      heading: document.querySelector('#mapHeading').textContent.trim(),
      status: document.querySelector('#quickMapStatus').textContent.trim(),
      origin: u.searchParams.get('origin'), destination: u.searchParams.get('destination'),
      mode: u.searchParams.get('travelmode'), host: u.host, path: u.pathname,
      selected: card.classList.contains('planb-selected'), open: !!document.querySelector('#quickMap.open'),
      inlineMount: !!card.closest('.swipe-row').nextElementSibling && card.closest('.swipe-row').nextElementSibling.classList.contains('quick-map-slot'),
      routeBtn: document.querySelector('#quickRouteBtn').dataset.url === url,
      next: (card.querySelector('.planb-next') || {}).href || ''
    };
  });
  const nextUrl = routeOf(planb.next);
  rec('R4 플랜 B 를 누르면 ‘이전 일정 → 플랜 B 장소’ 경로가 선택된다(origin·destination 자동 입력)',
    planb.heading === '플랜 B 경로 미리보기' && planb.host === 'www.google.com' && planb.path === '/maps/dir/' && planb.mode === 'transit'
    && planb.origin === '중앙역' && planb.destination === '오아시스21' && /중앙역 → 오아시스21 · 플랜 B/.test(planb.status),
    JSON.stringify({ origin: planb.origin, destination: planb.destination, mode: planb.mode, status: planb.status }));
  rec('R5 선택 상태가 플랜 B 카드에 남고 인라인 지도가 카드 아래에 붙는다', planb.selected && planb.open && planb.inlineMount && planb.routeBtn, `selected=${planb.selected} open=${planb.open} mount=${planb.inlineMount}`);
  rec('R6 ‘다음 일정 →’ 은 플랜 B 장소에서 다음 일정으로 가는 경로다', !!nextUrl && nextUrl.pathname === '/maps/dir/' && decodeURIComponent(nextUrl.searchParams.get('origin')) === '오아시스21' && decodeURIComponent(nextUrl.searchParams.get('destination')) === '근처 미술관', planb.next);
  await page.screenshot({ path: path.join(SHOTS, 'planb-route-390x844.png') });

  // ⑥ 같은 플랜 B 를 다시 누르면 접힌다
  await page.evaluate(() => document.querySelectorAll('#timeline .place')[1].querySelector('.place-planb').click());
  await page.waitForTimeout(600);
  const closed = await page.evaluate(() => ({ open: !!document.querySelector('#quickMap.open'), selected: document.querySelectorAll('#timeline .place')[1].classList.contains('planb-selected') }));
  rec('R7 같은 플랜 B 를 다시 누르면 인라인 미리보기가 접힌다', closed.open === false && closed.selected === false, JSON.stringify(closed));

  // ④ 일반 일정 클릭 = 플랜 A 경로 그대로 (이전 일정 → 이 일정)
  await page.evaluate(() => document.querySelectorAll('#timeline .place')[1].click());
  await page.waitForTimeout(1000);
  const planA = await page.evaluate(() => {
    const u = new URL(document.querySelector('#quickRouteBtn').dataset.url || 'https://x/');
    return { heading: document.querySelector('#mapHeading').textContent.trim(), origin: u.searchParams.get('origin'), destination: u.searchParams.get('destination'), status: document.querySelector('#quickMapStatus').textContent.trim(), open: !!document.querySelector('#quickMap.open') };
  });
  rec('R8 일반 일정 클릭은 그대로 일반 경로(플랜 A)를 연다', planA.heading === '이동 구간 미리보기' && planA.origin === '중앙역' && planA.destination === '시장 골목' && planA.open, JSON.stringify(planA));

  // ⑧ 좌표가 있는 플랜 B — 인라인 지도에 두 핀
  await page.evaluate(() => {
    const p = days[0].places[1];
    p.planBPlace = { name: '오아시스21', address: '일본 나고야', lat: 35.1689, lng: 136.9066, source: 'saved' };
    save(); render();
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const card = document.querySelectorAll('#timeline .place')[1];
    card.classList.add('planb-open');
    card.querySelector('.place-planb').click();
  });
  await page.waitForTimeout(1800);
  const painted = await page.evaluate(() => ({
    pins: document.querySelectorAll('#quickLeafletMap .leaflet-marker-icon').length,
    lines: document.querySelectorAll('#quickLeafletMap path').length,
    status: document.querySelector('#quickMapStatus').textContent.trim(),
    destination: new URL(document.querySelector('#quickRouteBtn').dataset.url).searchParams.get('destination')
  }));
  rec('R9 좌표가 있으면 플랜 B 경로가 인라인 지도에 출발지·도착지로 그려진다', painted.pins >= 2 && /플랜 B/.test(painted.status) && decodeURIComponent(painted.destination || '').startsWith('오아시스21'), JSON.stringify(painted));
  await page.screenshot({ path: path.join(SHOTS, 'planb-route-map-390x844.png') });

  // ⑦ 메모만 있는 플랜 B — 누르면 장소를 고르도록 편집창을 연다
  await page.evaluate(() => {
    const p = days[0].places[2];
    p.planB = '휴무면 근처 다른 미술관';
    delete p.planBPlace;
    save(); render();
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const card = document.querySelectorAll('#timeline .place')[2];
    card.classList.add('planb-open');
    card.querySelector('.place-planb').click();
  });
  await page.waitForTimeout(600);
  const memoOnly = await page.evaluate(() => ({
    dialog: document.querySelector('#editDialog').open,
    placeField: document.querySelector('#editPlanBPlace').value,
    note: document.querySelector('#editPlanB').value,
    chip: (document.querySelectorAll('#timeline .place')[2].querySelector('.planb-route') || {}).textContent || ''
  }));
  rec('R10 메모만 있는 플랜 B 를 누르면 장소를 고르도록 편집창이 열린다', memoOnly.dialog === true && memoOnly.note === '휴무면 근처 다른 미술관' && memoOnly.placeField === '' && memoOnly.chip === '장소 지정', JSON.stringify(memoOnly));
  await page.evaluate(() => document.querySelector('#editDialog').close());

  // ⑨ 페이지 오류·Places 호출 없음
  // R13 메모 없이 장소만 있는 플랜 B — 배지·경로가 그대로 동작한다
  const placeOnly = await page.evaluate(async () => {
    const p = days[0].places[3]; p.planBPlace = { name: '강변 카페', lat: 35.1669, lng: 136.8836, source: 'saved' }; delete p.planB; save(); render();
    await new Promise(r => setTimeout(r, 300));
    const card = document.querySelectorAll('#timeline .place')[3];
    const pill = card.querySelector('.place-planb-btn');
    pill?.click(); await new Promise(r => setTimeout(r, 250));
    const block = card.querySelector('.place-planb');
    block?.click(); await new Promise(r => setTimeout(r, 900));
    const u = new URL(document.querySelector('#quickRouteBtn').dataset.url || 'https://x/');
    return { pill: !!pill, text: block ? block.textContent.replace(/\s+/g, ' ').trim() : '', origin: u.searchParams.get('origin'), destination: u.searchParams.get('destination'), status: document.querySelector('#quickMapStatus').textContent.trim() };
  });
  rec('R13 메모 없이 장소만 있어도 플랜 B 배지가 붙고 경로가 열린다', placeOnly.pill && /강변 카페/.test(placeOnly.text) && placeOnly.origin === '근처 미술관' && placeOnly.destination === '강변 카페', JSON.stringify(placeOnly));

  // R14 하루의 첫 일정 플랜 B — 출발지 없이 플랜 B 장소만 연다
  const firstStop = await page.evaluate(async () => {
    const p = days[0].places[0]; p.planB = '첫 일정 대체'; p.planBPlace = { name: '중앙역 지하 상가', lat: 35.1712, lng: 136.8821, source: 'saved' }; save(); render();
    await new Promise(r => setTimeout(r, 300));
    const card = document.querySelectorAll('#timeline .place')[0];
    card.querySelector('.place-planb-btn')?.click(); await new Promise(r => setTimeout(r, 200));
    card.querySelector('.place-planb')?.click(); await new Promise(r => setTimeout(r, 900));
    const u = new URL(document.querySelector('#quickRouteBtn').dataset.url || 'https://x/');
    return { chip: (card.querySelector('.planb-route') || {}).textContent || '', origin: u.searchParams.get('origin'), query: u.searchParams.get('query'), status: document.querySelector('#quickMapStatus').textContent.trim() };
  });
  rec('R14 하루 첫 일정의 플랜 B 는 출발지 없이 장소만 연다', firstStop.origin === null && /중앙역 지하 상가/.test(firstStop.query || '') && /플랜 B · 중앙역 지하 상가/.test(firstStop.status) && firstStop.chip === '지도에서 열기', JSON.stringify(firstStop));

  rec('R11 페이지 오류 없음', errors.length === 0, errors.slice(0, 3).join(' | '));
  rec('R12 Google Places·Geocoding 호출 0건(경로 URL 만 생성)', state.googleService.length === 0, `${state.googleService.length}건`);

  // R15 동기화(3-way 병합) — 플랜 B 메모와 장소가 겹치지 않으면 함께 남는다
  const merged = await page.evaluate(() => {
    const clone = o => JSON.parse(JSON.stringify(o));
    const trips = JSON.parse(localStorage.getItem('journey-note-trips'));
    const base = { trips: clone(trips) };
    const local = clone(base);
    local.trips[0].days[0].places[1].planB = '현지에서 고른 메모';
    const remote = clone(base);
    remote.trips[0].days[0].places[1].planBPlace = { name: '오아시스21', lat: 35.1689, lng: 136.9066, source: 'saved' };
    remote.trips[0].days[1].places[1].planB = '주희가 넣은 플랜 B';
    const out = mergeJourney(base, local, remote, false);
    const p = out.payload.trips[0].days[0].places[1];
    return { conflicts: out.conflicts.length, note: p.planB || '', place: (p.planBPlace || {}).name || '', remoteNote: out.payload.trips[0].days[1].places[1].planB || '' };
  });
  rec('R15 동기화에서 플랜 B 메모와 장소가 함께 살아남는다', merged.conflicts === 0 && merged.note === '현지에서 고른 메모' && merged.place === '오아시스21' && merged.remoteNote === '주희가 넣은 플랜 B', JSON.stringify(merged));

  const passed = results.filter(r => r.ok).length;
  console.log(`\n== 플랜 B 경로 자동 입력: ${passed}/${results.length} 통과 ==`);
  fs.writeFileSync(path.join(SHOTS, 'planb-route-last-run.json'), JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, results }, null, 1));
  await browser.close();
  srv.close();
  process.exit(passed === results.length ? 0 : 1);
})();
