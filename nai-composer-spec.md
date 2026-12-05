# NAI Composer — 기능 명세 및 구현 설계

> NovelAI Diffusion V5 Full 전용 프롬프트 자동화 데스크톱 앱
> 문서 버전 0.6 · 2026-11-25 · 구상 단계 (구현 전)
> 0.6 변경: 태그 원천을 V5 기준일 스냅샷으로(4.1) · 인원 최대 2명 · 시트형 템플릿의 반복 배치 · 슬롯 타입 정리(공통 필드, 복사본 보관) · 키는 태그가 배율을 정함 · 레퍼런스 종류 저장 방식(SDStudio 방식) · 텍스트 슬롯과 Quality Tags 규칙
> 0.5 변경: 참고 구현 반영 (차용 계획, 카메라 기준값, 태그 원천, 메타데이터, 3D 조작 UX)

---

## 0. 확정된 결정 사항

| 항목 | 결정 |
|---|---|
| 형태 | 데스크톱 앱 (Tauri 2 권장) |
| 대상 모델 | **NovelAI Diffusion V5 Full 전용** (`nai-diffusion-5-full`). Curated·Medium·V4.5는 지원하지 않음 |
| 생성 방식 | 앱에서 NAI API로 직접 생성 (프롬프트 복사도 지원) |
| 성인 콘텐츠 | 전부 포함. 수위 필터나 별도 성인 탭 없이 **각 분류 안의 하위 그룹**으로 배치 (의상 → 착용 상태 성인 그룹, 자세 → 2인 체위 그룹 등). 어느 분류에도 안 맞는 행위·상태만 독립 카테고리 |
| 인원 | **한 장면에 서로 다른 캐릭터 최대 2명.** 3명 이상은 지원하지 않음. 같은 캐릭터를 여러 칸에 그리는 시트형 템플릿은 예외 규칙(5.9.4) |
| 3D 모델 | 일반 성인 남녀 2종(CC0)만 사용. 구도·자세 전용이며 체형은 표현하지 않음. 캐릭터별 **키 배율**만 반영 (배율은 키 태그 단계가 정함, 5.1.3) |
| 체형 | 캐릭터 템플릿의 태그로만 처리 (3D와 연동하지 않음) |
| 이미지 형식 | PNG / WebP 선택 (기본값 PNG) |
| 인페인트 | 포함 (V5 Full 인페인트) |
| 자세 입력 | **기본 자세·체위 프리셋이 중심**, 3D는 각도·배치·미세 조정용. 사진 → 자세 추출은 넣지 않음 |
| 참고 구현 | MIT 레포의 검증된 모듈을 차용하고 출처를 고지 (10장) |

---

## 1. 제품 개요

### 1.1 목적
NAI 프롬프트를 손으로 쓰지 않고 **선택지를 조합해서** 만든다. 캐릭터·그림체·장면 재료를 따로 만들어 두고, 장면마다 조합해서 하나의 결과물로 조립하고, 생성까지 앱 안에서 끝낸다.

### 1.2 핵심 개념

| 개념 | 설명 | 재사용 단위 |
|---|---|---|
| **캐릭터 템플릿** | 외형 + 체형 + 기본 의상 + 레퍼런스 + 캐릭터 UC + 팔레트 + 메모 | 여러 장면에 넣음 |
| **그림체 프리셋** | 스타일 태그 + UC + Style Reference + 생성 설정 | 여러 장면에 적용 |
| **씬 레시피** | 슬롯(그림체, 캐릭터 1~2, 장면, 구도·자세, 의상, 표정, 텍스트)을 쌓은 한 장면의 설계도 | 저장·복제·변형 |
| **장면 템플릿** | 캐릭터·그림체 자리를 비워 둔 레시피 틀. 기본 제공 + 사용자가 직접 만들고 저장·삭제 | 여러 캐릭터에 반복 사용 |
| **슬롯** | 레시피의 한 칸. 켜기/끄기, 잠금(변형 시 고정). 프롬프트 순서는 슬롯 순서가 아니라 조립 규칙(5.8 emit)이 정함 | — |
| **조립 파이프라인** | 레시피 → 최종 API 요청으로 바꾸는 규칙 엔진 | — |
| **생성 큐** | 요청을 하나씩 순서대로 보내는 실행기 | — |
| **보관함** | 캐릭터·레시피·그림체·생성 기록 저장소. 기록마다 레시피 스냅샷 포함 | — |

### 1.3 전체 흐름

```
[캐릭터 템플릿] ─┐
[그림체 프리셋] ─┼─▶ [씬 레시피 (스튜디오)] ─▶ [조립 파이프라인] ─▶ [생성 큐 · V5 API] ─▶ [결과 + 기록]
[장면 재료]     ─┘            ▲                                                                   │
                              └──────────── 레시피로 다시 열기 · 인페인트 ◀─────────────────────────┘
```

---

## 2. 기술 스택과 아키텍처

### 2.1 스택

| 계층 | 선택 | 이유 |
|---|---|---|
| 앱 셸 | **Tauri 2** | 가벼움(약 10MB대), Rust 백엔드에서 토큰·네트워크 처리, OS 키체인 연동 |
| UI | React + TypeScript + Vite | 생태계, 타입 안정성 |
| 상태 관리 | Zustand (+ immer) | 슬롯 단위 부분 갱신이 많음 |
| 3D | three.js + @react-three/fiber + drei | glTF 로딩, OrbitControls, TransformControls |
| IK | three.js `CCDIKSolver` | 손발 끌어서 자세 잡기 |
| 검색 | Fuse.js + `es-hangul`(초성 추출) | 한글·초성·영어·별칭 퍼지 검색 |
| 뼈대 표준 | `@pixiv/three-vrm`의 VRM 휴머노이드 뼈 이름 | 자세 프리셋을 모델과 무관하게 저장 |
| 저장소 | SQLite (`tauri-plugin-sql`) + 파일 폴더 | 메타데이터는 DB, 이미지는 파일 |
| 토큰 보관 | Rust `keyring` 크레이트 | OS 키체인에 NAI 토큰 저장, 프런트엔드에 노출 안 함 |
| HTTP | Rust `reqwest` (multipart) + `zip` | NAI 요청·응답 처리 |
| 테스트 | Vitest (규칙 엔진), Playwright (UI 일부) | 조립 엔진은 순수 함수라 단위 테스트 중심 |

Electron도 가능하지만 Tauri를 기본으로 한다. Linux WebView의 WebGL 안정성은 낮으므로 Windows·macOS를 1차 대상으로 한다.

### 2.2 모듈 구조

```
nai-composer/
├─ src-tauri/                 # Rust
│  ├─ api/                    # NAI 요청 빌드·전송·응답 해제
│  ├─ queue/                  # 순차 실행, 랜덤 간격, 재시도
│  ├─ secrets/                # 키체인 토큰
│  ├─ storage/                # 파일 저장, PNG/WebP 메타데이터 읽기
│  └─ commands.rs             # 프런트엔드에 노출하는 명령
├─ src/
│  ├─ core/                   # ★ UI와 무관한 순수 TS (테스트 대상)
│  │  ├─ tagdb/               # 태그 DB 로딩·검색·메타데이터
│  │  ├─ color/               # HEX → 색 태그 변환
│  │  ├─ assemble/            # 조립 파이프라인 단계들
│  │  ├─ geometry/            # 카메라·자세 판정, 투영, 접촉
│  │  ├─ sentence/            # 판정 결과 → 문장 생성
│  │  └─ cost/                # Anlas 비용 추정
│  ├─ three/                  # 3D 씬, 모델 로딩, IK, 포즈 적용
│  ├─ features/               # 화면별 (studio, character, vault, inpaint, settings)
│  ├─ store/                  # Zustand 스토어
│  └─ data/                   # 태그 DB, 자세 프리셋, 색 테이블 (JSON)
└─ assets/models/             # CC0 남녀 glTF
```

**원칙**
- `core/`는 three.js나 React를 import하지 않는다. 3D 판정도 "관절 좌표 배열 + 카메라 행렬 → 판정 결과"인 순수 함수로 만든다. 그래야 테스트와 기준값 조정이 쉽다.
- 토큰은 Rust 밖으로 나가지 않는다. 프런트엔드는 "생성해줘" 명령만 보낸다.

### 2.3 프런트엔드 ↔ 백엔드 명령

| 명령 | 입력 | 출력 |
|---|---|---|
| `set_token` / `clear_token` | 토큰 문자열 | 성공 여부 |
| `get_account` | — | 티어, Anlas 잔액, Opus V5 사용량 |
| `enqueue_jobs` | 조립된 요청 목록 | 작업 ID 목록 |
| `queue_control` | pause / resume / cancel | 상태 |
| `read_image_metadata` | 파일 경로 | 프롬프트·설정 JSON |
| 이벤트 `job_progress` | — | 작업 상태, 대기 시간, 결과 경로, 오류 |

---

## 3. 데이터 모델

### 3.1 태그 항목 (선택지 하나)

모든 자동 기능이 이 메타데이터에 의존한다. **가장 중요한 설계 투자 지점.**

