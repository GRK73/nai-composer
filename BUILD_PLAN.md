# NAI Composer — 제작 계획서

> 기준 문서: `nai-composer-spec.md` v0.6 (**우선 기준**) → `CLAUDE.md` → NAI 스킬(`novelai-api-generation`, `novelai-prompt-builder-v5`)
> 작성: 2026-11-25 · 진행 표시: `[x]` 완료 · `[~]` 진행 중 · `[ ]` 남음 · `[!]` 사용자 확인 필요

---

## 0. 스킬 대조 결과 (명세서에 없거나 다른 점)

명세서가 우선이다. 스킬에서 가져오는 것은 명세서와 부딪치지 않는 구현 세부뿐이다.

| # | 주제 | 명세서 | 스킬 | 처리 |
|---|---|---|---|---|
| 1 | Prompt Guidance 기본값 | 7.0 (NAI 웹 기본) | V5 작업 기본 약 5, 작가 수에 따라 4~6 | **명세서 7.0 유지.** 그림체 프리셋에서 바꿀 수 있음 |
| 2 | Quality Tags·UC Preset | `tag_hint_qt`, `tag_hint_uc_preset` | 서버는 힌트만 받고 **문자열은 클라이언트가 붙임** | emit이 프리셋 문자열을 직접 붙이고 힌트 값도 보냄. 문자열은 `src/data/presets.json` (커뮤니티 전사본, 첫 생성 때 메타데이터로 확인) |
| 3 | 가중치 문법 | `1.2::tag::` | 숫자로 끝나는 이름 바로 뒤 `::`는 가중치로 읽혀 그림이 깨짐. `)` 뒤에는 공백 | emit의 가중치 출력 함수가 자동으로 `, ` 또는 공백을 넣음 (단위 테스트) |
| 4 | 연도 태그 | — | `year 2024`에 가중치 붙이면 깨짐 | 연도 태그는 가중치 입력 막음 |
| 5 | 시트형 인원수 | — | 인원수는 **고유 인물 수** (같은 소녀 4칸 = `1girl`) | 시트형은 `1girl`/`1boy` + `solo` 금지 |
| 6 | 프레임 밖 태그 | 3D 투영으로 판정 | 샷 크기별 제외표 (cowboy shot이면 무릎 아래 제외 등) | 3D가 없을 때(구도 슬롯 꺼짐·시트형) visibility가 이 표로 대신 판정 |
| 7 | 요청 필드 | 5.10.1 예시 | `characterPrompts`(구형 필드)도 보냄, `v4_negative_prompt.legacy_uc:false` | 웹 클라이언트처럼 둘 다 보냄 |
| 8 | 인페인트 필드 | `image`, `mask`, `extra_noise_seed`, strength | + `img2img{color_correct, strength}`, `add_original_image:false`, `inpaintImg2ImgStrength` | 스킬 필드 목록을 따름 (M7) |
| 9 | 폐지·개명 태그 | `three quarter view` 등 예시만 | 개명 9개, 폐지 30개 표 | 태그 DB 대체표 초기값으로 사용 |
| 10 | 레퍼런스 종류 문자열 | `costume`, `character_mainoutfit` (SDStudio) | Outfit 문자열 미확인으로 적힘 (스킬이 더 오래됨) | **명세서 유지.** 첫 유료 요청 1장으로 확인 (미확인 #2) |
| 11 | 작가 태그 | 허용, 경고 없음 | V5 시험된 조합표 제공 | 명세서대로 경고 없음. 시험된 조합은 그림체 프리셋 예시로만 참고 |
| 12 | **태그 원천** | (v0.6에서 바꿈) V5 기준일 스냅샷 고정 | 2026-09 Danbooru 기준 새 이름(`qipao`)을 권함 | **결정됨 (2026-11-26).** 다른 레포 조사: SDStudio가 "V5 학습 시점" 2026-06-01 스냅샷을 씀. 날짜별 대조 결과 `china dress`→`qipao`는 2026-07 말(V5 출시 3주 전)이라 V5는 옛 이름을 배웠을 가능성이 큼. tagcomplete(2025-01)는 2025년 신발 분리 등이 빠져 제외. **HDiffusion 2026-06-01을 기준일로 고정**, 최신 스냅샷은 이후 개명(별칭 121개)·새 태그(경고 28개) 판정에만. 명세 4.1 반영. `qipao`↔`china dress`는 첫 실제 생성 때 A/B로 확인 |

---

## 1. 환경 (확인됨 2026-11-25)

- [x] Node 24.13 · npm 11.19
- [x] Rust 1.93.1 (stable-msvc) · MSVC Build Tools · WebView2 158
- [x] git 2.53 (프로젝트는 아직 git 저장소 아님)
- [!] 프로젝트가 **OneDrive 폴더** 안에 있음. `node_modules`와 Rust `target/`이 동기화되면 느려짐 → Rust 빌드 출력은 OneDrive 밖(`%LOCALAPPDATA%\nai-composer-target`)으로 뺌. `node_modules`는 옮길 수 없으니 필요하면 프로젝트를 OneDrive 밖으로 이동

---

## 2. 단계별 작업

### M0 기반 — "앱에서 텍스트 프롬프트로 1장 생성"
- [x] 프로젝트 뼈대: Vite 8 + React 19 + TS 7, Tauri 2 (`src-tauri/`), 폴더 구조(명세 2.2)
- [x] `refs/`: 차용할 MIT 파일 받기 + `refs/README.md` + `THIRD_PARTY_NOTICES.md`
- [x] Rust `secrets`: keyring에 토큰 저장·삭제·존재 확인. `pst-` 토큰만 받음, 프런트로 안 나감
- [x] Rust `api`: multipart(`request` + `image`/`mask`/`director_ref_N`), HMAC 캐시 키 + INVALID_CACHE_KEYS 재전송, zip 해제, V5 Full 계열·1장·인페인트+레퍼런스 금지 검사
- [x] Rust `gate`+`queue`: 한 번에 하나, 모든 호출 사이 6~17초 f64 랜덤, 재시도는 15초×시도 + 랜덤 간격 전체, 400/401/402/409/429/5xx 규칙, 일시정지·취소
- [x] Rust `storage`: `images/<yyyy-mm-dd>/<id>.png|webp` (실제 응답 형식 기준, 덮어쓰기 금지)
- [x] 계정 조회 `GET /user/subscription` (같은 gate를 지남) → 티어·Anlas·Opus 사용량
- [x] SQLite 마이그레이션 v1 (템플릿·프리셋·레시피·장면 템플릿·기록·설정). 생성 완료 시 기록에 레시피 스냅샷 저장
- [x] 프런트: 상단 바(탭 + Opus·Anlas), 설정의 토큰 입력, 1장 시험·작업 상태·간격 카운트다운
- [x] 확인: `cargo test` 15개 통과, `tsc`·`vite build` 통과, 앱 실행 (아래 진행 기록)
- [!] 확인: 사용자가 토큰을 넣고 1장 생성 (유료 요청은 사용자가 직접). 이때 프리셋 문자열·`image_format`도 함께 확인

### M1 조립 엔진 + 데이터 — "칩 선택만으로 조립·복사"
- [x] 태그 원천 가공 스크립트(`npm run tags`): 일반 태그 색인 23,732개(≥100, V5 기준일), 작가 5,768개, 선택지 검증(없음·별칭·개명·폐지면 빌드 실패)
- [x] 태그 DB 1차: 선택지 503개 (외형 132 · 의상 177 · 장면 78 · 표정 58 · 자세 41 · 구도 17). 성인 항목은 각 분류 하위 그룹
- [x] 개명·폐지 대체표, 태그 검사기(별칭→정식, 개명, 폐지, 약한 태그, 비슷한 태그 제안)
- [x] 검색: 초성(`es-hangul`) + Fuse.js, 정렬 일치도 → 사용량, 슬롯이 받는 모든 분류에서 검색
- [x] `core/assemble`: 1 collect · 4 conflicts · 7 emit (로그·출처 포함), 가중치 함정 처리, 시트형 반복 배치, Quality Tags 규칙
- [x] 단위 테스트 (Vitest) 46개 통과
- [x] 결과 패널: 출처 슬롯 색·클릭 이동, 중복 흐리게, 토큰 막대(추정), 경고, 블록별·전체 복사, Opus 무료 조건 표시
- [x] 임시 화면: 칩 선택 → 조립 결과 → 복사 / 1장 시험 (브라우저 미리보기에서 조립 흐름 확인)
- [x] 외형 안 정렬을 카탈로그 순서로 (M2에서 처리: 선택지에 `order`, 고른 순서와 무관하게 머리 길이 → 스타일 → 앞머리 → 색 → 눈)
- [ ] 남은 것: 일반 태그 색인 지연 로딩 (본 번들 약 1.2MB. 작가 색인은 M2에서 따로 지연 로딩)

### M2 캐릭터·그림체 — "템플릿 저장 후 다른 장면에 재사용"
- [x] 캐릭터 빌더 6단계 화면(외형·체형·기본 의상·레퍼런스·캐릭터 UC·메모), 단계 ✓ 표시, 오른쪽 미리보기(조립된 캐릭터 프롬프트·키 배율·팔레트). 레퍼런스 단계는 M4 안내만
- [x] HEX → 색 태그 + 보충 문장 (OKLab 거리, `core/color`). 명세 예시 `#760C0C` → `red hair` + "deep, dark wine red". 그라데이션·브릿지·이너컬러, 눈 색, 의상 팔레트 색 → 기본 색 이름
- [x] 체형: 프리셋 카드 8종(실루엣), 가슴 6단계 슬라이더(사이 값은 가중치, 3.5 → `1.2::large breasts::`), 키 3단계 + 3D 미세 조정(그림 영향 없음). 체형 선택지 19개 추가
- [x] 기본 의상(팔레트 색 → 색+아이템) · 착장 세트 저장·불러오기·삭제
- [x] 그림체 프리셋: 목록·편집·저장·삭제·스튜디오 적용, 작가 자동완성(작가 45,920명, 50건 이상), 원본 모델 표시(V5가 아니면 안내)
- [x] 가져오기: NAI PNG(텍스트 청크·stealth 알파)·WebP(EXIF UserComment) 메타데이터(`image-metadata.ts` 이식), 그림체 txt 파싱. 끌어다 놓기·파일 선택
- [x] 템플릿·프리셋 저장소(`lib/repo.ts`): 앱은 SQLite JSON 열, 브라우저 미리보기는 localStorage. `schemaVersion` + 마이그레이션 함수
- [x] 스튜디오 연결: 캐릭터·그림체 슬롯에 **복사본**으로 넣기, 원본이 바뀌면 "반영 / 그대로", 캐릭터 슬롯은 잠금(빌더에서 열기)
- [x] 확인: TS 테스트 75개, 브라우저 미리보기에서 빌더 → 저장 → 스튜디오 → 원본 변경 알림 → 반영, txt·PNG 가져오기, 작가 자동완성
- [!] 앱(SQLite)에서 저장·불러오기는 아직 직접 눌러 보지 않음 (같은 SQL을 Node SQLite로 검증만 함)

### M3 스튜디오 + 큐 — "표정 3종 변형 생성 → 기록에서 다시 열기"
- [x] 스튜디오 3단 화면, 슬롯 드래그·버튼 정렬·켜기·잠금, 원본 변경 시 반영·그대로, 캐릭터별 의상 덮어쓰기·장면 의상 레퍼런스
- [x] 장면·구도·표정·의상과 시드의 조합, 설정 가능한 기본 상한 20장, 비용 추정, 순차 큐에 등록. 입력 시드가 없으면 배치에서 하나를 공유한다. 의상 옵션은 지정한 부위·착용 상태에만 적용한다.
- [x] 씬 레시피 저장, 생성 기록에서 해당 변형의 레시피·시드 복원. `schemaVersion` 마이그레이션
- [x] 장면 템플릿 생성·편집·복제·삭제, 기본 제공 숨기기·복원, 캐릭터·그림체 빈 자리 채우기
- [x] 기본 템플릿 SNS 프로필·투명 배경 입식·투샷·성인 장면 단계. 장면 단계는 행위·표정·착용 상태를 순번별로 묶어 전·중·후 3장과 공통 시드를 사용한다. 시트형은 M4, 3D 배치는 M5, 2인 프리셋은 M6
- [x] 보관함 통합 검색·기록 페이지, 토큰 예산에 따른 저우선순위 항목 제외 및 흐름 보기
- [x] 헤드리스 브라우저 + SQLite로 슬롯 드래그, 템플릿 저장·숨기기·채우기, 모의 생성 완료 3건, 기록 복원 확인
- [!] 실제 NovelAI 생성, 청구 비용, Tauri WebView에서의 신규 저장 화면은 실기 검증 전

참고 자료

- [dnd-kit](https://github.com/clauderic/dnd-kit/blob/main/apps/stories/stories/react/Sortable/docs/SortableDocs.mdx)에서 항목 ID와 순서 확정 시점의 관리 방식을 참고했다. 현재 구현은 WebView 드래그 이벤트와 위·아래 이동 버튼을 사용한다.
- [InvokeAI](https://invoke-ai.github.io/InvokeAI-7/contributing/call-saved-workflow/)의 배치 확장을 참고해 조합을 만들기 전에 크기를 계산하고 조합마다 실행 요청을 만든다.
- [ComfyUI](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_execution/jobs.py)의 작업 ID 기준 큐·기록 조회를 참고했다. 여기서는 생성 결과에 사용된 레시피 복사본과 시드를 SQLite에 보관한다.
- [novelai-bridge](https://github.com/RhNu/novelai-bridge/blob/main/docs/anlas-pricing.md)의 공개 웹 계산 검증 자료에서 V5 Full 텍스트 생성 계수를 확인했다. [NovelAI 공식 구독 안내](https://docs.novelai.net/en/subscription/)의 Opus 조건도 적용했다.
- [NAIWeaver](https://github.com/ststoryweaver/NAIWeaver/blob/master/docs/NOVELAI_V5_RESEARCH_AND_PLAN.md)의 투명 배경 필드 조합을 명세와 대조했다.

### M4 레퍼런스 — "시트 → 템플릿 → 2인 장면의 섞임 완화"
- [x] 97개 V5 이미지 버킷, 로그 종횡비 기준 선택·중앙 크롭·알파 유지. 준비한 PNG는 SHA-256 키로 앱 폴더에 저장.
- [x] 종류 변환 `toBaseCaption`/`parseBaseCaption`, 옷 선호·강도·최대 16장·장당 5 Anlas 반영. 같은 이미지의 multipart 캐시 및 만료 시 재전송.
- [x] 그림체·의상·캐릭터 레퍼런스 편집, PNG/WebP 그림체 가져오기에서 원본 이미지 등록. 장면별 캐릭터 레퍼런스 켜기·끄기.
- [x] 레퍼런스·표정 시트 기본 제공과 칸별 편집. 캐릭터 빌더에서 시트 후보 4장 큐에 넣기 → 선택 → `refSyncHash`로 수정 감지.
- [x] 5단계 crossUC. 공통 태그 제외, 색+의상 비교, 직접 제외·복원, 캐릭터당 상한 설정. 시트 칸별 뒷면 가림 적용.
- [x] 브라우저·SQLite 모의 응답으로 알파 유지, 시트 후보 4장, 채택, 변경 감지, 2인 경고, 자동 UC 제외, 최종 레퍼런스 요청 구조 검증.
- [!] 실제 NovelAI 출력·청구와 Tauri WebView의 신규 이미지 미리보기는 실기 검증 전. NovelAI 공식 문서상 두 인물의 캐릭터 레퍼런스는 서로 섞일 수 있으므로 앱에서 태그 완화와 슬롯별 비활성화를 제공.

참고 자료

- [NovelAI V5 발표](https://journal.novelai.net/precise-reference-v5/)와 [Precise Reference 가이드](https://docs.novelai.net/en/image/precisereference/)에서 비용, 옷 선호 기본값과 인물 혼합 제약을 확인했다.
- [SDStudio](https://github.com/Dd154663/SDStudio/blob/main/src/renderer/backends/genVendors/naiReference.ts)의 버킷과 캡션 변환 결과를 대조했다.
- [mcp-for-novelai](https://github.com/lwyq1209/mcp-for-novelai/blob/main/CHANGELOG.md)의 16장 상한·장면 작업과 레퍼런스 이미지 분리를, [novelai-bridge](https://github.com/RhNu/novelai-bridge/blob/main/docs/model-descriptors.md)의 요청 전 준비 단계를 참고했다.

### M5 3D 구도·자세 — "카메라를 움직이면 태그가 바로 바뀜"
- [x] MakeHuman MPFB 2.0.18의 CC0 기본 메시·리그로 성인 남녀 GLB를 내보내고 편집 관절을 VRM 이름에 맞춤. 회색 메시·선 표시·인물별 테두리.
- [x] 3D 편집기에서 카메라 궤도·이동·거리·롤·화각, 축 고리 FK 회전, CCD IK 손발 이동, 인물 배치·회전, 키 배율. 이미지 비율과 같은 출력 프레임과 씬 레시피 저장·복원.
- [x] 명세 및 Chaessi-Preset 기준 방향 5구간·상하 ±15°, 프레임 투영 샷 크기·잘림, 롤 ≥10°, 시선·몸 방향, ±5° 히스테리시스·후보·핀·제외.
- [x] MakeHuman의 서기·앉기·달리기·양손 허리·경례 프리셋과 회귀 테스트. 프리셋의 편집 관절 차이가 5°를 넘으면 관절 위치 규칙으로 전환.
- [x] 프레임 밖·뒤쪽 가림에 따른 태그 제외, 핀 유지, 가림 결과를 crossUC에 공유. 어깨 중점의 V5 좌표와 왼쪽→오른쪽 캐릭터 순서, 2인 키 차이 태그.
- [x] 헤드리스 WebGL에서 마네킹 로딩, 실제 마우스 카메라·FK 고리·IK 손 위치 조작, 태그 변화, 고정·해제, 프리셋, 2인 좌표, 저장·복원 검증.
- [~] 프리셋에서 멀어지면 기본 자세·눕는 방향·팔 높이·손과 허리 거리·한 다리 지지 등을 근사한다. 세부 자세, 렌즈 태그의 화각·거리 경계와 극단 자세의 메시 품질은 실제 생성·보정 근거 확보 후 확장.

참고 자료

- [MakeHuman MPFB 소스](https://github.com/makehumancommunity/mpfb2/tree/d0a32e57a7f915cb2f2b95410e2117648c7bbb7e), [공식 시스템 자세](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_poses.html), [Poses 03](https://static.makehumancommunity.org/assets/assetpacks/poses03.html)의 CC0 자료에서 모델·자세를 내보냈다.
- [open-pose-editor](https://github.com/ZhUyU1997/open-pose-editor-dev)의 관절 선택과 마우스 조작을 참고했다. [Three.js OrbitControls](https://threejs.org/docs/#OrbitControls), [TransformControls](https://threejs.org/docs/#TransformControls), [CCDIKSolver](https://threejs.org/docs/#CCDIKSolver)를 사용한다.
- [VRM 휴머노이드 뼈 이름](https://github.com/pixiv/three-vrm/blob/dev/packages/three-vrm-core/src/humanoid/VRMHumanBoneList.ts)과 [Chaessi-Preset 방향 분류](https://github.com/DooMokDdongGae/Chaessi-Preset/blob/main/src/camera-input/model.js)를 명세와 대조했다.

### M6 2인·성인 — "프리셋 → 추천 앵글 생성 → 검증 표시"
- [ ] 캡슐 접촉 판정, 역할 배정·바꾸기, 시선
  - [x] 수동 역할 배정: 구도·자세 칩마다 공통 / 캐릭터 1·2 / 1→2 / 2→1 / 서로. Base에 행위 + `source#`/`target#`/`mutual#` (2026-12-06). 3D 접촉으로 자동 배정은 남음
- [ ] 2인 프리셋 ~100개 + 상호작용·1인 프리셋, 추천 앵글
- [ ] POV, 성인 하위 그룹 채우기
  - [x] 성인 자세·2인 체위 21·애무·오럴·성교·자위·도구·구속·절정·사정·체액·노출 부위, 성인 표정 (`src/data/tags/adult.txt`, 기준일 스냅샷 검사 통과). 성인 장면 단계 템플릿을 역할 포함 전·중·후로 교체
- [ ] 개발자 모드 프리셋 제작 도구

### M7 인페인트·마무리 — "기록에서 부분 수정 후 비교"
- [ ] 인페인트 편집기(브러시·지우개·올가미, 16px 확장+페더), 레퍼런스 자동 제외
- [ ] 버전 비교, 레시피 비교
- [ ] 백업 zip(한글 파일명 UTF-8), JSON 내보내기·가져오기
- [ ] 기준값 보정 도구

---

## 3. 진행 기록

| 날짜 | 내용 |
|---|---|
| 2026-11-25 | 계획서 작성. 스킬 대조 11건 정리. 환경 확인 |
| 2026-11-25 | M0 코드 완료 (실제 유료 생성은 미검증), M1 완료. Rust 15 · TS 43 테스트 통과. 태그 원천 변경(대조 #12) |
| 2026-11-26 | `npm run tauri dev`로 앱 실행 확인: 창 뜸, SQLite 마이그레이션 적용(`%APPDATA%\app.naicomposer.desktop\composer.db`), 프런트 오류 없음. 프런트 오류를 개발 콘솔로 보내는 `frontend_log` 추가 |
| 2026-11-26 | 태그 원천을 V5 기준일(2026-06-01) 스냅샷으로 고정 (대조 #12). 선택지 `qipao` → `china dress`, 검사기에 "기준일 뒤 개명"·"기준일 뒤 새 태그" 판정 추가. tagcomplete CSV 제거. 색인 23,732개, TS 테스트 46개 |
| 2026-12-05 | M2 완료 (앱 SQLite 저장은 미확인). 캐릭터 빌더·HEX 색·체형·의상 세트·그림체 프리셋·PNG/WebP/txt 가져오기·스튜디오 복사본 연결. 외형 카탈로그 순서 정렬. TS 테스트 75개 |
| 2026-12-05 | M3 구현. 변형 3종 모의 요청 → SQLite 기록 3건 → 개별 레시피·시드 복원 확인. 장면 템플릿과 슬롯 편집 검증 |
| 2026-12-05 | M4 구현. V5 Precise Reference, 시트 후보 4장·채택·동기화, 칸 편집, crossUC. 실제 생성·청구는 미검증 |
| 2026-12-06 | 성인 선택지 약 150개와 2인 행위 역할(source#/target#/mutual#) 추가. 선택지 722개, TS 테스트 128개 |
| 2026-12-05 | M5 3D 편집·조립 연결. MPFB 성인 마네킹과 CC0 자세 5종, 구도·가림 판정과 V5 위치 좌표, 브라우저 WebGL 검증 |

---

## 4. 실행 방법

```
npm install            # 처음 한 번
npm run tauri dev      # 앱 실행 (개발)
npm test               # TS 단위 테스트
npm run tags           # 태그 데이터 다시 빌드 (V5 기준일 스냅샷 + refs/의 가장 최근 스냅샷으로 이후 변화 비교)
cd src-tauri && cargo test   # Rust 단위 테스트
```
Rust 빌드 출력 위치는 `src-tauri/.cargo/config.toml`에서 정한다. PC마다 경로가 달라 git에 올리지 않고, 예시는 `config.toml.example`에 있다. 이 PC는 `%LOCALAPPDATA%\nai-composer-target`(OneDrive 동기화 밖)을 쓴다.
