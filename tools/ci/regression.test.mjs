// tools/ci/regression.test.mjs — 지난 사고가 코드로 되살아나지 않았는지 확인하는 불변식 검사
// 각 검사 이름 앞의 R# 은 docs/REGRESSION-CHECKLIST.md 의 M# 항목과 연결된다.
import { read, exists, report } from './lib.mjs';

const html = read('index.html');
const sw = read('service-worker.js');
const auth = read('viago-auth-client.js');
const css = read('journey-design.css');
let ok = true;
const check = (name, cond, detail = '') => { ok = report(name, cond, detail) && ok; };
const section = (src, start, end) => {
  const i = src.indexOf(start);
  if (i < 0) return '';
  const j = end ? src.indexOf(end, i + start.length) : -1;
  return j < 0 ? src.slice(i, i + 6000) : src.slice(i, j);
};

// R1 — 지도 카메라: 자동 맞춤은 viagoFrameMap 한 곳에서만, 사용자 조작을 양보한다 (M3)
const camera = section(html, 'const viagoCameras', 'function viagoDrawContext');
check('R1 지도: 사용자 조작 양보 가드', /touchedAt\s*>\s*opts\.requestAt/.test(camera) && /cam\.touchedAt\s*>\s*cam\.fittedAt/.test(camera));
check('R1 지도: 지도 크기 35% 여백 제한', /0\.35/.test(camera));
const drawLocated = section(html, 'async function drawLocated', 'async function locatePlace');
check('R1 지도: drawLocated 가 fitBounds 를 직접 부르지 않음', !!drawLocated && !/fitBounds/.test(drawLocated));

// R2 — SW 캐시 전략: 껍데기는 네트워크 우선 (M4)
check('R2 SW: navigate → networkFirst', /request\.mode\s*===\s*'navigate'[\s\S]{0,80}networkFirst/.test(sw));
check('R2 SW: js/css/이미지 → networkFirst', /\\\.\(\?:js\|css\|png/.test(sw) && /networkFirst\(request,\s*false\)/.test(sw));
check('R2 SW: cacheFirst 없음', !/cacheFirst/.test(sw));
check('R2 SW: 응답 검사(ok) 뒤에만 캐시', /response\s*&&\s*response\.ok\)\s*cachePut/.test(sw));
check('R2 SW: 옛 캐시 정리', /startsWith\(OUR_PREFIX\)[\s\S]{0,80}caches\.delete/.test(sw));

