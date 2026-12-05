# Third-Party Notices

NAI Composer는 아래 프로젝트의 코드 또는 데이터를 사용한다. 옮긴 파일의 출처와 라이선스는 각 항목에 기록한다.

## MakeHuman Community · MPFB 모델과 자세 (CC0 1.0)

- 모델 데이터는 [MPFB v2.0.18](https://github.com/makehumancommunity/mpfb2/tree/d0a32e57a7f915cb2f2b95410e2117648c7bbb7e)의 기본 메시·매크로 타깃·기본 리그에서 추출했다. 성인 연령과 일반 비율의 기본값을 사용하고 성별 타깃만 적용했다.
- 자세는 [시스템 자세 팩](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_poses.html)의 `standing02`, `sit01`, `run01`과 [Poses 03](https://static.makehumancommunity.org/assets/assetpacks/poses03.html)의 DredNicolson `arms_akimbo`, callharvey3d `salute`를 사용했다.
- 변경 범위는 Blender의 GLB 내보내기, 도움 메시 제거, 무광 회색 재질, VRM 기준 관절 이름 매핑과 BVH 회전 변환이다. MPFB 소프트웨어는 모델 제작 도구로만 사용했으며 앱에는 내보낸 CC0 데이터만 포함한다. [MakeHuman 라이선스](https://static.makehumancommunity.org/about/license.html)
- 재현은 Blender 5.2와 MPFB 2.0.18을 준비한 뒤 `scripts/export-makehuman-mannequins.py`를 사용한다. 입력 폴더에는 `system-poses.zip` (SHA-256 `c4675523714854d86b2fc1315bae152646254b0badfce8e9ad0cf624d9ef5689`)과 `poses03.zip` (SHA-256 `9ea09bab67c99fecf35d149fcb295c2cfa998167053aad2bab566d9053a8acf8`)을 둔다. 출력 GLB는 `src/three/models`, JSON은 `src/data/geometry`에 들어간다.

## Three.js

[Three.js MIT 라이선스](https://github.com/mrdoob/three.js/blob/r187/LICENSE) · 런타임과 조작 애드온은 npm 패키지 `three`에서 가져온다.

## Dd154663/SDStudio

https://github.com/Dd154663/SDStudio

```
MIT License

Copyright (c) 2024 sunho
Copyright (c) 2026 Dd154663

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## shiza2xx/nai-prompt-studio

`src/core/metadata/index.ts`, `src/lib/imageMetadata.ts` 에 PNG·WebP 메타데이터 읽기를 옮겨 씀.

https://github.com/shiza2xx/nai-prompt-studio

```
MIT License

Copyright (c) 2026 shiza2xx

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## DooMokDdongGae/Chaessi-Preset

https://github.com/DooMokDdongGae/Chaessi-Preset

```
MIT License

Copyright (c) 2026 Chaessi Preset contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## HDiffusion/historical-danbooru-tag-counts (데이터)

https://huggingface.co/datasets/HDiffusion/historical-danbooru-tag-counts

Danbooru 태그·사용량·별칭 일일 스냅샷. V5 기준일(`src/data/tag-source.json`) 스냅샷과 가장 최근 스냅샷을 `scripts/build-tag-index.mjs`가 가공해 `src/data/generated/`에 넣는다.
Licensed under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).
가공 내용: 사용량 100 미만 제외, 밑줄→공백 표기 변환, 검색 단축어(`/xx`) 별칭 제외.

## caru-ini/novelai-sdk

https://github.com/caru-ini/novelai-sdk

multipart 파트 이름·이미지 캐시 키 규칙, V5 프리셋 문자열을 참고해 Rust·TS로 새로 작성 (`src-tauri/src/api.rs`, `src/core/api/presets.ts`).

```
MIT License

Copyright (c) 2025 caru-ini
```
