// 토큰 수 근사 (명세 5.8 6단계: 단어·쉼표 기반 추정, 한도 오류로 나중에 보정).
// V5 토크나이저가 공개돼 있지 않아 "추정"으로만 표시한다 (미확인 #4).

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let n = 0;
  // 단어: 6글자마다 1토큰씩 더 (긴 단어는 쪼개진다고 봄)
  for (const w of text.match(/[\p{L}\p{N}]+/gu) ?? []) n += 1 + Math.floor((w.length - 1) / 6);
  // 문장 부호·기호
  n += (text.match(/[^\p{L}\p{N}\s]/gu) ?? []).length;
  return n;
}