// R3 — SW 갱신 UX (M4)
check('R3 SW: skipWaiting·clients.claim', /skipWaiting\(\)/.test(sw) && /clients\.claim\(\)/.test(sw));
check('R3 SW: message 채널(SKIP_WAITING)', /addEventListener\('message'/.test(sw) && /SKIP_WAITING/.test(sw));
check('R3 화면: 새 버전 안내 막대', /id="swUpdate"/.test(html) && /새 버전/.test(html));

// R4 — 초대 게이트는 hidden 으로만 숨긴다 (M7)
check('R4 게이트: hidden 규칙 존재', /#inviteGate\[hidden\][^{]*\{[^}]*display\s*:\s*none/.test(html));
check('R4 게이트: 해시 이동만으로 참여하지 않음', !/location\.replace\([^)]*#invite=/.test(html));

// R5 — Firestore 요청은 authedFetch 하나로, 항상 idToken (M2)
const authed = section(auth, 'async function authedFetch', '\n  }');
check('R5 인증: authedFetch 가 Authorization 헤더를 붙임', /Authorization/.test(authed) && /Bearer/.test(authed));
check('R5 인증: idToken 을 매 요청 갱신', /idToken/.test(authed));
check('R5 인증: 401 을 멤버 아님으로 해석하지 않음', !/401[\s\S]{0,40}not_member/.test(auth));

// R6 — 자동완성 목록(role=combobox·suggestion-list)은 <label> 밖에 둔다 (M1)
const autocompleteInsideLabel = [...html.matchAll(/<label[^>]*>((?:(?!<\/label>)[\s\S]){0,3000}?)<\/label>/g)]
  .filter(m => /suggestion-list|role="combobox"/.test(m[1]));
check('R6 자동완성 입력이 label 안에 없음', autocompleteInsideLabel.length === 0, `${autocompleteInsideLabel.length}곳`);
check('R6 자동완성 응답 세대 확인(취소·재확인)', /AbortController/.test(html) && /placePreviewRequest|requestId/.test(html));

// R7 — 로컬 자산은 상대 경로만 (M5: /viago-..., /splash-... 절대 경로 404)
check('R7 절대 경로 자산 없음', !/(?:src|href)="\/viago[-/]/.test(html) && !/(?:src|href)="\/splash-/.test(html));

// R8 — 반지 앱 경로를 앱이 쓰지 않는다 (M10)
const clientFiles = ['index.html', 'viago-auth-client.js', 'viago-auth-firebase.js', 'viago-sync-v3.js', 'journey-sync.js', 'journey-preview.js']
  .filter(f => exists(f)).map(f => [f, read(f)]);
const ringUse = clientFiles.filter(([, src]) => /weddingRingRooms/.test(src)).map(([f]) => f);
check('R8 반지 앱 경로 미사용', ringUse.length === 0, ringUse.join(', '));
check('R8 VIAGO 컬렉션 사용', /viagoRooms/.test(auth) && /viagoInvites/.test(auth));

// R9 — 이동시간은 저장된 좌표 계산으로만 (Places/Geocoding 호출 없음, M11)
check('R9 이동시간 좌표 계산', /haversine|distanceMeters|kmBetween|legFor|tripLeg/.test(html));
const boot = section(html, '\n    startSharedSync();', 'const prepareReorder');
check('R9 부팅 경로에 Places 호출 없음', !!boot && !/placesRequest\(/.test(boot), boot ? `${boot.length}자 구간` : '구간 없음');

// R10 — 문지기(터치) 규칙이 CSS 에 살아 있음 (M8)
check('R10 터치: 아이콘 버튼 44px', /\.icon-btn\{[^}]*width:\s*44px/.test(css));
check('R10 터치: 카드 화살표 히트 영역', /\.more::after\{[^}]*inset:/.test(css) || /\.more\{[^}]*min-width:\s*44px/.test(css));
check('R10 터치: 눌림(active) 피드백', /:active/.test(css));

// R11 — 중복 함수 정의 없음 (M15: 패치 이어붙임)
const topLevelFn = [...html.matchAll(/^ {4}function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map(m => m[1]);
const dupFn = [...new Set(topLevelFn.filter((n, i) => topLevelFn.indexOf(n) !== i))];
check('R11 중복 함수 정의 없음', dupFn.length === 0, dupFn.slice(0, 6).join(', '));

// R12 — iOS PWA 기본기 (M9)
check('R12 safe-area 하단 여백', /env\(safe-area-inset-bottom\)/.test(css));
check('R12 동적 뷰포트(dvh)', /dvh/.test(css) && /dvh/.test(html));
check('R12 가로 넘침 차단', /overflow-x:\s*(hidden|clip)/.test(html) || /overflow-x:\s*(hidden|clip)/.test(css));
check('R12 한 줄 말줄임 3종', /text-overflow:\s*ellipsis/.test(css) && /min-width:\s*0/.test(css));

// R13 — 플랜 B 는 선택 필드: 편집 입력·카드 배지가 있고, 부팅이 기본값을 심지 않는다 (M17)
check('R13 플랜 B 편집 입력란', /id="editPlanB"/.test(html));
check('R13 플랜 B 카드 배지·펼침', /place-planb-btn/.test(html) && /class="place-planb"/.test(html));
const ensureFeatures = section(html, 'function ensureTripFeatures', 'function inAppBrowserInfo');
check('R13 기존 일정에 planB 기본값을 심지 않음', !!ensureFeatures && !/planB/.test(ensureFeatures));

// R14 — 전날 브리핑은 저장된 데이터만 쓴다(외부 호출 없음), 진입 버튼은 상단 바 44px (M11·M17)
const briefBlock = section(html, 'const BRIEF_WARNING_RULES', 'function renderToday');
check('R14 브리핑 계산에 외부 호출 없음', !!briefBlock && !/fetch\(|placesRequest\(|googleMaps|createGoogleMap/.test(briefBlock), briefBlock ? `${briefBlock.length}자 구간` : '구간 없음');
check('R14 브리핑 진입 버튼이 상단 바에 있고 44px', /id="briefBtn"/.test(html) && /\.brief-btn\{[^}]*height:\s*44px/.test(css));

// R15 — 하루 지도 기본값(시안 C): 인라인 지도 제스처, 저장은 여행 문서 선택 필드, 역지오코딩 없음 (M19)
const preview = read('journey-preview.js');
check('R15 인라인 지도 제스처 활성화',
  /L\.map\(id,\{zoomControl:id!=='journeyDayMap',dragging:true/.test(html) && /touchZoom:true/.test(html) && /scrollWheelZoom:true/.test(html));
check('R15 기본값은 여행 문서 필드(mapView·dayMapViews)+localStorage 사본',
  /mapView/.test(preview) && /dayMapViews/.test(preview) && /journey-note-map-views-/.test(preview));
check('R15 역지오코딩·외부 호출 없음(중심 지역은 저장된 좌표로만)', !/geocode|reverseGeocode|placesRequest\(|fetch\(/.test(preview));
check('R15 저장값이 없으면 ⌂ 는 그날 전체 동선', /function goHome\(\)[\s\S]{0,240}refitDay\('bounds'\)/.test(preview));
check('R15 moveend 처리기를 통째로 지우지 않음(타일 그리드)', !/map\.off\('moveend'\)\s*;/.test(preview) && /off\('moveend',previewMoveEnd\)/.test(preview));

// R16 — 앱 아이콘(2번) 전 규격·'내 여행 보관함' iOS 시트 (M20)
const manifest = read('manifest.webmanifest');
check('R16 아이콘: 32·180·192·512 파일이 모두 있다', ['app-icon-32.png', 'app-icon-180.png', 'app-icon-192.png', 'app-icon-512.png', 'app-icon.svg'].every(f => exists(f)));
check('R16 아이콘: head 가 ?v= 로 캐시를 끊는다', /apple-touch-icon[^>]*app-icon-180\.png\?v=/.test(html) && /rel="icon"[^>]*app-icon-3?2?\.png\?v=/.test(html));
check('R16 아이콘: manifest 가 같은 아이콘을 가리킨다', /app-icon-192\.png\?v=/.test(manifest) && /app-icon-512\.png\?v=/.test(manifest));
const tripDialog = section(html, '<dialog id="tripDialog"', '<div class="update-bar"');
check('R16 시트: 닫기 버튼이 .cancel 로 기존 닫기 규칙에 걸린다', /class="trip-sheet-close cancel"/.test(tripDialog) && /dialog \.cancel/.test(html));
check('R16 시트: 여행 전환·만들기 입력 id 가 그대로다', /id="destinationInput"/.test(tripDialog) && /id="tripStartInput"/.test(tripDialog) && /id="tripEndInput"/.test(tripDialog) && /id="newTripForm"/.test(tripDialog));
check('R16 시트: iOS 토큰(헤어라인·시스템 블루·44px)', /\.trip-sheet-close\{[^}]*width:\s*44px/.test(css) && /\.trip-option\+\s*\.trip-option:before\{[^}]*rgba\(60,60,67/.test(css) && /\.trip-create\{[^}]*background:var\(--blue\)/.test(css));
check('R16 시트: 목록 이름에서 이모지를 걷고 저장 값은 건드리지 않는다', /const tripLabel=/.test(html) && /esc\(label\)/.test(html));


// R17 — 정산·가계부 탭: 하단 탭은 5개(지도 버튼 제거·쇼핑 추가), 지도 패널·setView 는 그대로, 지출은 trips[].expenses (M21·M26)
const nav = section(html, '<nav class="mobile-nav"', '</nav>');
check('R17 탭: 하단 탭 5개(일정·오늘·쇼핑·정산·환율)에 지도 버튼은 없다', (nav.match(/data-view="/g) || []).length === 5 && /data-view="shop"/.test(nav) && /data-view="expenses"/.test(nav) && !/data-view="map"/.test(nav));
check('R17 탭: 지도 패널과 setView(map) 진입이 살아 있다', /id="mapPanel"/.test(html) && /setView\('map'\)/.test(html) && /itineraryPanel'\)\.classList\.toggle\('map-hidden',map\|\|today\|\|exchange\|\|expenses\|\|shop\)/.test(html));
const expenseFeatures = section(html, 'function ensureTripFeatures', 'trips.forEach(t=>ensureTripFeatures(t))');
check('R17 정산: 지출은 trips[].expenses 로 동기화 경로에 실린다', /t\.expenses=Array\.isArray\(t\.expenses\)\?t\.expenses:\[\]/.test(ensureFeatures) && /amountJpy/.test(html) && /function renderExpenses\(/.test(html));
check('R17 가계부: 원화는 환율 탭 값만 쓰고 새 API 를 부르지 않는다', /function yenKrwRate\(\)\{const rate=exchangeValue\(1,'JPY','KRW'\)/.test(html) && !/expenses[\s\S]{0,2000}?fetch\(/.test(section(html, 'const EXPENSE_CATS', 'const tabViews=')));
check('R17 가계부: 화면 스타일이 iOS 토큰(헤어라인·시스템 블루·44px)을 쓴다', /\.expense-chip\{[^}]*min-width:44px/.test(css) && /\.expense-capture\{[^}]*min-height:52px/.test(css) && /\.capture-cta\{[^}]*min-height:46px[^}]*background:var\(--blue\)/.test(css) && /\.expense-row\{[^}]*border-top:\.5px solid var\(--hair\)/.test(css));

// R18 — 가계부 v2: 사람별 구분·1/2 정산을 화면에서 완전히 걷어냈다 (v31)
const expenseSection = section(html, '// ── 가계부 (v31)', 'const tabViews=');
check('R18 사람 구분 제거: 납부자 선택·비율 바·정산 카드 코드가 없다',
  !/expensePayers|expenseSettle(?!ment)|EXPENSE_PAYER_COLOR|expensePlan\(|expenseMembers\(/.test(html));
check('R18 사람 구분 제거: 지출 행이 결제자를 그리지 않는다',
  !!expenseSection && !/item\.payer|entry\.payer|payer\s*[:=]\s*['"]/.test(expenseSection) && !/결제자/.test(expenseSection));
check('R18 헤더는 가계부, 총 지출은 합계·건수·잔액 한 줄', /<h2>가계부<\/h2>/.test(html) && /expense-total-meta/.test(html) && /cardBalanceJpy/.test(html));

// R19 — 카테고리 누적/일별 꺾은선 그래프: SVG + 토글 + 범례 강조
check('R19 그래프: 카테고리 4색 SVG 꺾은선을 직접 그린다',
  /function expenseChartMarkup/.test(html) && /expense-chart-line/.test(html) && /EXPENSE_CAT_COLOR=\{식비:'#e2795a',교통:'#2e9a6a',쇼핑:'#8b6fd4',관광:'#e2a03f'\}/.test(html));
check('R19 그래프: 누적/일별 토글과 여행 일차 축', /data-range="cumulative"/.test(html) && /data-range="daily"/.test(html) && /expenseDraft\.chartMode==='daily'/.test(html) && /일차/.test(html) && /function expenseDays\(/.test(html));
check('R19 그래프: 범례 탭이 카테고리 강조·목록 필터로 이어진다', /expensesLegend/.test(html) && /expenseDraft\.chartFocus/.test(html) && /data-cat="\$\{category\}"/.test(html));
check('R19 그래프: 외부 라이브러리 없이 계산만 한다', !/chart\.js|Chart\.min|d3\./.test(html));

// R20 — 거래내역 캡처: 기기 안 OCR(필요할 때만 CDN) → 파서 → 확인 시트
check('R20 캡처: OCR 은 누를 때만 CDN 에서 받는다', /TESSERACT_SRC='https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract\.js@7\.0\.0\/dist\/tesseract\.min\.js'/.test(html) && !/<script[^>]*tesseract/.test(html) && /function loadTesseract\(/.test(html));
check('R20 캡처: 파서가 껍데기에 실려 있고 SW 캐시 목록에 있다', /viago-expense-ocr\.js/.test(html) && /\.\/viago-expense-ocr\.js/.test(sw) && /parseCaptureText/.test(html));
check('R20 캡처: 확인 시트(체크·카테고리 칩·일괄 추가)가 있다', /<dialog id="captureSheet"/.test(html) && /id="captureRows"/.test(html) && /id="captureAdd"/.test(html) && /applyCapture/.test(html));
check('R20 캡처: 충전은 지출에서 빼고 잔액만 후보로 남긴다', /looksLikeTopup/.test(read('viago-expense-ocr.js')) && /isTopup/.test(html) && /cardBalanceJpy/.test(html) && /expenseTopupJpy/.test(html));
const captureSection = section(html, '// ── 거래내역 캡처', 'function bindExpenseForm');
check('R20 캡처: 사진은 서버로 보내지 않는다', !!captureSection && !/FormData|apiFetch\(|authedFetch\(|fetch\(/.test(captureSection));

// R21 — 실행 화면: iOS 시작 화면(새 지구본+VIAGO 7종)이 먼저 뜨고, 앱이 그리는 #launchCover 가 그 자리를 잇는다 (v34)
const SPLASH_SIZES = ['375x812', '390x844', '393x852', '402x874', '414x896', '430x932', '440x956'];
const splashLinks = [...html.matchAll(/<link\s+rel="apple-touch-startup-image"[^>]*>/g)].map(m => m[0]);
const splashMissing = SPLASH_SIZES.filter(size => {
  const [w, h] = size.split('x');
  return !splashLinks.some(t => t.includes(`device-width: ${w}px`) && t.includes(`device-height: ${h}px`) && t.includes('-webkit-device-pixel-ratio: 3') && /orientation:\s*portrait/.test(t) && t.includes(`./splash/${size}.png?v=`));
});
check('R21 실행 화면: iOS 시작 화면 7종이 기기 규격 media 로 연결돼 있다', splashLinks.length >= 7 && !splashMissing.length, splashMissing.length ? `빠짐: ${splashMissing.join(', ')}` : `${splashLinks.length}줄`);
const splashStamp = exists('tools/ci/splash-fingerprint.json') ? JSON.parse(read('tools/ci/splash-fingerprint.json')) : { files: {} };
const splashNotRecorded = SPLASH_SIZES.filter(size => !((splashStamp.files || {})[`splash/${size}.png`] || {}).sha256);
check('R21 실행 화면: 7종 그림이 새 지구본·VIAGO 그림으로 기록돼 있다(옛 파란 화살표로 되돌아가지 않음)', !splashNotRecorded.length && SPLASH_SIZES.every(size => { const r = splashStamp.files[`splash/${size}.png`]; const [w, h] = size.split('x').map(Number); return r.px[0] === w * 3 && r.px[1] === h * 3; }), splashNotRecorded.length ? `지문 없음: ${splashNotRecorded.join(', ')}` : 'splash-fingerprint.json · 3배 해상도');
check('R21 실행 화면: #launchCover 마크업·CSS·hideLaunchCover 가 살아 있다',
  /id="launchCover"/.test(html) && /함께 떠나는 여행/.test(html) && /#launchCover\{/.test(css) && /#launchCover\.leaving\{/.test(css) && /function hideLaunchCover\(\)/.test(html));
check('R21 실행 화면: 마크는 옛 파란 화살표가 아니라 새 지구본 앱 아이콘이다',
  /class="launch-mark"[^>]*src="\.\/app-icon-180\.png\?v=\d+"/.test(html) &&
  /\.launch-mark\{[^}]*width:72px[^}]*height:72px[^}]*border-radius:18px/.test(css), '72×72 · 둥근 모서리 18px');
check('R21 실행 화면: 첫 화면이 준비되면 걷고, 어떤 경우에도 5초 뒤에는 걷는다',
  (html.match(/hideLaunchCover\(\)/g) || []).length >= 4 && /setTimeout\(hideLaunchCover,\d+\)/.test(html));

// R22 — 가계부 캡처: 충전 행도 체크할 수 있고, 작은 캡처 글씨를 살리는 해상도로 읽는다 (v33)
check('R22 캡처: 충전(isTopup) 행을 체크박스에서 막지 않는다',
  !/aria-disabled/.test(html) && !/item\.isTopup\)return/.test(html) && /function toggleCaptureCheck/.test(html) && /function cycleCaptureCategory/.test(html));
check('R22 캡처: 충전 행도 카테고리 칩과 이름 입력을 그린다',
  !/capture-title-text/.test(html) && /item\.isTopup\?'<span class="capture-tag">충전<\/span>'/.test(html));
check('R22 캡처: 긴 캡처는 긴 변 2400px·가로 최소 1000px·고품질 보간',
  /CAPTURE_LONG_EDGE=2400/.test(html) && /CAPTURE_MIN_WIDTH=1000/.test(html) && /imageSmoothingQuality='high'/.test(html));
check('R22 캡처: 지출이 하나도 안 잡히면 더 크게 한 번 더 읽는다',
  /function captureNeedsSharpRead/.test(html) && /CAPTURE_SHARP_LONG_EDGE=3200/.test(html) && /captureNeedsSharpRead\(chosen,parsedPrimary\)/.test(html));

// R23 — 파서: 금액과 잔액이 한 줄에 뭉치거나 상호·금액이 줄로 떨어져도 거래를 놓치지 않는다 (v33)
const ocr = exists('viago-expense-ocr.js') ? read('viago-expense-ocr.js') : '';
check('R23 파서: 같은 줄에 금액과 잔액이 있어도 부호 있는 금액을 쓴다',
  /function pickTransactionMoney/.test(ocr) && /pickTransactionMoney\(rightMoney\)/.test(ocr));
check('R23 파서: 상호가 윗줄에 따로 잡혀도 그 상호로 거래를 만든다',
  /if \(pendingTitle\) \{ record\(pendingTitle, pick, time, false\); return; \}/.test(ocr));

// R26 — 쇼핑 리스트(v36): 2열 그리드·AI 등록 바·공유 저장 경로·키는 저장소에 없다 (M26)
const shopPanelHtml = section(html, '<article class="panel shop-panel"', '</article>');
const shopAi = exists('viago-shop-ai.js') ? read('viago-shop-ai.js') : '';
check('R26 쇼핑: 하단 탭 다섯째에 쇼핑이 있고 setView(shop) 로 연다',
  /data-view="shop"/.test(nav) && /,shop=v==='shop'/.test(html) && /shop:\$\('#shopPanel'\)/.test(html) && /if\(shop\)\{renderShop\(\);loadExchange\(\)\}/.test(html));
check('R26 쇼핑: 항목은 trips[].shopping[] 로 기존 공유 저장·3-way 병합을 탄다(새 컬렉션 없음)',
  /t\.shopping=Array\.isArray\(t\.shopping\)\?t\.shopping:\[\]/.test(html) && /const shopItems=\(\)=>\{if\(!Array\.isArray\(activeTrip\.shopping\)\)activeTrip\.shopping=\[\]/.test(html) && !/collectionGroup|viagoShopping|firestore\.googleapis\.com\/v1\/projects\/[^`']*shopping/.test(html));
check('R26 쇼핑: 시안 B 구성 — 세리프 제목·2열 그리드·필터·총액/구매 카운트',
  /<h2 class="shop-title">쇼핑 리스트<\/h2>/.test(shopPanelHtml) && /id="shopTotalJpy"/.test(shopPanelHtml) && /id="shopCount"/.test(shopPanelHtml) && /id="shopFilters"/.test(shopPanelHtml) && /id="shopGrid"/.test(shopPanelHtml) &&
  /\.shop-grid\{[^}]*grid-template-columns:1fr 1fr/.test(css) && /\.shop-title\{[^}]*serif/.test(css));
check('R26 쇼핑: 구매 완료 체크 배지·흐림 처리·원화는 환율 탭 값으로만',
  /class="shop-check/.test(html) && /\.shop-card\.done \.shop-thumb img\{[^}]*grayscale/.test(css) && /expenseKrw\(price[,)]/.test(html) && /function yenKrwRate\(\)/.test(html));
check('R26 쇼핑: 하단 플로팅 AI 등록 바(사진으로 등록 / AI 정리)가 body 직속 fixed 다',
  /id="shopAiBar"/.test(html) && /body\.shop-view-active \.shop-ai-bar\{display:flex\}/.test(css) && /\.shop-ai-bar\{position:fixed/.test(css) && /사진으로 등록/.test(html) && /AI 정리/.test(html) &&
  !/shop-ai-bar[\s\S]{0,80}<\/article>/.test(shopPanelHtml));
check('R26 쇼핑: AI 정리는 기기 안 규칙 파일 + 선택적 Gemini(키는 localStorage 에만)',
  /viago-shop-ai\.js/.test(sw) && /parseShopText/.test(shopAi) && /shopGemini\(/.test(html) &&
  /const SHOP_AI_KEY='journey-note-shop-ai-key'/.test(html) && /localStorage\.setItem\(SHOP_AI_KEY/.test(html) && !/AIza/.test(shopAi));
check('R26 쇼핑: 사진은 기기에서 두 벌(목록 썸네일 360px · 글자 읽기 원본 또는 1600px)로 만들고 서버로 보내지 않는다 — Firestore 용량 상한',
  /function shopPhotoSources/.test(html) && /SHOP_THUMB_EDGE=360,SHOP_OCR_EDGE=1600/.test(html) && /shopResize\(source,SHOP_THUMB_EDGE,0\.62\)/.test(html) &&
  /long<=SHOP_OCR_EDGE\?Promise\.resolve\(source\):shopResize\(source,SHOP_OCR_EDGE,0\.95\)/.test(html) && /SHOP_PHOTO_BUDGET=520000/.test(html) && /shopImageChars\(\)/.test(html));
check('R26 쇼핑: 구매 완료 → 정산 기록은 선택(기본 꺼짐)이고 지출 구조에 shopItemId 만 붙인다',
  /id="shopSettle"/.test(html) && /settleExpense:!!seed\.settleExpense/.test(html) && /expense-shop-/.test(html) && /category:'쇼핑',createdAt:new Date\(\)\.toISOString\(\),shopItemId:item\.id/.test(html));
check('R26 쇼핑: 터치 타겟 44px·시트 44px 닫기',
  /\.shop-filter\{[^}]*min-height:44px/.test(css) && /\.shop-ai-go\{[^}]*min-height:44px/.test(css) && /\.shop-sheet-close\{[^}]*width:44px/.test(css) && /\.shop-chip\{[^}]*min-height:36px/.test(css));

// R27 — 쇼핑 사진 입력에는 capture 를 두지 않는다: iOS 사파리/PWA 는 capture 가 있으면 앨범을 건너뛰고 카메라만 연다 (M27)
const fileInputTags = html.match(/<input[^>]*type="file"[^>]*>/g) || [];
const shopPhotoTags = fileInputTags.filter(t => /id="shop(?:Sheet)?PhotoInput"/.test(t));
check('R27 쇼핑: 사진 file input 두 곳(플로팅 바·시트)에 capture 가 없고 accept=image/* 다',
  shopPhotoTags.length === 2 && shopPhotoTags.every(t => !/\scapture\s*=/.test(t)) && shopPhotoTags.every(t => /accept="image\/\*"/.test(t)),
  JSON.stringify(shopPhotoTags.map(t => (t.match(/id="[^"]+"/) || [''])[0])));
check('R27 쇼핑: 사진 버튼이 각 file input 을 열고 라벨은 선택·촬영을 함께 가리킨다',
  /#shopPhotoBtn'\)\?\.addEventListener\('click',\(\)=>\$\('#shopPhotoInput'\)\?\.click\(\)\)/.test(html) &&
  /#shopPhotoPick'\)\?\.addEventListener\('click',\(\)=>\$\('#shopSheetPhotoInput'\)\?\.click\(\)\)/.test(html) &&
  /#shopPhotoBox'\)\?\.addEventListener\('click',\(\)=>\$\('#shopSheetPhotoInput'\)\?\.click\(\)\)/.test(html) &&
  /사진 선택 · 촬영/.test(html));

// R28 — OCR 다국어(한·일·중 간체·번체·영) + 쇼핑 사진은 썸네일이 아니라 고해상도로 읽는다 (M28, 12-03 제보)
const ocrJs = read('viago-expense-ocr.js');
check('R28 OCR: 언어팩이 한국어·일본어·중국어(간체·번체)·영어를 함께 읽는다',
  /OCR_LANGS_ALL='kor\+jpn\+chi_sim\+chi_tra\+eng'/.test(html) && /CAPTURE_LANG_MULTI=OCR_LANGS_ALL/.test(html) && /CAPTURE_LANG_PRIMARY='kor\+eng'/.test(html));
check('R28 OCR: 일본어·중국어 글자가 보이면 다국어 팩으로 다시 읽고 나은 쪽을 쓴다',
  /function captureNeedsMultiScript[\s\S]{0,320}\[\\u3040-\\u30ff/.test(html) && /captureRecognize\(source,CAPTURE_LANG_MULTI\)/.test(html) && /captureScore\(second,parsedSecond\)>captureScore/.test(html));
check('R28 쇼핑: 사진에서 글자를 읽을 때는 360px 썸네일이 아니라 고해상도 원본을 넘긴다',
  /shopPhotoText\(shopSheetOcr\|\|shopSheetImage/.test(html) && /shopPhotoText\(ocr\)/.test(html) && /SHOP_OCR_EDGE=1600/.test(html));
check('R28 사전: フェイタス·ヒサミツ·久光 표기와 1.980엔 가격 표기를 읽는다',
  /フェイタスZ5\.0|ヒサミツフェイタス/.test(shopAi) && /히사미츠 페이타스 Z 5\.0 10매/.test(shopAi) && /\[.,\]\\d\{3\}/.test(shopAi));
check('R28 영수증: 중국어 영수증 신호(合计·小计·发票·找零)와 카테고리 낱말을 인식한다',
  /合\\s\*计/.test(ocrJs) && /小\\s\*计/.test(ocrJs) && /发\\s\*票/.test(ocrJs) && /找\\s\*零/.test(ocrJs) && /药妆/.test(ocrJs));

// R29 — 돌아간 사진·반사광 OCR 폴백 + 빈 결과를 성공으로 말하지 않는다 + Gemini 3 모델 (M29, 12-03 제보)
check('R29 OCR: 0°가 안 읽히면 90°·270°·180°·대비 강조 순으로 돌려 가며 읽는다',
  /const OCR_TURN_ORDER=\[0,90,270,180\]/.test(html) && /async function ocrReadTurns/.test(html) &&
  /function ocrBoostContrast/.test(html) && /if\(contrast\)ocrBoostContrast\(context,width,height\)/.test(html) &&
  /context\.rotate\(rotate\*Math\.PI\/180\)/.test(html) && /if\(record\.points>=goodEnough\)return/.test(html));
check('R29 OCR: PSM 은 매번 명시(라벨 사진은 SPARSE 11·영수증·화면은 3)해 워커에 남은 설정이 섞이지 않는다',
  /OCR_PSM_AUTO='6',OCR_PSM_SPARSE='11'/.test(html) && /await worker\.setParameters\(\{tessedit_pageseg_mode:String\(opts\.psm\|\|OCR_PSM_AUTO\)\}\)/.test(html) &&
  /psm:OCR_PSM_SPARSE/.test(html) && /psm:OCR_PSM_AUTO/.test(html));
check('R29 쇼핑: 읽어 낸 값이 하나도 없으면 성공 문구 대신 정직한 안내를 띄운다',
  /const filled=!!\(String\(out\.name\|\|''\)\.trim\(\)\|\|Number\(out\.priceJpy\)>0\|\|String\(out\.store\|\|''\)\.trim\(\)\)/.test(html) &&
  /사진에서 글자를 찾지 못했어요\. 정면으로 다시 찍거나 상품명·가격을 간단히 적어 주세요\./.test(html) &&
  /if\(!filled\)\{[^]{0,400}return;/.test(html));

check('R29 쇼핑: 규칙 파서는 껍데기 이름(`새 쇼핑 아이템`)을 채우지 않고 filled 로 알린다',
  /result\.filled = !!/.test(shopAi) && /if \(!result\.name\) result\.name = catalog \? catalogName\(catalog\) : ''/.test(shopAi));
check('R29 쇼핑: 플로팅 바도 빈 결과를 정직하게 알린다',
  /shopDraft=\{\.\.\.shopDraft,empty:true\}/.test(html) && /사진에서 글자를 찾지 못했어요':'사진에서 정리하는 중…'/.test(html));
check('R29 Gemini: 폐기된 2.5-flash 대신 3.5-flash-lite(빠름) → 3.8-flash(정확) 사다리를 쓰고, 3 계열에서 폐기된 temperature 를 보내지 않는다',
  /SHOP_GEMINI_MODEL='gemini-3\.5-flash-lite'/.test(html) && /SHOP_GEMINI_STRONG='gemini-3\.8-flash'/.test(html) &&
  /const plan=\[[\s\S]{0,400}SHOP_GEMINI_STRONG/.test(html) && !/temperature:/.test(html) && !/SHOP_GEMINI_MODEL='gemini-2\.5/.test(html));

// R30 — 사진 상품명 `한국어(원어)` 표기 + 사전 매칭 + 무료 번역 폴백 (M30, 12-03 재원 님 요청)
check('R30 사전: 모든 항목이 `한국어(원어)` 로 표기된다(catalogName)',
  /function catalogName\(entry\)/.test(shopAi) && /entry\.orig \? entry\.name \+ '\(' \+ entry\.orig \+ '\)'/.test(shopAi) &&
  /result\.name = catalogName\(catalog\)/.test(shopAi));
check('R30 사전: 페이타스 50매(3,300)와 Z 5.0 10매(980)를 수량(size)으로 구분한다',
  /'feitas-z5', '히사미츠 페이타스 Z 5\.0 10매', 'フェイタスZ 5\.0 10枚', 980,[\s\S]{0,120}?, 10,/.test(shopAi) &&
  /'feitas-50', '히사미츠 페이타스 5\.0 50매', 'フェイタス5\.0 50枚', 3300,[\s\S]{0,120}?, 50,/.test(shopAi));
check('R30 퍼지: 편집거리·창 유사도는 남기되 4글자 이상 브랜드·한 줄 안에서만 비교한다',
  /function editDistance/.test(shopAi) && /function windowSimilarity/.test(shopAi) && /if \(needle\.length < 4\) return 0/.test(shopAi));
check('R30 퍼지: 사진에 다른 수량이 찍혀 있으면 그 사전 항목을 고르지 않는다',
  /function sizesInText/.test(shopAi) && /if \(entry\.size && sizes\.length && sizes\.indexOf\(entry\.size\) < 0\) continue/.test(shopAi));
check('R30 번역: 키 없이 CORS 가 열린 무료 엔드포인트를 차례로 시도하고 실패하면 원어를 남긴다',
  /journey-note-shop-tr-ko/.test(html) && /clients5\.google\.com\/translate_a\/t\?client=dict-chrome-ex/.test(html) &&
  /translate\.googleapis\.com\/translate_a\/single\?client=gtx/.test(html) && /api\.mymemory\.translated\.net\/get/.test(html) &&
  /async function shopLocalizeName/.test(html) && /if\(!ko\)return out/.test(html) &&
  /navigator\.onLine===false/.test(html) && /return `\$\{word\}\(\$\{original\}\)`/.test(html));
check('R30 화면: 번역·사전·사진·검색을 섞지 않고 채운 경로를 말한다',
  /function shopFillStatus/.test(html) && /구글 검색으로 확인했어요/.test(html) &&
  /제품 검색 없음/.test(html) && /shopSetStatus\(shopFillStatus\(out,read\)\)/.test(html));

// R31 — 오탐 원천 차단 · 빠른 OCR · 구글 검색 그라운딩 · UX 투명성 (M31, 12-03 "둘다 전혀 다른 제품")
check('R31 매칭: 이름은 브랜드로만 정한다 — 일반명사(generic)는 낱말만 있는 줄일 때만, 그것도 0.78 로',
  /generic: !!row\[11\]/.test(shopAi) && /if \(entry\.generic\)/.test(shopAi) &&
  /var residue = normLines\[l\]\.replace\(norm, ''\)/.test(shopAi) && /residue\.length <= 1/.test(shopAi));
check('R31 매칭: 제조사+제형/세기 조합만 2차 근거로 쓰고, 다른 브랜드가 보이면 그 항목을 버린다',
  /function entryEvidence/.test(shopAi) && /if \(formHit && specHit\) return 0\.78/.test(shopAi) &&
  /function brandConflict/.test(shopAi) && /if \(brandConflict\(entry, normLines\)\) continue/.test(shopAi));
check('R31 매칭: 근거가 비슷한 다른 브랜드 두 개가 경합하면 사전 이름을 쓰지 않는다',
  /TIE_MARGIN/.test(shopAi) && /Math\.abs\(otherHit\.score - best\.score\) < TIE_MARGIN\) return null/.test(shopAi));
check('R31 매칭: v45 의 단서(clues) 덮어쓰기를 없앴다',
  !/clues: \[/.test(shopAi) && !/clueScore/.test(shopAi));
check('R31 사진: 방향 탐색은 작은 그림(760px)·jpn+eng 로 하고, 정밀 읽기는 이긴 방향만·사전 상품이 잡히면 즉시 멈춤',
  /SHOP_PROBE_EDGE=760/.test(html) && /SHOP_OCR_LANGS='jpn\+eng'/.test(html) &&
  /async function shopProbeTurn/.test(html) && /const turns=probes\[0\]\.yield>=SHOP_PROBE_GOOD\?\(\[0\]\)|const turns=probes\[0\]\.yield>=SHOP_PROBE_GOOD\?\[0\]:\[90,0,270\]/.test(html) &&
  /function shopReadGood/.test(html) && /if\(rotate!==0&&shopReadGood\(record\)\)break/.test(html));
check('R31 검색: Gemini 에 google_search 그라운딩을 켜고(도구+구조화 스키마), 응답의 출처·검색어를 읽는다',
  /tools=\[\{google_search:\{\}\}\]/.test(html) && /groundingMetadata/.test(html) &&
  /groundingChunks/.test(html) && /webSearchQueries/.test(html) && /searched:!!opts\.search/.test(html));
check('R31 검색: 막히면 검색 없이·정확 모델로 내려가고, 어느 길로 갔는지 함께 돌려준다',
  /const plan=\[/.test(html) && /\{model:SHOP_GEMINI_MODEL,search:false,timeout:40000\}/.test(html) &&
  /\{model:SHOP_GEMINI_STRONG,search:true,timeout:35000\}/.test(html) && /searched:!!r\.searched,sources:r\.sources/.test(html));
check('R31 검색: 가격을 지어내지 않는다 — 확인된 값만 넣고 photo/web/estimate/none 으로 근거를 밝힌다',
  /가격을 절대 지어내지 마라/.test(html) && /priceBasis/.test(html) && /enum:\['photo','web','estimate','none'\]/.test(html));
check('R31 응답: 잘린 JSON·코드펜스를 복구해 읽는다',
  /function shopJsonParse/.test(html) && /replace\(\/,\\s\*\(\[}\\\]\]\)\/g,'\$1'\)/.test(html));
check('R31 UX: 검색하지 못하면 그 사실을 말하고 웹 검색 링크를 띄운다(글자만 읽는 길도 숨기지 않는다)',
  /shop-web-link/.test(html) && /function shopUpdateWebLink/.test(html) &&
  /https:\/\/www\.google\.com\/search\?q=/.test(html) && /AI · 검색 설정/.test(html) &&
  /aistudio\.google\.com\/apikey/.test(html) && /사전·무료 번역으로 채우고/.test(html));

// R33 — v63: 키 없이 쓰는 기본 무료 일본 상품 검색(Apps Script 프록시) (12-04, 라쿠텐 개발자 포털 503)
check('R33 기본 무료 검색: 프록시 주소가 있고, 키가 없으면 그 길로 간다',
  html.includes('SHOP_RAKUTEN_PROXY=\'https://script.google.com/macros/s/') &&
  html.includes('/exec\';') && html.includes('if(SHOP_RAKUTEN_PROXY)return shopRakutenProxyCall(query)') &&
  html.includes('if(!shopRakutenId()&&!SHOP_RAKUTEN_PROXY)'));
check('R33 기본 무료 검색: 검색어(q)·limit 만 보내고 쿠키·키는 보내지 않는다',
  html.includes("'?q='+encodeURIComponent(String(query||'').trim())+'&limit=6'") &&
  html.includes("credentials:'omit'") && /SHOP_PROXY_TIMEOUT=2\d000/.test(html));
check('R33 기본 무료 검색: 실패는 숨기지 않고 문장으로 바꾼다(ok:false·늦은 응답·네트워크)',
  /function shopRakutenProxyCall/.test(html) && /data\.ok===false/.test(html) &&
  /function shopProxyError/.test(html) && html.includes("error.kind='proxy'") &&
  /무료 검색 서버 응답이 늦었어요/.test(html) && /무료 검색 서버에서 결과를 받지 못했어요/.test(html));
check('R33 기본 무료 검색: 설정 창이 연결 상태를 보여 주고, 연결 확인이 프록시를 시험한다',
  /기본 무료 일본 상품 검색이 연결되어 있어요/.test(html) && /기본 무료 검색 정상/.test(html) &&
  /기본 무료 검색에 연결해 보는 중/.test(html));
check('R33 기본 무료 검색: 응답 정리(proxyItems)가 엔진에 있고 빈 이름을 버리고 이미지를 320px 로 바꿈다',
  /function proxyItems/.test(shopAi) && /proxyItems: proxyItems/.test(shopAi) &&
  /if \(!Array\.isArray\(list\)\) return \[\];/.test(shopAi) && /rakutenImage\(image, 320\)/.test(shopAi));

// R32 — v58: 제품명 검색(라쿠텐) → 이미지·가격 자동 채움 (12-03 재원 님 승인 "응 해줘")
check('R32 검색: 라쿠텐 호출은 새 엔드포인트(20260701)를 쓰고 액세스 키는 헤더로 보낸다',
  /openapi\.rakuten\.co\.jp\/ichibams\/api\/IchibaItem\/Search\/20260701/.test(html) &&
  /headers:key\?\{accessKey:key\}:\{\}/.test(html) && /SHOP_RAKUTEN_KEY/.test(html));
check('R32 검색: 옛 App ID 만 있는 기기는 구 엔드포인트로 한 번 시도하고, 오류를 화면 문장으로 바꾼다',
  /app\.rakuten\.co\.jp\/services\/api\/IchibaItem\/Search\/20220601/.test(html) &&
  /function shopRakutenError/.test(html) && /Invalid Access Key/.test(html) && /Authentication service error/.test(html));
check('R32 검색: 한국어 제품명을 일본어 검색어로 바꾸고, 결과 후보를 탭해 사진·이름·가격을 채운다',
  /function shopSearchRun/.test(html) && /function shopPickResult/.test(html) &&
  /data-shop-result/.test(html) && /shopSheetImage=String\(item\.image\|\|''\)/.test(html) &&
  /function rakutenQueries/.test(shopAi) && /KO_JA/.test(shopAi));
check('R32 검색: 라쿠텐 사진 주소(https)는 캔버스에 그리지 않고, OCR·Gemini 는 data URL 일 때만',
  /if\(image&&\/\^data:\/i\.test\(image\)\)/.test(html) &&
  /\/\^data:\/i\.test\(shopSheetImage\)/.test(html));
check('R32 검색: 키가 없으면 지어내지 않고 사전·번역·웹 검색 링크로 안전하게 폴백한다',
  /라쿠텐 키가 없어요/.test(html) && /webservice\.rakuten\.co\.jp/.test(html) &&
  /applicationId\(UUID\)|Application ID\(UUID\)|Application ID/.test(html));

// R34 — v64: 한국어 별명을 일본 정식 상품명으로 먼저 바꾼다 + 한글을 그대로 라쿠텐에 보내지 않는다 (M34)
check('R34 별명 사전: 동전파스→ロイヒつぼ膏 등 한국어 별명·일본 정식 상품명 표가 엔진에 있다',
  /var NICKNAMES = \[/.test(shopAi) && /\['동전파스', 'ロイヒつぼ膏'\]/.test(shopAi) &&
  /function nicknameHit/.test(shopAi) && /NICKNAMES: NICKNAMES/.test(shopAi));
check('R34 검색어: 별명을 사전 원어보다 먼저/함께 후보로 넣고, 수량을 일본 표기로 붙인다',
  /var nick = nicknameHit\(raw\)/.test(shopAi) && /withJapaneseSize/.test(shopAi) &&
  /\['휴족시간', '休足時間'\]/.test(shopAi) && /\['안약', 'ロート リセ'\]/.test(shopAi));
check('R34 화면: 사전에 없는 한국어는 라쿠텐에 그대로 보내지 않고, 번역까지 실패했을 때만 안내한다(queries.push(input) 금지)',
  !/queries\.push\(input\)/.test(html) && /이름을 일본어로 바꾸지 못했습니다|이름을 일본어로 바꾸지 못했어요/.test(html) && /\[가-힣\]/.test(html));
check('R34 화면: 키가 있는 기기에서는 Gemini 에게 직역이 아닌 일본 정식 상품명으로 물어본다',
  /function shopJapaneseQuery/.test(html) && /직역하지 마라/.test(html) && /동전파스=ロイヒつぼ膏/.test(html) &&
  /SHOP_QUERY_SCHEMA/.test(html) && /shopJapaneseQuery\(input\)/.test(html));

// R35 — v66: 사전에 없는 한국어를 일본어로 바꿔 찾는다(검색을 막지 않는다) (12-04 재원 님 "루이비통 넥터이 검색이 안 된다")
check('R35 미등록 한국어: 브랜드·품목 낱말 표와 koreanQuery 가 엔진에 있다(루이비통·넥타이 등)',
  /var BRANDS = \[/.test(shopAi) && /\['루이비통', 'ルイヴィトン'\]/.test(shopAi) &&
  /\['넥타이', 'ネクタイ'\]/.test(shopAi) && /\['향수', '香水'\]/.test(shopAi) &&
  /var GOODS = \[/.test(shopAi) && /function koreanQuery/.test(shopAi) && /koreanQuery: koreanQuery/.test(shopAi) &&
  /function nearestKoWord/.test(shopAi) && /var KO_WORDS = BRANDS\.concat\(GOODS, KO_JA, NICKNAMES\)/.test(shopAi));
check('R35 미등록 한국어: 무료 번역 폴백(ko→ja 세 곳)과 번역어 표시·오프라인 캐시가 화면에 있다',
  /function shopTranslateQuery/.test(html) &&
  /clients5\.google\.com\/translate_a\/t\?client=dict-chrome-ex&sl=ko&tl=ja/.test(html) &&
  /translate\.googleapis\.com\/translate_a\/single\?client=gtx&sl=ko&tl=ja/.test(html) &&
  /api\.mymemory\.translated\.net\/get\?q=\$\{q\}&langpair=ko\|ja/.test(html) &&
  /journey-note-shop-tr-ja/.test(html) && /로 찾았어요/.test(html));
check('R35 미등록 한국어: 사전 낱말 → Gemini → 무료 번역 순서로 가고, 낱말 표로 온전히 바뀌면 번역을 부르지 않는다',
  /const dict=engine&&engine\.koreanQuery\?engine\.koreanQuery\(input\):null/.test(html) &&
  /const byDictionary=!!\(dict&&dict\.exact\)/.test(html) && /if\(korean&&!byDictionary\)\{/.test(html) &&
  /japanese=await shopJapaneseQuery\(input\)/.test(html) && /japanese=await shopTranslateQuery\(input\)/.test(html));

// R36 — v70: Coinbase 실시간 환율·여행지별 통화(CZK/HUF)·영수증 AI·메뉴/제품 번역·AI 플랜 B (2026-12-08)
const travelAi = exists('viago-travel-ai.js') ? read('viago-travel-ai.js') : '';
check('R36 환율: Coinbase 실시간이 1순위이고, 실패하면 ExchangeRate-API 로 넘어간다(둘 다 키 불필요)',
  /EXCHANGE_COINBASE='https:\/\/api\.coinbase\.com\/v2\/exchange-rates\?currency=KRW'/.test(html) &&
  /engine\.parseCoinbase\(await fetchExchangeJson\(EXCHANGE_COINBASE/.test(html) &&
  /engine\.parseErApi\(await fetchExchangeJson\(EXCHANGE_ENDPOINT/.test(html) &&
  /function parseCoinbase/.test(travelAi) && /function parseErApi/.test(travelAi) &&
  !/apiKey|apikey/i.test(travelAi));
check('R36 환율: 캐시 주기는 60초~5분 이내이고, 제공사 이름을 화면에 그대로 적는다',
  /const EXCHANGE_TTL=5\*60\*1000/.test(html) && /EXCHANGE_TTL/.test(html) &&
  /\$\('#exchangeState'\)\.textContent=provider\+' 실시간 환율'/.test(html) && /provider:\s*'Coinbase'/.test(travelAi));
check('R36 통화: currencyMeta 에 CZK(Kč)·HUF(Ft) 를 더해 7개 통화를 쓰고, 두 선택 칸에 모두 있다',
  /CZK:\{symbol:'Kč',name:'체코 코루나'/.test(html) && /HUF:\{symbol:'Ft',name:'헝가리 포린트'/.test(html) &&
  (html.match(/<option value="CZK">/g) || []).length === 2 && (html.match(/<option value="HUF">/g) || []).length === 2 &&
  /TRIP_CURRENCIES = \['JPY', 'EUR', 'CZK', 'HUF', 'IDR', 'USD', 'KRW'\]/.test(travelAi));
check('R36 여행지별 통화: 여행지 이름으로 자동(나고야→JPY·발리→IDR·프라하→CZK·유럽→EUR) + 여행 문서에 수동 선택을 남긴다',
  /function currencyForDestination/.test(travelAi) && /currencyForDestination\(trip && trip\.destination\)/.test(travelAi) &&
  /function tripCurrency\(\)\{const engine=travelAI\(\);return engine\?engine\.currencyForTrip\(activeTrip\)/.test(html) &&
  /id="tripCurrencySelect"/.test(html) && /function setTripCurrency\(code\)\{/.test(html) && /activeTrip\.currency=next;/.test(html) &&
  /delete activeTrip\.currency/.test(html));
check('R36 통화: 가계부·쇼핑 환산이 항목 통화를 따라가되, 통화가 없는 v69 이전 엔화 기록은 JPY 로 읽는다(하위 호환)',
  /function expenseItemCurrency\(item\)\{const code=String\(item&&item\.currency\|\|'JPY'\)/.test(html) &&
  /function toTripCurrency\(value,code\)/.test(html) && /amountJpy:amount,currency:money/.test(html) &&
  /amountJpy:roundMoney\(item\.amountJpy,itemMoney\),currency:itemMoney/.test(html) &&
  /priceJpy:price,currency:expenseItemCurrency/.test(html) && /function shopItemCurrency/.test(html) &&
  /function currencyDecimals\(code\)/.test(html) && /function amountFromInput\(text,code\)/.test(html));
check('R36 영수증 AI: 키가 있을 때만 Gemini Vision 으로 먼저 읽고(3.8-flash → 3.5-flash-lite), 실패하면 tesseract 파서로 폴백한다',
  /async function captureGeminiVision\(file\)\{/.test(html) && /const key=shopAiKey\(\);/.test(html) &&
  /const CAPTURE_AI_SCHEMA/.test(html) && /for\(const model of \[SHOP_GEMINI_STRONG,SHOP_GEMINI_MODEL\]\)/.test(html) &&
  /if\(viaAi\)\{texts\[index\]=viaAi\.text;records\[index\]=viaAi\.record;continue\}/.test(html) &&
  /const source=await captureImageSource\(captureState\.files\[index\]\);/.test(html) &&
  /function receiptFrom/.test(travelAi) && /currency:expenseItemCurrency\(\{currency:item\.currency\|\|tripCurrency\(\)\}\)/.test(html));
check('R36 번역: 메뉴판·제품 시트가 오늘 탭에서 열리고, 키가 없으면 아무것도 보내지 않고 안내한다',
  /id="lensSheet"/.test(html) && /id="todayLensBtn"/.test(html) && /id="todayPlanbAiBtn"/.test(html) &&
  /function openLens\(mode\)\{/.test(html) && /const LENS_SCHEMAS=\{/.test(html) &&
  /const key=shopAiKey\(\);\n      if\(!key\)\{toast\('먼저 AI 키를 넣어 주세요'\);suggestAiKey\(\);return\}/.test(html) &&
  /function menuFrom/.test(travelAi) && /function productFrom/.test(travelAi) &&
  /id="lensRun"[^>]*/.test(html) && /사진은 버튼을 누를 때만 전송/.test(html));
check('R36 플랜 B: 일정·후보지·날씨를 문맥으로 넣고 구글 검색 그라운딩으로 3곳을 찾아 일정/후보에 넣는다',
  /id="planbAi"/.test(html) && /const PLANB_PRESETS=\[/.test(html) && /function planbContext\(\)\{/.test(html) &&
  /map\(item=>item\.name\)/.test(html) &&
  /\{model:SHOP_GEMINI_STRONG,search:true\}/.test(html) && /search:step\.search/.test(html) &&
  /영업 여부·영업시간을 확인한다/.test(html) && /function planBFrom/.test(travelAi) &&
  /function addPlanBToDay\(index\)\{/.test(html) && /function addPlanBToCandidate\(index\)\{/.test(html) &&
  /data-planb-add="\$\{index\}"/.test(html));

console.log(ok ? '\n모든 회귀 불변식 통과' : '\n실패한 불변식이 있습니다 — docs/REGRESSION-CHECKLIST.md 의 해당 M# 항목을 보세요.');
process.exit(ok ? 0 : 1);