```ts
interface TagEntry {
  id: string;                    // "outfit.top.serafuku"
  tag: string;                   // NAI에 보낼 태그 "serafuku"
  nameKo: string;                // "세일러복"
  aliases: string[];             // ["세라복", "sailor uniform"]
  chosung: string;               // "ㅅㅇㄹㅂ" (자동 생성)
  category: TagCategory;         // appearance | body | outfit | pose | camera | expression | scene | action | style | text
  subcategory: string;           // "상의", "헤어스타일" ...
  rating: "all" | "r18";         // 하위 그룹 자동 분류·보관함 배지용 (필터에는 쓰지 않음)
  group?: string;                // 분류 안의 하위 그룹 이름 ("착용 상태 · 성인", "2인 체위" 등)
  postCount: number;             // Danbooru 사용량 → 신뢰도 표시
  regions: BodyRegion[];         // 이 태그가 그려지는 부위 (안 보이면 제외 판정)
  facing: "front" | "back" | "any"; // 앞면에서만 보이는가
  identity: "high" | "mid" | "low"; // 정체성 중요도 (가림 처리, UC 우선순위)
  leakProne: boolean;            // 다른 캐릭터에 잘 옮겨 붙는가 (작은 액세서리 등)
  colorable: boolean;            // 색을 붙일 수 있는 아이템인가
  conflicts: string[];           // 같이 쓸 수 없는 항목 id
  implies?: string[];            // 자동으로 같이 붙는 태그
  sentence?: string;             // 태그만으로 부족할 때 붙일 문장 틀
  thumbnail?: string;
}

type BodyRegion = "hairTop" | "face" | "eyes" | "neck" | "chest" | "arms" | "hands"
  | "waist" | "hips" | "thighs" | "knees" | "calves" | "feet" | "back" | "wholeBody";
```

**분류별 기본값**으로 대부분을 자동 채우고 예외만 손으로 고친다.
예: `outfit/신발` → regions `[feet]`, identity `low`, colorable `true`.

### 3.2 캐릭터 템플릿

```ts
interface CharacterTemplate {
  id: string; name: string;
  model: "female" | "male";        // 3D 모델
  palette: { name: string; hex: string }[];
  appearance: SelectedTag[];       // 외형 선택 결과
  appearanceSentences: string[];   // 색 보충 문장 등
  body: {
    preset: string; sliders: Record<string, number>; tags: SelectedTag[];
    height: { step: "short" | "normal" | "tall"; fine: number }; // 키 단계(태그를 정함) + 3D 전용 미세 조정 (5.1.3)
  };
  baseOutfit: OutfitSet;
  characterUC: string[];           // 사용자가 직접 넣은 UC
  references: CharacterReference[];
  notes: { personality?: string; speech?: string };
  refSyncHash: string;             // 레퍼런스를 만든 시점의 외형·체형·의상 해시 (어긋남 감지)
}

interface SelectedTag { entryId: string; weight?: number; color?: string; pinned?: boolean }

interface CharacterReference {
  imagePath: string;
  kind: ReferenceKind;
  strength: number;                // 0 ~ 5.0
  preferSameOutfit?: boolean;      // V5 "Prefer same outfit". 없으면 종류별 기본값
}

// 저장값은 API의 기본 종류 문자열을 그대로 쓴다. 옷 따르기 변형(_mainoutfit, _anyoutfit)은 저장하지 않고 보낼 때만 만든다.
type ReferenceKind = "character" | "character&style" | "style" | "costume"; // costume = V5 Outfit Reference
```

**레퍼런스 종류 ↔ 요청 문자열** (SDStudio `naiReference.ts`와 같은 방식. Marinara·novelai-sdk도 기본 종류 문자열을 그대로 저장하고 옷 따르기는 별도 불리언으로 둔다)

| 저장값 `kind` | `preferSameOutfit` | 화면 토글 실효값 | 보내는 `base_caption` |
|---|---|---|---|
| `character` | 없음 / `false` | 끔 | `character` |
| `character` | `true` | 켬 | `character_mainoutfit` |
| `character&style` | 없음 / `true` | 켬 | `character&style` |
| `character&style` | `false` | 끔 | `character&style_anyoutfit` |
| `style` | (해당 없음) | — | `style` |
| `costume` | (해당 없음) | — | `costume` |

- 변환은 `core/api`의 순수 함수 두 개: `toBaseCaption(kind, preferSameOutfit)`, `parseBaseCaption(caption)` (가져온 이미지 메타데이터 읽기용, 모르는 값은 `character`)
- 화면은 `preferSameOutfit ?? 종류별 기본값`을 보여준다. 사용자가 토글을 건드리지 않으면 `undefined`로 남겨 기본값 변경에 따라감
- 의상 덮어쓰기(5.5)는 저장값을 바꾸지 않고, 조립 7단계에서 그 장면에 한해 `preferSameOutfit = false`로 보낸다

### 3.3 그림체 프리셋

```ts
interface StylePreset {
  id: string; name: string;
  tags: SelectedTag[];             // 매체·선·채색·연도 태그
  uc: string;
  styleRefs: { imagePath: string; strength: number }[];
  settings: GenSettings;
  sampleImages: string[];
}

interface GenSettings {
  width: number; height: number;   // 기본 832×1216
  steps: number;                   // 기본 23
  scale: number;                   // 기본 7.0 (NAI 웹 기본값)
  cfgRescale: number;
  sampler: "k_euler_ancestral" | string;
  noiseSchedule: "karras" | string;
  qualityTags: boolean;            // 기본 false
  ucPreset: "none" | "light" | "heavy" | "human";
  imageFormat: "png" | "webp";
}
```

### 3.4 씬 레시피

```ts
interface SceneRecipe {
  schemaVersion: number;
  id: string; name: string;
  fromTemplate?: string;           // 만든 장면 템플릿 이름 (기록용, 참조 아님)
  slots: Slot[];                   // 화면 표시 순서 (프롬프트 순서는 5.8 emit 규칙)
  scene3d?: Scene3D;               // 카메라·인물 배치·자세. 시트형이면 없음
  sheetLayout?: SheetLayout;       // 시트형 템플릿 전용 (5.9.4). scene3d와 동시에 있을 수 없음
  settingsOverride?: Partial<GenSettings>; // 그림체 프리셋 설정 대비 이 장면에서만 바꾼 값 (크기 등)
  variation?: VariationPlan;
}

type CharIndex = 1 | 2;            // C1, C2. 의상·표정·변형 축은 템플릿 id가 아니라 이 번호로 가리킨다

interface SlotBase {
  id: string;                      // 슬롯 고유 id (변형 축·결과 패널 출처 표시가 가리킴)
  enabled: boolean;                // 끄면 1단계 collect에서 건너뜀
  locked: boolean;                 // 변형 생성 때 이 슬롯은 축으로 쓰지 않음
}

type Slot = SlotBase & (
  | { type: "style";       source: Snapshot<StylePreset> | Placeholder }
  | { type: "character";   index: CharIndex; source: Snapshot<CharacterTemplate> | Placeholder }
  | { type: "scene";       tags: SelectedTag[]; sentences: string[] }
  | { type: "composition"; pins: string[]; removed: string[]; picks: Record<string, string> }
  | { type: "outfit";      perCharacter: Partial<Record<CharIndex, OutfitOverride>> }
  | { type: "expression";  perCharacter: Partial<Record<CharIndex, SelectedTag[]>> }
  | { type: "text";        bubbles: TextBubble[] }
);

interface Snapshot<T> {            // 템플릿·프리셋의 복사본. 원본을 지워도 레시피·기록이 깨지지 않음
  sourceId: string;
  sourceUpdatedAt: string;         // 원본이 이후 수정됐는지 비교용
  data: T;
}

interface Placeholder {            // 장면 템플릿 안에서만 쓰는 빈 자리
  placeholder: string;             // SceneTemplate.placeholders[].key
}

interface VariationPlan {
  axes: { slotId: string; character?: CharIndex; options: SelectedTag[][] }[];
  seeds: number[];                 // 시드 여러 개 → 곱으로 확장
}
```

**슬롯 규칙**
- 종류별 개수: 그림체 1 · 캐릭터 최대 2 · 나머지 각 1. 레시피에는 `Placeholder`가 남아 있으면 안 됨 (장면 템플릿에서 레시피를 만들 때 모두 채워야 저장·생성 가능)
- 모든 슬롯이 `enabled`·`locked`를 가진다. 캐릭터 슬롯을 끄면 그 캐릭터의 프롬프트 박스와 3D 마네킹, 그 캐릭터를 가리키는 의상·표정 항목이 함께 빠짐
- 구도·자세 슬롯은 3D 판정 결과(`derived`)를 저장하지 않고 매번 `scene3d`에서 다시 계산한다. 저장하는 것은 사용자 결정뿐: 핀(`pins`), 삭제(`removed`), 후보 2개 중 고른 것(`picks`, 5.4.5)
- 캐릭터·그림체 슬롯은 템플릿·프리셋을 **복사해서** 담는다. 원본이 나중에 수정되면(`sourceUpdatedAt`이 다르면) 슬롯에 "원본이 바뀌었어요 · 반영 / 그대로" 표시. 반영해도 이 장면의 의상·표정 덮어쓰기는 유지
- "성인" 배지는 저장하지 않고 슬롯 내용의 `rating`에서 계산
- 슬롯 순서는 화면 정리용. 예외로, 구도·자세 슬롯이 꺼져 3D 위치가 없을 때는 캐릭터 슬롯 순서가 C1·C2 프롬프트 순서가 됨
- 역할 바꾸기(6.3)는 자세 프리셋의 A/B 역할만 맞바꾸고 C1·C2 번호는 그대로 둔다 → 의상·표정·변형 축은 캐릭터를 따라감

