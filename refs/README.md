# refs — 차용·참고용 원본 (전부 MIT)

앱 코드가 아니다. 빌드 스크립트가 읽거나, 코드를 옮길 때 원본과 대조하는 용도. 받은 날: 2026-11-25 (각 레포 기본 브랜치)

| 폴더 | 원본 | 쓰는 곳 |
|---|---|---|
| `HDiffusion__historical-danbooru-tag-counts/danbooru-YYYY-MM-DD.csv` | https://huggingface.co/datasets/HDiffusion/historical-danbooru-tag-counts (Apache-2.0, 매일 갱신) | 태그 색인 **1순위** (가장 최근 파일을 씀) |
| `DominikDoom__a1111-sd-webui-tagcomplete/tags/danbooru.csv` | https://github.com/DominikDoom/a1111-sd-webui-tagcomplete | 태그 색인 2순위 (2025-01-03 이후 갱신 없음) |
| `Dd154663__SDStudio/.../naiReference.ts` | https://github.com/Dd154663/SDStudio | V5 레퍼런스 종류 변환·버킷 (M4) |
| `Dd154663__SDStudio/.../naiModelCapabilities.ts` | 위와 같음 | V5 Full 능력값 상수 |
| `shiza2xx__nai-prompt-studio/src/image-metadata.ts` | https://github.com/shiza2xx/nai-prompt-studio | PNG/WebP 메타데이터 읽기 (M2) |
| `DooMokDdongGae__Chaessi-Preset/src/camera-input/model.js` | https://github.com/DooMokDdongGae/Chaessi-Preset | 카메라 판정 시작값 (M5) |

코드 구조만 참고하는 레포(open-pose-editor, three-vrm)는 필요할 때 받는다.
쓰면 안 되는 것: NekoAI·HanaokaYuzu NovelAI-API(AGPL), mannequin.js·PicToNai(GPL), posex·stealth pnginfo 계열·NAI-Grimoire(라이선스 없음).
