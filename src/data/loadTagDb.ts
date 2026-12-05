// 앱에서 쓰는 태그 DB 인스턴스 (빌드된 JSON을 묶어 core/tagdb에 넘긴다)

import { createTagDb, type IndexRow, type PostBaseline, type Replacements } from "../core/tagdb";
import type { TagEntry } from "../core/model";
import entries from "./generated/tagdb.json";
import index from "./generated/tag-index.json";
import post from "./generated/post-baseline.json";
import replacements from "./tag-replacements.json";

export const tagDb = createTagDb(entries as TagEntry[], index as IndexRow[], replacements as Replacements, post as unknown as PostBaseline);