### 3.5 자세 프리셋

```ts
interface PosePreset {
  id: string; nameKo: string; rating: "all" | "r18"; group: string; // "1인" | "2인 상호작용" | "2인 체위" …
  actors: 1 | 2;                   // 앱 전체가 최대 2명 (0장)
  family?: string;                 // 2인 체위 계열 이름
  baseTags: string[];              // Base Prompt에 들어갈 핵심 태그 (예: 행위·체위 이름)
  roles: {                         // 슬롯 A, B
    poseTags: string[];            // all fours, kneeling ...
    roleTags: string[];            // source#... / target#... / mutual#...
    sentence?: string;             // "{name} ..." 형식 문장 틀
    skeleton: BoneRotations;       // 표준 뼈대 이름 기준 회전값
    rootTransform: Transform;      // 두 사람의 상대 위치
  }[];
  contacts: { a: BodyRegion; b: BodyRegion }[];
  recommendedCameras: CameraPreset[];   // 이 자세가 잘 나오는 앵글 3~5개
  variants: { id: string; nameKo: string; addTags: string[]; skeletonDelta?: BoneRotations }[];
  anchorReliability: "strong" | "medium" | "weak"; // 핵심 태그의 postCount 기반
  verified: boolean;               // 시험 생성으로 검증됨
}
```

### 3.6 생성 작업과 기록

```ts
interface GenerationJob {
  id: string; recipeSnapshot: SceneRecipe; resolved: AssembledRequest;
  seed: number; kind: "generate" | "inpaint";
  inpaint?: { sourceImage: string; mask: string; strength: number };
  status: "queued" | "waiting" | "running" | "done" | "failed" | "cancelled";
  estimatedAnlas: number;
}

interface HistoryItem {
  id: string; jobId: string; imagePath: string; format: "png" | "webp";
  seed: number; recipeSnapshot: SceneRecipe; assembled: AssembledRequest;
  parentId?: string;               // 인페인트 원본
  anlasSpent?: number; createdAt: string;
}
```

### 3.7 저장 위치

```
<앱 데이터 폴더>/
├─ composer.db                 # 템플릿·프리셋·레시피·기록 메타데이터
├─ images/<yyyy-mm-dd>/<id>.png|webp
├─ references/<sha256>.png      # V5 버킷에 맞춘 레퍼런스 이미지
├─ masks/                      # 인페인트 마스크
└─ exports/                    # JSON 내보내기
```
- 레시피 스냅샷은 JSON 컬럼으로 저장한다. 나중에 스키마가 바뀌어도 열 수 있도록 `schemaVersion`을 넣고 마이그레이션 함수를 둔다.

---

## 4. 태그 데이터베이스

### 4.1 원천
- Danbooru 태그 목록(태그, 사용량, 별칭). 원천은 `HDiffusion/historical-danbooru-tag-counts`(Apache-2.0)의 일일 스냅샷 `danbooru-YYYY-MM-DD.csv`
  - 형식: `태그,타입,사용량,"별칭1,별칭2"` · 타입 0 일반 / 1 작가 / 3 작품 / 4 캐릭터 / 5 메타
  - 일반 태그(0)는 선택지 카탈로그 원천, **작가 태그(1)는 그림체 프리셋의 작가 자동완성**에 사용
  - **V5 기준일 고정:** 선택지 검증·색인·내보내는 태그 이름은 V5 학습 시기 스냅샷 하나를 따른다 (현재 2026-06-01, `src/data/tag-source.json`. SDStudio도 같은 날짜를 씀). 모델은 그 시점 이름을 배웠으므로, 최신 Danbooru 이름을 따라가지 않는다
  - **기준일 뒤 변화:** 가장 최근 스냅샷과 비교해 (1) 뒤에 바뀐 새 이름(예: 2026-07 말 `china dress` → `qipao`)은 별칭으로만 받아 V5 이름으로 바꾸고 (2) 뒤에 생긴 태그는 "모델이 모를 수 있음"으로 경고한다
  - 갱신: 새 NAI 모델이 나오면 기준일을 그 모델 학습 시기로 옮긴다. 애매한 태그는 NAI 태그 추천(`suggest-tags`)이나 1장 시험으로 확인
  - 쓰지 않는 원천: `a1111-sd-webui-tagcomplete`의 `danbooru.csv` (2025-01-03 이후 갱신 없음, 2025년 신발 태그 분리 등이 빠짐)
- NAI V5 전용 태그(`year 2025`, `has alpha`, 복잡도 태그 등)는 따로 목록을 관리한다.
- NAI가 이름을 바꾼 태그(`v` → `peace sign` 등)와 Danbooru에서 폐지된 태그(`three quarter view` 등)를 대체표로 관리한다.

### 4.2 만드는 과정
1. 원천에서 카테고리별 후보 추출 (예: `* hair`, `* skirt`)
2. **사용량 1,000건 미만은 기본 숨김.** 목록에 넣더라도 흐리게 표시
3. 한글 이름·별칭은 직접 입력 (작업량 대부분)
4. 분류별 기본 메타데이터 자동 적용 → 예외만 수정
5. 초성은 자동 생성

### 4.3 검사기 (앱 내장)
- 태그 입력 시 별칭 → 정식 태그, 이름 변경 → 새 이름, 폐지 태그 → 대체 태그로 자동 교체
- 목표 분량: 외형 300 · 의상 1,200 · 자세 300 · 장면 400 · 표정 120 · 행위·상태 150. 성인 항목은 각 분류 안의 하위 그룹으로 포함 (5.7)

### 4.4 검색
- 입력을 정규화 → 초성만 있으면 초성 인덱스(`es-hangul`의 `getChoseong`으로 미리 계산), 아니면 Fuse.js로 한글 이름·별칭·태그 동시 검색
- 정렬: 일치도 → 사용량
- 결과에 하위 그룹 이름을 같이 표시 (예: "탈의 · 의상 › 착용 상태 › 성인")

---

## 5. 기능 명세

### 5.1 캐릭터 빌더

**단계:** 외형 → 체형 → 기본 의상 → 레퍼런스 → 캐릭터 UC → 메모. 오른쪽에 "저장될 템플릿" 미리보기가 항상 보인다.

#### 5.1.1 외형
- 카테고리: 머리 길이, 헤어스타일, 앞머리, 머리색(단색·그라데이션·브릿지·이너컬러), 눈, 얼굴·나이대, 피부, 귀·뿔·꼬리, 얼굴 액세서리, 특징(점·흉터·문신)
- 칩 선택 → `SelectedTag`. 같은 하위 분류 안에서 배타 선택(머리 길이 등)과 복수 선택(액세서리)을 구분

#### 5.1.2 HEX → 색 태그 변환
NAI는 HEX를 이해하지 못하고, `crimson`·`burgundy` 같은 색 이름도 태그가 아니다.

알고리즘:
1. HEX → OKLCH(또는 HSL) 변환
2. 기본 색 테이블(머리색 기준 `black, brown, blonde, red, orange, pink, purple, blue, aqua, green, grey, white, silver` 등)과 거리 계산 → 가장 가까운 태그
3. 밝기·채도가 기본값과 크게 다르면 **문장 레이어에 보충 문장** 생성
   - 예: `#760C0C` → `red hair` + *"Her hair is a deep, dark wine red."*
4. 색 이름 사전(한국어·영어 형용사)을 따로 두고 밝기·채도 구간별로 수식어 선택: `deep`, `pale`, `vivid`, `dusty` …
5. 그라데이션·브릿지·이너컬러는 해당 태그(`gradient hair`, `streaked hair`, `colored inner hair`) + 두 번째 색 태그 + 문장

#### 5.1.3 체형 (태그만)
- 프리셋: 슬렌더(`narrow waist, skinny`), 육덕(`curvy, plump, thick thighs`), 건강미(`toned, abs`), 글래머(`large breasts, wide hips`), 아담(`petite`), 근육질(`muscular female`)
- 슬라이더는 **단계 + 가중치**
  - 가슴 6단계: `flat chest / small / medium / large / huge / gigantic breasts`
  - 칸 사이 값 → 가까운 단계 태그 + 가중치 (예: 3.5 → `1.2::large breasts::`)
  - 키: 3단계. **태그가 정하고 3D 배율은 따라감** (아래 표)
- 키를 뺀 체형은 3D와 연동하지 않음. 프리셋 카드에는 실루엣 일러스트만
- 아담 프리셋은 `petite`를 직접 넣지 않고 키 단계를 "작음"으로 바꾼다 (태그 중복 방지)

**키 단계** (Danbooru 사용량은 2026-11-25 스냅샷 기준. V5 기준일 2026-06-01에서도 모두 정식 태그)

| 단계 | 여성 모델 | 남성 모델 | 3D 배율 기본값 | 미세 조정 범위 |
|---|---|---|---|---|
| 작음 | `petite` (18,860) | 태그 없음 + 문장 *"He is short for a man."* (`short male`은 59건이라 쓰지 않음) | 0.90 | 0.86 ~ 0.94 |
| 보통 | 태그 없음 | 태그 없음 | 1.00 | 0.96 ~ 1.04 |
| 큼 | `tall female` (3,516) | `tall` (1,665. `tall male`은 151건이라 쓰지 않음) | 1.10 | 1.06 ~ 1.14 |

