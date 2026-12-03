// 일회용: 실제 브라우저(GitHub Pages 와 같은 교차 출처)에서 라쿠텐 새 엔드포인트를 부를 수 있는지 확인한다.
// 유효하지 않은 키로 403 응답을 '읽을 수 있는지'(CORS 통과)만 본다 — 실제 상품 조회는 하지 않는다.
import http from 'node:http';
import { chromium } from 'playwright';

const srv = http.createServer((q, r) => {
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  r.end('<!doctype html><meta charset="utf-8"><title>cors</title><p>probe</p>');
});
await new Promise(res => srv.listen(8123, '127.0.0.1', res));
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:8123/');
const out = await page.evaluate(async () => {
  const result = {};
  const url = 'https://openapi.rakuten.co.jp/ichibams/api/IchibaItem/Search/20260701?applicationId=00000000-0000-0000-0000-000000000000&keyword=' + encodeURIComponent('休足時間') + '&hits=1&format=json&formatVersion=2&imageFlag=1';
  try {
    const res = await fetch(url, { headers: { accessKey: 'pk_invalid_probe' } });
    result.status = res.status;
    result.acao = res.headers.get('access-control-allow-origin');
    result.body = (await res.text()).slice(0, 160);
  } catch (e) { result.fetchError = String(e && e.message || e); }
  // 이미지 CDN 이 <img> 로 그려지는지(캔버스가 아니라 표시만) 확인
  result.image = await new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve('loaded ' + img.naturalWidth + 'x' + img.naturalHeight);
    img.onerror = () => resolve('error');
    img.src = 'https://thumbnail.image.rakuten.co.jp/@0_mall/book/cabinet/0337/4902370550337.jpg?_ex=320x320';
    setTimeout(() => resolve('timeout'), 8000);
  });
  return result;
});
console.log(JSON.stringify(out, null, 1));
await browser.close(); srv.close();
