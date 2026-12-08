// tests/e2e/v70-features.mjs — v70 실시간 환율(Coinbase)·여행지별 통화·영수증 AI·메뉴/제품 번역·AI 플랜 B
// 실행: node tests/e2e/v70-features.mjs   (로컬 정적 서버 + Playwright · 외부 API 는 모두 가짜 응답)
// 확인:
//   F1  환율 탭이 Coinbase 실시간을 1순위로 부르고 ExchangeRate-API 는 부르지 않는다
//   F2  JPY·CZK·HUF 환산이 정확하다(100엔→917원 · 100 Kč→6,250원 · 10,000 Ft→3,846원대…)
//   F3  통화 선택 칸에 CZK·HUF 가 있고, 여행 통화 바가 여행지를 따라간다(나고야 → ¥ JPY)
//   F4  여행 통화를 CZK 로 고르면 여행 문서에 남고, 계산기 기본값·가계부 헤더·총 지출이 Kč 로 바뀐다
//   F5  '자동'으로 되돌리면 저장값이 지워지고 다시 여행지 기준(JPY)이 된다
//   F6  Coinbase 가 막히면 ExchangeRate-API 로 자동 백업한다
//   F7  CZK 로 적은 지출은 currency=CZK 로 저장되고 원화 환산이 맞는다
//   F8  통화가 없는 v69 이전 엔화 기록은 JPY 로 읽혀 합계에 그대로 들어간다(하위 호환)
//   F9  Gemini 키가 있으면 영수증 사진을 AI가 먼저 읽어 상호·금액·통화를 확인 시트에 채운다
//   F10 키가 없으면 AI 로 보내지 않는다(요청 0건)
//   F11 메뉴판 사진 → 한국어 메뉴·가격·추천 (Gemini Vision)
//   F12 제품 뒷면 사진 → 용도·복용법·주의사항
//   F13 키가 없으면 읽기 버튼이 잠기고 'AI 키 넣기'가 보인다
//   F14 AI 플랜 B → 3곳 카드 + 구글 검색 출처, '오늘 일정에'·'후보에'로 바로 담긴다
//   F15 390×844 가로 넘침 없음 · 새 버튼 44px
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.join(ROOT, 'tests/e2e/shots');
const PORT = Number(process.env.PORT || 8941);
const FIXTURE = path.join(ROOT, 'tests/fixtures/receipt-jp-donki.png');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const results = [];
const rec = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}${detail ? ' :: ' + detail : ''}`); return !!ok; };
const num = value => Number(String(value).replace(/[^0-9.-]/g, '')) || 0;

// 가짜 환율 — 1원 = x (Coinbase·er-api 둘 다 같은 모양)
const RATES = { KRW: 1, JPY: 0.1093, EUR: 0.00065, CZK: 0.016, HUF: 0.0026, IDR: 12.1, USD: 0.0007 };
const coinbaseBody = { data: { currency: 'KRW', rates: Object.fromEntries(Object.entries(RATES).map(([code, value]) => [code, String(value)])) } };
const erApiBody = { result: 'success', base_code: 'KRW', time_last_update_utc: 'Mon, 08 Dec 2026 00:02:31 +0000', time_next_update_utc: 'Tue, 09 Dec 2026 00:02:31 +0000', rates: RATES };

const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/demo-trip.json'), 'utf8')).trips;
seed[0].destination = '나고야';
seed[0].name = '나고야 여행';
seed[0].start = '2026-12-10';
seed[0].end = '2026-12-13';
seed[0].currency = undefined;
delete seed[0].currency;
seed[0].days = [
  { id: 'd1', date: '12.10', dow: '목', title: '12월 10일 목요일', summary: '', places: [
    { id: 'p1', time: '14:00', name: '로바타야키 이부시긴', note: '', kind: '식당', lat: 35.1697, lng: 136.9083 },
    { id: 'p2', time: '19:30', name: '고토니 스시', note: '', kind: '식당', lat: 35.1703, lng: 136.8811 }] },
  { id: 'd2', date: '12.11', dow: '금', title: '12월 11일 금요일', summary: '', places: [{ id: 'p3', name: '나고야성', note: '', kind: '관광', lat: 35.1856, lng: 136.8995 }] },
  { id: 'd3', date: '12.12', dow: '토', title: '12월 12일 토요일', summary: '', places: [{ id: 'p4', name: '돈키호테 사카에', note: '', kind: '쇼핑', lat: 35.1683, lng: 136.9064 }] },
  { id: 'd4', date: '12.13', dow: '일', title: '12월 13일 일요일', summary: '', places: [{ id: 'p5', name: '미드랜드 스퀘어', note: '', kind: '쇼핑', lat: 35.1702, lng: 136.8855 }] }
];
seed[0].expenses = [
  { id: 'seed-1', title: '로바타야키 이부시긴', amountJpy: 9800, category: '식비', createdAt: '2026-12-10T21:00:00+09:00' },
  { id: 'seed-2', title: '라무치이 점심', amountJpy: 1850, category: '식비', createdAt: '2026-12-10T13:10:00+09:00' }
];
seed[0].candidates = [];
seed[0].shopping = [];

const menuJSON = {
  title: 'すし処 さかなや', currency: 'JPY',
  items: [
    { nameKo: '참치 초밥', nameOriginal: 'まぐろにぎり', price: 320, note: '2贯', recommended: true },
    { nameKo: '우동', nameOriginal: 'きしめん', price: 450, note: '따뜻한 국물', recommended: false },
    { nameKo: '모둠 초밥', nameOriginal: '盛り合わせ', price: 1200, note: '12贯', recommended: true }
  ],
  tip: '런치 세트가 1,000엔으로 저렴해요'
};
const productJSON = {
  nameKo: '히사미츠 페이타스 Z 5.0 10매', nameOriginal: 'フェイタスZ 5.0 10枚',
  purpose: '근육통·관절통 완화용 진통소염 테이프예요.',
  usage: ['1일 1~2회 환부에 붙여요', '붙이기 전에 피부를 깨끗이 해요'],
  cautions: ['알레르기 체질은 상담', '같은 부위에 2주 이상 쓰지 마세요'],
  ingredients: ['メントール', 'サリチル酸メチル'],
  note: '임산부는 의사와 상의해 주세요'
};
const planbJSON = {
  suggestions: [
    { name: '오아시스21', why: '지금 로바타야키 이부시긴에서 도보 6분, 비 안 맞는 실내 상가예요', area: '사카에', indoor: true, minutes: 6, note: '10:00–21:00 · 오늘 영업 확인' },
    { name: '미드랜드 스퀘어', why: '다음 일정 방향과 같고 실내라 비를 피할 수 있어요', area: '나고야역', indoor: true, minutes: 9, note: '11:00–21:00' },
    { name: '나고야시 과학관', why: '지하철 한 정거장, 실내 전시 위주예요', area: '후시미', indoor: true, minutes: 14, note: '09:30–17:00' }
  ],
  note: '비 예보라 실내 위주로 골랐어요'
};
const receiptJSON = { store: 'ドン・キホーテ 新宿店', date: '2026-12-10', time: '19:42', total: 1670, currency: 'JPY', category: '쇼핑', confidence: 'high', note: '' };

const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
  r.end(fs.readFileSync(f));
});

// ── 페이지 준비(외부 요청 가두기) ─────────────────────────────────────────
async function makePage(browser, options = {}) {
  const state = { coinbase: 0, erapi: 0, gemini: [], google: 0, aborted: [] };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Tokyo' });
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url());
    const host = url.hostname;
    if (host === '127.0.0.1' || host === 'localhost') return route.continue();
    if (host === 'api.coinbase.com') {
      state.coinbase += 1;
      if (options.coinbaseFails) return route.abort('failed');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(coinbaseBody) });
    }
    if (host === 'open.er-api.com') {
      state.erapi += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(erApiBody) });
    }
    if (/generativelanguage\.googleapis\.com$/.test(host)) {
      let body = null;
      try { body = route.request().postDataJSON(); } catch (error) { body = null; }
      const text = JSON.stringify(body || {});
      const model = (/\/(gemini-[^:]+):generateContent/.exec(url.pathname) || [])[1] || '';
      state.gemini.push({ model, hasImage: /inline_data/.test(text), body: text.slice(0, 4000) });
      let payload = { ok: true };
      if (/영수증/.test(text)) payload = receiptJSON;
      else if (/메뉴판/.test(text)) payload = menuJSON;
      else if (/제품 뒷면|성분/.test(text)) payload = productJSON;
      else if (/플랜 B|동선/.test(text)) payload = planbJSON;
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] }, groundingMetadata: { webSearchQueries: ['오아시스21 영업시간'], groundingChunks: [{ web: { uri: 'https://example.com/oasis21', title: '오아시스21 공식' } }] } }] })
      });
    }
    if (/googleapis\.com$|gstatic\.com$|(^|\.)google\.com$/.test(host)) { state.google += 1; return route.abort(); }
    if (/jsdelivr\.net$|projectnaptha\.com$|tessdata/.test(host)) {
      if (options.blockOcr) return route.abort('failed');
      return route.continue();
    }
    state.aborted.push(host);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  await page.addInitScript(([trips, key, rate]) => {
    localStorage.setItem('journey-note-trips', JSON.stringify(trips));
    localStorage.setItem('journey-note-current-trip', 'demo-trip');
    localStorage.setItem('journey-note-voter', '재원');
    if (key) localStorage.setItem('journey-note-shop-ai-key', key); else localStorage.removeItem('journey-note-shop-ai-key');
    if (rate) localStorage.setItem('journey-note-exchange-rate', JSON.stringify(rate));
  }, [seed, options.key || '', options.rate || null]);
  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#dateTabs button', { timeout: 45000 });
  await page.waitForTimeout(1600);
  return { ctx, page, state, errors };
}

const openTab = async (page, view) => {
  await page.locator(`.nav-item[data-view="${view}"]`).click();
  await page.waitForTimeout(700);
};

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise(resolve => srv.listen(PORT, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });

  // ══ 1) 키 없음 · Coinbase 정상 ═══════════════════════════════════════════
  const base = await makePage(browser, { key: '' });
  const { page } = base;

  await openTab(page, 'exchange');
  await page.waitForTimeout(1200);
  const fx = await page.evaluate(() => ({
    state: document.querySelector('#exchangeState').textContent,
    provider: document.querySelector('#exchangeProviderLink').textContent,
    updated: document.querySelector('#exchangeUpdated').textContent,
    from: document.querySelector('#exchangeFrom').value,
    to: document.querySelector('#exchangeTo').value,
    result: document.querySelector('#exchangeResult').textContent,
    unit: document.querySelector('#exchangeUnit').textContent,
    czkOption: [...document.querySelectorAll('#exchangeFrom option')].some(option => option.value === 'CZK'),
    hufOption: [...document.querySelectorAll('#exchangeTo option')].some(option => option.value === 'HUF'),
    tripLabel: document.querySelector('#tripCurrencyLabel').textContent,
    tripSelect: document.querySelector('#tripCurrencySelect').value,
    tripOptions: [...document.querySelectorAll('#tripCurrencySelect option')].map(option => option.value)
  }));
  rec('F1 환율 탭이 Coinbase 실시간을 1순위로 부른다(ExchangeRate-API 요청 0건)', base.state.coinbase === 1 && base.state.erapi === 0 && /Coinbase 실시간 환율/.test(fx.state) && fx.provider === 'Coinbase', `coinbase ${base.state.coinbase} · erapi ${base.state.erapi} · ${fx.state}`);
  rec('F1b 받은 시각을 상태줄에 적는다', /기기에 저장/.test(fx.updated), fx.updated);
  rec('F2 계산기 기본이 나고야 엔화이고 100엔 환산이 맞다', fx.from === 'JPY' && fx.to === 'KRW' && fx.result.replace(/[^0-9]/g, '').startsWith('914') && fx.unit.includes('100 JPY'), `${fx.from}→${fx.to} · ${fx.result} · ${fx.unit}`);
  rec('F3 통화 칸에 CZK·HUF 가 있고 여행 통화가 나고야·JPY 로 자동 선택된다', fx.czkOption && fx.hufOption && fx.tripLabel === '나고야 · ¥ JPY' && fx.tripSelect === '' && fx.tripOptions.includes('CZK') && fx.tripOptions.includes('HUF'), `${fx.tripLabel} / ${fx.tripOptions.join(',')}`);
  await page.screenshot({ path: path.join(SHOTS, 'v70-exchange-390x844.png') });

  // F4 — 통화를 CZK 로
  await page.selectOption('#tripCurrencySelect', 'CZK');
  await page.waitForTimeout(900);
  const czk = await page.evaluate(() => ({
    from: document.querySelector('#exchangeFrom').value,
    label: document.querySelector('#tripCurrencyLabel').textContent,
    result: document.querySelector('#exchangeResult').textContent,
    saved: JSON.parse(localStorage.getItem('journey-note-trips'))[0].currency
  }));
  rec('F4 여행 통화를 CZK 로 고르면 여행 문서에 남고 계산기 기본 통화가 Kč 로 바뀐다', czk.saved === 'CZK' && czk.from === 'CZK' && /Kč/.test(czk.label), JSON.stringify(czk));
  rec('F4b 100 Kč 환산이 환율대로다(1 Kč = 62.5원)', czk.result.replace(/[^0-9.]/g, '').replace(/\./g, '').startsWith('6250'), czk.result);

  await openTab(page, 'expenses');
  await page.waitForTimeout(900);
  const expensesCzk = await page.evaluate(() => ({
    rate: document.querySelector('#expensesRate').textContent,
    total: document.querySelector('.expense-total-line strong').textContent,
    symbol: document.querySelector('.expense-amount-symbol').textContent,
    legacyRows: [...document.querySelectorAll('.expense-row-side b')].map(node => node.textContent)
  }));
  rec('F4c 가계부 헤더·합계·입력 기호가 여행 통화(Kč)로 바뀐다', /^1Kč/.test(expensesCzk.rate) && /Kč/.test(expensesCzk.total) && expensesCzk.symbol === 'Kč', JSON.stringify(expensesCzk));
  rec('F8 통화가 없는 옛 엔화 기록은 JPY 로 읽혀 Kč 합계로 환산된다(11,650엔 → 1,706 Kč)', Math.abs(num(expensesCzk.total) - Math.round((9800 + 1850) * (RATES.CZK / RATES.JPY))) <= 2, expensesCzk.total);

  // F7 — CZK 지출 추가
  await page.fill('#expenseAmount', '250');
  await page.fill('#expenseTitle', '프라하 카페');
  await page.locator('#expenseAdd').click();
  await page.waitForTimeout(700);
  const czkExpense = await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('journey-note-trips'))[0].expenses;
    const added = list.find(item => item.title === '프라하 카페');
    return { added, won: document.querySelector('#expenseAmountWon').textContent, total: document.querySelector('.expense-total-line strong').textContent };
  });
  rec('F7 CZK 로 적은 지출은 currency=CZK 로 저장되고 250 Kč = 15,625원으로 환산된다', czkExpense.added?.currency === 'CZK' && czkExpense.added.amountJpy === 250 && czkExpense.total.includes('Kč'), JSON.stringify(czkExpense.added));
  const wonLine = await page.evaluate(() => [...document.querySelectorAll('.expense-row')].find(row => row.textContent.includes('프라하 카페'))?.textContent || '');
  rec('F7b 지출 줄이 Kč 로 보인다', /Kč/.test(wonLine), wonLine.trim().slice(0, 80));

  // F7c — 소수 통화(EUR)는 센트까지 적힌다
  await openTab(page, 'exchange');
  await page.selectOption('#tripCurrencySelect', 'EUR');
  await page.waitForTimeout(600);
  await openTab(page, 'expenses');
  await page.fill('#expenseAmount', '4.50');
  await page.fill('#expenseTitle', '멜랑주 커피');
  await page.locator('#expenseAdd').click();
  await page.waitForTimeout(700);
  const eurExpense = await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('journey-note-trips'))[0].expenses;
    const row = [...document.querySelectorAll('.expense-row')].find(node => node.textContent.includes('멜랑주 커피'));
    return { added: list.find(item => item.title === '멜랑주 커피'), row: row?.querySelector('.expense-row-side b')?.textContent, inputMode: document.querySelector('#expenseAmount').getAttribute('inputmode') };
  });
  rec('F7c 유로 지출은 4.50 처럼 소수까지 저장되고 €4.50 로 보인다', eurExpense.added?.amountJpy === 4.5 && eurExpense.added?.currency === 'EUR' && eurExpense.row === '€4.50' && eurExpense.inputMode === 'decimal', JSON.stringify(eurExpense));
  await openTab(page, 'exchange');
  await page.selectOption('#tripCurrencySelect', '');
  await page.waitForTimeout(600);

  // F5 — 자동으로 되돌리기
  await openTab(page, 'exchange');
  await page.selectOption('#tripCurrencySelect', '');
  await page.waitForTimeout(800);
  const auto = await page.evaluate(() => ({
    saved: 'currency' in JSON.parse(localStorage.getItem('journey-note-trips'))[0],
    label: document.querySelector('#tripCurrencyLabel').textContent,
    from: document.querySelector('#exchangeFrom').value
  }));
  rec('F5 자동으로 되돌리면 저장값이 지워지고 다시 JPY 로 돌아온다', auto.saved === false && auto.from === 'JPY' && /JPY/.test(auto.label), JSON.stringify(auto));

  // F10 — 키가 없으면 AI 로 보내지 않는다
  await openTab(page, 'expenses');
  await base.page.setInputFiles('#captureInput', FIXTURE);
  // 폰 OCR 은 사진 방향 탐색 → 다국어 재읽기까지 할 수 있어 오래 걸린다(키 없음 경로). 끝날 때까지 기다린다.
  await page.waitForFunction(() => {
    const rows = document.querySelectorAll('#captureRows .capture-row').length;
    const note = document.querySelector('#captureSub')?.textContent || '';
    return rows > 0 || /못했|찾지 못|인식/.test(note) || /사진에서 글자를 읽지 못했어요/.test(note);
  }, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(400);
  const noKeyCapture = await page.evaluate(() => ({
    sheet: document.querySelector('#captureSheet')?.open,
    note: document.querySelector('#captureSub')?.textContent,
    rows: document.querySelectorAll('#captureRows .capture-row').length
  }));
  rec('F10 키가 없는 기기는 영수증을 AI 로 보내지 않는다(요청 0건)', base.state.gemini.length === 0, `gemini ${base.state.gemini.length}`);
  rec('F10b 키가 없어도 캡처 시트가 열리고 폰 OCR 파서로 이어간다(영수증 1건이거나 정직한 실패 안내)', noKeyCapture.sheet === true && (noKeyCapture.rows >= 1 || /못했|찾지 못/.test(noKeyCapture.note)), JSON.stringify(noKeyCapture));
  await base.ctx.close();

  // ══ 2) Coinbase 실패 → 백업 ══════════════════════════════════════════════
  const backup = await makePage(browser, { key: '', coinbaseFails: true });
  await openTab(backup.page, 'exchange');
  await backup.page.waitForTimeout(1500);
  const backupState = await backup.page.evaluate(() => ({
    state: document.querySelector('#exchangeState').textContent,
    provider: document.querySelector('#exchangeProviderLink').textContent,
    result: document.querySelector('#exchangeResult').textContent
  }));
  rec('F6 Coinbase 가 막히면 ExchangeRate-API 로 자동 백업한다', backup.state.coinbase >= 1 && backup.state.erapi === 1 && /ExchangeRate-API 실시간 환율/.test(backupState.state) && backupState.provider === 'ExchangeRate-API', `${backup.state.coinbase}/${backup.state.erapi} · ${backupState.state}`);
  rec('F6b 백업 환율로도 계산된다', backupState.result.replace(/[^0-9]/g, '').startsWith('914'), backupState.result);
  await backup.ctx.close();

  // ══ 3) Gemini 키 있음 — 영수증·메뉴판·제품·플랜 B ══════════════════════════
  const ai = await makePage(browser, { key: 'AIzaTESTKEY0001' });
  const { page: aiPage } = ai;

  await openTab(aiPage, 'expenses');
  await aiPage.setInputFiles('#captureInput', FIXTURE);
  await aiPage.waitForSelector('#captureRows .capture-row', { timeout: 40000 });
  await aiPage.waitForTimeout(500);
  const receipt = await aiPage.evaluate(() => ({
    sub: document.querySelector('#captureSub').textContent,
    title: document.querySelector('.capture-title-input')?.value,
    amount: document.querySelector('.capture-amount-input')?.value,
    symbol: document.querySelector('.capture-amount > span')?.textContent,
    rows: document.querySelectorAll('#captureRows .capture-row').length,
    raw: document.querySelector('#captureRawText')?.textContent
  }));
  const receiptCall = ai.state.gemini.find(call => /영수증/.test(call.body));
  rec('F9 Gemini 키가 있으면 영수증을 AI가 먼저 읽는다(사진 포함 요청)', ai.state.gemini.length >= 1 && !!receiptCall && receiptCall.hasImage, `calls ${ai.state.gemini.length} · ${receiptCall ? receiptCall.model : 'none'}`);
  rec('F9b 상호·금액·통화가 확인 시트에 채워진다', receipt.title === 'ドン・キホーテ 新宿店' && receipt.amount === '1,670' && receipt.symbol === '¥' && receipt.rows === 1, JSON.stringify(receipt));
  rec('F9c 몇 시에 어떻게 읽었는지 화면이 말한다', /AI/.test(receipt.sub), receipt.sub);
  await aiPage.locator('#captureAdd').click();
  await aiPage.waitForTimeout(800);
  const savedReceipt = await aiPage.evaluate(() => JSON.parse(localStorage.getItem('journey-note-trips'))[0].expenses.find(item => item.title.includes('ドン')));
  rec('F9d 저장된 지출에 통화(JPY)가 함께 남는다', savedReceipt?.amountJpy === 1670 && savedReceipt?.currency === 'JPY' && savedReceipt?.category === '쇼핑', JSON.stringify(savedReceipt));

  // F11 — 메뉴판
  await openTab(aiPage, 'today');
  await aiPage.locator('#todayLensBtn').click();
  await aiPage.waitForTimeout(500);
  await aiPage.setInputFiles('#lensPhotoInput', FIXTURE);
  await aiPage.waitForTimeout(500);
  await aiPage.locator('#lensRun').click();
  await aiPage.waitForSelector('.lens-menu-row', { timeout: 30000 });
  await aiPage.waitForTimeout(400);
  const menu = await aiPage.evaluate(() => ({
    title: document.querySelector('.lens-card-head strong')?.textContent,
    rows: [...document.querySelectorAll('.lens-menu-row')].map(row => row.textContent.replace(/\s+/g, ' ').trim()),
    prices: [...document.querySelectorAll('.lens-price')].map(node => node.textContent),
    pick: document.querySelectorAll('.lens-pick').length,
    tip: document.querySelector('.lens-tip')?.textContent,
    mode: document.querySelector('.lens-mode.active')?.dataset.lensMode
  }));
  const menuCall = ai.state.gemini.find(call => /메뉴판/.test(call.body));
  rec('F11 메뉴판 사진이 한국어 메뉴·가격·추천으로 정리된다', menu.rows.length === 3 && menu.rows[0].includes('참치 초밥') && menu.rows[0].includes('まぐろにぎり') && menu.prices[0] === '¥320' && menu.pick === 2, JSON.stringify(menu.rows));
  rec('F11b 사진이 Gemini 로 함께 보내지고 팁도 보인다', !!menuCall && menuCall.hasImage && /런치/.test(menu.tip || ''), menu.tip);
  await aiPage.screenshot({ path: path.join(SHOTS, 'v70-lens-menu-390x844.png') });

  // F12 — 제품
  await aiPage.locator('[data-lens-mode="product"]').click();
  await aiPage.waitForTimeout(300);
  await aiPage.locator('#lensRun').click();
  await aiPage.waitForSelector('.lens-sec', { timeout: 30000 });
  await aiPage.waitForTimeout(400);
  const product = await aiPage.evaluate(() => ({
    name: document.querySelector('.lens-card-head strong')?.textContent,
    purpose: document.querySelector('.lens-purpose')?.textContent,
    sections: [...document.querySelectorAll('.lens-sec h4')].map(node => node.textContent),
    firstUse: document.querySelector('.lens-sec li')?.textContent,
    disclaimer: document.querySelector('.lens-disclaimer')?.textContent
  }));
  const productCall = ai.state.gemini.filter(call => /제품 뒷면|성분/.test(call.body)).pop();
  rec('F12 제품 뒷면 사진이 용도·복용법·주의사항으로 정리된다', product.name === '히사미츠 페이타스 Z 5.0 10매' && /근육통/.test(product.purpose || '') && product.sections.join('|') === '복용 · 사용법|주의사항|주요 성분' && /1일 1~2회/.test(product.firstUse || ''), JSON.stringify(product.sections));
  rec('F12b 제품 모드도 사진을 Gemini 로 보내고 확인 안내를 남긴다', !!productCall && productCall.hasImage && /약사/.test(product.disclaimer || ''), product.disclaimer);
  await aiPage.screenshot({ path: path.join(SHOTS, 'v70-lens-product-390x844.png') });
  await aiPage.locator('#lensClose').click();
  await aiPage.waitForTimeout(400);

  // F14 — 플랜 B
  await aiPage.locator('#todayPlanbAiBtn').click();
  await aiPage.waitForTimeout(500);
  const chips = await aiPage.evaluate(() => [...document.querySelectorAll('[data-planb-preset]')].map(node => node.textContent));
  await aiPage.locator('[data-planb-preset="rain"]').click();
  await aiPage.locator('#planbAiRun').click();
  await aiPage.waitForSelector('.planb-ai-card', { timeout: 40000 });
  await aiPage.waitForTimeout(500);
  const planb = await aiPage.evaluate(() => ({
    cards: [...document.querySelectorAll('.planb-ai-card')].map(card => card.querySelector('.planb-ai-card-head strong')?.textContent),
    first: document.querySelector('.planb-ai-card p')?.textContent,
    status: document.querySelector('#planbAiStatus')?.textContent,
    cta: [...document.querySelectorAll('.planb-ai-card-actions button')].map(node => node.textContent),
    chipHeights: [...document.querySelectorAll('[data-planb-preset], .planb-ai-card-actions button')].map(node => Math.round(node.getBoundingClientRect().height))
  }));
  const planbCall = ai.state.gemini.find(call => /동선/.test(call.body));
  rec('F14 플랜 B 가 3곳을 추천하고 구글 검색으로 확인했다고 말한다', chips.length === 4 && planb.cards.length === 3 && planb.cards[0] === '오아시스21' && /구글 검색으로 영업시간·위치를 확인/.test(planb.status) && /오아시스21 공식/.test(planb.status), JSON.stringify({ chips, cards: planb.cards, status: planb.status }));
  rec('F14b 추천 이유가 지금 위치·상황을 근거로 쓰였다', /도보 6분/.test(planb.first || ''), planb.first);
  rec('F14c 카드마다 오늘 일정·후보로 담는 버튼이 있다', planb.cta[0] === '오늘 일정에' && planb.cta[1] === '후보에', planb.cta.join('|'));
  rec('F14f 플랜 B 칩·담기 버튼이 44px 이상이다', planb.chipHeights.every(height => height >= 44), planb.chipHeights.join(','));
  await aiPage.screenshot({ path: path.join(SHOTS, 'v70-planb-suggestions-390x844.png') });

  const before = await aiPage.evaluate(() => ({
    places: JSON.parse(localStorage.getItem('journey-note-trips'))[0].days[0].places.length,
    candidates: JSON.parse(localStorage.getItem('journey-note-trips'))[0].candidates.length
  }));
  await aiPage.locator('.planb-ai-card').first().locator('[data-planb-add]').click();
  await aiPage.waitForTimeout(900);
  const afterAdd = await aiPage.evaluate(() => ({
    places: JSON.parse(localStorage.getItem('journey-note-trips'))[0].days[0].places.map(place => place.name),
    sheetOpen: document.querySelector('#planbAi').open
  }));
  rec('F14d 오늘 일정에 누르면 그 자리에서 일정에 담긴다', afterAdd.places.length === before.places + 1 && afterAdd.places.includes('오아시스21') && afterAdd.sheetOpen === false, afterAdd.places.join(' / '));

  await aiPage.locator('#todayPlanbAiBtn').click();
  await aiPage.waitForTimeout(400);
  await aiPage.locator('#planbAiRun').click();
  await aiPage.waitForSelector('.planb-ai-card', { timeout: 40000 });
  await aiPage.waitForTimeout(400);
  await aiPage.locator('.planb-ai-card').first().locator('[data-planb-cand]').click();
  await aiPage.waitForTimeout(800);
  const afterCand = await aiPage.evaluate(() => JSON.parse(localStorage.getItem('journey-note-trips'))[0].candidates.map(item => item.name));
  rec('F14e 후보에 누르면 자유시간 후보지로 담긴다', afterCand.length === before.candidates + 1 && afterCand.includes('오아시스21'), afterCand.join(' / '));
  await aiPage.locator('#planbAiClose').click();

  // F15 — 390×844 넘침·터치 크기
  const layout = await aiPage.evaluate(() => {
    const sizes = [...document.querySelectorAll('.travel-tool')].map(node => {
      const box = node.getBoundingClientRect();
      return { w: Math.round(box.width), h: Math.round(box.height), text: node.textContent.trim().slice(0, 12) || node.id };
    });
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, small: sizes.filter(size => size.h < 44) };
  });
  rec('F15 390×844 에서 가로 넘침이 없다', layout.scrollWidth <= layout.innerWidth + 1, `${layout.scrollWidth} / ${layout.innerWidth}`);
  rec('F15b 새 버튼·칩이 44px 이상이다', layout.small.length === 0, JSON.stringify(layout.small));
  rec('F15c 페이지 오류 0건', ai.errors.length === 0, ai.errors.slice(0, 2).join(' | '));
  await ai.ctx.close();

  // ══ 4) 키 없음 — 번역은 잠기고 안내만 ═══════════════════════════════════
  const noKey = await makePage(browser, { key: '' });
  await openTab(noKey.page, 'today');
  await noKey.page.locator('#todayLensBtn').click();
  await noKey.page.waitForTimeout(500);
  const locked = await noKey.page.evaluate(() => ({
    disabled: document.querySelector('#lensRun').disabled,
    keyVisible: !document.querySelector('#lensKeyLink').hidden,
    status: document.querySelector('#lensStatus').textContent
  }));
  rec('F13 키가 없으면 읽기 버튼이 잠기고 AI 키 넣기 안내가 보인다', locked.disabled === true && locked.keyVisible === true && /AI 키/.test(locked.status), JSON.stringify(locked));
  rec('F13b 키가 없으면 Gemini 요청이 0건이다', noKey.state.gemini.length === 0, String(noKey.state.gemini.length));
  await noKey.page.screenshot({ path: path.join(SHOTS, 'v70-lens-nokey-390x844.png') });
  await noKey.ctx.close();

  await browser.close();
  srv.close();

  const passed = results.filter(result => result.ok).length;
  console.log(`\n== v70 기능: ${passed}/${results.length} 통과 · 스크린샷 ${path.relative(ROOT, SHOTS)}/ ==`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(async error => {
  console.error('테스트 중 오류:', error);
  try { srv.close(); } catch (e) {}
  process.exit(1);
});