- 미세 조정(`height.fine`)은 **3D 전용**이고 태그를 바꾸지 않는다. 범위를 넘기려면 단계를 바꿔야 함 → 태그와 3D가 서로 어긋날 일이 없음
- 2인 장면의 키 차이 태그는 3D에서 계산해 Base에 넣는다. 실제 키 비율 = (모델 기본 키 × 배율)의 큰 쪽 ÷ 작은 쪽
  - ≥ 1.12 → `height difference` (30,137) + 문장 *"The red-haired girl is a head taller than the boy."*
  - ≥ 1.35 → `size difference` (21,762) 추가
  - 기준값은 보정 대상. 남녀 모델의 기본 키 차이(약 7%)만으로는 태그가 붙지 않도록 시작값을 잡음
- `giant`·`giantess`·`minigirl`·`chibi`처럼 배율 범위를 벗어나는 크기 태그는 키 단계에 넣지 않고 일반 태그로만 선택 가능

#### 5.1.4 기본 의상
- 의상 라이브러리에서 부위별로 선택 → `OutfitSet`
- 착장 세트 여러 개 저장 가능 (교복, 사복, 잠옷 …)

#### 5.1.5 레퍼런스
- **시트 생성:** 레퍼런스 시트 템플릿(5.9)에 외형·체형·기본 의상 프롬프트를 그대로 넣어 4장 생성 → 하나 선택
- 설정: 종류(`character&style` / `character`), 강도(0~5, 기본 1.0), 옷 따르기(종류별 기본값: `character&style` 켬, `character` 끔. 저장 방식은 3.2)
- 추가 레퍼런스: 얼굴 클로즈업(강도 0.7 권장), Outfit Reference(기본 의상 이미지)
- **어긋남 감지:** 외형·체형·의상을 수정하면 `refSyncHash`와 비교해서 "레퍼런스와 달라졌어요. 시트를 다시 만들까요?" 표시
- 시트를 레퍼런스로 쓰는 장면에는 UC에 `multiple views, reference sheet` 자동 추가

#### 5.1.6 캐릭터 UC
- 사용자 직접 입력 + 자동 생성분(5.8의 4단계)은 별도 표시

---

### 5.2 그림체 프리셋
- 구성: 스타일 태그, UC, Style Reference(여러 장, 강도 0~5), 생성 설정, 샘플 이미지
- **가져오기**
  - NAI PNG·WebP 끌어다 놓기 → 메타데이터에서 프롬프트·UC·설정·시드·모델 추출. 읽는 위치는 `nai-prompt-studio`(MIT) `image-metadata.ts`와 같게
    - PNG: `tEXt`/`zTXt`/`iTXt` 청크 → 없으면 알파 채널 stealth 데이터(`stealth_pngcomp`)
    - WebP: RIFF의 `EXIF` 청크 → `UserComment`의 JSON
  - 그림체 txt: `태그 / 빈 줄 / UC / UC 전문 / 빈 줄 / 설정` 형식. `\n\s*UC\s*\n`으로 나누고, 여러 줄 태그는 줄 끝 쉼표를 떼고 `, `로 연결. 오탈자는 고치지 않음
  - 그 이미지를 Style Reference로 같이 등록하는 옵션
- 작가 태그 입력 칸은 태그 DB의 작가 타입으로 자동완성 (사용량 표시)
- 작가 태그는 그대로 사용 가능 (경고 없음). V5에서 새로 맞춘 조합은 꽤 고정되지만, V4.5에서 쓰던 조합은 V5에서 다르게 나올 수 있으므로 PNG 가져오기 때 메타데이터의 원본 모델명을 함께 저장해 표시
- 테스트 1장 생성 버튼

---

### 5.3 스튜디오 (씬 레시피)

**화면 구성:** 왼쪽 레시피(슬롯 목록) · 가운데 선택한 슬롯 편집 · 오른쪽 조립된 결과

#### 5.3.1 슬롯
| 슬롯 | 내용 | 비고 |
|---|---|---|
| 그림체 | 프리셋 선택 | 1개 |
| 캐릭터 1·2 | 템플릿 복사본. 외형·체형은 잠금 상태로 가져옴 | **최대 2** |
| 장면 | 배경, 시간대, 날씨, 조명, 분위기 | |
| 구도·자세 | 3D 편집기 (5.4) | 결과는 자동 판정 태그 |
| 의상 | 캐릭터별 기본 의상 + 이 장면 덮어쓰기 (5.5) | |
| 표정·감정 | 캐릭터별 | 변형 생성에 자주 사용 |
| 텍스트·말풍선 | 대사, 위치, 언어 | V5 문자 렌더링 |

- 드래그로 순서 변경, 켜기/끄기, 잠금(변형 생성 때 고정)
- 성인 항목(`rating: "r18"`)이 들어간 슬롯에는 배지 자동 표시

#### 5.3.2 결과 패널
- Base / 캐릭터별 프롬프트 / UC를 줄 단위로 보여주고, **각 줄에 출처 슬롯 색** 표시. 누르면 해당 슬롯으로 이동
- 제외된 태그는 흐리게 + 이유 표시 ("프레임 밖")
- 토큰 막대, 충돌 경고, 자동 첨부 레퍼런스, 예상 비용, Opus 남은 양
- 버튼: 복사 · 1장 시험 · 변형 N장 큐에 넣기

#### 5.3.3 변형 생성
- 축 선택: "표정 3종 × 시드 2", "의상 2종 × 구도 프리셋 3종" 등
- 잠근 슬롯은 고정, 나머지 축만 곱으로 확장
- 생성 전 총 장수와 비용 표시, 기본 상한 20장 (설정에서 변경)

---

### 5.4 구도·자세 (3D)

#### 5.4.1 3D 구성
- **모델:** CC0 일반 성인 남녀 2종 (예: Quaternius Universal Base Characters의 Regular 비율. **Teen 비율은 사용 금지**). glTF로 포함
- 질감: 무광 회색 디자인 돌 스타일. 캐릭터별 색 테두리로 구별. 선(졸라맨) 표시 모드 전환
- **뼈대 표준:** VRM 휴머노이드 또는 Mixamo식 뼈 이름으로 통일. 자세 프리셋은 이 이름 기준 회전값으로 저장 → 모델이 바뀌어도 재사용
- 캐릭터별 키 배율 = 모델 전체 균일 스케일. 값은 키 단계 기본값 + 미세 조정 (5.1.3). 미세 조정은 `refSyncHash`에 넣지 않음 (그림에 영향 없음)
- 편집 모드: 관절(FK 회전 + IK 손발 끌기) / 카메라(궤도·거리·기울기·화각) / 배치(인물 이동·회전)
- **조작 UX는 `open-pose-editor`(MIT) 방식을 따름:** 관절 클릭 → 축별 색깔 고리를 끌어 회전 · 빈 곳 왼쪽 드래그 = 카메라 궤도, 오른쪽 드래그 = 이동, 휠 = 거리 · 단축키로 이동 모드·삭제 · 장면 저장/불러오기
- 프레임 표시: 현재 해상도 비율(832×1216 등)의 안내선

#### 5.4.2 카메라 → 구도 태그 (계산으로 결정)
캐릭터(2인이면 두 사람의 중심과 평균 방향) 기준 좌표계에서 측정.

| 측정 | 계산 | 태그 (기본 기준값, 보정 대상) |
|---|---|---|
| 상하 각도 θ | 눈높이 → 카메라의 앙각 | θ > +15° `from above`, θ < −15° `from below` (그 사이는 태그 없음). 절댓값이 클수록 가중치 1.1~1.4 |
| 방향 φ | 몸 정면 벡터와 카메라 방향의 각 (0~180°, 좌우는 부호로 따로 기록) | 0~22.5° 정면(태그 없음) · 22.5~67.5° 앞 사선(문장) · 67.5~112.5° `from side` · 112.5~157.5° 뒤 사선(`from behind` + 문장) · 157.5~180° `from behind` |
| 샷 크기 | 관절을 프레임에 투영, 프레임 안 가장 아래 관절 | 눈·코 `close-up`, 쇄골 `portrait`, 허리 `upper body`, 무릎 `cowboy shot`, 발 `full body`. 인물 높이 < 프레임 40% → `wide shot` |
| 잘림 | 머리·발 관절이 프레임 밖 | `head out of frame`, `feet out of frame` |
| 기울기 | 카메라 롤 | ≥ 10° `dutch angle` |
| 렌즈 | 화각·거리 | 광각·근접 `foreshortening`, 극광각 `fisheye` |
| 시선 | 머리 정면 벡터 vs 카메라 | ≤ 20° `looking at viewer`, 그 외 `looking up/down/to the side` |
| 몸 방향 | 몸통 vs 카메라 | `facing viewer` / `facing away` |
| 응용 | 몸은 뒤, 머리는 카메라 | `from behind` + `looking back` |
| POV | 카메라를 한 캐릭터 머리에 부착 | `pov`, `pov hands` + 그 캐릭터 얼굴 숨김 처리 |

- 방향 5구간과 상하 ±15°는 `Chaessi-Preset`(MIT) `src/camera-input/model.js`의 기준값을 시작점으로 삼은 것. 5.4.5 보정 도구로 V5에 맞게 다시 조정
- 사선은 폐지 태그(`three quarter view`) 대신 문장: 앞 사선 *"Seen from a three-quarter angle on her left side."*, 뒤 사선 *"Seen from behind at an angle, over her right shoulder."*

