// viago-shop-ai.js — 쇼핑 리스트 'AI 정리' 규칙 엔진 + 상품 사전 (v45, 2026-12-03)
// ─────────────────────────────────────────────────────────────
// 왜 서버가 아니라 여기인가:
//   VIAGO 는 GitHub Pages 정적 앱이고, 저장소는 공개다. API 키를 코드에 넣을 수 없고
//   별도 서버 프록시도 없다(기존 '링크에서 장소 찾기'도 microlink 메타데이터만 읽는다).
//   그래서 'AI 정리'는 두 단계다.
//     ① 이 파일: 기기 안에서 도는 결정적 파서 — 상품명·엔화 가격·매장·카테고리·담당을 뽑고,
//        사전에 있는 상품이면 예상 가격·추천 매장을 채운다. 네트워크 0건·오프라인 동작.
//     ② (선택) 사용자가 이 기기에만 넣어 둔 Gemini 키가 있으면 index.html 이 Gemini 를 부른다.
//        키는 localStorage 에만 있고 저장소·서버에 없다.
//   파서는 순수 함수라 테스트에서 require 로 바로 부를 수 있다.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ViagoShopAI = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CATS = ['백화점', '드럭', '편의점', '기념품', '기타'];
  var OWNERS = ['재원', '주희', '선물', '공용'];

  // 매장 사전 — 별칭(정규식) → 화면에 쓸 이름·기본 카테고리
  var STORES = [
    { re: /히사미츠|ヒサミツ|hisamitsu/i, name: '히사미츠', category: '드럭' },
    { re: /마츠모토키요시|마쓰모토키요시|マツモトキヨシ|마츠키요|松本清/i, name: '마츠모토키요시', category: '드럭' },
    { re: /코코카라파인|ココカラファイン|cocokara/i, name: '코코카라파인', category: '드럭' },
    { re: /다이코쿠\s*약|다이코쿠|ダイコク/i, name: '다이코쿠 약', category: '드럭' },
    { re: /스기\s*약|스기드럭|スギ薬局|スギ/i, name: '스기 약', category: '드럭' },
    { re: /우엘시아|ウエルシア|welcia/i, name: '우엘시아', category: '드럭' },
    { re: /츠루하|ツルハ/i, name: '츠루하 드럭', category: '드럭' },
    { re: /산드럭|サンドラッグ|sundrug/i, name: '산드럭', category: '드럭' },
    { re: /돈키호테|돈키|ドン・?キホーテ|donki/i, name: '돈키호테', category: '기타' },
    { re: /미츠코시|미쓰코시|三越/i, name: '미츠코시', category: '백화점' },
    { re: /다카시마야|타카시마야|高島屋/i, name: '다카시마야', category: '백화점' },
    { re: /파르코|parco/i, name: '파르코', category: '백화점' },
    { re: /미드랜드|ミッドランド/i, name: '미드랜드 스퀘어', category: '백화점' },
    { re: /로프트|loft/i, name: '로프트', category: '기타' },
    { re: /도큐핸즈|도큐\s*핸즈|hands/i, name: '도큐핸즈', category: '기타' },
    { re: /무인양품|무지|無印/i, name: '무인양품', category: '기타' },
    { re: /빅카메라|ビックカメラ|bic\s*camera/i, name: '빅카메라', category: '기타' },
    { re: /요도바시|ヨドバシ|yodobashi/i, name: '요도바시', category: '기타' },
    { re: /유니클로|ユニクロ|uniqlo/i, name: '유니클로', category: '기타' },
    { re: /나고야\s*역|名古屋駅/i, name: '나고야역', category: '기념품' },
    { re: /나고야\s*공항|츄부\s*국제공항|セントレア/i, name: '나고야 공항', category: '기념품' },
    { re: /오아시스\s*21|オアシス21/i, name: '오아시스21', category: '기타' },
    { re: /아스나르|アスナル/i, name: '아스나르金山', category: '기타' },
    { re: /오스|大須/i, name: '오스 상점가', category: '기타' },
    { re: /사카에|栄/i, name: '사카에', category: '기타' },
    { re: /세븐일레븐|セブン|7-?eleven/i, name: '세븐일레븐', category: '편의점' },
    { re: /로손|lawson|ローソン/i, name: '로손', category: '편의점' },
    { re: /패밀리마트|훼미리마트|ファミリーマート|famima/i, name: '패밀리마트', category: '편의점' }
  ];
  var BRANCHES = ['사카에', '나고야역', '오스', '미드랜드', '긴샤치', '야바초', '후시미', '나고야성', '츄부'];

  // 상품 사전 — 사진·문장에서 이 상품이 인식되면 `한국어(원어)` 이름·현지 예상 가격(엔)·추천 매장을 채운다.
  //   · name/priceJpy 는 나고야 드럭스토어·편의점·기념품점에서 실제로 파는 값의 **예상가**다(세금 포함, 2026-12 기준).
  //   · keys 는 OCR·번역 글자에서 찾을 이름(일본어 원어 + 한국어 통칭). spaces 는 매칭 전에 지운다.
  //   · clues 는 은박·반사광 때문에 글자가 틀리게 읽혀도 잡는 단서다(예: `フェビブクsテーラ剤` → 페이타스).
  //   · size 는 `10枚`·`50매` 같은 수량. 사진에 다른 수량이 찍혀 있으면 그 항목은 고르지 않는다.
  var CATALOG = [
    // ── 드럭스토어 (나고야 栄·名駅·大須) ──────────────────────────────
    {
      id: 'feitas-z5', name: '히사미츠 페이타스 Z 5.0 10매', orig: 'フェイタスZ 5.0 10枚',
      priceJpy: 980, store: '마츠모토키요시', category: '드럭', size: 10,
      keys: ['フェイタスZ5.0', 'フェイタスZ', 'フェイタス', 'ヒサミツフェイタス', '페이타스Z', '페이타스'],
      clues: [[/フェ[\u30a1-\u30f6]{0,3}[スズs]/i, 0.45], [/テーラ|テープ|貼る|剤/i, 0.3], [/久光|ヒサミツ|hisamitsu/i, 0.4], [/(?:久光|ヒサミツ)[\s\S]{0,40}[5５][.．][0０]|[5５][.．][0０][\s\S]{0,40}(?:久光|ヒサミツ)/i, 0.3], [/(?:テーラ|テープ|貼付|剤)[^\n]{0,14}[5５][.．][0０]|[5５][.．][0０][^\n]{0,14}(?:テーラ|テープ|貼付|剤)/i, 0.5], [/Z|ゼット/i, 0.1]]
    },
    {
      id: 'feitas-50', name: '히사미츠 페이타스 5.0 50매', orig: 'フェイタス5.0 50枚',
      priceJpy: 3300, store: '마츠모토키요시', category: '드럭', size: 50,
      keys: ['フェイタス5.0', 'フェイタス50枚', 'ヒサミツフェイタス', '페이타스50매', '페이타스'],
      clues: [[/フェ[\u30a1-\u30f6]{0,3}[スズs]/i, 0.45], [/テーラ|テープ|貼る|剤/i, 0.3], [/久光|ヒサミツ|hisamitsu/i, 0.4], [/(?:久光|ヒサミツ)[\s\S]{0,40}[5５][.．][0０]|[5５][.．][0０][\s\S]{0,40}(?:久光|ヒサミツ)/i, 0.3], [/(?:テーラ|テープ|貼付|剤)[^\n]{0,14}[5５][.．][0０]|[5５][.．][0０][^\n]{0,14}(?:テーラ|テープ|貼付|剤)/i, 0.5], [/50枚|50매/i, 0.3]]
    },
    {
      id: 'loxonin-s', name: '록소닌 S 12정', orig: 'ロキソニンS 12錠',
      priceJpy: 768, store: '마츠모토키요시', category: '드럭', size: 12,
      keys: ['ロキソニンS12錠', 'ロキソニンS', '록소닌S', '록소닌'],
      clues: [[/ロキ[\u30a1-\u30f6]{0,2}ン/i, 0.5], [/12錠|12정/i, 0.2], [/解熱|鎮痛/i, 0.2]]
    },
    {
      id: 'loxonin-tape', name: '록소닌 S 테이프 7매', orig: 'ロキソニンSテープ 7枚',
      priceJpy: 1080, store: '마츠모토키요시', category: '드럭', size: 7,
      keys: ['ロキソニンSテープ', 'ロキソニンテープ', '록소닌테이프', '록소닌'],
      clues: [[/ロキ[\u30a1-\u30f6]{0,2}ン/i, 0.45], [/テーラ|テープ/i, 0.35], [/7枚|7매/i, 0.2]]
    },
    {
      id: 'salonpas', name: '사론파스 A 20매', orig: 'サロンパスA 20枚',
      priceJpy: 900, store: '마츠모토키요시', category: '드럭', size: 20,
      keys: ['サロンパスA', 'サロンパス', '사론파스']
    },
    {
      id: 'kyusoku', name: '휴족시간 18매', orig: '休足時間 18枚',
      priceJpy: 980, store: '마츠모토키요시', category: '드럭', size: 18,
      keys: ['休足時間', '휴족시간'],
      clues: [[/休.?時間/i, 0.55], [/18枚|18매/i, 0.25], [/足|脚/i, 0.15]]
    },
    {
      id: 'ryukakusan', name: '류카쿠산 과립 20포', orig: '龍角散 20包',
      priceJpy: 800, store: '마츠모토키요시', category: '드럭', size: 20,
      keys: ['龍角散20包', '龍角散', '용각산']
    },
    {
      id: 'ryukakusan-direct', name: '류카쿠산 다이렉트 16포', orig: '龍角散ダイレクト 16包',
      priceJpy: 900, store: '마츠모토키요시', category: '드럭', size: 16,
      keys: ['龍角散ダイレクト', '龍角散direct', '용각산다이렉트', '龍角散'],
      clues: [[/ダイレクト/i, 0.5], [/16包|16포/i, 0.2]]
    },
    {
      id: 'biofermin', name: '비오페르민 45정', orig: 'ビオフェルミン 45錠',
      priceJpy: 700, store: '마츠모토키요시', category: '드럭', size: 45,
      keys: ['ビオフェルミン', '비오페르민']
    },
    {
      id: 'ohta-isan', name: '오타 이산 48포', orig: '太田胃散 48包',
      priceJpy: 1600, store: '마츠모토키요시', category: '드럭', size: 48,
      keys: ['太田胃散', '오타이산', '오타위산']
    },
    {
      id: 'arinamin', name: '아리나민 60정', orig: 'アリナミン 60錠',
      priceJpy: 3000, store: '마츠모토키요시', category: '드럭', size: 60,
      keys: ['アリナミン', '아리나민']
    },
    {
      id: 'yunkeru', name: '유엔켈 30ml', orig: 'ユンケル 30ml',
      priceJpy: 800, store: '마츠모토키요시', category: '드럭',
      keys: ['ユンケル', '유엔켈']
    },
    {
      id: 'lipovitan', name: '리포비탄 D 100ml', orig: 'リポビタンD 100ml',
      priceJpy: 250, store: '마츠모토키요시', category: '드럭',
      keys: ['リポビタンD', '리포비탄D']
    },
    {
      id: 'kabejin', name: '캐베진 24정', orig: 'キャベジン 24錠',
      priceJpy: 600, store: '마츠모토키요시', category: '드럭', size: 24,
      keys: ['キャベジン', '캐베진']
    },
    {
      id: 'paburon', name: '파브론 S 24포', orig: 'パブロンS 24包',
      priceJpy: 1000, store: '마츠모토키요시', category: '드럭', size: 24,
      keys: ['パブロンS', 'パブロン', '파브론']
    },
    {
      id: 'eve-a', name: '이브 A정 20정', orig: 'イブA錠 20錠',
      priceJpy: 800, store: '마츠모토키요시', category: '드럭', size: 20,
      keys: ['イブA錠', 'イブA', '이브A정', '이브A']
    },
    {
      id: 'anessa', name: '아네사 퍼펙트 UV 스킨케어 밀크 60ml', orig: 'アネッサ パーフェクトUV スキンケアミルク 60ml',
      priceJpy: 2980, store: '마츠모토키요시', category: '드럭',
      keys: ['アネッサ', 'anessa', '아네사', '아넷사']
    },
    {
      id: 'biore-uv', name: '비오레 UV 아쿠아리치 50g', orig: 'ビオレUV アクアリッチ 50g',
      priceJpy: 900, store: '마츠모토키요시', category: '드럭',
      keys: ['ビオレUV', 'ビオレ', '비오레']
    },
    {
      id: 'skii-essence', name: 'SK-II 페이셜 트리트먼트 에센스 230ml', orig: 'SK-II フェイシャル トリートメント エッセンス 230ml',
      priceJpy: 27000, store: '미츠코시', category: '백화점',
      keys: ['SK-II', 'SK2', 'フェイシャルトリートメントエッセンス', 'SK-II에센스']
    },
    {
      id: 'mask', name: '마스크 30매', orig: 'マスク 30枚',
      priceJpy: 700, store: '마츠모토키요시', category: '드럭', size: 30,
      keys: ['マスク30枚', 'マスク', '마스크']
    },
    {
      id: 'contact', name: '콘택트렌즈', orig: 'コンタクトレンズ',
      priceJpy: 3000, store: '마츠모토키요시', category: '드럭',
      keys: ['コンタクトレンズ', 'コンタクト', '콘택트렌즈', '콘택트']
    },
    {
      id: 'lip-balm', name: '립밤', orig: 'リップクリーム',
      priceJpy: 500, store: '마츠모토키요시', category: '드럭',
      keys: ['リップクリーム', '립밤', '립크림']
    },
    {
      id: 'vitamin', name: '비타민', orig: 'ビタミン',
      priceJpy: 1500, store: '마츠모토키요시', category: '드럭',
      keys: ['ビタミン', '비타민']
    },
    {
      id: 'hand-cream', name: '우레아 핸드크림 60g', orig: '尿素ハンドクリーム 60g',
      priceJpy: 600, store: '마츠모토키요시', category: '드럭',
      keys: ['尿素ハンドクリーム', 'ハンドクリーム', '핸드크림']
    },
    {
      id: 'hokkairo', name: '핫팩 10매', orig: 'ホッカイロ 10枚',
      priceJpy: 500, store: '마츠모토키요시', category: '드럭', size: 10,
      keys: ['ホッカイロ', '핫팩', '카이로']
    },
    {
      id: 'netsusama', name: '네쓰사마 시트 16매', orig: '熱さまシート 16枚',
      priceJpy: 700, store: '마츠모토키요시', category: '드럭', size: 16,
      keys: ['熱さまシート', '熱さま', '네쓰사마']
    },
    {
      id: 'nodoame', name: '류카쿠산 목캔디', orig: '龍角散のど飴',
      priceJpy: 250, store: '마츠모토키요시', category: '드럭',
      keys: ['龍角散のど飴', 'のど飴', '목캔디']
    },

    // ── 편의점 ────────────────────────────────────────────────
    {
      id: 'onigiri', name: '오니기리', orig: 'おにぎり',
      priceJpy: 180, store: '세븐일레븐', category: '편의점',
      keys: ['おにぎり', '오니기리', '주먹밥']
    },
    {
      id: 'bento', name: '도시락', orig: '弁当',
      priceJpy: 650, store: '세븐일레븐', category: '편의점',
      keys: ['弁当', 'お弁当', '도시락', '벤토']
    },
    {
      id: 'sandwich', name: '샌드위치', orig: 'サンドイッチ',
      priceJpy: 400, store: '세븐일레븐', category: '편의점',
      keys: ['サンドイッチ', '샌드위치']
    },
    {
      id: 'asahi-superdry', name: '아사히 슈퍼드라이 350ml', orig: 'アサヒスーパードライ 350ml',
      priceJpy: 250, store: '세븐일레븐', category: '편의점',
      keys: ['スーパードライ', 'アサヒビール', '슈퍼드라이', '아사히']
    },
    {
      id: 'highball', name: '하이볼 350ml', orig: 'ハイボール 350ml',
      priceJpy: 250, store: '세븐일레븐', category: '편의점',
      keys: ['ハイボール', '하이볼']
    },
    {
      id: 'iyemon', name: '이에몬 녹차 600ml', orig: '伊右衛門 600ml',
      priceJpy: 160, store: '세븐일레븐', category: '편의점',
      keys: ['伊右衛門', '이에몬']
    },
    {
      id: 'water', name: '생수 500ml', orig: '水 500ml',
      priceJpy: 120, store: '세븐일레븐', category: '편의점',
      keys: ['天然水', 'ミネラルウォーター', '생수']
    },
    {
      id: 'karaage', name: '카라아게', orig: 'からあげ',
      priceJpy: 250, store: '세븐일레븐', category: '편의점',
      keys: ['からあげ', '唐揚げ', '카라아게']
    },
    {
      id: 'oden', name: '오뎅', orig: 'おでん',
      priceJpy: 150, store: '세븐일레븐', category: '편의점',
      keys: ['おでん', '오뎅']
    },
    {
      id: 'famichiki', name: '패밀리마트 파미치키', orig: 'ファミチキ',
      priceJpy: 220, store: '패밀리마트', category: '편의점',
      keys: ['ファミチキ', '파미치키']
    },

    // ── 나고야 기념품 ──────────────────────────────────────────
    {
      id: 'shiroi-koibito', name: '시로이코이비토 9매', orig: '白い恋人 9枚',
      priceJpy: 864, store: '나고야 공항', category: '기념품', size: 9,
      keys: ['白い恋人', '시로이코이비토']
    },
    {
      id: 'akafuku', name: '아카후쿠 8개', orig: '赤福餅 8個',
      priceJpy: 900, store: '나고야역', category: '기념품', size: 8,
      keys: ['赤福', '아카후쿠']
    },
    {
      id: 'uiro', name: '아오야나기 우이로 10개', orig: '青柳ういろう 10個',
      priceJpy: 1080, store: '나고야역', category: '기념품', size: 10,
      keys: ['青柳ういろう', 'ういろう', '우이로']
    },
    {
      id: 'yukari', name: '유카리 10매', orig: 'ゆかり 10枚',
      priceJpy: 918, store: '나고야역', category: '기념품', size: 10,
      keys: ['ゆかり', '유카리', '坂角']
    },
    {
      id: 'ogura-toast', name: '오구라 토스트 랑그드샤 10매', orig: '小倉トーストラングドシャ 10枚',
      priceJpy: 1240, store: '나고야역', category: '기념품', size: 10,
      keys: ['小倉トーストラングドシャ', '小倉トースト', '오구라토스트']
    },
    {
      id: 'jagabee-tebasaki', name: '자갸리코 테바사키맛 160g', orig: 'じゃがりこ 手羽先味 160g',
      priceJpy: 1080, store: '나고야역', category: '기념품',
      keys: ['じゃがりこ', '자갸리코']
    },
    {
      id: 'sanwa-tebani', name: '산와 테바니 6개', orig: 'さんわの手羽煮 6本',
      priceJpy: 1177, store: '나고야역', category: '기념품', size: 6,
      keys: ['さんわの手羽煮', '手羽煮', '테바니']
    },
    {
      id: 'kishimen', name: '키시멘 2인분', orig: 'きしめん 2人前',
      priceJpy: 700, store: '나고야역', category: '기념품',
      keys: ['きしめん', '키시멘']
    },
    {
      id: 'miso-nikomi', name: '미소니코미 우동 2인분', orig: '味噌煮込みうどん 2人前',
      priceJpy: 800, store: '나고야역', category: '기념품',
      keys: ['味噌煮込みうどん', 'みそ煮込み', '미소니코미']
    },
    {
      id: 'hatcho-miso', name: '핫초 미소 750g', orig: '八丁味噌 750g',
      priceJpy: 900, store: '나고야역', category: '기념품',
      keys: ['八丁味噌', '하치초미소', '핫초미소']
    },
    {
      id: 'nagoya-france', name: '나고야 프랑스 푸치 5개', orig: '名古屋ふらんすプチ 5個',
      priceJpy: 648, store: '나고야역', category: '기념품', size: 5,
      keys: ['名古屋ふらんす', '나고야프랑스']
    },
    {
      id: 'piyorin', name: '피요린 4개', orig: 'ぴよりん 4個',
      priceJpy: 1200, store: '나고야역', category: '기념품', size: 4,
      keys: ['ぴよりん', '피요린']
    },
    {
      id: 'kitkat', name: '키트캣 12매', orig: 'キットカット 12枚',
      priceJpy: 800, store: '돈키호테', category: '기념품', size: 12,
      keys: ['キットカット', 'kitkat', '키트캣']
    },
    {
      id: 'pocky', name: '포키', orig: 'ポッキー',
      priceJpy: 400, store: '돈키호테', category: '기념품',
      keys: ['ポッキー', 'pocky', '포키']
    },
    {
      id: 'hanko', name: '이름 도장', orig: 'ハンコ',
      priceJpy: 3000, store: '도큐핸즈', category: '기념품',
      keys: ['ハンコ', 'はんこ', '도장']
    },
    {
      id: 'postcard', name: '기념품 엽서', orig: 'ポストカード',
      priceJpy: 400, store: '나고야역', category: '기념품',
      keys: ['ポストカード', 'マグネット', '엽서', '마그넷']
    },
    {
      id: 'ebisen', name: '에비센베이', orig: 'えびせんべい',
      priceJpy: 1000, store: '나고야 공항', category: '기념품',
      keys: ['えびせんべい', 'エビせんべい', '에비센']
    },
    {
      id: 'nagoya-jo', name: '나고야죠 14개', orig: 'なごや嬢 14本',
      priceJpy: 972, store: '나고야역', category: '기념품', size: 14,
      keys: ['なごや嬢', '나고야죠']
    },

    // ── 백화점·기타 ───────────────────────────────────────────
    {
      id: 'necktie', name: '넥타이', orig: 'ネクタイ',
      priceJpy: 37400, store: '미츠코시', category: '백화점',
      keys: ['ネクタイ', '넥타이']
    },
    {
      id: 'cosmetics', name: '화장품 세트', orig: '化粧品',
      priceJpy: 5000, store: '미츠코시', category: '백화점',
      keys: ['化粧品', '화장품']
    },
    {
      id: 'heattech', name: '유니클로 히트텍', orig: 'ヒートテック',
      priceJpy: 1500, store: '유니클로', category: '기타',
      keys: ['ヒートテック', 'heattech', '히트텍']
    },
    {
      id: 'umbrella', name: '접이식 우산', orig: '折りたたみ傘',
      priceJpy: 1100, store: '편의점', category: '편의점',
      keys: ['折りたたみ傘', '傘', '우산']
    },
    {
      id: 'battery', name: '건전지', orig: '乾電池',
      priceJpy: 300, store: '돈키호테', category: '기타',
      keys: ['乾電池', '건전지']
    },
    {
      id: 'charger', name: '충전기', orig: '充電器',
      priceJpy: 2000, store: '빅카메라', category: '기타',
      keys: ['充電器', '충전기']
    },
    {
      id: 'compression-bag', name: '압축팩', orig: '圧縮袋',
      priceJpy: 500, store: '돈키호테', category: '기타',
      keys: ['圧縮袋', '압축팩']
    }
  ];

  var CAT_HINTS = [
    ['드럭', /드럭|약국|의약|화장품|립|선크림|비타민|콘택트|페이타스|フェイタ|마스크|상비약|히사미츠|마츠모토키요시|다이코쿠|스기\s*약|医薬品|薬|药品|藥品|化粧品|ドラッグ/i],
    ['편의점', /편의점|로손|세븐|패밀리마트|훼미리마트|lawson|famima/i],
    ['백화점', /백화점|미츠코시|미쓰코시|다카시마야|타카시마야|파르코|parco|미드랜드|루이비통|명품|넥타이|화장품\s*코너/i],
    ['기념품', /기념품|오미야게|시로이코이비토|에비센|하루|도장|엽서|마그넷|자석|과자|오카시|お土産/i]
  ];

  function num(value) {
    var raw = String(value == null ? '' : value).replace(/[^0-9.,']/g, '').replace(/'/g, '');
    if (!raw) return 0;
    // 일본 가격표는 천 단위를 `1,980` 으로도 `1.980` 으로도 찍는다 — `1.980` 을 1.98엔으로 읽으면 안 된다.
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(raw)) raw = raw.replace(/[.,]/g, '');
    else if (raw.indexOf(',') >= 0) raw = raw.replace(/,/g, '');
    else raw = raw.replace(/\.(?=\d{3}$)/, '');
    var n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }
  // Tesseract 이 작은 글씨에서 쏟아 내는 잡음(`i AEN! ig ny`, `aa EI`)을 걸러 낸다.
  function noisy(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return true;
    var letters = (s.match(/[0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g) || []).length;
    var symbols = (s.match(/[^0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3\s]/g) || []).length;
    if (letters < 2) return true;
    if (symbols / (letters + symbols) > 0.15) return true;
    var words = s.split(/\s+/).filter(Boolean);
    var short = words.filter(function (word) { return word.replace(/[^0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g, '').length <= 2; }).length;
    if (words.length >= 3 && short >= Math.ceil(words.length / 2)) return true;
    return words.every(function (word) { return word.replace(/[^0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g, '').length <= 2; });
  }
  // 사진 이름 후보 점수 — 짧은 한자·가나·한글 낱말이 상품명, `净含量 150g`·`50枚入` 같은 규격줄은 뒤로 보낸다.
  function nameScore(seg) {
    var s = String(seg == null ? '' : seg);
    var cjk = (s.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g) || []).length;
    var latin = (s.match(/[A-Za-z]/g) || []).length;
    var digits = (s.match(/[0-9]/g) || []).length;
    var score = cjk * 2 + latin + Math.min(digits, 4) * 0.2;
    if (/含量|容量|净重|淨重|規格|规格|数量|數量|사이즈|중량|용량|^(?:\d+\s*)?(?:枚|매|개|입|入)|\dg\b|\dml\b/i.test(s)) score -= 3;
    if (findStore(s)) score -= 4;   // 매장 이름 줄(빅카메라·ドンキホーテ)은 상품명이 아니다
    return score;
  }
  function clean(value, max) {
    var out = String(value == null ? '' : value)
      .replace(/[「」『』"“”'']/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[-–—·|:,\\/]+|[-–—·|:,\\/]+$/g, '')
      .trim();
    return max ? out.slice(0, max) : out;
  }
  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function hasKorean(s) { return /[\uac00-\ud7a3]/.test(String(s == null ? '' : s)); }

  // ── 퍼지(오인식 허용) 매칭 ─────────────────────────────────────────
  //   Tesseract 는 은박 봉투·반사광에서 `フェイタス` 를 `フェビブクs` 로, `テープ` 를 `テーラ` 로 읽는다.
  //   글자 단위 편집거리만으로는 6글자 중 4글자가 틀려 못 잡으므로, ① 이름 창(window) 유사도
  //   ② 상품 특징 단서(clues: 브랜드·제형·수량·성분) 점수 를 함께 본다.
  function normText(value) {
    var s = String(value == null ? '' : value);
    try { if (s.normalize) s = s.normalize('NFKC'); } catch (e) {}
    s = s.toLowerCase();
    // 가타카나 → 히라카나 (OCR 이 가나를 섞어 읽어도 같은 글자로 본다)
    s = s.replace(/[\u30a1-\u30f6]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0x60); });
    return s.replace(/[^0-9a-z\u3040-\u309f\u4e00-\u9fff\uac00-\ud7a3]/g, '');
  }
  function editDistance(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var prev = [], cur = [], i, j, swap;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      swap = prev; prev = cur; cur = swap;
    }
    return prev[b.length];
  }
  function similarity(a, b) {
    var max = Math.max(a.length, b.length);
    return max ? 1 - editDistance(a, b) / max : 0;
  }
  // 긴 줄 안에서 이름 길이만큼의 창을 밀어 가장 비슷한 조각을 찾는다.
  function windowSimilarity(hay, needle) {
    if (!hay || !needle) return 0;
    if (hay.indexOf(needle) >= 0) return 1;
    if (needle.length < 3) return 0;
    var best = 0, sizes = [needle.length, needle.length - 1, needle.length + 1], s, len, i, sim;
    for (s = 0; s < sizes.length; s++) {
      len = sizes[s];
      if (len < 3 || len > hay.length) continue;
      for (i = 0; i + len <= hay.length; i++) {
        sim = similarity(hay.slice(i, i + len), needle);
        if (sim > best) { best = sim; if (best > 0.999) return 1; }
      }
    }
    return best;
  }
  // 사진에 찍힌 수량(`10枚`·`50매`) — 상품 사전의 size 와 다르면 그 항목을 고르지 않는다.
  function sizeInText(text) {
    var m = /(\d{1,3})\s*(?:枚|매|錠|정|包|포|個|개|本|입|人前)/.exec(String(text || ''));
    return m ? Number(m[1]) : 0;
  }
  function findCatalog(text, segments) {
    var raw = String(text == null ? '' : text);
    var foreign = /[\u3040-\u30ff\u4e00-\u9fff]/.test(raw);
    var hay = normText(raw);
    var segs = (segments || []).map(function (seg) { return clean(seg); }).filter(function (seg) { return seg && seg.length <= 120; });
    var asked = sizeInText(raw);
    var best = null;
    for (var c = 0; c < CATALOG.length; c++) {
      var entry = CATALOG[c];
      if (entry.size && asked && asked !== entry.size) continue;
      var keySim = 0;
      for (var k = 0; k < entry.keys.length; k++) {
        var key = normText(entry.keys[k]);
        if (!key) continue;
        if (hay.indexOf(key) >= 0) { keySim = 1; break; }
        for (var s = 0; s < segs.length; s++) {
          var sim = windowSimilarity(normText(segs[s]), key);
          if (sim > keySim) keySim = sim;
        }
      }
      var clueScore = 0;
      if (foreign && entry.clues) {
        for (var cl = 0; cl < entry.clues.length; cl++) {
          if (entry.clues[cl][0].test(raw)) clueScore += entry.clues[cl][1];
        }
        clueScore = Math.min(1, clueScore);
      }
      var need = entry.need || 0.72;
      var clueNeed = entry.clueNeed || 0.65;
      var score = 0, kind = '';
      if (keySim >= need) { score = keySim; kind = 'name'; }
      else if (clueScore >= clueNeed) { score = clueScore; kind = 'clue'; }
      if (!score) continue;
      if (entry.size && asked === entry.size) score += 0.05;
      if (!best || score > best.score) best = { entry: entry, score: score, kind: kind, keySim: keySim, clueScore: clueScore };
    }
    return best;
  }
  function catalogName(entry) {
    if (!entry) return '';
    return entry.orig ? entry.name + '(' + entry.orig + ')' : entry.name;
  }

  // 엔/원 표기만 가격으로 본다. '50매' 같은 수량은 건드리지 않는다.
  function parseShopPrice(text, rate) {
    var r = Number(rate) > 0 ? Number(rate) : 8.37;
    var yen = /(?:[¥￥]\s*([0-9][0-9,]*(?:\.[0-9]+)?))|(?:([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:엔|円|yen|jpy))/i.exec(String(text || ''));
    if (yen) {
      var v = num(yen[1] || yen[2]);
      if (v > 0) return { priceJpy: Math.round(v), from: 'yen', match: yen[0] };
    }
    var won = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:원|₩|krw)/i.exec(String(text || ''));
    if (won) {
      var w = num(won[1]);
      if (w > 0) return { priceJpy: Math.max(1, Math.round(w / r)), from: 'won', match: won[0] };
    }
    return { priceJpy: 0, from: '', match: '' };
  }

  function findStore(text) {
    var best = null;
    for (var i = 0; i < STORES.length; i++) {
      var m = STORES[i].re.exec(text);
      if (m && (!best || m[0].length > best.match.length)) best = { entry: STORES[i], match: m[0] };
    }
    return best;
  }

  /**
   * 자유 문장 → 쇼핑 아이템 초안.
   * @param {string} input  예: "히사미츠 페이타스 50매 · 1,980엔 · 마츠모토키요시 사카에 · 주희"
   * @param {{rate?:number, owner?:string, ocr?:boolean}} options  ocr=true 면 사진에서 읽은 글자로 보고 잡음 조각을 빼며 사전 이름을 우선한다
   * @returns {{name:string,priceJpy:number,priceFrom:string,store:string,category:string,owner:string,note:string,source:string,filled:boolean,orig?:string,match?:string}}
   */
  function parseShopText(input, options) {
    var opts = options || {};
    var rate = Number(opts.rate) > 0 ? Number(opts.rate) : 8.37;
    var defaultOwner = OWNERS.indexOf(opts.owner) >= 0 ? opts.owner : '재원';
    var text = String(input == null ? '' : input)
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/\uFFE5/g, '¥')
      .trim();
    var result = { name: '', priceJpy: 0, priceFrom: '', store: '', category: '기타', owner: defaultOwner, note: '', source: 'rule', filled: false };
    if (!text) return result;

    // 1) 가격 — 문장 어디에 있든 하나만
    var price = parseShopPrice(text, rate);
    if (price.priceJpy > 0) {
      result.priceJpy = price.priceJpy;
      result.priceFrom = price.from;
      text = text.replace(price.match, ' ');
    }

    // 2) 조각으로 나눠 담당·매장·나머지를 가른다
    var segments = text.split(/[·・|,;\n\/]+/).map(function (s) { return clean(s); }).filter(Boolean);

    segments = segments.map(function (seg) {
      var words = seg.split(/\s+/);
      var owner = null;
      for (var i = 0; i < words.length; i++) if (OWNERS.indexOf(words[i]) >= 0) { owner = words[i]; break; }
      if (owner) {
        result.owner = owner;
        return clean(words.filter(function (w) { return w !== owner; }).join(' '));
      }
      return seg;
    }).filter(Boolean);

    // 매장 후보를 모두 모아 고른다 — 브랜드명(히사미츠)과 매장명(마츠모토키요시)이 함께 있으면
    //   짧은 조각(매장만 적은 조각)을 먼저, 같으면 뒤에 나온 쪽을 매장으로 본다.
    var storeHits = [];
    segments.forEach(function (seg, order) {
      var hit = findStore(seg);
      if (hit) storeHits.push({ hit: hit, segLen: clean(seg.replace(new RegExp(escapeRe(hit.match), 'i'), ' ')).length, order: order });
    });
    if (storeHits.length) {
      storeHits.sort(function (a, b2) { return a.segLen === b2.segLen ? b2.order - a.order : a.segLen - b2.segLen; });
      var chosen = storeHits[0].hit;
      result.store = chosen.entry.name;
      if (chosen.entry.category && result.category === '기타') result.category = chosen.entry.category;
    }
    segments = segments.map(function (seg) {
      var hit = findStore(seg);
      if (!hit) return seg;
      return clean(seg.replace(new RegExp(escapeRe(hit.match), 'i'), ' '));
    }).filter(Boolean);

    // 3) 지점(사카에·나고야역 …)은 매장 이름 뒤에 붙이고 문장에서 뺀다
    for (var b = 0; b < BRANCHES.length; b++) {
      var branch = BRANCHES[b];
      var hasBranch = segments.some(function (seg) { return seg.indexOf(branch) >= 0; }) || String(input || '').indexOf(branch) >= 0;
      if (!hasBranch) continue;
      if (result.store && result.store.indexOf(branch) < 0) result.store = clean(result.store + ' ' + branch);
      segments = segments.map(function (seg) {
        return clean(seg.split(branch).join(' ').replace(/에서\s*$/,'').replace(/점\s*$/,''));
      }).filter(Boolean);
      break;
    }

    // 4) 카테고리 힌트
    if (result.category === '기타') {
      for (var h = 0; h < CAT_HINTS.length; h++) {
        if (CAT_HINTS[h][1].test(text)) { result.category = CAT_HINTS[h][0]; break; }
      }
    }

    // 5) 상품 사전 — 이름·가격·매장을 모를 때만 채운다(사용자가 적은 값을 덮지 않는다).
    //    퍼지 매칭이라 `フェビブクsテーラ剤` 같은 오인식도 특징 단서로 잡는다.
    var match = findCatalog(text, segments);
    var catalog = match ? match.entry : null;
    if (catalog) {
      if (result.category === '기타') result.category = catalog.category;
      if (!result.priceJpy && catalog.priceJpy) { result.priceJpy = catalog.priceJpy; result.priceFrom = 'estimate'; }
      if (!result.store && catalog.store) result.store = catalog.store;
      result.match = catalog.id;
      result.matchKind = match.kind;
      if (catalog.orig) result.orig = catalog.orig;
    }

    // 6) 이름 — 남은 조각 중 가장 긴 것, 나머지는 메모.
    //    사진에서 읽은 글자(ocr)는 잡음 조각(`i AEN! ig ny`)을 빼고, 사전에 걸린 상품이면 사전 이름을 쓴다.
    var CAT_WORDS = /^(?:전체|백화점|드럭|드러그|편의점|기념품|기타|선물)$/;
    segments = segments.map(function (seg) {
      var kept = seg.split(/\s+/).filter(function (w, i, all) { return !(all.length > 1 && CAT_WORDS.test(w)); }).join(' ');
      return clean(kept
        .replace(/(?:에서|에|으로|로)?\s*(?:구매|사기|삼|삽니다)$/g, '')
        .replace(/^(?:구매|사기)\s*/, '')
        .replace(/^(?:에서|에|으로|로|의)\s+/, ''));
    }).filter(Boolean);
    var usable = opts.ocr ? segments.filter(function (seg) { return !noisy(seg); }) : segments;
    if (catalog && opts.ocr) {
      // 사진에서 사전 상품이 확인되면 이름·가격·매장은 사전이 정본이다.
      //   남은 줄(용량·효능·규격)은 OCR 잡음이 섞여 메모를 어지럽히므로 넣지 않는다.
      result.name = catalogName(catalog);
    } else if (usable.length) {
      // 점수가 비슷하면 사진 위쪽(먼저 나온) 줄을 상품명으로 본다 — 상표가 보통 맨 위에 있다.
      var ranked = usable.map(function (seg, order) { return { seg: seg, score: nameScore(seg), order: order }; });
      ranked.sort(function (a, b2) {
        if (Math.abs(b2.score - a.score) > 0.5) return b2.score - a.score;
        return a.order - b2.order;
      });
      result.name = clean(ranked[0].seg, 60);
      result.note = clean(ranked.slice(1).map(function (entry) { return entry.seg; }).join(' · '), 80);
    }
    // 사전에 걸린 상품인데 사용자가 적은 이름이 한국어가 아니거나 비었으면 `한국어(원어)` 로 채운다.
    //   이미 한국어로 적은 이름(`페이타스 50매`)은 그대로 둔다 — 사용자가 쓴 말을 덮지 않는다.
    if (catalog && !opts.ocr && (!result.name || !hasKorean(result.name))) result.name = catalogName(catalog);
    if (result.note && noisy(result.note)) result.note = '';
    // 사진에서 읽은 이름이 짧은 라틴 잡음(`Pal`, `LOK`)뿐이면 이름으로 쓰지 않는다.
    //   일본 상품 라벨은 한자·가나가 있고, 짧은 라틴 조각은 거의 OCR 잡음이다(실측).
    if (opts.ocr && result.name && !/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/.test(result.name) && result.name.replace(/\s+/g, '').length <= 4) result.name = catalog ? catalog.name : '';
    // 이름이 비면 사전 이름·매장 이름까지만 채운다. `새 쇼핑 아이템` 같은 껍데기 이름을 넣으면
    //   화면이 "채웠다"고 착각해 빈 값인데도 `AI가 채운 값이에요`를 띄운다(12-03 제보).
    //   filled 는 화면이 정말 무언가를 뽑았는지 판단하는 값이다.
    if (!result.name) result.name = catalog ? catalogName(catalog) : (result.store || '');
    result.filled = !!(result.name || result.priceJpy > 0 || result.store);
    return result;
  }

  // 화면에 보여줄 한 줄 요약(플로팅 바 미리보기)
  function shopItemLine(item) {
    if (!item) return '';
    var parts = [item.name || '새 쇼핑 아이템'];
    if (Number(item.priceJpy) > 0) parts.push('¥' + new Intl.NumberFormat('ko-KR').format(Math.round(Number(item.priceJpy))));
    if (item.store) parts.push(item.store);
    return parts.join(' · ');
  }

  return {
    CATS: CATS,
    OWNERS: OWNERS,
    STORES: STORES,
    CATALOG: CATALOG,
    parseShopText: parseShopText,
    parseShopPrice: parseShopPrice,
    shopItemLine: shopItemLine,
    noisy: noisy,
    // 테스트·다른 화면이 같은 규칙을 쓰도록 노출
    findCatalog: function (text, segments) {
      var hit = findCatalog(text, segments);
      return hit ? { id: hit.entry.id, name: catalogName(hit.entry), priceJpy: hit.entry.priceJpy, store: hit.entry.store, category: hit.entry.category, kind: hit.kind, score: Math.round(hit.score * 100) / 100 } : null;
    },
    catalogName: catalogName,
    normText: normText,
    similarity: similarity
  };
});
