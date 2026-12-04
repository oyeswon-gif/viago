// viago-shop-ai.js — 쇼핑 리스트 'AI 정리' 규칙 엔진 + 상품 사전 (v66, 2026-12-04)
// ─────────────────────────────────────────────────────────────
// 왜 서버가 아니라 여기인가:
//   VIAGO 는 GitHub Pages 정적 앱이고, 저장소는 공개다. API 키를 코드에 넣을 수 없고
//   별도 서버 프록시도 없다. 그래서 'AI 정리'는 두 단계다.
//     ① 이 파일: 기기 안에서 도는 결정적 파서 — 상품명·엔화 가격·매장·카테고리·담당을 뽑고,
//        사전에 있는 상품이면 예상 가격·추천 매장을 채운다. 네트워크 0건·오프라인 동작.
//     ② (선택) 사용자가 이 기기에만 넣어 둔 Gemini 키가 있으면 index.html 이 Gemini 를 부른다.
//        키는 localStorage 에만 있고 저장소·서버에 없다.
//   파서는 순수 함수라 테스트에서 require 로 바로 부를 수 있다.
//
// v46 에서 바뀐 것 — '전혀 다른 제품이 나온다'는 12-03 제보의 원인을 규칙에서 없앴다:
//   · v45 는 특징 단서(clues) 점수 0.65 만 넘으면 사전 항목으로 **덮어썼다**. 그래서
//     `足の疲れに … 1時間` 같은 아무 발 관리 제품이 휴족시간이 되고, `坂角総本舗`의 다른 과자가
//     유카리가 됐다(실측: 26개 표본 중 2건이 실제 다른 제품). 단서는 이제 **제조사+제형**처럼
//     그 제품에만 붙는 조합일 때만, 그것도 다른 브랜드가 안 보일 때만 쓴다.
//   · 상품 이름은 이제 **브랜드(고유명사)** 로만 정해진다. 브랜드가 안 읽히면 사전 이름을 쓰지 않고
//     사진에서 읽힌 원어 줄 + 번역만 내보낸다. 틀린 이름보다 '못 읽었다'가 낫다.
//   · fuzzy(오인식 허용) 비교는 4글자 이상 브랜드에만, 한 줄 안에서만, 0.80 이상일 때만 한다.
//     v45 는 3글자 이름(`マスク`)까지 긴 글 전체를 창으로 밀어 비교해 3/4만 맞아도 붙었다.
var SHOP_AI_VERSION = 'v66';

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

  // 상품 사전 — 행 하나가 상품 하나다.
  //   brand : 그 제품에만 붙는 고유명사(일본어 원어 + 로마자 + 한국어 통칭). **이것만이 이름을 정한다.**
  //   maker : 제조사. 브랜드가 안 읽혔을 때 form/spec 과 함께 쓰는 2차 근거.
  //   form  : 제형 정규식(테이프·시트…), spec : 세기·라인(`5.0`·`Z`). 근거 조합에만 쓴다.
  //   size  : `10枚`·`50매` 같은 수량. 사진에 다른 수량이 찍혀 있으면 그 항목은 고르지 않는다.
  //   gener : 브랜드가 아닌 일반명사(마스크·생수·화장품…). 이름을 정하지 못하고, 짧은 한 줄일 때만 쓴다.
  var ROWS = [
    // ── 드럭스토어 (나고야 栄·名駅·大須) ──────────────────────────────
    ['feitas-z5', '히사미츠 페이타스 Z 5.0 10매', 'フェイタスZ 5.0 10枚', 980, '마츠모토키요시', '드럭', 10,
      ['フェイタスZ', 'フェイタス', 'ヒサミツフェイタス', '페이타스Z', '페이타스'], ['久光', 'ヒサミツ'], /テーラ|テープ|貼る|貼付|剤/, ['5.0', 'Z']],
    ['feitas-50', '히사미츠 페이타스 5.0 50매', 'フェイタス5.0 50枚', 3300, '마츠모토키요시', '드럭', 50,
      ['フェイタス5.0', 'フェイタス', 'ヒサミツフェイタス', '페이타스'], ['久光', 'ヒサミツ'], /テーラ|テープ|貼る|貼付|剤/, ['5.0']],
    ['loxonin-s', '록소닌 S 12정', 'ロキソニンS 12錠', 768, '마츠모토키요시', '드럭', 12,
      ['ロキソニンS', 'ロキソニンS12錠', '록소닌S', '록소닌'], ['第一三共'], /錠|剤/, ['12錠']],
    ['loxonin-tape', '록소닌 S 테이프 7매', 'ロキソニンSテープ 7枚', 1080, '마츠모토키요시', '드럭', 7,
      ['ロキソニンSテープ', 'ロキソニンテープ', '록소닌테이프'], ['第一三共'], /テーラ|テープ|貼る|貼付/, ['7枚']],
    ['salonpas', '사론파스 A 20매', 'サロンパスA 20枚', 900, '마츠모토키요시', '드럭', 20,
      ['サロンパスA', 'サロンパス', '사론파스'], ['久光', 'ヒサミツ'], /テーラ|テープ|貼る|貼付/, []],
    ['kyusoku', '휴족시간 18매', '休足時間 18枚', 980, '마츠모토키요시', '드럭', 18,
      ['休足時間', '휴족시간'], ['ライオン', '小林製薬'], /シート|貼る|冷却/, ['18枚']],
    ['ryukakusan', '류카쿠산 과립 20포', '龍角散 20包', 800, '마츠모토키요시', '드럭', 20,
      ['龍角散', '용각산'], [], /顆粒|顆粒剤|散/, ['20包']],
    ['ryukakusan-direct', '류카쿠산 다이렉트 16포', '龍角散ダイレクト 16包', 900, '마츠모토키요시', '드럭', 16,
      ['龍角散ダイレクト', '龍角散direct', '용각산다이렉트'], [], /ダイレクト|顆粒/, ['16包']],
    ['biofermin', '비오페르민 45정', 'ビオフェルミン 45錠', 700, '마츠모토키요시', '드럭', 45,
      ['ビオフェルミン', '비오페르민'], [], /錠|散/, []],
    ['ohta-isan', '오타 이산 48포', '太田胃散 48包', 1600, '마츠모토키요시', '드럭', 48,
      ['太田胃散', '오타이산', '오타위산'], ['太田胃散'], /散|包/, ['48包']],
    ['arinamin', '아리나민 60정', 'アリナミン 60錠', 3000, '마츠모토키요시', '드럭', 60,
      ['アリナミン', '아리나민'], ['武田', 'アリナミン製薬'], /錠|剤/, []],
    ['yunkeru', '유엔켈 30ml', 'ユンケル 30ml', 800, '마츠모토키요시', '드럭', 0,
      ['ユンケル', '유엔켈'], ['佐藤製薬'], /ドリンク|液/, []],
    ['lipovitan', '리포비탄 D 100ml', 'リポビタンD 100ml', 250, '마츠모토키요시', '드럭', 0,
      ['リポビタンD', 'リポビタン', '리포비탄D'], ['大正製薬'], /ドリンク|液/, []],
    ['kabejin', '캐베진 24정', 'キャベジン 24錠', 600, '마츠모토키요시', '드럭', 24,
      ['キャベジン', '캐베진'], ['興和'], /錠|剤/, []],
    ['paburon', '파브론 S 24포', 'パブロンS 24包', 1000, '마츠모토키요시', '드럭', 24,
      ['パブロンS', 'パブロン', '파브론'], ['大正製薬'], /顆粒|散|錠/, []],
    ['eve-a', '이브 A정 20정', 'イブA錠 20錠', 800, '마츠모토키요시', '드럭', 20,
      ['イブA錠', 'イブA', '이브A정', '이브A'], ['エスエス製薬'], /錠|剤/, ['20錠']],
    ['anessa', '아네사 퍼펙트 UV 스킨케어 밀크 60ml', 'アネッサ パーフェクトUV スキンケアミルク 60ml', 2980, '마츠모토키요시', '드럭', 0,
      ['アネッサ', 'anessa', '아네사', '아넷사'], ['資生堂'], /日やけ止め|UV|ミルク/, []],
    ['biore-uv', '비오레 UV 아쿠아리치 50g', 'ビオレUV アクアリッチ 50g', 900, '마츠모토키요시', '드럭', 0,
      ['ビオレUV', 'ビオレu', '비오레UV'], ['花王'], /UV|日やけ止め/, []],
    ['skii-essence', 'SK-II 페이셜 트리트먼트 에센스 230ml', 'SK-II フェイシャル トリートメント エッセンス 230ml', 27000, '미츠코시', '백화점', 0,
      ['SK-II', 'SK2', 'フェイシャルトリートメントエッセンス'], ['P&G', 'SK-II'], /エッセンス|化粧水/, []],
    ['mask', '마스크 30매', 'マスク 30枚', 700, '마츠모토키요시', '드럭', 30, ['マスク', '마스크'], [], null, [], true],
    ['contact', '콘택트렌즈', 'コンタクトレンズ', 3000, '마츠모토키요시', '드럭', 0, ['コンタクトレンズ', '콘택트렌즈'], [], null, [], true],
    ['lip-balm', '립밤', 'リップクリーム', 500, '마츠모토키요시', '드럭', 0, ['リップクリーム', '립밤', '립크림'], [], null, [], true],
    ['vitamin', '비타민', 'ビタミン', 1500, '마츠모토키요시', '드럭', 0, ['ビタミン', '비타민'], [], null, [], true],
    ['hand-cream', '우레아 핸드크림 60g', '尿素ハンドクリーム 60g', 600, '마츠모토키요시', '드럭', 0,
      ['尿素ハンドクリーム', 'ハンドクリーム', '핸드크림'], [], null, [], true],
    ['hokkairo', '핫팩 10매', 'ホッカイロ 10枚', 500, '마츠모토키요시', '드럭', 10, ['ホッカイロ', '핫팩', '카이로'], [], /貼る|腰|足/, []],
    ['netsusama', '네쓰사마 시트 16매', '熱さまシート 16枚', 700, '마츠모토키요시', '드럭', 16,
      ['熱さまシート', '熱さま', '네쓰사마'], ['小林製薬'], /シート|冷却/, []],
    ['nodoame', '류카쿠산 목캔디', '龍角散のど飴', 250, '마츠모토키요시', '드럭', 0,
      ['龍角散のど飴', 'のど飴'], ['龍角散'], /飴|のど/, []],
    // v64 — 한국인이 별명으로 부르는 필수 쇼핑템. 이름·원어가 다르므로 사전에 원어와 함께 둔다.
    ['roihi-tsuboko', '동전파스', 'ロイヒつぼ膏', 780, '마츠모토키요시', '드럭', 0,
      ['ロイヒつぼ膏', 'ロイヒつぼ膏RT78', 'つぼ膏', '동전파스', '코인파스'], ['ニチバン'], /膏|テープ|貼る|貼付/, []],
    ['rohto-lycee', '로토 리세', 'ロート リセ', 700, '마츠모토키요시', '드럭', 0,
      ['ロート リセ', 'ロートリセ', 'ロートリセb', 'ロートリセコンタクト', '로토리세', '안약'], ['ロート製薬'], /目薬|mL/, []],
    ['trafuru-direct', '구내염 패치', 'トラフルダイレクト', 1300, '마츠모토키요시', '드럭', 0,
      ['トラフルダイレクト', 'トラフル', '구내염패치'], ['ロート製薬'], /パッチ|貼る|枚/, []],
    ['perfect-whip', '퍼펙트휩', '専科 パーフェクトホイップ', 770, '마츠모토키요시', '드럭', 0,
      ['パーフェクトホイップ', '퍼펙트휩'], ['資生堂', '専科'], /洗顔|フォーム|泡/, []],
    ['melano-cc', '멜라노CC', 'メラノCC', 1480, '마츠모토키요시', '드럭', 0,
      ['メラノCC', 'メラノcc', '멜라노CC'], ['ロート製薬'], /美容液|化粧水|乳液/, []],
    ['hatomugi', '하또무기 화장수', 'ハトムギ化粧水', 800, '마츠모토키요시', '드럭', 0,
      ['ハトムギ化粧水', 'はとむぎ化粧水', '하또무기'], ['熊野油脂', 'ナチュリエ'], /化粧水|ローション/, []],
    // ── 편의점 ────────────────────────────────────────────────
    ['onigiri', '오니기리', 'おにぎり', 180, '세븐일레븐', '편의점', 0, ['おにぎり', '오니기리', '주먹밥'], [], null, [], true],
    ['bento', '도시락', '弁当', 650, '세븐일레븐', '편의점', 0, ['弁当', 'お弁当', '도시락', '벤토'], [], null, [], true],
    ['sandwich', '샌드위치', 'サンドイッチ', 400, '세븐일레븐', '편의점', 0, ['サンドイッチ', '샌드위치'], [], null, [], true],
    ['asahi-superdry', '아사히 슈퍼드라이 350ml', 'アサヒスーパードライ 350ml', 250, '세븐일레븐', '편의점', 0,
      ['スーパードライ', 'アサヒスーパードライ', '슈퍼드라이'], ['アサヒ'], /ビール|缶/, []],
    ['highball', '하이볼 350ml', 'ハイボール 350ml', 250, '세븐일레븐', '편의점', 0, ['ハイボール', '하이볼'], [], null, [], true],
    ['iyemon', '이에몬 녹차 600ml', '伊右衛門 600ml', 160, '세븐일레븐', '편의점', 0, ['伊右衛門', '이에몬'], ['サントリー'], /茶|緑茶/, []],
    ['water', '생수 500ml', '水 500ml', 120, '세븐일레븐', '편의점', 0, ['天然水', 'ミネラルウォーター', '생수'], [], null, [], true],
    ['karaage', '카라아게', 'からあげ', 250, '세븐일레븐', '편의점', 0, ['からあげ', '唐揚げ', '카라아게'], [], null, [], true],
    ['oden', '오뎅', 'おでん', 150, '세븐일레븐', '편의점', 0, ['おでん', '오뎅'], [], null, [], true],
    ['famichiki', '패밀리마트 파미치키', 'ファミチキ', 220, '패밀리마트', '편의점', 0, ['ファミチキ', '파미치키'], [], /チキン|からあげ/, []],
    // ── 나고야 기념품 ──────────────────────────────────────────
    ['shiroi-koibito', '시로이코이비토 9매', '白い恋人 9枚', 864, '나고야 공항', '기념품', 9, ['白い恋人', '시로이코이비토'], ['石屋製菓'], /クッキー|菓子/, []],
    ['akafuku', '아카후쿠 8개', '赤福餅 8個', 900, '나고야역', '기념품', 8, ['赤福', '아카후쿠'], ['赤福'], /餅|麻糬/, []],
    ['uiro', '아오야나기 우이로 10개', '青柳ういろう 10個', 1080, '나고야역', '기념품', 10, ['青柳ういろう', 'ういろう', '우이로'], ['青柳総本家'], /ういろう/, []],
    ['yukari', '유카리 10매', 'ゆかり 10枚', 918, '나고야역', '기념품', 10, ['ゆかり', '유카리'], ['坂角'], /せんべい|煎餅/, []],
    ['ogura-toast', '오구라 토스트 랑그드샤 10매', '小倉トーストラングドシャ 10枚', 1240, '나고야역', '기념품', 10,
      ['小倉トーストラングドシャ', '小倉トースト', '오구라토스트'], [], /ラングドシャ|クッキー/, []],
    ['jagabee-tebasaki', '자갸리코 테바사키맛 160g', 'じゃがりこ 手羽先味 160g', 1080, '나고야역', '기념품', 0,
      ['じゃがりこ', '자갸리코'], ['カルビー'], /スナック|手羽先/, []],
    ['sanwa-tebani', '산와 테바니 6개', 'さんわの手羽煮 6本', 1177, '나고야역', '기념품', 6, ['さんわの手羽煮', '手羽煮', '테바니'], ['さんわ'], /手羽|煮/, []],
    ['kishimen', '키시멘 2인분', 'きしめん 2人前', 700, '나고야역', '기념품', 0, ['きしめん', '키시멘'], [], /麺|めん/, []],
    ['miso-nikomi', '미소니코미 우동 2인분', '味噌煮込みうどん 2人前', 800, '나고야역', '기념품', 0,
      ['味噌煮込みうどん', 'みそ煮込み', '미소니코미'], [], /うどん|麺/, []],
    ['hatcho-miso', '핫초 미소 750g', '八丁味噌 750g', 900, '나고야역', '기념품', 0, ['八丁味噌', '하치초미소', '핫초미소'], [], /味噌/, []],
    ['nagoya-france', '나고야 프랑스 푸치 5개', '名古屋ふらんすプチ 5個', 648, '나고야역', '기념품', 5, ['名古屋ふらんす', '나고야프랑스'], [], /クッキー|菓子/, []],
    ['piyorin', '피요린 4개', 'ぴよりん 4個', 1200, '나고야역', '기념품', 4, ['ぴよりん', '피요린'], [], /ケーキ|プリン/, []],
    ['kitkat', '키트캣 12매', 'キットカット 12枚', 800, '돈키호테', '기념품', 12, ['キットカット', 'kitkat', '키트캣'], ['ネスレ'], /チョコ/, []],
    ['pocky', '포키', 'ポッキー', 400, '돈키호테', '기념품', 0, ['ポッキー', 'pocky', '포키'], ['グリコ'], /チョコ|スナック/, []],
    ['hanko', '이름 도장', 'ハンコ', 3000, '도큐핸즈', '기념품', 0, ['ハンコ', 'はんこ', '도장'], [], null, [], true],
    ['postcard', '기념품 엽서', 'ポストカード', 400, '나고야역', '기념품', 0, ['ポストカード', 'マグネット', '엽서', '마그넷'], [], null, [], true],
    ['ebisen', '에비센베이', 'えびせんべい', 1000, '나고야 공항', '기념품', 0, ['えびせんべい', 'エビせんべい', '에비센'], [], /せんべい|煎餅/, []],
    ['nagoya-jo', '나고야죠 14개', 'なごや嬢 14本', 972, '나고야역', '기념품', 14, ['なごや嬢', '나고야죠'], [], /バウム|菓子/, []],
    // v64 — 한국인이 별명으로 찾는 기념품·먹거리
    ['tokyo-banana', '도쿄바나나', '東京ばな奈', 0, '나고야 공항', '기념품', 0,
      ['東京ばな奈', '東京バナナ', '도쿄바나나'], [], /ばな奈|バナナ|菓子/, []],
    ['jaga-pokkuru', '자가포클', 'じゃがポックル', 750, '나고야 공항', '기념품', 0,
      ['じゃがポックル', '자가포클'], ['カルビー'], /ポテト|スナック/, []],
    ['funwari-meijin', '훈와리메이진', 'ふんわり名人', 0, '돈키호테', '기념품', 0,
      ['ふんわり名人', '훈와리메이진'], ['越後製菓'], /餅|もち|菓子/, []],
    ['ichiran', '이치란 라멘', '一蘭 ラーメン', 1380, '돈키호테', '기념품', 0,
      ['一蘭', '이치란'], ['一蘭'], /ラーメン|麺/, []],
    ['konnyaku-jelly', '곤약젤리', 'ぷるんと蒟蒻ゼリー', 0, '돈키호테', '기념품', 0,
      ['ぷるんと蒟蒻ゼリー', '곤약젤리'], ['オリヒロ'], /ゼリー|こんにゃく/, []],
    ['irohasu-momo', '복숭아물 540ml', 'いろはす もも 540ml', 0, '세븐일레븐', '편의점', 0,
      ['いろはす もも', 'い・ろ・は・す もも', '복숭아물'], ['コカ・コーラ'], /もも|桃|水/, []],
    // ── 백화점·기타 ───────────────────────────────────────────
    ['necktie', '넥타이', 'ネクタイ', 37400, '미츠코시', '백화점', 0, ['ネクタイ', '넥타이'], [], null, [], true],
    ['cosmetics', '화장품 세트', '化粧品', 5000, '미츠코시', '백화점', 0, ['化粧品', '화장품'], [], null, [], true],
    ['heattech', '유니클로 히트텍', 'ヒートテック', 1500, '유니클로', '기타', 0, ['ヒートテック', 'heattech', '히트텍'], ['ユニクロ'], /インナー|保温/, []],
    ['umbrella', '접이식 우산', '折りたたみ傘', 1100, '편의점', '편의점', 0, ['折りたたみ傘', '傘', '우산'], [], null, [], true],
    ['battery', '건전지', '乾電池', 300, '돈키호테', '기타', 0, ['乾電池', '건전지'], [], null, [], true],
    ['charger', '충전기', '充電器', 2000, '빅카메라', '기타', 0, ['充電器', '충전기'], [], null, [], true],
    ['compression-bag', '압축팩', '圧縮袋', 500, '돈키호테', '기타', 0, ['圧縮袋', '압축팩'], [], null, [], true]
  ];

  var CATALOG = ROWS.map(function (row) {
    return {
      id: row[0], name: row[1], orig: row[2], priceJpy: row[3], store: row[4], category: row[5], size: row[6] || 0,
      keys: row[7].slice(), brand: row[7].slice(), maker: (row[8] || []).slice(), form: row[9] || null,
      spec: (row[10] || []).slice(), generic: !!row[11]
    };
  });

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
      .replace(/^[-–—·|:,\\\/]+|[-–—·|:,\\\/]+$/g, '')
      .trim();
    return max ? out.slice(0, max) : out;
  }
  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function hasKorean(s) { return /[\uac00-\ud7a3]/.test(String(s == null ? '' : s)); }

  // ── 정규화·비교 ─────────────────────────────────────────────────
  //   NFKC(전각→반각) → 소문자 → 가타카나→히라카나 → 남는 글자는 숫자·영문·가나·한자·한글만.
  //   OCR 이 가나를 섞어 읽어도 같은 글자로 보고, 기호·공백은 비교에서 뺀다.
  function normText(value) {
    var s = String(value == null ? '' : value);
    try { if (s.normalize) s = s.normalize('NFKC'); } catch (e) {}
    s = s.toLowerCase();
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
  // 한 줄 안에서 이름 길이만큼의 창을 밀어 가장 비슷한 조각을 찾는다.
  //   v46: 브랜드는 한 줄 안에서만 비교한다. 줄을 넘어 이어 붙이면 관계없는 글자가 섞여
  //   엉뚱한 상품이 붙는다(v45 오탐의 한 원인).
  function windowSimilarity(hay, needle) {
    if (!hay || !needle) return 0;
    if (hay.indexOf(needle) >= 0) return 1;
    if (needle.length < 4) return 0;
    var best = 0, sizes = [needle.length, needle.length - 1], s, len, i, sim;
    for (s = 0; s < sizes.length; s++) {
      len = sizes[s];
      if (len < 4 || len > hay.length) continue;
      for (i = 0; i + len <= hay.length; i++) {
        sim = similarity(hay.slice(i, i + len), needle);
        if (sim > best) { best = sim; if (best > 0.999) return 1; }
      }
    }
    return best;
  }
  var SIZE_RE = /(?:^|[^0-9])(\d{1,3})\s*(?:枚|매|錠|정|包|포|個|개|本|입|人前)/g;
  // 사진에 찍힌 수량(`10枚`·`50매`) — 사전 항목의 수량과 다르면 그 항목을 고르지 않는다.
  function sizesInText(text) {
    var out = [], m, src = String(text || '');
    SIZE_RE.lastIndex = 0;
    while ((m = SIZE_RE.exec(src))) {
      var n = Number(m[1]);
      if (n > 0 && out.indexOf(n) < 0) out.push(n);
    }
    return out;
  }
  function sizeInText(text) {
    var list = sizesInText(text);
    return list.length ? list[0] : 0;
  }

  // ── 사전 매칭 (v46 · 브랜드 우선) ─────────────────────────────────
  //   이름을 정할 수 있는 근거는 셋뿐이고, 모두 **그 제품에만 붙는 글자**를 요구한다.
  //     ① 이름  : 브랜드가 한 줄 안에 그대로 있다            → 1.00
  //     ② 오인식: 4글자 이상 브랜드가 한 줄에서 0.80 이상     → 0.80~0.99 (한 글자 틀림까지)
  //     ③ 조합  : 제조사 + 제형(또는 세기)가 함께 있다        → 0.72
  //   셋 다 없으면 **사전 이름을 쓰지 않는다**. 다른 브랜드가 또렷이 보이면 그 항목은 버린다(교차 오탐 차단).
  var NAME_THRESHOLD = 0.8, EVIDENCE_THRESHOLD = 0.72, TIE_MARGIN = 0.08;
  var CJK_LINE = /[\u3040-\u30ff\u4e00-\u9fff]/;
  function cjkRatio(s) {
    var chars = String(s || '').replace(/\s+/g, '');
    if (!chars) return 0;
    var cjk = (chars.match(/[\u3040-\u30ff\u4e00-\u9fff]/g) || []).length;
    return cjk / chars.length;
  }
  function entryBrandHits(entry, lines, normLines) {
    var best = 0, kind = '';
    for (var b = 0; b < entry.brand.length; b++) {
      var brandNorm = normText(entry.brand[b]);
      if (brandNorm.length < 2) continue;
      for (var l = 0; l < normLines.length; l++) {
        if (normLines[l].indexOf(brandNorm) >= 0) return { score: 1, kind: 'name', brand: entry.brand[b] };
      }
    }
    // 오인식 비교 — 이름처럼 보이는 짧은 줄만, 브랜드가 4글자 이상일 때만.
    var ordered = lines.map(function (line, index) { return { line: line, norm: normLines[index], score: nameScore(line) }; })
      .filter(function (item) { return item.norm && item.norm.length >= 4 && item.norm.length <= 46 && (!CJK_LINE.test(item.line) || cjkRatio(item.line) >= 0.5); })
      .sort(function (a, b2) { return b2.score - a.score; })
      .slice(0, 6);
    for (var b2 = 0; b2 < entry.brand.length; b2++) {
      var needle = normText(entry.brand[b2]);
      if (needle.length < 4) continue;
      for (var o = 0; o < ordered.length; o++) {
        var sim = windowSimilarity(ordered[o].norm, needle);
        if (sim > best) { best = sim; kind = sim >= NAME_THRESHOLD ? 'fuzzy' : ''; }
      }
    }
    return { score: best, kind: best >= NAME_THRESHOLD ? 'fuzzy' : '' };
  }
  function entryEvidence(entry, text, normLines) {
    if (!entry.maker.length) return 0;
    var makerHit = false;
    for (var m = 0; m < entry.maker.length; m++) {
      var makerNorm = normText(entry.maker[m]);
      if (makerNorm && normLines.some(function (line) { return line.indexOf(makerNorm) >= 0; })) { makerHit = true; break; }
    }
    if (!makerHit) return 0;
    var formHit = !!(entry.form && entry.form.test(text));
    var specHit = entry.spec.some(function (s) { return normText(text).indexOf(normText(s)) >= 0; });
    if (formHit && specHit) return 0.78;
    if (formHit || specHit) return 0.72;
    return 0;
  }
  function brandConflict(entry, normLines) {
    // 다른 상품의 브랜드가 또렷이 보이면 이 항목은 고르지 않는다.
    for (var c = 0; c < CATALOG.length; c++) {
      var other = CATALOG[c];
      if (other === entry || other.generic) continue;
      var shared = other.brand.some(function (b) {
        var nb = normText(b);
        return entry.brand.some(function (mine) { var nm = normText(mine); return nm === nb || nm.indexOf(nb) >= 0 || nb.indexOf(nm) >= 0; });
      });
      if (shared) continue;   // 같은 브랜드의 다른 라인(류카쿠산/류카쿠산 다이렉트)은 경합 대상이 아니다
      for (var b = 0; b < other.brand.length; b++) {
        var norm = normText(other.brand[b]);
        if (norm.length < 3) continue;
        for (var l = 0; l < normLines.length; l++) if (normLines[l].indexOf(norm) >= 0) return other.id;
      }
    }
    return '';
  }
  function findCatalog(text, segments) {
    var raw = String(text == null ? '' : text);
    if (!raw.trim()) return null;
    var lines = String(segments && segments.length ? segments.join('\n') : raw)
      .split(/[\n\r]+/).map(function (s) { return clean(s); }).filter(Boolean);
    if (!lines.length) lines = [clean(raw)];
    var normLines = lines.map(normText).filter(Boolean);
    var sizes = sizesInText(raw);
    var best = null;
    for (var c = 0; c < CATALOG.length; c++) {
      var entry = CATALOG[c];
      if (entry.size && sizes.length && sizes.indexOf(entry.size) < 0) continue;
      var hit = { score: 0, kind: '' };
      if (entry.generic) {
        // 일반명사는 그 낱말 말고는 아무것도 없는 줄일 때만 이름으로 쓴다(`マスク 30枚`).
        //   `のどぬ〜るマスク`처럼 브랜드가 붙은 줄은 다른 제품이므로 쓰지 않는다(12-03 오탐).
        for (var b = 0; b < entry.brand.length; b++) {
          var norm = normText(entry.brand[b]);
          if (norm.length < 2) continue;
          for (var l = 0; l < normLines.length; l++) {
            if (normLines[l].indexOf(norm) < 0) continue;
            var residue = normLines[l].replace(norm, '').replace(/\d+|枚|매|錠|정|包|포|個|개|本|입|g|ml|kg|%|食/g, '');
            if (residue.length <= 1) { hit = { score: 0.78, kind: 'generic' }; break; }
          }
          if (hit.score) break;
        }
      } else {
        hit = entryBrandHits(entry, lines, normLines);
        if (hit.score < NAME_THRESHOLD) {
          var ev = entryEvidence(entry, raw, normLines);
          if (ev >= EVIDENCE_THRESHOLD) hit = { score: ev, kind: 'evidence' };
        }
      }
      if (hit.score < EVIDENCE_THRESHOLD) continue;
      if (brandConflict(entry, normLines)) continue;
      if (entry.size && sizes.indexOf(entry.size) >= 0) hit.score += 0.03;
      if (!best || hit.score > best.score) best = { entry: entry, score: hit.score, kind: hit.kind };
    }
    if (!best) return null;
    // 근거가 비슷한 두 상품이 서로 다른 브랜드면 고르지 않는다 — 찍어서 틀리느니 비운다.
    //   같은 브랜드의 다른 용량(페이타스 10매/50매)은 수량으로 갈리므로 경합 대상이 아니다.
    var close = CATALOG.filter(function (entry) {
      if (entry === best.entry) return false;
      if (entry.brand.some(function (b) {
        var nb = normText(b);
        return best.entry.brand.some(function (mine) { var nm = normText(mine); return nm === nb || nm.indexOf(nb) >= 0 || nb.indexOf(nm) >= 0; });
      })) return false;
      var norm = normText(entry.orig || entry.name);
      var n = normText(text);
      return norm && n.indexOf(norm.slice(0, 4)) >= 0;
    });
    for (var i = 0; i < close.length; i++) {
      var other = close[i];
      var otherHit = other.generic ? { score: 0 } : entryBrandHits(other, lines, normLines);
      if (otherHit.score >= NAME_THRESHOLD && Math.abs(otherHit.score - best.score) < TIE_MARGIN) return null;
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
  // 사진에 인쇄된 `希望小売価格 980円` 같은 값을 사진 속 가격으로 인증한다. 가격표 없는 상품에
  //   다른 숫자(전화번호·바코드 조각)를 가격으로 쓰지 않으려고 표시를 함께 본다.
  function photoPrice(text) {
    var raw = String(text || '');
    var marked = /(?:希望小売価格|税込|税抜|価格|お買上|合計|¥|￥)\s*([0-9][0-9,]{2,6})\s*(?:円|엔)?/.exec(raw);
    if (marked) {
      var markedValue = num(marked[1]);
      if (markedValue >= 30 && markedValue <= 200000) return { priceJpy: markedValue, from: 'photo', match: marked[0] };
    }
    var plan = parseShopPrice(raw);
    return plan.priceJpy > 0 ? { priceJpy: plan.priceJpy, from: 'photo', match: plan.match } : { priceJpy: 0, from: '', match: '' };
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

    // 1) 가격 — 사진(ocr)이면 인쇄된 가격표를 우선하고, 아니면 문장의 엔/원 표기를 읽는다.
    var price = opts.ocr ? photoPrice(text) : parseShopPrice(text, rate);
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
        return clean(seg.split(branch).join(' ').replace(/에서\s*$/, '').replace(/점\s*$/, ''));
      }).filter(Boolean);
      break;
    }

    // 4) 카테고리 힌트
    if (result.category === '기타') {
      for (var h = 0; h < CAT_HINTS.length; h++) {
        if (CAT_HINTS[h][1].test(text)) { result.category = CAT_HINTS[h][0]; break; }
      }
    }

    // 5) 상품 사전 — 브랜드가 또렷할 때만 이름·가격·매장을 채운다(사용자가 적은 값을 덮지 않는다).
    //    v46: 브랜드 근거가 없으면 사전 이름을 쓰지 않는다 — '전혀 다른 제품'의 원인이었다.
    var match = findCatalog(text, segments.concat(opts.ocr ? [String(input || '')] : []));
    var catalog = match ? match.entry : null;
    if (catalog) {
      if (result.category === '기타') result.category = catalog.category;
      if (!result.priceJpy && catalog.priceJpy) { result.priceJpy = catalog.priceJpy; result.priceFrom = 'estimate'; }
      if (!result.store && catalog.store) result.store = catalog.store;
      result.match = catalog.id;
      result.matchKind = match.kind;
      result.matchScore = Math.round(match.score * 100) / 100;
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
    var usable = opts.ocr ? segments.filter(function (seg) { return !noisy(seg) && !isSpecLine(seg); }) : segments;
    if (catalog && opts.ocr) {
      // 사진에서 사전 상품이 확인되면 이름·가격·매장은 사전이 정본이다.
      result.name = catalogName(catalog);
    } else if (usable.length) {
      // 점수가 비슷하면 사진 위쪽(먼저 나온) 줄을 상품명으로 본다 — 상표가 보통 맨 위에 있다.
      var ranked = usable.map(function (seg, order) { return { seg: seg, score: nameScore(seg), order: order }; });
      ranked.sort(function (a, b2) {
        if (Math.abs(b2.score - a.score) > 0.5) return b2.score - a.score;
        return a.order - b2.order;
      });
      result.name = clean(ranked[0].seg, 80);
      result.note = clean(ranked.slice(1).map(function (entry) { return entry.seg; }).join(' · '), 80);
    }
    // 사전에 걸린 상품인데 사용자가 적은 이름이 한국어가 아니거나 비었으면 `한국어(원어)` 로 채운다.
    //   이미 한국어로 적은 이름(`페이타스 50매`)은 그대로 둔다 — 사용자가 쓴 말을 덮지 않는다.
    if (catalog && !opts.ocr && (!result.name || !hasKorean(result.name))) result.name = catalogName(catalog);
    if (result.note && noisy(result.note)) result.note = '';
    // 사진에서 읽은 이름이 짧은 라틴 잡음(`Pal`, `LOK`)뿐이면 이름으로 쓰지 않는다.
    if (opts.ocr && result.name && !/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/.test(result.name) && result.name.replace(/\s+/g, '').length <= 4) result.name = '';
    // 이름이 비면 사전 이름·매장 이름까지만 채운다. `새 쇼핑 아이템` 같은 껍데기 이름을 넣으면
    //   화면이 "채웠다"고 착각해 빈 값인데도 `AI가 채운 값이에요`를 띄운다(12-03 제보).
    if (!result.name) result.name = catalog ? catalogName(catalog) : '';
    result.filled = !!(result.name || result.priceJpy > 0 || result.store);
    return result;
  }
  // 규격·성분 줄(`第2類医薬品`·`60mL`·`SPF50+`·`10枚入`)은 상품명이 아니다.
  function isSpecLine(seg) {
    var s = String(seg || '').trim();
    if (!s) return true;
    if (/^(?:第\s*[123]\s*類医薬品|医薬品|医薬部外品|化粧品|指定医薬部外品|税込|税抜)$/.test(s)) return true;
    if (/^(?:\d+\s*(?:枚|錠|包|個|本|ml|mL|g|mg|%|食|人前)\s*(?:入|入り)?|\d+(?:\.\d+)?\s*(?:ml|mL|g|mg|kg)|SPF\d+|PA\+*)$/i.test(s)) return true;
    return false;
  }

  // 화면에 보여줄 한 줄 요약(플로팅 바 미리보기)
  function shopItemLine(item) {
    if (!item) return '';
    var parts = [item.name || '새 쇼핑 아이템'];
    if (Number(item.priceJpy) > 0) parts.push('¥' + new Intl.NumberFormat('ko-KR').format(Math.round(Number(item.priceJpy))));
    if (item.store) parts.push(item.store);
    return parts.join(' · ');
  }

  // 사진에서 읽은 글자 → 검색어. 브랜드 줄 + 수량/용량을 붙여 상품 검색에 쓸 수 있게 만든다.
  //   예: "アネッサ / パーフェクトUV スキンケアミルク / 60mL" → "アネッサ パーフェクトUV スキンケアミルク 60mL"
  function suggestQuery(text) {
    var lines = String(text || '').split(/[\n\r]+/).map(function (s) { return clean(s); })
      .filter(function (line) { return line && !noisy(line); });
    var head = lines.filter(function (line) { return nameScore(line) >= 4; }).slice(0, 2).join(' ');
    if (!head && lines.length) head = lines[0];
    var spec = (String(text || '').match(/\d+(?:\.\d+)?\s*(?:ml|mL|g|kg|枚|錠|包|個|本|食)/) || [''])[0];
    // 이미 이름 줄에 용량이 있으면 또 붙이지 않는다(`みそラーメン 5食 5食` 방지).
    var query = clean(spec && head.indexOf(spec) < 0 ? head + ' ' + spec : head, 70);
    return query.replace(/\s+/g, ' ').trim();
  }
  // 상품 바코드(JAN, 45/49로 시작하는 13자리) — 읽혔으면 눌러서 검색할 수 있게 돌려준다.
  function janCode(text) {
    var m = String(text || '').replace(/[^0-9]/g, ' ').match(/\b(4[59]\d{11})\b/g);
    if (!m) return '';
    for (var i = 0; i < m.length; i++) {
      var digits = m[i], sum = 0;
      for (var d = 0; d < 12; d++) sum += Number(digits.charAt(d)) * (d % 2 ? 3 : 1);
      if ((10 - (sum % 10)) % 10 === Number(digits.charAt(12))) return digits;
    }
    return '';
  }

  // ── 제품명 → 라쿠텐 검색어·응답 정리 (v58 · 한국어 별명 v64) ───────────────────
  //   네트워크는 화면(index.html)이 담당하고, 여기서는 **순수 함수**만 둔다:
  //     ① 한국어 제품명을 일본어 검색어로 바꾼다(사전 원어 → 낱말 대응표 → 부분 일치).
  //     ② 라쿠텐 응답(JSON)에서 제목·가격·이미지·상점만 뽑아 다듬는다(128px 썸네일 → 320px).
  //     ③ 상품 제목으로 사전 항목을 찾아 `한국어(원어)` 이름을 만든다.
  //   화면에서 바로 시험할 수 있도록 노출한다.
  // ── 한국어 별명 → 일본 정식 상품명 (v64 · 12-04 재원 님 제보) ──────────────────
  //   제보: `동전파스` 를 찾으면 라쿠텐이 `東方LostWord`·`東京の路線バス` 같은 엉뚱한 상품을 줬다.
  //   원인은 **검색어**였다 — 사전에 없던 한국어 이름이 번역 없이 그대로 라쿠텐으로 갔고,
  //   라쿠텐은 한글을 글자 단위로 흘어 맞히기 때문에 `동전파스` 가 `通`(통)·`通し` 같은 글자에 걸렸다.
  //   그래서 한국 여행객이 부르는 별명을 **일본 드럭스토어·라쿠텐의 정식 상품명**으로 먼저 바꾼다.
  //   번역 API·AI 보다 앞에 둔다 — 같은 것을 더 정확하고·공짜로·오프라인에서 바꾸기 때문이다.
  //   [한국어 별명(공백 없이), 일본 정식 상품명]. 긴 별명이 먼저 걸리도록 뒤에서 정렬한다.
  var NICKNAMES = [
    // 드럭스토어
    ['동전파스', 'ロイヒつぼ膏'], ['코인파스', 'ロイヒつぼ膏'],
    ['샤론파스', 'サロンパス'], ['사론파스', 'サロンパス'],
    ['휴족시간', '休足時間'], ['휴족', '休足時間'], ['페이타스', 'フェイタス'], ['록소닌', 'ロキソニンS'],
    ['카베진', 'キャベジンコーワα'], ['캐베진', 'キャベジンコーワα'],
    ['오타이산', '太田胃散'], ['오타위산', '太田胃散'],
    ['이브에이', 'イブA錠'], ['이브', 'イブA錠'],
    ['파브론골드', 'パブロンゴールドA'], ['파브론', 'パブロンゴールドA'],
    ['안약', 'ロート リセ'], ['로토리세', 'ロート リセ'], ['로토', 'ロート リセ'],
    ['구내염패치', 'トラフルダイレクト'], ['구내염', 'トラフルダイレクト'],
    ['비오페르민', 'ビオフェルミン'], ['아리나민', 'アリナミン'], ['유엔켈', 'ユンケル'], ['리포비탄', 'リポビタンD'],
    ['용각산', '龍角散'], ['류카쿠산', '龍角散'], ['네쓰사마', '熱さまシート'],
    ['핫팩', 'ホッカイロ'], ['카이로', 'ホッカイロ'], ['마스크', 'マスク'], ['립밤', 'リップクリーム'],
    // 화장품
    ['퍼펙트휩', '専科 パーフェクトホイップ'], ['멜라노CC', 'メラノCC'], ['메라노CC', 'メラノCC'],
    ['하또무기', 'ハトムギ化粧水'], ['하토무기', 'ハトムギ化粧水'], ['시루콧토', 'シルコット'],
    ['비오레선크림', 'ビオレUV アクアリッチ'], ['비오레', 'ビオレUV アクアリッチ'],
    ['아네사', 'アネッサ'], ['아넷사', 'アネッサ'],
    // 먹거리·기념품
    ['복숭아물', 'いろはす もも'], ['곤약젤리', 'オリヒロ ぷるんと蒟蒻ゼリー'],
    ['훈와리메이진', 'ふんわり名人'], ['훈와리', 'ふんわり名人'],
    ['킷캣', 'キットカット'], ['키트캣', 'キットカット'], ['도쿄바나나', '東京ばな奈'],
    ['시로이코이비토', '白い恋人'], ['하얀연인', '白い恋人'],
    ['자가포클', 'じゃがポックル'], ['자가폿쿠루', 'じゃがポックル'], ['이치란', '一蘭 ラーメン'],
    ['아카후쿠', '赤福'], ['유카리', 'ゆかり'], ['피요린', 'ぴよりん'], ['에비센', 'えびせんべい'],
    // 편의점·생활
    ['우유', '牛乳'], ['콜라', 'コーラ'], ['라면', 'ラーメン'], ['생수', '水'],
    ['커피', 'コーヒー'], ['맥주', 'ビール'], ['푸딩', 'プリン'], ['요구르트', 'ヨーグルト']
  ].sort(function (a, b) { return b[0].length - a[0].length; });
  // 별명 찾기 — 공백·괄호를 지운 입력에서 가장 긴 별명부터 본다(`구내염 패치` 처럼 띄어 써도 걸린다).
  function nicknameHit(input) {
    var bare = String(input == null ? '' : input).toLowerCase()
      .replace(/[\s()[\]{}「」『』·,./\\'"~!?_+-]/g, '');
    if (!bare) return null;
    for (var i = 0; i < NICKNAMES.length; i++) {
      if (bare.indexOf(NICKNAMES[i][0]) >= 0) return NICKNAMES[i];
    }
    return null;
  }
  // 별명에 붙은 수량을 일본 표기로 — `동전파스 10매` → `ロイヒつぼ膏 10枚`(이미 수량이 있으면 그대로).
  function withJapaneseSize(term, input) {
    if (/(\d+)\s*(?:枚|錠|包|個|本|袋)/.test(term)) return term;
    var m = /(\d+)\s*(매|정|포|개입|개|입|병|봉)/.exec(String(input || ''));
    if (!m) return term;
    var unit = { '매': '枚', '정': '錠', '포': '包', '개입': '個入', '개': '個', '입': '入', '병': '本', '봉': '袋' }[m[2]] || '';
    return unit ? term + ' ' + m[1] + unit : term;
  }

  var KO_JA = [
    ['동전파스', 'ロイヒつぼ膏'], ['샤론파스', 'サロンパス'], ['카베진', 'キャベジンコーワα'],
    ['휴족시간', '休足時間'], ['페이타스', 'フェイタス'], ['사론파스', 'サロンパス'], ['록소닌', 'ロキソニン'],
    ['오타이산', '太田胃散'], ['오타 위산', '太田胃散'], ['류카쿠산', '龍角散'], ['용각산', '龍角散'],
    ['비오페르민', 'ビオフェルミン'], ['캐베진', 'キャベジン'], ['리포비탄', 'リポビタン'], ['유엔켈', 'ユンケル'],
    ['아리나민', 'アリナミン'], ['파브론', 'パブロン'], ['이브에이', 'イブA'], ['아네사', 'アネッサ'], ['아넷사', 'アネッサ'],
    ['비오레', 'ビオレ'], ['네쓰사마', '熱さまシート'], ['핫팩', 'ホッカイロ'], ['마스크', 'マスク'],
    ['립밤', 'リップクリーム'], ['핸드크림', 'ハンドクリーム'], ['시로이코이비토', '白い恋人'], ['하얀연인', '白い恋人'],
    ['아카후쿠', '赤福'], ['우이로', 'ういろう'], ['유카리', 'ゆかり'], ['키시멘', 'きしめん'],
    ['미소니코미', '味噌煮込みうどん'], ['핫초미소', '八丁味噌'], ['하치초미소', '八丁味噌'], ['테바니', '手羽煮'],
    ['에비센베이', 'えびせんべい'], ['에비센', 'えびせんべい'], ['피요린', 'ぴよりん'], ['키트캣', 'キットカット'],
    ['포키', 'ポッキー'], ['자갸리코', 'じゃがりこ'], ['노도아메', 'のど飴'], ['목캔디', 'のど飴'],
    ['자바라', 'じゃばら'], ['히트텍', 'ヒートテック'], ['우산', '傘'], ['건전지', '乾電池'],
    ['충전기', '充電器'], ['압축팩', '圧縮袋'], ['도장', 'ハンコ'], ['엽서', 'ポストカード']
  ].sort(function (a, b) { return b[0].length - a[0].length; });

  // ── 주요 브랜드·품목 (v66 · 12-04 재원 님 "루이비통 넥터이 검색이 안 된다") ─────────
  //   사전에 없는 한국어를 번역 API·AI 에만 맡기면 두 가지가 아쉽다.
  //     ① 브랜드 고유명사 표기가 흔들린다(루이비통 → ルイビトン·ルイ・ヴィトン …).
  //     ② 네트워크가 없거나 번역이 막히면 검색 자체가 안 된다.
  //   그래서 여행객이 자주 찾는 **브랜드·품목**은 낱말 단위 표로 먼저 바꾼다(무료·오프라인·결정적).
  //   낱말이 모두 바뀌면 번역을 아예 부르지 않고, 일부만 바뀌면 번역·AI 로 나머지를 채운다.
  //   [한국어, 일본어] — 긴 낱말이 먼저 걸리도록 합칠 때 정렬한다.
  var BRANDS = [
    ['루이비통', 'ルイヴィトン'], ['루이뷔통', 'ルイヴィトン'], ['루이비똥', 'ルイヴィトン'],
    ['샤넬', 'シャネル'], ['구찌', 'グッチ'], ['에르메스', 'エルメス'], ['에르멧', 'エルメス'],
    ['디올', 'ディオール'], ['프라다', 'プラダ'], ['셀린느', 'セリーヌ'], ['셀린', 'セリーヌ'],
    ['꼼데가르송', 'コムデギャルソン'], ['꼼데', 'コムデギャルソン'], ['스투시', 'ステューシー'],
    ['슈프림', 'シュプリーム'], ['바오바오', 'バオバオ'], ['발렌시아가', 'バレンシアガ'],
    ['버버리', 'バーバリー'], ['보테가베네타', 'ボッテガヴェネタ'], ['펜디', 'フェンディ'],
    ['미우미우', 'ミュウミュウ'], ['발렌티노', 'ヴァレンティノ'], ['생로랑', 'サンローラン'],
    ['입생로랑', 'イヴ・サンローラン'], ['몽클레르', 'モンクレール'], ['막스마라', 'マックスマーラ'],
    ['코치', 'コーチ'], ['마이클코어스', 'マイケルコース'], ['티파니', 'ティファニー'],
    ['불가리', 'ブルガリ'], ['까르띠에', 'カルティエ'], ['카르티에', 'カルティエ'],
    ['롤렉스', 'ロレックス'], ['오메가', 'オメガ'], ['세이코', 'セイコー'], ['카시오', 'カシオ'],
    ['나이키', 'ナイキ'], ['아디다스', 'アディダス'], ['뉴발란스', 'ニューバランス'],
    ['유니클로', 'ユニクロ'], ['무인양품', '無印良品'], ['자라', 'ザラ'], ['고야드', 'ゴヤール'],
    ['로에베', 'ロエベ'], ['페라가모', 'フェラガモ'], ['몽블랑', 'モンブラン'], ['스와로브스키', 'スワロフスキー'],
    ['판도라', 'パンドラ'], ['아베크롬비', 'アバクロ'], ['갭', 'GAP'], ['자라홈', 'ZARA HOME'],
    ['이솝', 'イソップ'], ['조말론', 'ジョー マローン'], ['록시땅', 'ロクシタン'], ['더바디샵', 'ザボディショップ'],
    ['시세이도', '資生堂'], ['가네보', 'カネボウ'], ['고세', 'コーセー'], ['소피나', 'ソフィーナ'],
    ['디오ール', 'ディオール'], ['이자벨마랑', 'イザベル マラン'], ['스텔라매카트니', 'ステラ マッカートニー'],
    ['마르니', 'マルニ'], ['질샌더', 'ジル サンダー'], ['톰브라운', 'トム ブラウン'], ['슬로웨어', 'スローウェア'],
    ['노스페이스', 'ノースフェイス'], ['파타고니아', 'パタゴニア'], ['몬벨', 'モンベル'], ['스노우피크', 'スノーピーク']
  ];
  var GOODS = [
    // 패션·잡화
    ['넥타이', 'ネクタイ'], ['타이', 'タイ'], ['지갑', '財布'], ['가방', 'バッグ'], ['핸드백', 'ハンドバッグ'],
    ['향수', '香水'], ['손목시계', '腕時計'], ['시계', '時計'], ['벨트', 'ベルト'], ['스카프', 'スカーフ'],
    ['머플러', 'マフラー'], ['목도리', 'マフラー'], ['운동화', 'スニーカー'], ['스니커즈', 'スニーカー'],
    ['구두', '靴'], ['신발', '靴'], ['반지', 'リング'], ['목걸이', 'ネックレス'], ['팔찌', 'ブレスレット'],
    ['귀걸이', 'ピアス'], ['선글라스', 'サングラス'], ['안경', 'メガネ'], ['모자', '帽子'],
    ['티셔츠', 'Tシャツ'], ['셔츠', 'シャツ'], ['후드', 'パーカ'], ['맨투맨', 'スウェット'],
    ['재킷', 'ジャケット'], ['코트', 'コート'], ['원피스', 'ワンピース'], ['치마', 'スカート'],
    ['청바지', 'デニム'], ['바지', 'パンツ'], ['양말', '靴下'], ['장갑', '手袋'],
    ['파우치', 'ポーチ'], ['키홀더', 'キーホルダー'], ['명함지갑', '名刺入れ'], ['카드지갑', 'カードケース'],
    ['브로치', 'ブローチ'], ['커프스', 'カフス'], ['수건', 'タオル'], ['손수건', 'ハンカチ'],
    // 화장품·드럭
    ['립스틱', '口紅'], ['아이섀도', 'アイシャドウ'], ['파운데이션', 'ファンデーション'],
    ['선크림', '日焼け止め'], ['화장품', '化粧品'], ['세럼', '美容液'], ['로션', 'ローション'],
    ['토너', '化粧水'], ['클렌징', 'クレンジング'], ['마스크팩', 'シートマスク'], ['네일', 'ネイル'],
    ['비타민', 'ビタミン'], ['영양제', 'サプリ'], ['소화제', '胃腸薬'], ['감기약', '風邪薬'],
    ['두통약', '頭痛薬'], ['밴드', 'ばんそうこう'], ['연고', '軟膏'], ['안약', '目薬'], ['파스', '湿布'],
    ['치약', '歯磨き粉'], ['칫솔', '歯ブラシ'], ['샴푸', 'シャンプー'], ['린스', 'リンス'], ['비누', '石鹸'],
    // 먹거리·생활
    ['기념품', 'お土産'], ['과자', 'お菓子'], ['초콜릿', 'チョコレート'], ['사탕', '飴'],
    ['커피', 'コーヒー'], ['녹차', '緑茶'], ['홍차', '紅茶'], ['맥주', 'ビール'], ['와인', 'ワイン'],
    ['일본주', '日本酒'], ['사케', '日本酒'], ['된장', '味噌'], ['간장', '醤油'], ['소금', '塩'], ['설탕', '砂糖'],
    ['라면', 'ラーメン'], ['우동', 'うどん'], ['소바', 'そば'], ['김치', 'キムチ'], ['우유', '牛乳'],
    ['생수', '水'], ['음료', '飲料'], ['젤리', 'ゼリー'], ['푸딩', 'プリン'], ['아이스크림', 'アイスクリーム'],
    ['빵', 'パン'], ['떡', '餅'], ['도시락', '弁当'], ['반찬', 'お惣菜'],
    ['텀블러', 'タンブラー'], ['보온병', '水筒'], ['마그넷', 'マグネット'], ['스티커', 'シール'],
    ['문구', '文房具'], ['노트', 'ノート'], ['수첩', '手帳'], ['달력', 'カレンダー'], ['우표', '切手'],
    ['장난감', 'おもちゃ'], ['인형', 'ぬいぐるみ'], ['피규어', 'フィギュア'], ['이어폰', 'イヤホン'],
    ['헤드폰', 'ヘッドホン'], ['케이블', 'ケーブル'], ['배터리', '電池'], ['손난로', 'カイロ'],
    ['우비', 'レインコート'], ['압축팩', '圧縮袋'], ['수면', '睡眠'], ['마스크', 'マスク'],
    ['케이스', 'ケース'], ['폰케이스', 'スマホケース'], ['보관케이스', '収納ケース'],
    // 여행 준비물 — VIAGO 는 여행 앱이라 이 낱말이 가장 자주 나온다(v66)
    ['캐리어', 'キャリーケース'], ['여행가방', 'スーツケース'], ['목베개', 'ネックピロー'],
    ['여권케이스', 'パスポートケース'], ['여권지갑', 'パスポートケース'], ['여권', 'パスポート'],
    ['보조배터리', 'モバイルバッテリー'], ['멀티탭', '電源タップ'], ['변환플러그', '変換プラグ'],
    ['어댑터', '変換プラグ'], ['무선이어폰', 'ワイヤレスイヤホン'], ['접이식가방', '折りたたみバッグ'],
    ['세면도구', '洗面用具'], ['물티슈', 'ウェットティッシュ'], ['휴지', 'ティッシュ'], ['슬리퍼', 'スリッパ'],
    ['여행용', '旅行用'], ['휴대용', '携帯用'], ['접이식', '折りたたみ'], ['대용량', '大容量']
  ];
  // 세 표(브랜드·품목·낱말 대응표·별명)를 하나로 — 별명(일본 정식 상품명)이 가장 정확하다.
  var KO_WORDS = BRANDS.concat(GOODS, KO_JA, NICKNAMES).sort(function (a, b) { return b[0].length - a[0].length; });
  // 한 글자만 틀린 한국어 낱말을 표에서 찾는다(`넥터이`→`넥타이` — 재원 님 12-04 오타).
  //   앞 글자가 같고 길이가 같은 말만 본다(엉뚱한 말로 바꾸지 않게).
  function nearestKoWord(word) {
    var w = String(word || '');
    if (w.length < 3) return '';
    for (var i = 0; i < KO_WORDS.length; i++) {
      var key = KO_WORDS[i][0];
      if (key.length !== w.length || key.charAt(0) !== w.charAt(0)) continue;
      var diff = 0;
      for (var c = 1; c < w.length && diff < 2; c++) if (key.charAt(c) !== w.charAt(c)) diff++;
      if (diff <= 1) return KO_WORDS[i][1];
    }
    return '';
  }

  // 검색어 후보 — 앞에 올수록 정확하다. 최대 3개.
  function rakutenQueries(input) {
    var raw = String(input == null ? '' : input).replace(/[「」『』"“”]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!raw) return [];
    var out = [];
    function add(value) {
      var q = clean(value, 60).replace(/[()（）]/g, ' ').replace(/\s+/g, ' ').trim();
      if (q.length < 2 || out.indexOf(q) >= 0) return;
      // 숫자·수량만 남은 검색어(`156枚`)는 상품이 아니다 — 보내지 않는다.
      var letters = q.replace(/[0-9０-９.,'\s]/g, '').replace(/[枚錠包個本袋入食]/g, '');
      if (!/[a-zA-Z\u3040-\u30ff\u4e00-\u9fff]/.test(letters)) return;
      out.push(q);
    }
    // ① 한국어 별명이면 일본 정식 상품명이 가장 정확한 검색어다(`동전파스` → `ロイヒつぼ膏`).
    //    번역 API·AI 보다 먼저 둔다. 수량을 적었으면 수량 붙인 쪽을 먼저 보낸다(`동전파스 156매` → `ロイヒつぼ膏 156枚`).
    var sizeGiven = /(\d+)\s*(?:매|정|포|개입|개|입|병|봉|枚|錠|包|個|本|袋)/.test(raw);
    var nick = nicknameHit(raw);
    if (nick && sizeGiven) add(withJapaneseSize(nick[1], raw));
    // ② 사전에 그대로 있는 상품이면 원어(브랜드+수량)도 정확하다.
    var hit = findCatalog(raw, [raw]);
    if (hit && hit.entry.orig) add(hit.entry.orig);
    if (nick && !sizeGiven) add(withJapaneseSize(nick[1], raw));
    if (hasKorean(raw)) {
      // ③ 한국어 낱말을 일본어로 — 문장에 섞여 있어도 낱말 단위로 바꾼다.
      var mapped = raw;
      for (var i = 0; i < KO_JA.length; i++) mapped = mapped.split(KO_JA[i][0]).join(KO_JA[i][1]);
      // 수량 단위도 일본어 표기로 — `10매` → `10枚`(라쿠텐 상품명은 枚·錠·包로 적힌다).
      mapped = mapped
        .replace(/(\d+)\s*매/g, '$1枚').replace(/(\d+)\s*정/g, '$1錠').replace(/(\d+)\s*포/g, '$1包')
        .replace(/(\d+)\s*개입/g, '$1個入').replace(/(\d+)\s*개/g, '$1個').replace(/(\d+)\s*입/g, '$1入');
      mapped = mapped.replace(/[\uac00-\ud7a3]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (/[\u3040-\u30ff\u4e00-\u9fff]/.test(mapped)) add(mapped);
      // ④ 사전의 한국어 이름과 부분 일치하는 항목(예: `휴족`·`페이타스 10매`)도 원어로 바꾼다.
      if (out.length < 2) {
        var bare = raw.replace(/\s+/g, '');
        for (var c = 0; c < CATALOG.length; c++) {
          var entry = CATALOG[c];
          if (!entry.orig) continue;
          var koName = String(entry.name || '').replace(/\s+/g, '');
          if (koName.length < 2) continue;
          if (koName.indexOf(bare) === 0 || bare.indexOf(koName) === 0) { add(entry.orig); break; }
        }
      }
      return out.slice(0, 3);
    }
    // 이미 일본어·영어면 그대로. 수량·용량 표기가 붙은 긴 문장은 앞부분만 남긴다.
    add(raw);
    var head = raw.split(/\s+/).slice(0, 4).join(' ');
    if (head !== raw) add(head);
    return out.slice(0, 3);
  }
  // 한국어 제품명 → 일본어 검색어 (v66)
  //   돌려주는 것: { query, exact, source, leftover }
  //     exact=true  : 사전·낱말 표만으로 **온전히** 일본어가 됐다 → 번역 API·AI 를 부를 필요가 없다(무료·오프라인).
  //     exact=false : 일부(또는 전부)가 남았다 → 화면이 Gemini·무료 번역으로 채운 뒤 라쿠텐에 묻는다.
  //   source: 'nickname'(일본 정식 상품명) | 'catalog'(상품 사전 원어) | 'words'(브랜드·품목·낱말 표)
  //   12-04 재원 님 "루이비통 넥터이 검색이 안 된다" — 사전에 없는 한국어도 막지 않고 바꿔서 찾는다.
  function koreanQuery(input) {
    var raw = String(input == null ? '' : input).replace(/[「」『』"“”]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!raw || !hasKorean(raw)) return null;
    // ① 별명 — 일본 정식 상품명이 가장 정확하다(번역·AI 보다 앞).
    var nick = nicknameHit(raw);
    if (nick) return { query: withJapaneseSize(nick[1], raw), exact: true, source: 'nickname', leftover: '' };
    // ② 상품 사전에 이름 그대로 있는 것 — 원어(브랜드+수량).
    var hit = findCatalog(raw, [raw]);
    if (hit && hit.entry.orig) return { query: withJapaneseSize(hit.entry.orig, raw), exact: true, source: 'catalog', leftover: '' };
    // ③ 브랜드·품목·낱말 표 — 낱말 단위로 바꾸다(`루이비통 넥타이` → `ルイヴィトン ネクタイ`).
    // 수량 단위도 일본어 표기로(`10매` → `10枚`, 라쿠텐 상품명은 枚·錠·包로 적힌다).
    var mapped = KO_UNITS(' ' + raw + ' ');
    var leftover = mapped.replace(/[^\uac00-\ud7a3]+/g, ' ').replace(/\s+/g, ' ').trim();
    // 남은 한국어는 보내지 않는다(라쿠텐이 글자 단위로 흘어 엉뚱한 상품을 준다).
    var query = japanesePart(mapped);
    // 오타 바로잡기(`넥터이`→`넥타이`)는 **마지막 폴백**으로만 돌려준다.
    //   사전에 없는 말을 비슷한 말로 바꾸는 일은 위험하다(실측: `여권 케이스` → `ケーブル`).
    //   그래서 번역도 안 될 때 화면이 이것을 쓴다.
    var typoQuery = '';
    if (leftover) {
      var fixed = KO_UNITS(' ' + raw + ' ').replace(/[\uac00-\ud7a3]{2,}/g, function (word) { return nearestKoWord(word) || word; });
      if (!fixed.replace(/[^\uac00-\ud7a3]+/g, ' ').trim()) typoQuery = japanesePart(fixed);
    }
    return { query: query, exact: !leftover && !!query, source: 'words', leftover: leftover, typoQuery: typoQuery };
  }
  // 낱말 표 적용 + 수량 단위 변환 — koreanQuery 안에서 두 번(원문·오타 교정) 쓴다.
  function KO_UNITS(text) {
    var mapped = text;
    for (var i = 0; i < KO_WORDS.length; i++) mapped = mapped.split(KO_WORDS[i][0]).join(' ' + KO_WORDS[i][1] + ' ');
    return mapped.replace(/(\d+)\s*매/g, '$1枚').replace(/(\d+)\s*정/g, '$1錠').replace(/(\d+)\s*포/g, '$1包')
      .replace(/(\d+)\s*개입/g, '$1個入').replace(/(\d+)\s*개/g, '$1個').replace(/(\d+)\s*입/g, '$1入')
      .replace(/(\d+)\s*병/g, '$1本');
  }
  // 바뀐 문장에서 한국어를 걷어 내고 검색어로 다듬는다(일본어가 없으면 빈 문자열).
  function japanesePart(mapped) {
    var query = String(mapped || '').replace(/[\uac00-\ud7a3]+/g, ' ').replace(/[()（）]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    return query && /[a-z\u3040-\u30ff\u4e00-\u9fff]/i.test(query) ? query : '';
  }
  function firstImage(value) {
    if (!value) return '';
    if (Array.isArray(value)) {
      var head = value[0];
      if (!head) return '';
      if (typeof head === 'string') return head;
      return String(head.imageUrl || head.url || '');
    }
    if (typeof value === 'string') return value;
    return String(value.imageUrl || '');
  }
  // 라쿠텐 썸네일은 `?_ex=128x128` 로 온다 — 카드·시트에 쓰기엔 작아서 크기만 바꾼다(같은 파일, 다른 변환).
  function rakutenImage(url, size) {
    var src = String(url || '').trim();
    if (!src) return '';
    var px = Math.max(64, Number(size) || 320);
    if (/_ex=\d+x\d+/.test(src)) return src.replace(/_ex=\d+x\d+/, '_ex=' + px + 'x' + px);
    return src + (src.indexOf('?') >= 0 ? '&' : '?') + '_ex=' + px + 'x' + px;
  }
  // 라쿠텐 응답 정리 — 구(20220601)·신(20260701)·formatVersion 2 의 세 모양을 모두 받는다.
  //   {Items:[{Item:{…}}]} · {Items:[{…}]} · {items:[…]}
  function rakutenItems(payload) {
    var list = payload && (payload.Items || payload.items || payload.Products);
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i] && (list[i].Item || list[i].item || list[i]);
      if (!item) continue;
      var title = clean(item.itemName || item.name || '', 120);
      if (!title) continue;
      var price = Number(item.itemPrice != null ? item.itemPrice : item.price);
      var image = firstImage(item.mediumImageUrls || item.mediumImageUrl) || firstImage(item.smallImageUrls);
      out.push({
        title: title,
        priceJpy: Number.isFinite(price) && price > 0 ? Math.round(price) : 0,
        shop: clean(item.shopName || '', 40),
        url: String(item.itemUrl || item.url || '').slice(0, 300),
        image: rakutenImage(image, 320),
        imageLarge: rakutenImage(image, 640),
        review: Math.round((Number(item.reviewAverage) || 0) * 10) / 10,
        reviews: Math.round(Number(item.reviewCount) || 0)
      });
    }
    return out.slice(0, 8);
  }
  // 기본 무료 검색(VIAGO Apps Script 프록시) 응답 정리 — {ok:true, items:[{title, price, imageUrl, shopName, itemUrl}]}
  //   같은 함수가 라쿠텐 API 모양(itemName·itemPrice)으로 와도 읽도록 두 키를 모두 받는다.
  function proxyItems(payload) {
    var list = payload && payload.items;
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item) continue;
      var title = clean(item.title || item.itemName || '', 120);
      if (!title) continue;
      var price = Number(item.price != null ? item.price : item.itemPrice);
      var image = String(item.imageUrl || item.mediumImageUrl || '');
      out.push({
        title: title,
        priceJpy: Number.isFinite(price) && price > 0 ? Math.round(price) : 0,
        shop: clean(item.shopName || '', 40),
        url: String(item.itemUrl || item.url || '').slice(0, 300),
        image: rakutenImage(image, 320),
        imageLarge: rakutenImage(image, 640),
        review: 0,
        reviews: 0,
        soldOut: !!item.soldOut
      });
    }
    return out.slice(0, 8);
  }
  // 상품 제목에서 매장·카테고리 단서를 찾는다(`マツモトキヨシ`·`ドン・キホーテ`).
  function storeForRakuten(text) {
    var hit = findStore(String(text || ''));
    return hit ? { store: hit.entry.name, category: hit.entry.category } : { store: '', category: '' };
  }
  // 라쿠텐 상품 제목 → 사전 항목. 브랜드가 또렷할 때만 이름을 정한다(오탐 규칙은 사진과 같다).
  // 제목의 수량(`156枚`·`24錠`·`10包`)를 한국어/일본어로 — 사전에 수량이 없는 항목의 이름을 채울 때 쓴다.
  var SIZE_UNITS = {
    '枚': ['매', '枚'], '매': ['매', '枚'], '錠': ['정', '錠'], '정': ['정', '錠'],
    '包': ['포', '包'], '포': ['포', '包'], '個': ['개', '個'], '개': ['개', '個'],
    '本': ['개', '本'], '入': ['입', '入'], '입': ['입', '入'], '人前': ['인분', '人前']
  };
  function titleSize(text) {
    var m = /(?:^|[^0-9])(\d{1,3})\s*(枚|매|錠|정|包|포|個|개|本|入|입|人前)/.exec(String(text || ''));
    if (!m) return null;
    var n = Number(m[1]), units = SIZE_UNITS[m[2]];
    if (!(n > 0) || !units) return null;
    return { ko: n + units[0], ja: n + units[1] };
  }
  // 제목 → 사전 항목. 사전에 수량이 없는 항목(동전파스·멜라노CC…)은 제목의 수량을 붙인다

  //   — 후보 카드가 `동전파스 156매`처럼 서로 구분되게(12-04 v64).
  function nameForTitle(title) {
    var text = String(title || '');
    var hit = findCatalog(text, [text]);
    if (!hit) return null;
    var name = catalogName(hit.entry);
    if (!hit.entry.size) {
      var size = titleSize(text);
      if (size) name = String(hit.entry.name) + ' ' + size.ko + '(' + hit.entry.orig + ' ' + size.ja + ')';
    }
    return { id: hit.entry.id, name: name, orig: hit.entry.orig, store: hit.entry.store, category: hit.entry.category, kind: hit.kind };
  }
  // 제목에서 광고 문구·괄호를 걷어 낸 검색 결과용 짧은 이름.
  function shortTitle(title) {
    var s = clean(String(title || '').replace(/【[^】]*】|\[[^\]]*\]|\([^)]*\)|（[^）]*）/g, ' '), 70);
    s = s.replace(/^(?:送料無料|ポイント\d+倍|楽天1位|最安値|新品|正規品)\s*/g, '').replace(/\s+/g, ' ').trim();
    return s || clean(title, 70);
  }

  return {
    CATS: CATS,
    OWNERS: OWNERS,
    STORES: STORES,
    CATALOG: CATALOG,
    NICKNAMES: NICKNAMES,
    BRANDS: BRANDS,
    GOODS: GOODS,
    VERSION: SHOP_AI_VERSION,
    rakutenQueries: rakutenQueries,
    koreanQuery: koreanQuery,
    nearestKoWord: nearestKoWord,
    rakutenItems: rakutenItems,
    proxyItems: proxyItems,
    rakutenImage: rakutenImage,
    storeForRakuten: storeForRakuten,
    nameForTitle: nameForTitle,
    shortTitle: shortTitle,
    parseShopText: parseShopText,
    parseShopPrice: parseShopPrice,
    shopItemLine: shopItemLine,
    noisy: noisy,
    suggestQuery: suggestQuery,
    janCode: janCode,
    findCatalog: function (text, segments) {
      var hit = findCatalog(text, segments);
      return hit ? { id: hit.entry.id, name: catalogName(hit.entry), priceJpy: hit.entry.priceJpy, store: hit.entry.store, category: hit.entry.category, kind: hit.kind, score: Math.round(hit.score * 100) / 100 } : null;
    },
    catalogName: catalogName,
    normText: normText,
    similarity: similarity
  };
});