#### 5.4.3 자세 → 태그 (3단 처리)
1. **프리셋 우선:** 프리셋의 태그·문장을 그대로 사용. 사용자가 관절을 바꿔도 프리셋과의 거리(관절 각도 차 합) < 기준값이면 유지
2. **규칙 판정:** 벗어나면 관절 위치로 판정 (아래 표). 판정마다 확신도 0~1
3. **문장 보충:** 태그가 없는 관계·좌우는 문장 틀로 생성 (*"Her left hand rests on the windowsill."*). 좌우는 캐릭터 기준

| 판정 | 기준 | 태그 |
|---|---|---|
| 기본 자세 | 골반 높이/선 키 비율, 몸통 기울기, 지지면 접촉 | `standing`, `sitting`, `kneeling`, `squatting`, `on one knee`, `all fours`, `bent over`, `leaning forward/back` |
| 누운 방향 | 몸통 앞면 법선 | `on back`, `on stomach`, `on side` |
| 앉은 모양 | 무릎·발 위치 | `seiza`, `wariza`, `indian style`, `knees up`, `hugging own legs` |
| 팔 | 손과 머리·가슴·골반의 거리 | `arms up`, `arm up`, `hand on own hip`, `arms behind back`, `arms behind head`, `crossed arms`, `hand on own cheek`, `hand on own chin`, `hand to own mouth` |
| 뻗은 팔 | 팔 펴짐 + 카메라 방향 | `reaching towards viewer`, `outstretched arms` |
| 다리 | 발 간격, 교차, 한쪽 들림 | `legs apart`, `crossed legs`, `crossed ankles`, `standing on one leg`, `leg up` |
| 몸통·머리 | 비틀림, 체중 중심, 머리 기울기 | `twisted torso`, `contrapposto`, `head tilt` |

#### 5.4.4 2인 처리
- **접촉 판정:** 메시 간 최근접 거리(또는 부위별 캡슐 충돌체)로 부위 쌍 접촉 계산 → 상호작용 태그 (`hug`, `hand on another's shoulder`, `carrying`, `princess carry` …)
- **역할 자동 배정:** 손을 뻗은 쪽 `source#`, 받는 쪽 `target#`, 대칭 동작은 양쪽 `mutual#`. 역할 바꾸기 버튼
- **시선:** 서로를 향하면 `looking at another`, 양쪽이면 `eye contact`
- **위치 좌표:** 각 캐릭터 어깨 중점을 프레임에 투영 → V5 캐릭터 위치 (x, y ∈ 0~1). 프롬프트 순서를 화면 왼쪽→오른쪽에 맞춤

#### 5.4.5 경계값 처리
- **히스테리시스:** 판정이 바뀌는 지점에 ±5° 여유
- **후보 표시:** 확신도 < 0.6이면 후보 2개를 보여주고 사용자가 선택
- **핀:** 자동 태그를 고정/삭제. 고정 태그는 3D 변경에도 유지
- **기준값 보정 도구:** 같은 캐릭터를 방향 0~180°(22.5° 간격, 구간 경계 포함) × 상하 −60~+60°로 격자 생성 → 결과를 보고 사용자가 "이 칸은 from side로 나옴" 표시 → 기준값 자동 조정. 개발 단계에서 한 번 돌리고 기본값으로 배포

#### 5.4.6 구현 메모
- 판정 엔진 입력: `{ joints: Vec3[] (월드 좌표), boneFrames, camera: { position, quaternion, fov, aspect } }`
- 투영: three.js `Vector3.project(camera)` → NDC → 프레임 좌표
- 접촉: 부위별 캡슐(뼈 길이 기반)로 근사하면 메시 레이캐스트보다 빠르고 충분함
- 프리셋마다 "이 자세는 이 태그가 나와야 함" 테스트를 붙여 회귀 방지

---

### 5.5 의상 (스튜디오 슬롯)
- 시작점: 템플릿 기본 의상 / 저장한 착장 세트 / 비우기
- 부위별 구성: 상의, 칼라·리본, 하의, 다리, 신발, 허리, 아우터, 모자·헤어 액세서리, 장신구. 부위마다 팔레트 색 지정 → 색+아이템 태그
- **착용 상태**(의상 전체), 두 그룹으로 표시
  - 일반: 단정함 · `sleeves rolled up` · `partially unbuttoned` · `off shoulder` · `wet clothes` · `torn clothes`
  - 성인: `see-through clothes` · `clothes lift` · `undressing` · `partially undressed` · `nude` …
- 이 장면에서 바꾼 부분만 `OutfitOverride`로 저장. 템플릿 원본은 그대로
- 기본 의상과 달라지면 해당 캐릭터 레퍼런스의 **옷 따르기를 이 장면에서만 끔** (`character&style` → `character&style_anyoutfit`, `character_mainoutfit` → `character`. 표는 3.2)
- Outfit Reference: 옷 이미지 첨부 (장당 +5 Anlas)

### 5.6 장면 · 표정 · 텍스트
- **장면:** 장소, 시간대, 날씨, 조명 방향·색, 분위기, 피사계 심도. V5는 배경 묘사가 강하므로 장소 + 요소 2~3개 + 조명을 기본 구성으로 권장
- **표정:** 캐릭터별. 감정 계열(기쁨·수줍음·화남·슬픔·놀람 …) → 세부 표정 태그. 변형 축으로 자주 쓰임
- **텍스트·말풍선:** 대사, 언어(영어/일본어), 위치 문장. 조립 시 `text`, `english text`/`japanese text`, `speech bubble` 태그 + 인용 문장 자동 생성. 일본어면 UC에 `ふりがな, ルビ`
- **텍스트 슬롯과 Quality Tags:** Quality Tags는 기본 꺼짐(3.3)이라 보통은 아무 일도 없다. 사용자가 그림체 프리셋에서 켜 두었고 텍스트 슬롯이 켜져 있으면, 조립 7단계가 **그 요청에서만** `tag_hint_qt`를 끄고 결과 패널에 안내 한 줄("텍스트 슬롯 때문에 Quality Tags를 껐어요 — `no text`가 들어 있음")을 표시. 확인 창은 띄우지 않고 프리셋 값도 바꾸지 않음

### 5.7 성인 항목 배치
수위 필터와 별도 성인 탭은 두지 않는다. 성인 항목은 **그 항목이 쓰이는 분류 안의 하위 그룹**에 넣어서, 장면을 만들 때 고르는 위치가 바뀌지 않게 한다.

| 분류 | 하위 그룹 |
|---|---|
| 의상 | 착용 상태 → 일반 / 성인 · 속옷·수영복 → 일반 / 성인 |
| 자세 | 1인 / 1인 성인 / 2인 상호작용 / 2인 체위 |
| 구도 | 일반 / 성인 (POV 등 성인 장면용 카메라 프리셋) |
| 표정 | 감정 계열별 / 성인 |
| 행위·상태 (독립 카테고리) | 행위 · 체액·상태 · 도구. 다른 분류에 안 맞는 것만 여기에 |

- 하위 그룹은 접고 펼 수 있고, 마지막으로 펼친 상태를 기억한다
- 태그의 `rating` 값은 데이터에 남겨서 하위 그룹 자동 분류와 보관함 배지에만 쓴다. 나중에 화면 공유 모드 같은 기능이 필요하면 이 값으로 바로 추가할 수 있다

---

### 5.8 조립 파이프라인 (핵심 엔진)

순수 함수의 연쇄. 각 단계는 입력과 "왜 바뀌었는지" 로그를 남긴다 (결과 패널의 출처 색·제외 이유 표시에 사용).

```
assemble(recipe, templates, presets, scene3dResult)
  1. collect        슬롯 → 태그 후보 (출처 슬롯, 캐릭터, 가중치 포함)
  2. derive3d       3D 판정 결과(구도·자세·접촉·위치)를 후보에 병합, 핀/삭제 반영
  3. visibility     캐릭터별 안 보이는 부위 태그 제외
  4. conflicts      충돌 검사 → 경고 목록 (자동 해결은 하지 않음)
  5. crossUC        상대 캐릭터 고유 특징 → 각 캐릭터 UC
  6. budget         토큰 예산 초과 시 우선순위로 정리
  7. emit           Base / 캐릭터 프롬프트 / UC / 위치 / 레퍼런스 / 설정 → API 요청 객체
```

#### 3단계 visibility (안 보이는 부위 제외)
- 캐릭터별로 부위(`BodyRegion`)의 대표 관절을 프레임에 투영 → 보이는 부위 집합
- 태그의 `regions` 중 **하나라도** 보이면 유지 (원피스·코트·긴 머리처럼 여러 부위에 걸친 것)
- 전부 프레임 밖이면 **제외** (삭제 아님. 레시피에는 남아 카메라를 넓히면 복귀)
- 앞/뒤 가림: `facing: "front"` 태그는 뒤에서 보는 구도면 제외. 단 `identity: "high"`(머리색·눈색·체형)는 유지. `looking back`이면 얼굴 태그 유지
- `pinned` 태그는 항상 유지

