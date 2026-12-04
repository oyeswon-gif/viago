# VIAGO 기본 무료 일본 상품 검색 (라쿠텐) — Apps Script 프록시

VIAGO 쇼핑 탭의 **이미지·가격 찾기**가 라쿠텐 키 없이도 실제 상품 사진·엔화 가격을 채우기 위해 쓰는 서버입니다.
2026-12-04 라쿠텐 개발자 포털(`webservice.rakuten.co.jp`)이 **HTTP 503**으로 키를 발급하지 못해 만든 우회로입니다.

- 프로젝트: Google Apps Script `VIAGO_Rakuten_Search_Proxy` (oyeswon@gmail.com 계정)
- 배포: 웹 앱 · 실행 계정 `나` · 액세스 권한 `모든 사용자`
- 주소: `https://script.google.com/macros/s/AKfycby4gV0QdsA0iR1ESJmg_XthhtdbHBsRFy-ntLF6i_o9QW30NbchmNI1KNnsWB8BX8UH-A/exec`
- 앱 쪽 상수: `index.html` 의 `SHOP_RAKUTEN_PROXY`

## 부르는 법

```
GET {웹앱 URL}?q=休足時間&limit=6
→ {"ok":true,"query":"休足時間","count":6,"source":"state","version":"…","ms":812,
   "items":[{"title":"…","price":1805,
             "imageUrl":"https://thumbnail.image.rakuten.co.jp/…jpg",
             "shopName":"ドラッグピュア楽天市場店",
             "itemUrl":"https://item.rakuten.co.jp/drugpure/841237_so/","soldOut":false}]}
```

- 앱은 **검색어(q)와 limit 만** 보냅니다(`credentials:'omit'`). 쿠키·키·사용자 데이터는 보내지 않습니다.
- 실패하면 `ok:false` 와 `error`(`no-query`·`upstream`·`no-items`·`fetch-failed`)·`status`·`htmlLength` 를 돌려줍니다. `?debug=1` 이면 HTML 앞부분도 함께 옵니다.
- 같은 검색어는 **10분 캐시**(CacheService) — 두 번째 호출은 수십 ms 입니다. 첫 호출은 라쿠텐 응답에 따라 5~12초 걸립니다.

## 읽는 순서 (파싱)

1. **SSR JSON** — 페이지에 심겨 오는 `ichibaSearch.items[]`. 상점 이름·원본 상품 URL 까지 있어 가장 좋습니다.
2. **JSON-LD** — `<script type="application/ld+json">` 의 `ItemList` (상점 이름 없음).
3. **상품 카드 HTML** — `class="… searchresultitem"`, `data-track-price`, `<h2>`, `tshop.r10s.jp` 이미지.

라쿠텐이 HTML 구조를 바꾸면 1→2→3 이 모두 빗나가 `ok:false, error:"no-items"` 가 됩니다. 그때는 이 파일을 고쳐 다시 배포합니다.

## 고쳐서 다시 배포하는 법

1. `https://script.google.com` → 프로젝트 `VIAGO_Rakuten_Search_Proxy` 열기 (**기존 `피클 자동화 1·2단계`·`세계 경제 브리핑` 프로젝트는 건드리지 않습니다**).
2. 이 파일의 내용으로 `Code.gs` 를 바꾸고 저장(Ctrl+S).
3. `배포` → `배포 관리` → 연필(수정) → 버전 `새 버전` → `배포`.
   (주소는 그대로 유지됩니다. `새 배포` 를 만들면 주소가 바뀌므로 앱의 `SHOP_RAKUTEN_PROXY` 도 같이 고쳐야 합니다.)
4. 확인: `curl -L "{웹앱 URL}?q=休足時間"` → `"ok":true` 와 6건.

## 알아둘 것

- Apps Script 는 **재원 님 Google 계정의 할당량**을 씁니다(하루 실행 수·실행 시간 30초). 캐시로 호출 수를 줄입니다.
- 라쿠텐 상품 가격은 `itemPrice` 이고 **배송비·면세 여부는 반영되지 않습니다**(상품 페이지에서 확인).
- 이 프록시는 라쿠텐 공식 API 가 아니라 **쇼핑몰 검색 HTML** 을 읽습니다. 라쿠텐이 화면을 바꾸거나 봇 차단을 강화하면 멈출 수 있고, 그때는 다시 키 발급(공식 API)으로 돌아가는 것이 정석입니다.
