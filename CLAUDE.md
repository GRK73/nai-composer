# CLAUDE.md — NAI Composer 작업 지침

> 이 파일은 이 프로젝트를 이어받는 AI 작업자(Claude)용 요약이다. 결정 사항, 화면 구조, 생성 흐름, 지켜야 할 규칙을 짧게 모았다.
> 세부 명세는 `nai-composer-spec.md`(v0.6), 참고 레포는 `refs/README.md`, 화면 시안은 디자인 캔버스 v2 페이지
> (https://claude.ai/artifact/YYAee6eRDY6YYqxAsnxAkT#page-v2)에 있다. 셋이 이 파일과 다르면 **이 파일과 명세서의 최신 결정을 따른다.**
> 기준일: 2026-11-25. 사용자는 한국어로 소통한다. UI 문구도 한국어.

---

## 1. 한 줄 요약

NovelAI Diffusion **V5 Full 전용** 데스크톱 앱. 사용자가 프롬프트를 직접 쓰지 않고 **선택지를 클릭**해서 캐릭터·그림체·장면 재료를 만들고, 장면마다 **슬롯으로 조합(씬 레시피)** 하면 앱이 **규칙 엔진으로 V5 요청을 조립**해서 **API로 직접 생성**한다. 자세·구도는 **프리셋 + 3D 마네킹**으로 잡고, 카메라·관절 상태를 태그·문장·위치 좌표로 변환한다.

---

## 2. 확정된 결정 (다시 제안하지 말 것)

| 주제 | 결정 | 거절된 대안 |
|---|---|---|
| 플랫폼 | 데스크톱, **Tauri 2** (Rust 백엔드 + React/TS 프런트) | 웹앱, (Electron은 차선) |
| 모델 | **`nai-diffusion-5-full` 하나만** | Curated, Medium, V4.5 |
| 생성 | 앱에서 NAI API 직접 호출 + 프롬프트 복사 | 복사만 |
| 성인 콘텐츠 | 전부 포함. **각 분류 안의 하위 그룹**(의상 › 착용 상태 › 성인, 자세 › 2인 체위 등). 행위·상태만 독립 카테고리 | 전역 수위 필터, 별도 성인 탭 |
| 작가 태그 | **허용, 경고 없음.** V5에서 새로 맞춘 조합은 잘 고정됨. V4.5에서 온 그림체는 원본 모델명만 표시 | 작가 태그 경고 |
| 인원 | **서로 다른 캐릭터 최대 2명.** 같은 캐릭터를 여러 칸에 그리는 시트형 템플릿(레퍼런스·표정 시트)만 반복 배치 예외 | 3인 이상, 4컷 만화(보류) |
| 3D | CC0 **일반 성인 남녀 2종**만. 캐릭터별 **키 배율**만 반영. 구도·자세·배치·가림 판정용 | 체형 셰이프키 연동, Teen 비율 모델 |
| 체형 | 캐릭터 템플릿의 **태그로만** 표현 | 3D 연동 |
| 키 | **키 태그 단계가 3D 배율을 정함.** 여: `petite` / 없음 / `tall female`, 남: 문장 / 없음 / `tall`. 배율 0.90 / 1.00 / 1.10 + 단계 안에서만 3D 미세 조정. 2인 키 비율 ≥1.12 `height difference`, ≥1.35 `size difference` | 배율이 태그를 정하는 방식 |
| 레퍼런스 종류 저장 | API 기본 문자열(`character`·`character&style`·`style`·`costume`) + `preferSameOutfit?`. `_mainoutfit`·`_anyoutfit`은 보낼 때만 생성 (SDStudio 방식) | `outfit` 같은 자체 이름 |
| 태그 원천 | **V5 학습 시기 Danbooru 스냅샷(2026-06-01) 고정.** 내보내는 이름은 이 날짜 기준(`china dress`, `qipao` 아님). 이후 개명은 별칭, 이후 새 태그는 경고 | tagcomplete CSV(2025-01, 너무 오래됨), 최신 Danbooru 따라가기 |
| 자세 입력 | **기본 자세·2인 체위 프리셋이 메인.** 3D는 각도·배치·미세 조정 | 사진 → 자세 추출 |
| 이미지 형식 | PNG / WebP 선택, 기본 PNG | — |
| 인페인트 | 포함 (V5 Full 인페인트, 레퍼런스 없이) | V4.5 인페인트 예외 허용 |
| 장면 템플릿 | 사용자가 **직접 만들기·편집·복제·삭제**. 기본 제공은 숨기기만 | 고정 템플릿만 |
| 계정 | 하나만. **여러 계정 동시 생성 금지** | SDStudio식 부스트 모드 |

사용자는 구상 단계에서 "아이디어를 말하면 평가·정리·방향 추천"을 원한다. 요청 없이 구현을 시작하지 말 것.

---

## 3. 용어

| 용어 | 뜻 |
|---|---|
| 캐릭터 템플릿 | 외형 + 체형 + 기본 의상 + 레퍼런스 + 캐릭터 UC + 팔레트 + 메모 + 3D 모델(남/여) + 키 배율 |
| 그림체 프리셋 | 스타일·작가 태그 + UC + Style Reference + 생성 설정 |
| 씬 레시피 | 한 장면의 설계도. 슬롯을 순서대로 쌓은 것 + 3D 장면 + 변형 계획 |
| 슬롯 | 레시피의 한 칸. 종류: 그림체 / 캐릭터 N / 장면 / 구도·자세 / 의상 / 표정 / 텍스트 |
| 장면 템플릿 | 캐릭터·그림체 자리를 **빈 자리(placeholder)** 로 둔 레시피. 고르면 빈 자리를 채운 **새 레시피(복사본)** 가 생김 |
| 조립 파이프라인 | 레시피 → V5 API 요청으로 바꾸는 순수 함수 7단계 |
| 변형 생성 | 잠그지 않은 슬롯 축을 곱해 여러 장 생성 (예: 표정 3 × 시드 2 = 6장) |
| C1, C2 | 장면 속 캐릭터 1, 2 |

---

## 4. 생성 흐름 (데이터가 지나가는 길)

```
[캐릭터 템플릿]──┐
[그림체 프리셋]──┼──▶ [씬 레시피(스튜디오 슬롯)] ──▶ assemble() ──▶ [생성 큐] ──▶ NAI API ──▶ [결과 PNG/WebP]
[장면 재료·3D]───┘           ▲                     (7단계)       (Rust, 순차)                    │
                             └──── 보관함: 기록마다 레시피 스냅샷 저장 → "레시피로 다시 열기" / 인페인트 ◀─┘
[장면 템플릿] ──(빈 자리 채우기)──▶ 새 씬 레시피
```

### 4.1 조립 파이프라인 `assemble(recipe, templates, presets, scene3d)`
각 단계는 순수 함수. 결과에 **출처 슬롯과 변경 이유 로그**를 남긴다 (결과 패널이 쓴다).

1. **collect** — 슬롯에서 태그 후보 수집 (출처 슬롯·캐릭터·가중치 포함)
2. **derive3d** — 3D 판정(구도·자세·접촉·위치) 병합, 사용자 핀/삭제 반영
3. **visibility** — 캐릭터별로 프레임 밖 부위 태그 **제외**(삭제 아님). 부위가 여럿이면 하나라도 보이면 유지. 뒤에서 보면 `facing:"front"` 태그 제외하되 `identity:"high"`(머리색·눈색·체형)는 유지. `pinned`는 항상 유지
4. **conflicts** — 충돌 경고만 (자동 해결 안 함)
5. **crossUC** — 각 캐릭터 UC에 다른 캐릭터의 **보이는** 외형·체형·의상 태그 중 **자기에게 없는 것만**(차집합) 추가. 자세·행위·표정·상호작용·착용 상태는 제외. 색 아이템은 **색+아이템 단위**(`red neckerchief`O, `neckerchief`X). 체형은 반대 단계. 우선순위: 잘 옮겨 붙는 작은 액세서리(×1.5) → 머리·눈색(×1.3) → 체형 → 의상. 캐릭터당 최대 12개
6. **budget** — 토큰 예산(V5 Full ≈ 1,471, Base+전 캐릭터 합) 초과 시 낮은 우선순위부터 정리. 정체성 태그는 경고만
7. **emit** — Base / 캐릭터 프롬프트 / UC / 캐릭터 UC / 위치 / 레퍼런스 / 설정 → 요청 객체
   - Base 순서: 인원수 → 구도 → 장면 → 공통 행위 → 그림체 → 문장
   - 캐릭터 순서: `girl|boy|other` → 외형 → 체형 → 의상 → 자세 → 역할(`source#/target#/mutual#`) → 표정 → 문장
   - 의상을 덮어쓴 캐릭터는 레퍼런스를 옷 따르기 끔(`preferSameOutfit=false` → `character&style_anyoutfit` / `character`)으로
   - 프롬프트 순서는 **슬롯 순서가 아니라 이 규칙**이 정함. 예외: 3D 위치가 없으면 캐릭터 슬롯 순서 = C1·C2 순서
   - 텍스트 슬롯이 켜져 있고 Quality Tags가 켜져 있으면 그 요청에서만 Quality Tags 끔 + 결과 패널 안내 한 줄 (확인 창 없음)
   - 시트형 템플릿(`sheetLayout`)은 3D·crossUC·프레임 판정을 건너뛰고, 칸별 `addTags`로 앞/뒤 규칙만 적용

### 4.2 프롬프트 작성 원칙 (V5)
- 태그로 압축되는 것은 태그, **관계·좌우·배치·사선 각도처럼 문법이 필요한 것만 문장**
- 문장은 한 문장에 관계 하나, 다인원이면 대명사 대신 "the red-haired girl" 식으로
- 태그는 태그 DB(Danbooru 기반)에 있는 것만. 폐지·이름 바뀐 태그는 자동 교체 (예: `three quarter view` 폐지 → 문장, `hand on hip` → `hand on own hip`, `eyes closed` → `closed eyes`)
- HEX 색 → 가장 가까운 기본 색 태그 + 밝기·채도 차이는 문장 (예: `#760C0C` → `red hair` + "Her hair is a deep, dark wine red.")

---

## 5. NAI API 사실 (검증된 것만)

- `POST https://image.novelai.net/ai/generate-image`, `Authorization: Bearer pst-...`
- **multipart/form-data**: `request` 파트(JSON) + 이미지 파트(`image`, `mask`, `director_ref_0`…). 응답은 zip 안의 이미지
- 봉투: `{action:"generate"|"infill", model, input, use_new_shared_trial:true, parameters}`
- V5: `params_version: 4`, 위치는 격자 없이 자유 좌표(`centers` x,y 0~1, 어깨 기준), `use_coords:true`
- 기본 설정(NAI 웹 기준): steps 23, scale 7.0, `k_euler_ancestral` + `karras`, `deliberate_euler_ancestral_bug:false`, `prefer_brownian:true`
- 인페인트: `action:"infill"`, `model:"nai-diffusion-5-full-inpainting"`, 마스크 흰색 = 다시 그림. **레퍼런스 같이 못 씀**
- 투명 배경: `straight_alpha`, `tag_hint_transparent_background`
- 계정: `GET /user/subscription` → Anlas, `usage{percent, purchasedPercent, isNegative, timeUntilNextPercent}` (Opus V5 주간 할당량)

### 5.1 V5 Precise Reference (2026-11-24 출시)
| 항목 | 값 |
|---|---|
| `base_caption` | `character`(옷 따르기 기본 끔) · `character_mainoutfit`(켬) · `character&style`(기본 켬) · `character&style_anyoutfit`(끔) · `style` · **`costume`(Outfit Reference)** |
| Fidelity | 없음 → `director_reference_secondary_strength_values` 항상 0 |
| Strength | 0 ~ 5.0 |
| 이미지 맞춤 | 약 1MP 버킷 97개(높이 1024~4096, 64 간격, 폭 = 1MP 이하 최대 64배수, 회전 포함) 중 **로그 비율 최근접**, cover-fit + 중앙 크롭, 알파 유지 |
| 개수·비용 | 최대 16장, 장당 +5 Anlas |
| 전송 | `director_reference_images_cached: [{cache_secret_key, data:"director_ref_N"}]`. 서버가 `INVALID_CACHE_KEYS`(400)면 원본 재전송 |

출처: 공식 저널 + Marinara 커밋 + SDStudio `naiReference.ts`. **실제 유료 요청으로는 아직 미검증** → 첫 생성 때 1장으로 확인.

### 5.2 메타데이터
- PNG: `tEXt`/`zTXt`/`iTXt` 청크 → 없으면 알파 채널 stealth(`stealth_pngcomp`)
- WebP: RIFF `EXIF` 청크 → `UserComment` JSON
- 구현은 `refs/shiza2xx__nai-prompt-studio/src/image-metadata.ts` 이식

### 5.3 큐 규칙 (반드시)
- **한 번에 한 요청, 순차.** 병렬 금지
- **모든 호출 사이 6~17초 랜덤 대기**(소수점까지 랜덤, 고정값 금지). 재시도·인페인트·계정 조회 포함
- 400 중단·사유 표시 / 401 토큰 재입력 / **402 큐 전체 정지** / 429·5xx 대기(15초×시도) 후 최대 4회
- 사용자가 넣은 작업만 실행. 무인 반복·자동 순회 없음
- Opus 무료 조건: ≤ 1,048,576픽셀 + ≤ 28 steps + 1장. 레퍼런스 비용은 별도

---

## 6. 화면 구조 (v2 시안 기준)

전역 상단 바: `NAI Composer | 스튜디오 · 캐릭터 · 보관함 · 흐름 보기 | Opus 72% · Anlas 8,410`
(수위 필터 없음. 성인 내용이 든 슬롯·레시피에는 `rating:"r18"`에서 계산한 "성인" 배지만 자동 표시)

### 6.1 스튜디오 (메인 작업 화면)
```
┌ 레시피 (왼쪽) ────────┬ 슬롯 편집 (가운데) ─────────────────┬ 조립된 결과 (오른쪽) ─────────┐
│ 방과 후 교실 [저장]   │ (선택한 슬롯에 따라 내용이 바뀜)     │ 토큰 486 / 1471               │
│ [템플릿으로 저장]     │                                       │ Base                          │
│ ■ 그림체              │ 예) 구도·자세 슬롯:                   │  ■ 2girls, cowboy shot, ...   │
│ ■ 캐릭터 1 · 유나     │  ┌ 3D 뷰포트 ─────────┐ ┌ 자세 목록 ┐ │  ■ classroom, sunset, ...     │
│ ■ 캐릭터 2 · 세라     │  │ 마네킹 2 + 프레임  │ │ 검색      │ │ 캐릭터 1 · 유나               │
│ ■ 장면 · 배경·조명    │  │ 판독 칩:           │ │ 1인 / 2인 │ │  ■ girl, short hair, ...      │
│ ■ 구도·자세 [성인] ◀  │  │ from below 등      │ │ ▾ 2인 상호작용 │ ■ target#hug from behind │
│ ■ 의상 [성인]         │  └────────────────────┘ │ ▸ 2인 체위[성인]│ 캐릭터 2 · 세라          │
│ ■ 표정 (변형 3종)     │  [역할 배정] [V5 위치 좌표]           │ 자동 첨부 레퍼런스 · 변형 · 비용 │
│ ■ 텍스트·말풍선       │                                       │ [복사] [1장 시험] [변형 N장]  │
└───────────────────────┴───────────────────────────────────────┴───────────────────────────────┘
```
- 슬롯 색(■)은 결과 패널의 줄 색과 같음 → 줄을 누르면 해당 슬롯으로 이동. 색: 그림체 보라 · 캐릭터1 파랑 · 캐릭터2 청록 · 장면 노랑 · 구도·자세 주황 · 의상 초록 · 표정 분홍 · 텍스트 회색
- 제외된 태그는 결과 패널에 흐리게 + 이유("프레임 밖")
- 슬롯: 드래그로 순서 변경, 켜기/끄기, 잠금(변형 생성 때 고정)
- **의상 슬롯 편집:** 캐릭터 탭 → 시작점(템플릿 기본 의상 / 착장 세트 / 비우기) → 착용 상태(일반 줄 / 성인 줄) → 부위별 구성(상의·칼라·하의·다리·신발·허리 …, 팔레트 색) → Outfit Reference 드롭존. 이 장면에서 바꾼 부분만 저장

### 6.2 캐릭터 빌더
```
┌ 단계 (왼쪽) ─────┬ 현재 단계 편집 (가운데) ───────────────┬ 캐릭터 템플릿 미리보기 (오른쪽) ┐
│ 1 외형 ✓         │ 예) 4 레퍼런스:                         │ 썸네일 · 이름 · 팔레트 4색       │
│ 2 체형 ✓         │  외형+체형+기본 의상으로 시트 4장 생성  │ 3D 모델: 여성 · 키 배율 1.00     │
│ 3 기본 의상 ✓    │  [시트A][시트B✓][시트C][+다시 4장]      │ 외형 / 체형 / 기본 의상 / 캐릭터 UC │
│ 4 레퍼런스 ◀     │  종류 · 강도(0~5) · 옷 따르기           │ 레퍼런스 설정 요약               │
│ 5 캐릭터 UC      │  추가 레퍼런스(얼굴 크롭, Outfit)        │ [템플릿 저장] [스튜디오에 추가]  │
│ 6 메모·성격·말투 │                                          │                                  │
└──────────────────┴─────────────────────────────────────────┴──────────────────────────────────┘
```
- 외형: 카테고리 탭 + 초성 검색 + 칩. 머리색은 HEX 입력 → 태그 + 보충 문장 미리보기
- 체형: 프리셋 카드(실루엣 그림) + 단계 슬라이더(사이 값은 가중치). 3D와 연동 없음
- 1~3을 수정하면 레퍼런스와 어긋났다고 알리고 시트 재생성을 제안 (`refSyncHash`)

### 6.3 보관함
섹션 순서: 검색 → 캐릭터 템플릿 → 씬 레시피 → **장면 템플릿**(내 템플릿: 사용·편집·복제·삭제 / 기본 제공: 사용·복제해서 수정·숨기기) → 그림체 프리셋 → 생성 기록(레시피로 다시 열기 · 인페인트 · 두 장 비교)

### 6.4 아직 시안이 없는 화면 (명세만 있음)
- **인페인트 편집기:** 기록에서 진입, 원본 레시피·시드 자동 로드, 고칠 슬롯 선택, 브러시·지우개·올가미, 전송 시 마스크 16px 확장 + 페더, 원본→1→2 비교
- **설정:** 토큰(키체인), 기본 생성 설정·크기 프리셋, 이미지 형식, 저장 폴더, 변형 상한, 판정 기준값, 보정 도구
- **장면 템플릿 편집기:** 슬롯마다 고정 / 빈 자리 선택, 빈 자리 안내 문구. "시트형" 선택 시 칸 추가·이동·칸별 추가 태그

---

## 7. 3D → 프롬프트 규칙 (핵심 알고리즘)

### 7.1 카메라 (캐릭터 기준 좌표, 2인이면 두 사람 중심·평균 방향)
| 측정 | 규칙 (시작값, 보정 대상) |
|---|---|
| 상하 θ | > +15° `from above`, < −15° `from below`, 크면 가중치 1.1~1.4 |
| 방향 φ (0~180°) | 0~22.5 정면 · 22.5~67.5 앞 사선(문장) · 67.5~112.5 `from side` · 112.5~157.5 `from behind`+문장 · 157.5~180 `from behind` |
| 샷 크기 | 프레임 안 가장 아래 관절: 눈·코 `close-up` / 쇄골 `portrait` / 허리 `upper body` / 무릎 `cowboy shot` / 발 `full body` / 인물 < 프레임 40% `wide shot` |
| 잘림 | `head out of frame`, `feet out of frame` |
| 롤 | ≥ 10° `dutch angle` |
| 시선 | 머리 방향 vs 카메라 ≤ 20° `looking at viewer`; 몸은 뒤·머리는 앞 → `from behind` + `looking back` |
| POV | 카메라를 캐릭터 머리에 부착 → `pov`, `pov hands` + 얼굴 숨김(`faceless male` 등 + UC) |
- 경계 ±5° 히스테리시스, 확신도 < 0.6이면 후보 2개 제시, 사용자 핀은 3D 변경에도 유지

### 7.2 자세
1. **프리셋 우선** — 프리셋이 태그·문장을 직접 가짐. 관절을 조금 바꿔도 프리셋과 가까우면 유지
2. **규칙 판정** — 골반 높이·몸통 기울기·손 위치 등으로 `standing/sitting/kneeling/...`, `arms up/hand on own hip/...` (명세 5.4.3 표)
3. **문장 보충** — 좌우·접촉 대상. 좌우는 캐릭터 기준

### 7.3 2인
- 부위별 캡슐 충돌체로 접촉 → 상호작용 태그, 손 뻗은 쪽 `source#`, 받는 쪽 `target#`, 대칭 `mutual#`
- 어깨 중점 투영 → V5 위치 좌표, 프롬프트 순서는 화면 왼→오
- **2인 체위는 프리셋이 핵심 태그를 직접 가짐**(관절 판정으로 추측하지 않음). 태그 신뢰도는 사용량으로 표시: 강함(`sex from behind`, `girl on top`, `cowgirl position`, `missionary`, `doggystyle`, `standing sex`) / 보통(수천 건) / 약함(`standing missionary`, `lotus position` → 강한 태그 조합 + 문장)
- 프리셋마다 추천 앵글 3~5개. 밖이면 경고만

---

## 8. 데이터 모델 핵심

- **`TagEntry`** (모든 자동 기능의 근거): `tag, nameKo, aliases, chosung, category, subcategory, group, rating("all"|"r18"), postCount, regions[], facing, identity, leakProne, colorable, conflicts[], sentence?`
  - 분류별 기본값으로 채우고 예외만 수정. 사용량 < 1,000은 기본 숨김
- `CharacterTemplate`, `StylePreset`, `SceneRecipe{schemaVersion, slots[], scene3d? | sheetLayout?, settingsOverride?, variation}`, `SceneTemplate{recipe, placeholders[], builtIn, hidden}`, `PosePreset{baseTags, roles[A,B]{poseTags, roleTags, sentence, skeleton}, contacts, recommendedCameras, variants, anchorReliability, verified}`, `GenerationJob`, `HistoryItem{recipeSnapshot, assembled, seed, parentId}`
- **슬롯** = `SlotBase{id, enabled, locked}` + 종류별 내용. 종류별 개수: 그림체 1 · 캐릭터 최대 2 · 나머지 각 1. 의상·표정·변형 축은 템플릿 id가 아니라 `CharIndex`(1|2)로 캐릭터를 가리킴. 구도 슬롯은 3D 판정 결과를 저장하지 않고 사용자 결정(핀·삭제·후보 선택)만 저장
- 레시피는 템플릿의 **복사본** → 캐릭터·그림체 슬롯은 `Snapshot{sourceId, sourceUpdatedAt, data}`를 담음. 템플릿 삭제가 레시피·기록을 깨지 않음. 원본이 수정되면 "반영 / 그대로" 표시
- 장면 템플릿의 빈 자리는 `Placeholder{placeholder}`. 레시피에 빈 자리가 남으면 저장·생성 불가
- 스냅샷 JSON에는 `schemaVersion` + 마이그레이션 함수

---

## 9. 코드 구조와 원칙

```
src-tauri/  api · queue · secrets(keyring) · storage · commands.rs
src/core/   tagdb · color · assemble · geometry · sentence · cost   ← 순수 TS, React/three import 금지, 단위 테스트 필수
src/three/  씬·모델 로딩·IK(CCDIKSolver)·포즈 적용
src/features/ studio · character · vault · inpaint · settings
src/data/   태그 DB · 자세 프리셋 · 색 테이블 (JSON)
```
- **토큰은 Rust 밖으로 나가지 않는다.** 프런트는 명령(`enqueue_jobs` 등)만 보냄. 로그·파일에 토큰 금지
- 판정 엔진 입력은 `{joints(월드 좌표), camera{position, quaternion, fov, aspect}}` 같은 순수 데이터
- 자세 프리셋마다 "이 자세면 이 태그" 테스트로 회귀 방지
- 차용 코드: 파일 맨 위 출처 주석 + `THIRD_PARTY_NOTICES.md`에 MIT 전문

---

## 10. 차용할 참고 코드 (`refs/`, 전부 MIT)

| 용도 | 위치 |
|---|---|
| V5 레퍼런스 타입·버킷 | `refs/Dd154663__SDStudio/src/renderer/backends/genVendors/naiReference.ts` |
| V5 모델 능력값 | `…/genVendors/naiModelCapabilities.ts` |
| PNG/WebP 메타데이터 | `refs/shiza2xx__nai-prompt-studio/src/image-metadata.ts` |
| 태그 원천 | `refs/HDiffusion__historical-danbooru-tag-counts/danbooru-YYYY-MM-DD.csv` (Apache-2.0, `태그,타입,사용량,"별칭"`, 타입 0 일반 / 1 작가 / 3 작품 / 4 캐릭터 / 5 메타). **V5 기준일 2026-06-01** 파일이 기준, 최신 파일은 이후 개명·새 태그 판정용 |
| 초성 | `es-hangul` `getChoseong` |
| 뼈 이름 | `@pixiv/three-vrm` 휴머노이드 규칙 |
| 3D 조작 UX | `refs/ZhUyU1997__open-pose-editor` (관절 고리 회전, 왼드래그 궤도·오른드래그 이동) |
| 카메라 기준 시작값 | `refs/DooMokDdongGae__Chaessi-Preset/src/camera-input/model.js` |

**쓰면 안 되는 것:** NekoAI·HanaokaYuzu NovelAI-API(AGPL), mannequin.js(GPL), posex(라이선스 없음).
3D 모델 후보: Quaternius Universal Base Characters(CC0, Regular 비율만), MakeHuman(CC0).

---

## 11. 개발 순서

| 단계 | 내용 | 완료 기준 |
|---|---|---|
| M0 | Tauri 셸, SQLite, 키체인, NAI 1장 생성, 계정 조회 | 텍스트 프롬프트로 1장 |
| M1 | 태그 DB 1차, 검색(초성), 조립 1·4·7단계, 결과 패널 | 칩 선택만으로 조립·복사 |
| M2 | 캐릭터 빌더, HEX→색, 그림체 프리셋, PNG/WebP/txt 가져오기 | 템플릿 저장·재사용 |
| M3 | 스튜디오·슬롯, 큐, 기록·스냅샷, 변형 생성, 장면 템플릿 CRUD | 변형 생성 → 다시 열기 |
| M4 | V5 레퍼런스, 시트 템플릿, 어긋남 감지, crossUC | 2인 장면에서 섞임 없음 |
| M5 | 3D 모델, 카메라·자세 판정, visibility, 위치 좌표 | 카메라 이동 시 태그 즉시 반영 |
| M6 | 접촉·역할, 2인 프리셋 ~100개, POV, 성인 하위 그룹 채우기 | 프리셋 → 추천 앵글 생성 → 검증 |
| M7 | 인페인트 편집기, 비교, 백업, 기준값 보정 도구 | 부분 수정 후 비교 |

---

## 12. 미확인 (첫 실제 요청 때 확인)

1. V5 레퍼런스 실제 유료 요청 동작 (`costume`, `character_mainoutfit` 포함)
2. `image_format` 필드 이름·값
3. 인페인트 비용 규칙 (Opus 무료 조건 적용 여부)
4. V5 토큰 계산 방식 (한도 근처에서 측정)
5. 레퍼런스 시트 템플릿에 인원수 태그를 넣을지 (A/B 시험)
6. 카메라 기준값 (보정 격자 생성)
7. V5에서 서로 다른 캐릭터 레퍼런스 2장이 분리되는지
8. 선택한 CC0 모델이 극단 자세에서 버티는지

---

## 13. 하지 말 것

- 수위 필터·작가 태그 경고·사진→자세·체형 3D 연동·Curated/V4.5 지원을 다시 넣지 않는다 (2장)
- 병렬 요청, 고정 간격, 무인 반복, 다중 계정 생성
- 토큰 출력·저장·로그
- 템플릿을 참조로 연결 (항상 복사)
- 태그 DB에 없는 태그를 지어내기 / 외형을 장문 산문으로 쓰기
- 레퍼런스를 인페인트 요청에 싣기 (V5 미지원)
- AGPL·GPL·라이선스 없는 코드 복사
- 3D 모델에 Teen 비율 사용, 마네킹에 해부학적 디테일 추가
- 3인 이상 장면 지원 (시트형 반복 배치는 예외), 3D 배율로 키 태그를 거꾸로 정하기
- 레시피·기록에 템플릿 id만 넣고 내용을 복사하지 않기