#### 5단계 crossUC (캐릭터 섞임 방지)
각 캐릭터 X에 대해:
1. 다른 캐릭터들의 **보이는** 태그 중 분류가 `appearance | body | outfit`인 것만 후보 (자세·행위·표정·상호작용·착용 상태는 제외)
2. X의 태그와 **차집합** (둘 다 가진 태그는 넣지 않음)
3. 색 아이템은 **색+아이템 단위**로 비교: 상대 `red neckerchief`, 나 `blue neckerchief` → `red neckerchief`만 추가. `neckerchief` 단독은 추가하지 않음
4. 체형은 반대 단계를 추가 (상대 `large breasts`, 나 `small breasts` → 내 UC에 `large breasts`)
5. 우선순위: `leakProne`(작은 액세서리) 가중치 1.5 → 머리색·눈색 1.3 → 체형 → 의상
6. 캐릭터당 최대 개수(기본 12) 초과 시 우선순위 낮은 것부터 제외
7. 사용자가 결과 패널에서 개별 삭제 가능

#### 6단계 budget
- 토큰 수는 근사 계산(단어·쉼표 기반 추정) 후 NAI 응답/한도 오류로 보정. V5 Full 한도 약 1,471 (Base + 모든 캐릭터 합산)
- 초과 시 제거 순서: `identity: low` 의상 세부 → 장면 부가 요소 → 문장 보충 → (경고만, 자동 삭제 안 함) 정체성 태그

#### 7단계 emit
- Base: 인원수 → 구도 → 장면 → 공통 행위 → 그림체 태그 → 문장
- 캐릭터 프롬프트: `girl`/`boy`/`other` → 외형 → 체형 → 의상 → 자세 → 역할 태그 → 표정 → 문장
- 그림체 태그 위치는 설정으로 앞/뒤 선택
- 레퍼런스: 각 캐릭터 템플릿의 레퍼런스 + 그림체 Style Ref + Outfit Ref를 모아 `director_reference_*` 배열 생성. 종류 문자열은 3.2 표의 `toBaseCaption`으로 만든다. 의상 덮어쓰기가 있으면 해당 캐릭터 레퍼런스를 `preferSameOutfit = false`로 보냄
- Quality Tags: 텍스트 슬롯이 켜져 있으면 이 요청에서만 끔 (5.6)

---

### 5.9 장면 템플릿 (레시피 틀)
레시피의 틀. **캐릭터·그림체 자리를 비워 둔 레시피**이고, 쓸 때 현재 캐릭터·그림체를 끼워 넣는다.

#### 5.9.1 템플릿과 레시피의 차이
| | 씬 레시피 | 템플릿 |
|---|---|---|
| 캐릭터·그림체 슬롯 | 실제 템플릿·프리셋이 연결됨 | **빈 자리**(`캐릭터 A`, `캐릭터 B`, `그림체`)로 남음 |
| 쓰는 방법 | 열어서 바로 생성 | 고르면 빈 자리를 채워 **새 레시피를 만듦** |
| 용도 | 특정 장면 하나 | 여러 캐릭터에 반복해서 쓰는 형식 (시트, 표정 시트 등) |

#### 5.9.2 사용자 템플릿 만들기·관리
- **만들기**
  - 스튜디오에서 "템플릿으로 저장": 현재 레시피를 복사하고, 슬롯마다 **고정 / 빈 자리**를 고른다. 캐릭터·그림체 슬롯은 기본이 빈 자리, 나머지는 기본이 고정
  - 템플릿 화면에서 "새 템플릿": 빈 레시피에서 슬롯을 직접 쌓아 만듦
  - 기본 제공 템플릿을 복제해서 수정
- **저장 항목:** 이름, 설명, 썸네일(마지막 결과 또는 직접 지정), 슬롯 구성(고정 내용 + 빈 자리 정의), 3D 장면(카메라·자세·배치), 해상도·생성 설정, 변형 계획, 빈 자리별 안내 문구(예: "여기엔 남성 캐릭터")
- **관리:** 이름 변경, 편집, 복제, **삭제**(확인 창), 순서 변경·고정, JSON 내보내기/가져오기
- **기본 제공 템플릿:** 삭제 대신 **숨기기**만 가능. 수정하려면 복제해서 사용자 템플릿으로 만듦. 앱 업데이트로 기본 템플릿이 바뀌어도 사용자 템플릿은 영향 없음
- **삭제해도 안전:** 템플릿에서 만든 레시피는 템플릿을 참조하지 않고 **복사본**이라, 템플릿을 지워도 기존 레시피·생성 기록은 그대로 동작. 레시피에는 "원본 템플릿 이름"만 기록으로 남김

```ts
interface SceneTemplate {
  id: string; name: string; description?: string; thumbnail?: string;
  builtIn: boolean; hidden: boolean; order: number;
  recipe: SceneRecipe;                      // 빈 자리가 들어 있는 레시피
  placeholders: { key: string; kind: "character" | "style"; hint?: string; model?: "female" | "male" }[];
  createdAt: string; updatedAt: string;
}
```

#### 5.9.3 기본 제공 템플릿
| 템플릿 | 내용 |
|---|---|
| 레퍼런스 시트 | **시트형(5.9.4).** 1216×832. 캐릭터 1명을 박스 3개로 반복, 위치 x 0.18 / 0.5 / 0.82, 칸별 추가 태그 정면(없음) · `from side` · `from behind`. Base에 `reference sheet, multiple views, turnaround, full body, standing, simple background, white background` + *"All three figures are the same person."* (인원수 태그 사용 여부는 시험 후 결정) |
| 표정 시트 | **시트형(5.9.4).** 캐릭터 1명을 6~9칸으로 반복, 칸마다 표정 태그 하나 |
| 투명 배경 입식 | `straight_alpha`, `tag_hint_transparent_background`, `transparent background` |
| 투샷 | 2인 배치 + 상호작용 프리셋 |
| SNS 프로필 | 1024×1024 얼굴 클로즈업 |
| 성인 장면 단계 | 외형·시드 고정, 단계별(전·중·후)로 행위·표정·상태만 변형 |
| ~~4컷 만화~~ | **보류.** 칸마다 캐릭터 박스를 두면 2인 제한을 넘고, 칸별 3D도 없음. 필요해지면 따로 설계 |

#### 5.9.4 시트형 템플릿 (같은 캐릭터 반복 배치)
2인 제한은 **서로 다른 캐릭터** 수에 대한 것이다. 같은 캐릭터 한 명을 여러 칸에 그리는 시트는 3D 대신 고정 배치를 쓴다.

```ts
interface SheetLayout {
  character: CharIndex;            // 반복할 캐릭터 (시트형은 캐릭터 슬롯 1개만 허용)
  boxes: { x: number; y: number; addTags: string[]; sentence?: string }[]; // 칸 위치 + 칸별 추가 태그 (방향·표정 등)
}
```

- 칸마다 V5 캐릭터 박스 하나: 같은 캐릭터 프롬프트 + 칸별 `addTags`. 위치는 `boxes[].x, y` 그대로 (`use_coords: true`)
- 3D·구도·자세 슬롯을 쓰지 않음 (`scene3d` 없음). 구도는 Base 태그로 고정
- **visibility:** 프레임 판정은 건너뛰고, 앞/뒤 규칙만 칸별로 적용 (`addTags`에 `from behind`가 있으면 그 칸에서 `facing: "front"` 태그 제외, `identity: "high"`는 유지)
- **crossUC:** 건너뜀 (같은 캐릭터라 섞일 상대가 없음)
- **budget:** 캐릭터 프롬프트가 칸 수만큼 반복되므로 토큰을 칸 수 × 캐릭터 프롬프트로 계산. 초과하면 칸별 프롬프트에서 의상 세부부터 줄임
- 시트형 템플릿은 사용자도 만들 수 있다 (템플릿 편집기에서 "시트형" 선택 → 칸 추가·이동)

---

### 5.10 생성 큐와 NAI API

#### 5.10.1 요청 구조 (V5 Full)
- `POST https://image.novelai.net/ai/generate-image`, `Authorization: Bearer <pst-토큰>`
- **multipart/form-data:** `request` 파트에 JSON, 이미지들은 별도 파트(`image`, `mask`, `director_ref_0` …)
- 응답: PNG(또는 WebP)가 든 zip

```jsonc
{
  "action": "generate",                 // 인페인트는 "infill"
  "model": "nai-diffusion-5-full",      // 인페인트는 "nai-diffusion-5-full-inpainting"
  "input": "<Base Prompt>",
  "use_new_shared_trial": true,
  "parameters": {
    "params_version": 4,
    "width": 832, "height": 1216, "n_samples": 1, "seed": 123456789,
    "steps": 23, "scale": 7.0, "cfg_rescale": 0,
    "sampler": "k_euler_ancestral", "noise_schedule": "karras",
    "deliberate_euler_ancestral_bug": false, "prefer_brownian": true,
    "negative_prompt": "<UC>",
    "tag_hint_qt": 0, "tag_hint_uc_preset": 0,
    "v4_prompt": { "caption": { "base_caption": "<Base>", "char_captions": [
        { "char_caption": "<캐릭터1>", "centers": [{ "x": 0.40, "y": 0.30 }] } ] },
      "use_coords": true, "use_order": true },
    "v4_negative_prompt": { "caption": { "base_caption": "<UC>", "char_captions": [
        { "char_caption": "<캐릭터1 UC>", "centers": [{ "x": 0.40, "y": 0.30 }] } ] } },
    "director_reference_images_cached": [ { "cache_secret_key": "…", "data": "director_ref_0" } ],
    "director_reference_descriptions": [ { "caption": { "base_caption": "character&style", "char_captions": [] }, "legacy_uc": false } ],
    "director_reference_strength_values": [1.0],
    "director_reference_secondary_strength_values": [0],
    "director_reference_information_extracted": [1.0],
    "straight_alpha": false,
    "image_format": "png"
  }
}
```

