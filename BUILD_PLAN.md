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
| 12 | **태그 원천** | tagcomplete `danbooru.csv`가 1차 | 2026-09 Danbooru 스냅샷 기준 새 이름(`qipao`, `topless female`) | **[!] 명세와 다름.** tagcomplete CSV는 2025-01-03 이후 갱신이 없어 Danbooru 개명이 빠짐. 같은 형식의 HDiffusion 일일 스냅샷(Apache-2.0, 2026-11-25)을 1순위, tagcomplete를 2순위로 둠. 사용자 확인 필요 |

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
- [x] 태그 원천 가공 스크립트(`npm run tags`): 일반 태그 색인 25,388개(≥100), 작가 6,412개, 선택지 검증(없음·별칭·개명·폐지면 빌드 실패)
- [x] 태그 DB 1차: 선택지 503개 (외형 132 · 의상 177 · 장면 78 · 표정 58 · 자세 41 · 구도 17). 성인 항목은 각 분류 하위 그룹
- [x] 개명·폐지 대체표, 태그 검사기(별칭→정식, 개명, 폐지, 약한 태그, 비슷한 태그 제안)
- [x] 검색: 초성(`es-hangul`) + Fuse.js, 정렬 일치도 → 사용량, 슬롯이 받는 모든 분류에서 검색
- [x] `core/assemble`: 1 collect · 4 conflicts · 7 emit (로그·출처 포함), 가중치 함정 처리, 시트형 반복 배치, Quality Tags 규칙
- [x] 단위 테스트 (Vitest) 43개 통과
- [x] 결과 패널: 출처 슬롯 색·클릭 이동, 중복 흐리게, 토큰 막대(추정), 경고, 블록별·전체 복사, Opus 무료 조건 표시
- [x] 임시 화면: 칩 선택 → 조립 결과 → 복사 / 1장 시험 (브라우저 미리보기에서 조립 흐름 확인)
- [ ] 남은 것: 외형 안 정렬을 카탈로그 순서로(지금은 고른 순서), 태그 색인 지연 로딩(번들 1.2MB)

### M2 캐릭터·그림체 — "템플릿 저장 후 다른 장면에 재사용"
- [ ] 캐릭터 빌더 6단계 화면, 오른쪽 미리보기
- [ ] HEX → 색 태그 + 보충 문장 (OKLCH 거리)
- [ ] 체형 프리셋·단계 슬라이더(가중치), 키 3단계 (명세 5.1.3)
- [ ] 기본 의상·착장 세트
- [ ] 그림체 프리셋, 작가 자동완성
- [ ] PNG/WebP 메타데이터 읽기 (`image-metadata.ts` 이식), 그림체 txt 파싱
- [ ] 템플릿·프리셋 저장 (SQLite)

### M3 스튜디오 + 큐 — "표정 3종 변형 생성 → 기록에서 다시 열기"
- [ ] 슬롯 타입(명세 3.4), 스냅샷 복사, 원본 변경 알림
- [ ] 스튜디오 3단 화면, 슬롯 드래그·켜기·잠금
- [ ] 변형 생성(축 곱, 상한 20, 비용 표시)
- [ ] 생성 기록·레시피 스냅샷(`schemaVersion` + 마이그레이션)
- [ ] 장면 템플릿 CRUD, 기본 제공 숨기기, 빈 자리 채우기
- [ ] 보관함 화면

### M4 레퍼런스 — "시트 → 템플릿 → 2인 장면에서 섞임 없음"
- [ ] V5 버킷 리사이즈·크롭 (SDStudio 이식), 캐시 키 재전송
- [ ] 종류 변환 `toBaseCaption`/`parseBaseCaption` (명세 3.2 표)
- [ ] 시트형 템플릿(5.9.4) + 레퍼런스 시트 생성 흐름, `refSyncHash` 어긋남 감지
- [ ] 5단계 crossUC
- [!] 첫 유료 레퍼런스 요청 1장으로 종류 문자열 확인

### M5 3D 구도·자세 — "카메라를 움직이면 태그가 바로 바뀜"
- [ ] CC0 남녀 모델 선정·라이선스 기록, VRM 뼈 이름 매핑
- [ ] 3D 편집기 (open-pose-editor 방식 조작), 키 배율
- [ ] `core/geometry`: 카메라 판정, 자세 규칙 판정, 투영, 히스테리시스·후보·핀
- [ ] 1인 자세 프리셋, 3단계 visibility, 위치 좌표, 2인 키 차이 태그
- [ ] 프리셋별 회귀 테스트

### M6 2인·성인 — "프리셋 → 추천 앵글 생성 → 검증 표시"
- [ ] 캡슐 접촉 판정, 역할 배정·바꾸기, 시선
- [ ] 2인 프리셋 ~100개 + 상호작용·1인 프리셋, 추천 앵글
- [ ] POV, 성인 하위 그룹 채우기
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

---

## 4. 실행 방법

```
npm install            # 처음 한 번
npm run tauri dev      # 앱 실행 (개발)
npm test               # TS 단위 테스트
npm run tags           # 태그 데이터 다시 빌드 (refs/의 가장 최근 Danbooru 스냅샷 사용)
cd src-tauri && cargo test   # Rust 단위 테스트
```
Rust 빌드 출력 위치는 `src-tauri/.cargo/config.toml`에서 정한다. PC마다 경로가 달라 git에 올리지 않고, 예시는 `config.toml.example`에 있다. 이 PC는 `%LOCALAPPDATA%\nai-composer-target`(OneDrive 동기화 밖)을 쓴다.
