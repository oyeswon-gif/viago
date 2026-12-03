// tools/probe-translate.mjs — 정적 페이지(브라우저)에서 키 없이 쓸 수 있는 무료 번역 엔드포인트의 CORS 동작을 실측한다.
//   node tools/probe-translate.mjs
//   결과: 각 후보의 HTTP 상태·Access-Control-Allow-Origin·브라우저 fetch 성공 여부·번역문
import http from 'node:http';
import { chromium } from 'playwright';

const PAGE = `<!doctype html><meta charset="utf-8"><title>tr probe</title><body><pre id="out">…</pre>
<script>
const CANDIDATES = [
  ['clients5', q => 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=ko&q=' + encodeURIComponent(q), d => Array.isArray(d) ? d.map(p => Array.isArray(p) ? p[0] : '').join('') : ''],
  ['gtx', q => 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ko&dt=t&q=' + encodeURIComponent(q), d => Array.isArray(d) && Array.isArray(d[0]) ? d[0].map(x => x && x[0] || '').join('') : ''],
  ['mymemory', q => 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(q) + '&langpair=ja|ko', d => d && d.responseData ? d.responseData.translatedText : '']
];
(async () => {
  const q = 'フェイタスZ 5.0 10枚';
  const rows = [];
  for (const [name, url, pick] of CANDIDATES) {
    const row = { name, ok: false, status: 0, acao: '', text: '', error: '' };
    try {
      const res = await fetch(url(q), { signal: AbortSignal.timeout(8000) });
      row.status = res.status;
      row.acao = res.headers.get('access-control-allow-origin') || '';
      const raw = await res.text();
      row.raw = raw.slice(0, 120);
      try { row.text = String(pick(JSON.parse(raw)) || '').slice(0, 80); } catch (e) { row.error = 'parse: ' + e.message; }
      row.ok = res.ok && !!row.text;
    } catch (e) { row.error = String(e && e.message || e); }
    rows.push(row);
  }
  document.getElementById('out').textContent = JSON.stringify(rows, null, 1);
  window.__probe = rows;
})();
</script>`;

const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); r.end(PAGE); });
await new Promise(res => srv.listen(8951, '127.0.0.1', res));

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
const page = await ctx.newPage();
const failed = [];
page.on('requestfailed', req => failed.push(req.url().slice(0, 90) + ' :: ' + (req.failure()?.errorText || '')));
await page.goto('http://127.0.0.1:8951/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__probe, null, { timeout: 40000 }).catch(() => {});
const rows = await page.evaluate(() => window.__probe || null);
console.log('origin: http://127.0.0.1:8951 (정적 페이지 · 키 없음)');
console.log(JSON.stringify(rows, null, 1));
if (failed.length) console.log('실패한 요청:', failed.join('\n'));
await browser.close();
srv.close();