#### 5.10.2 V5 Precise Reference 규칙 (2026-11-24 출시 기준)
- 종류 문자열 (SDStudio·Marinara 구현 기준, 공식 웹 클라이언트 동작을 따른 것)
  - `character`: 옷 따르기 기본 **꺼짐**, 켜면 `character_mainoutfit`
  - `character&style`: 옷 따르기 기본 **켜짐**, 끄면 `character&style_anyoutfit`
  - `style`
  - Outfit Reference: `costume`
  - 첫 실제 요청 1회로 최종 확인 (7장 2번)
- Fidelity 없음 → `secondary_strength_values`는 항상 0
- 강도 0~5.0
- 이미지 맞춤: 약 1MP 버킷 97개(높이 1024~4096, 64 간격, 폭 = 1MP 이하 최대 64배수, 회전 포함) 중 **로그 비율이 가장 가까운 버킷**에 cover-fit 후 중앙 크롭, 알파 유지
- 최대 16장, 장당 +5 Anlas
- 인페인트와 함께 사용 불가 (V5 현재)
- 같은 이미지 재전송 시 캐시 키만 보내고, 서버가 `INVALID_CACHE_KEYS`(400)를 주면 원본을 다시 보냄

#### 5.10.3 큐 실행 규칙
- **한 번에 한 요청, 순차 실행.** 병렬 금지
- **모든 호출 사이 6~17초 랜덤 대기** (소수점 이하까지 랜덤, 고정값 금지). 재시도·인페인트·계정 조회 포함
- 오류 처리
  | 코드 | 처리 |
  |---|---|
  | 400 | 중단, 본문 사유 표시 (캐시 키 오류면 원본 재전송 1회) |
  | 401 | 중단, 토큰 재입력 요청 |
  | 402 | **큐 전체 정지**, 잔액 표시 |
  | 429 | 대기(15초 × 시도 횟수) + 랜덤 간격 후 재시도, 최대 4회 |
  | 5xx·네트워크 | 429와 같음 |
- 무인 반복 생성 금지: 큐는 사용자가 넣은 작업만 실행, 자동 반복 기능 없음
- **여러 계정 동시 생성 기능은 넣지 않음** (일부 앱의 '부스트 모드'. NAI 정책상 제재 대상이 될 수 있음). 계정은 하나만 등록
- 일시정지·취소, 남은 시간 표시 (장당 생성 시간 + 평균 11.5초)

#### 5.10.4 비용 추정
- Opus 무료 조건: 1,048,576픽셀 이하 + 28 steps 이하 + 1장 → V5 주간 할당량 사용
- 레퍼런스: 장당 +5 Anlas (무료 조건이어도 부과). Opus에서 레퍼런스를 쓰는 2장 이상 생성은 첫 장 레퍼런스 비용까지 반영됨(2026-11-24 가격 조정)
- 크기 프리셋: 보통(무료 조건 안) `1216×832 · 1344×768 · 832×1216 · 768×1344 · 1024×1024`, 크게(Anlas 발생) `1536×1024 · 1664×960 · 1024×1536 · 960×1664 · 1472×1472`
- 표시: `예상 = Σ(장마다 기본 비용 + 레퍼런스 수 × 5)`. 시작·끝 잔액을 비교해 실제 사용량 기록
- 계정 정보: `GET /user/subscription` → 티어, Anlas, `usage { percent, purchasedPercent, isNegative, timeUntilNextPercent }`

#### 5.10.5 이미지 형식
- 설정 기본값 PNG, 레시피별 변경 가능. WebP는 무손실
- 결과 메타데이터: PNG는 `tEXt`/`zTXt`/`iTXt` 청크 + 알파 채널 stealth 데이터(`stealth_pngcomp`), WebP는 EXIF `UserComment`의 JSON에 생성 정보가 남음 (nai-prompt-studio `image-metadata.ts` 참고). 두 형식 모두 가져오기 지원
- 앱은 자체 기록(레시피 스냅샷)으로도 재현하므로 형식과 무관하게 "다시 열기" 동작

---

### 5.11 인페인트
- **진입:** 기록의 결과 이미지 → "인페인트". 원본 레시피·시드 자동 로드
- **슬롯 단위 수정:** "표정만", "의상만", "손 소품만" 등 고칠 슬롯을 고르면 그 슬롯만 편집 가능, 나머지는 원본 유지
- **마스크 도구:** 브러시, 지우개, 올가미, 크기, 반전. 보낼 때 **자동 확장(기본 16px) + 페더**. 반투명 빨강 미리보기
- **요청:** `action: "infill"`, `model: "nai-diffusion-5-full-inpainting"`, `image`(원본), `mask`(흰색 = 다시 그림), 원본 시드, 새 `extra_noise_seed`, `img2img.strength`, `color_correct`
- **제약:** V5는 레퍼런스와 인페인트를 같이 쓸 수 없음 → 인페인트 요청에서 레퍼런스 자동 제외 + 안내. 큰 영역 수정은 재생성 권장 안내
- **버전:** 원본 → 인페인트 1 → 2 이력 연결 (`parentId`), 나란히 비교
- **나중에:** 얼굴·손 자동 마스크 (애니 얼굴 검출 모델)

### 5.12 보관함과 기록
- 탭 없이 섹션: 캐릭터 템플릿 · 씬 레시피 · 장면 템플릿 · 그림체 프리셋 · 생성 기록. 통합 검색
- 장면 템플릿 섹션에서 새로 만들기 · 편집 · 복제 · 삭제 · 숨기기(기본 제공) (5.9.2)
- 기록 → "레시피로 다시 열기", "인페인트", "캐릭터로 이동"
- **레시피 비교:** 기록 두 장을 골라 슬롯별 차이 표시
- **장면 속 캐릭터를 템플릿으로 추출**
- 내보내기/가져오기: JSON (캐릭터 템플릿·장면 템플릿·레시피·프리셋), 전체 백업(zip, 한글 파일명 UTF-8)

### 5.13 설정
- 토큰 입력·삭제 (키체인), 계정 정보
- 기본 생성 설정, 이미지 형식, 저장 폴더
- 변형 생성 상한, 캐릭터 UC 자동 생성 최대 개수
- 판정 기준값 (고급), 기준값 보정 도구

---

## 6. 2인 자세·체위 프리셋

### 6.1 원칙
- 2인 체위는 동작 자체가 이름 있는 태그 → **관절 판정이 아니라 프리셋이 태그를 직접 가짐**
- 3D는 미리보기 + 카메라 조작 + 위치 좌표 + 가림 판정 용도

### 6.2 태그 신뢰도 (Danbooru 사용량, 2026-11 확인)
| 등급 | 예시 | 처리 |
|---|---|---|
| 강함 (수만 건) | `sex from behind`, `girl on top`, `cowgirl position`, `missionary`, `doggystyle`, `standing sex` | 핵심 태그 하나로 충분 |
| 보통 (수천 건) | `reverse cowgirl position`, `reverse suspended congress`, `upright straddle`, `prone bone`, `mating press`, `full nelson`, `69`, `spooning` | 핵심 태그 + 자세 태그 보강 |
| 약함 (천 건 미만) | `standing missionary`, `lotus position` | 비슷한 강한 태그 조합 + 문장으로 풀어 씀 |

### 6.3 프리셋 구성
- 계열 25~35개 × 변형 3~5개 ≈ 100개 + 비성인 2인 상호작용(포옹, 업기, 무릎베개, 손잡기 …) + 1인 자세
- 각 프리셋: 핵심 태그(Base), 슬롯 A/B 역할 태그·자세 태그·문장, 뼈대 2개, 접촉점, 추천 앵글 3~5개, 변형 옵션(다리 위치, 손 위치, 장소), 신뢰도, 검증 여부
- 추천 앵글 밖 카메라 → 경고만 표시 (진행은 허용)
- POV 카메라 → 해당 캐릭터 `pov` 처리 + 얼굴 숨김(`faceless male` 등) + UC 자동
- 역할 바꾸기: 태그·위치·캐릭터 UC 동시 교체
- 단계 변형: 같은 프리셋·시드로 진행 단계만 변경

### 6.4 제작 도구 (앱 내장 개발자 모드)
- IK 포즈 편집, 좌우 반전, 두 인물 상대 위치 조정, "현재 포즈를 프리셋으로 저장"
- 남녀 조합(여+여, 남+여, 남+남)별 미리보기 확인
- 프리셋마다 시험 생성 2~4장 → 검증 표시
- 극단 자세에서 메시가 무너지는지 먼저 시험 (저폴리 모델 한계)

---

## 7. 미확인 사항 (구현 전 검증 목록)

| # | 항목 | 확인 방법 |
|---|---|---|
| 1 | ~~V5 Outfit Reference 타입 문자열~~ → `costume`, `character_mainoutfit` 확인 (SDStudio 구현). 2번 시험 때 함께 최종 확인 | — |
| 2 | V5 Precise Reference 실제 유료 요청 동작 (지금은 요청 덤프로만 확인) | 1장 시험 생성 |
| 3 | ~~WebP 메타데이터~~ → EXIF UserComment JSON으로 남음 (nai-prompt-studio 구현) | — |
| 4 | `image_format` API 필드 이름·값 | SDK 요청 덤프 / 웹 캡처 |
| 5 | 인페인트 비용 규칙 (Opus 무료 조건 적용 여부) | 잔액 전후 비교 |
| 6 | NAI PNG 메타데이터: 텍스트 청크 + stealth 알파 확인됨 (nai-prompt-studio 구현). 세부 키 이름은 구현 때 그 코드로 맞춤 | 코드 대조 |
| 7 | V5 토큰 계산 방식 | 한도 근처 프롬프트로 오류 지점 측정 |
| 8 | 레퍼런스 시트 템플릿의 인원수 태그 사용 여부 | A/B 시험 생성 |
| 9 | 구도 판정 기준값 | 5.4.5 보정 도구로 격자 생성 |
| 10 | 공식 가이드는 여러 캐릭터 레퍼런스가 섞일 수 있다고 안내한다. 2인 장면에서 자동 UC 및 슬롯별 레퍼런스 해제 효과 | 2인 시험 생성 |
| 11 | 선택한 CC0 모델이 극단 자세에서 버티는지 | 3D 편집기에서 직접 확인 |

---

## 8. 개발 로드맵

| 단계 | 범위 | 완료 기준 |
|---|---|---|
| **M0 기반** | Tauri 셸, SQLite, 키체인 토큰, NAI 요청 1건 생성(PNG 저장), 계정 조회 | 앱에서 텍스트 프롬프트로 1장 생성 |
| **M1 조립 엔진 + 데이터** | 태그 DB 1차(외형·의상 핵심), 검색(초성 포함), 조립 파이프라인 1·4·7단계, 결과 패널 | 칩 선택만으로 프롬프트 조립·복사 |
| **M2 캐릭터·그림체** | 캐릭터 빌더(외형·체형·의상·UC), HEX→색, 그림체 프리셋, PNG/txt 가져오기 | 템플릿 저장 후 다른 장면에 재사용 |
| **M3 스튜디오 + 큐** | 씬 레시피·슬롯, 생성 큐(순차·랜덤 간격·오류 처리), 기록·레시피 스냅샷, 변형 생성, 장면 템플릿(사용자 제작·저장·삭제) | 표정 3종 변형 생성 → 기록에서 다시 열기 |
| **M4 레퍼런스** | V5 Precise Reference(버킷 리사이즈, 옷 따르기), 레퍼런스 시트 템플릿, 어긋남 감지, crossUC(5단계) | 시트 생성 → 템플릿 등록 → 2인 장면에서 섞임 완화와 레퍼런스 개별 해제 |
| **M5 3D 구도·자세** | CC0 모델, 카메라 판정, 1인 자세 프리셋, 규칙 판정, visibility(3단계), 위치 좌표 | 카메라를 움직이면 구도 태그·제외 태그가 바로 바뀜 |
| **M6 2인·성인** | 접촉 판정, 역할 배정, 2인 프리셋 100개, POV, 분류별 성인 하위 그룹 채우기 | 프리셋 선택 → 추천 앵글로 생성 → 검증 표시 |
| **M7 인페인트·마무리** | 인페인트 편집기, 버전 비교, 레시피 비교, 백업, 기준값 보정 도구 | 기록에서 부분 수정 후 비교 |

---

## 9. 위험 요소

| 위험 | 영향 | 대응 |
|---|---|---|
| NAI API 비공식 사용 | 구조 변경 시 동작 중단 | 요청 빌더를 한 모듈에 격리, 웹 요청 캡처로 빠르게 갱신 |
| 계정 제재 (과도한 자동화) | 계정 정지 | 순차 실행, 랜덤 간격, 무인 반복 금지, 변형 상한 |
| 태그 데이터 작업량 | 일정 지연 | 분류별 기본 메타데이터 + 예외만 수정, 사용량 상위부터 |
| 3D 판정과 실제 결과 차이 | 사용자 신뢰 저하 | 기준값 보정, 후보 표시, 핀, "대략 이 자세"로 목표 설정 |
| V5 기능 변경 (Vibe, 레퍼런스+인페인트 등 추가) | 설계 수정 필요 | 레퍼런스·인페인트 처리를 기능 플래그로 분리 |
| Opus V5 주간 한도 | 시험 생성 제약 | 1장 시험 우선, 비용·남은 양 상시 표시 |
| CC0가 아닌 에셋 혼입 | 배포 시 라이선스 문제 | 에셋마다 출처·라이선스 기록, CC0만 허용 |

---

## 10. 참고 구현과 차용 계획

전부 MIT. 코드를 옮길 때는 원본 저작권 표시와 라이선스 전문을 `THIRD_PARTY_NOTICES.md`에 레포별로 기록한다. 옮긴 파일 맨 위에는 출처 주석을 남긴다.

| 우리 모듈 | 참고 레포 | 가져올 것 | 방식 |
|---|---|---|---|
| `core/api` V5 레퍼런스 | Dd154663/SDStudio `src/renderer/backends/genVendors/naiReference.ts` | 타입 ↔ `base_caption` 변환(`costume`, `character_mainoutfit`, `character&style_anyoutfit`), V5 버킷 표·cover 크롭 계산 | TS 그대로 이식 + 우리 타입에 맞게 수정 |
| `core/api` 모델 능력값 | SDStudio `naiModelCapabilities.ts` | V5 Full 값(토큰 1,471 · 레퍼런스 강도 5 · Fidelity 없음 · 인페인트 모델 ID · 레퍼런스+인페인트 불가) | V5 Full 항목만 상수로 옮김 |
| `core/api` 요청 구조 | caru-ini/novelai-sdk, obzawa/nai-cli, NovelAI-Image-MCP | multipart 파트 이름, 캐시 키 재전송, 오류 처리 | 비교 확인용 (Rust로 새로 작성) |
| `storage` 메타데이터 읽기 | shiza2xx/nai-prompt-studio `src/image-metadata.ts` | PNG 텍스트 청크·stealth 알파, WebP EXIF UserComment 파싱 | TS 이식 (프런트엔드) 또는 같은 규칙으로 Rust 작성 |
| `core/tagdb` | HDiffusion/historical-danbooru-tag-counts (Apache-2.0) | 태그·타입·사용량·별칭 원천 데이터 (V5 기준일 스냅샷 + 최신 스냅샷 비교) | 빌드 스크립트로 가공해 앱 데이터에 포함 (4.1) |
| `core/tagdb` 검색 | toss/es-hangul | `getChoseong` 초성 추출 | npm 의존성 |
| `three` 뼈대 | pixiv/three-vrm | VRM 휴머노이드 뼈 이름 규칙 | npm 의존성 (모델을 VRM으로 쓰지 않더라도 이름 규칙은 따름) |
| `three` 편집기 UX | ZhUyU1997/open-pose-editor | 관절 선택·회전 고리, 카메라 조작, 장면 저장 구조 | 구조 참고 후 새로 작성 (OpenPose 뼈대라 직접 이식은 안 함) |
| `core/geometry` 카메라 기준값 | DooMokDdongGae/Chaessi-Preset `src/camera-input/model.js` | 방향 5구간·상하 ±15° 기준 | 시작값으로만 사용, 보정 후 교체 |
| 기능 참고 (코드 차용 없음) | SDStudio, NAIWeaver, Chaessi-Preset | 씬 예약·갤러리(SDStudio), 연속 장면 Cascade(NAIWeaver), 재료 재사용·부분 수정 UX(Chaessi) | 화면 설계 참고 |

**쓰지 않는 것 (라이선스):** NekoAI-JS/API·HanaokaYuzu/NovelAI-API (AGPL-3.0), mannequin.js·PicToNai (GPL-3.0), posex·stealth pnginfo 계열·NAI-Grimoire (라이선스 없음). 아이디어 참고만 가능하고 코드는 옮기지 않는다.

---

## 부록 A. 확인된 사실 출처
- V5 레퍼런스 타입 문자열(`costume`, `character_mainoutfit`)·V5 모델 능력값: `Dd154663/SDStudio` (MIT) `naiReference.ts`, `naiModelCapabilities.ts`
- PNG/WebP 메타데이터 형식: `shiza2xx/nai-prompt-studio` (MIT) `image-metadata.ts`
- 카메라 기준값 사례: `DooMokDdongGae/Chaessi-Preset` (MIT) `src/camera-input/model.js`
- 참고 레포 전체 목록: `refs/README.md`
- V5 Precise Reference 출시 (2026-11-24), Outfit Reference·Fidelity 제거·강도 5.0·장당 5 Anlas·인페인트 미지원: NovelAI 공식 저널 `journal.novelai.net/precise-reference-v5/`
- V5 레퍼런스 요청 필드·버킷 계산·타입 문자열: Marinara Engine 커밋 `ced0036`, `6c1e09c` (NAI 웹 클라이언트 동작 기준 구현)
- 요청 봉투·multipart·캐시 키·Opus 사용량 필드: `novelai-sdk` 0.16.0 소스 (V5 레퍼런스는 아직 미지원이라 직접 주입 필요)
- 태그 존재·사용량: Danbooru 태그 스냅샷과 검사 결과 (2026-11-25)
- CC0 모델: Quaternius Universal Base Characters, MakeHuman 에셋 (2020년부터 CC0)
