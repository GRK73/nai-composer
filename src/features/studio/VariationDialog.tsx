import { useState } from "react";
import { MAX_REFERENCES } from "../../core/api/references";
import { assemble } from "../../core/assemble";
import { estimateCost, hasOpusAllowance } from "../../core/api/cost";
import type { SelectedTag, VariationPlan } from "../../core/model";
import { pendingPlaceholders } from "../../core/scenes";
import { availableVariationTargets, expandVariations, parseSeeds, VARIATION_CATEGORIES, variationSummary } from "../../core/variation";
import { tagDb } from "../../data/loadTagDb";
import { inApp } from "../../lib/backend";
import { useStudio } from "../../store/studio";
import { Dialog } from "../common/Dialog";
import { SelectedChips } from "../common/SelectedChips";
import { TagPicker } from "../common/TagPicker";
import { slotTitle } from "./slotMeta";

export function VariationDialog({ close }: { close: () => void }) {
  const recipe = useStudio((s) => s.recipe);
  const limit = useStudio((s) => s.variationLimit);
  const hasToken = useStudio((s) => s.hasToken);
  const queue = useStudio((s) => s.queue);
  const submitting = useStudio((s) => s.submitting);
  const account = useStudio((s) => s.account);
  const savePlan = useStudio((s) => s.setVariation);
  const generate = useStudio((s) => s.generateVariations);
  const [axes, setAxes] = useState<VariationPlan["axes"]>(() => structuredClone(recipe.variation?.axes ?? []));
  const [seedsText, setSeedsText] = useState(recipe.variation?.seeds.join(", ") ?? "");
  const [target, setTarget] = useState("");
  const [failure, setFailure] = useState("");
  const targets = availableVariationTargets(recipe, axes);
  const key = (slotId: string, char?: number) => `${slotId}:${char ?? ""}`;
  const choices = targets.filter((t) => !axes.some((axis) => key(axis.slotId, axis.character) === key(t.slot.id, t.character)));
  const selected = choices.find((t) => key(t.slot.id, t.character) === target) ?? choices[0];
  const changeAxis = (index: number, options: SelectedTag[][]) => {
    setAxes(axes.map((axis, i) => i === index ? { ...axis, options } : axis));
  };

  const resizeOptions = (index: number, removeAt?: number) => {
    const group = axes[index].group;
    setAxes(axes.map((axis, i) => i === index || (group && axis.group === group)
      ? { ...axis, options: removeAt === undefined ? [...axis.options, []] : axis.options.filter((_, n) => n !== removeAt) }
      : axis));
  };

  let seeds: number[] = [];
  let seedError = "";
  try {
    seeds = parseSeeds(seedsText);
  } catch (e) {
    seedError = (e as Error).message;
  }
  const plan = { axes, seeds };
  const summary = variationSummary(recipe, plan, limit);
  const invalid = !!seedError || summary.duplicate || summary.groupMismatch || summary.exceedsLimit || summary.count < 2;
  const allowance = hasOpusAllowance(account);
  const cost = { estimated: 0, paid: 0, overflow: false };
  let previewError = "";
  if (!invalid) {
    try {
      const previewRecipe = { ...recipe, seed: recipe.seed ?? 1 };
      for (const variant of expandVariations(previewRecipe, plan, limit, tagDb.lookup)) {
        const output = assemble(variant.recipe, tagDb.lookup).request;
        const item = estimateCost(output, allowance);
        cost.estimated += item.estimated;
        cost.paid += item.paid;
        cost.overflow ||= output.references.length > MAX_REFERENCES;
      }
    } catch (e) {
      previewError = String(e);
    }
  }
  return (
    <Dialog title="변형 생성" close={() => { if (!submitting) close(); }}>
      <div className="form">
        <div className="row">
          <label>변형 축
            <select value={selected ? key(selected.slot.id, selected.character) : ""} onChange={(e) => setTarget(e.target.value)}>
              {!selected && <option value="">추가할 수 있는 축 없음</option>}
              {choices.map((t) => <option key={key(t.slot.id, t.character)} value={key(t.slot.id, t.character)}>
                {slotTitle(t.slot)}{t.character ? ` · 캐릭터 ${t.character}` : ""}
              </option>)}
            </select>
          </label>
          <button disabled={!selected} onClick={() => {
            if (selected) setAxes([...axes, { slotId: selected.slot.id, character: selected.character, options: [[]] }]);
          }}>축 추가</button>
        </div>
        {axes.map((axis, index) => {
          const axisKey = key(axis.slotId, axis.character);
          const enabled = targets.find((t) => key(t.slot.id, t.character) === axisKey);
          const slot = recipe.slots.find((s) => s.id === axis.slotId);
          return (
            <fieldset key={axisKey}>
              <legend>{slot ? slotTitle(slot) : "알 수 없는 슬롯"}{axis.character ? ` · 캐릭터 ${axis.character}` : ""}</legend>
              <div className="row">
                <button onClick={() => setAxes(axes.filter((_, i) => i !== index))}>축 제거</button>
                {enabled && <button onClick={() => resizeOptions(index)}>{axis.group ? "단계 추가" : "옵션 추가"}</button>}
                {!enabled && <span className="muted small">꺼져 있거나 잠긴 슬롯은 고정됩니다.</span>}
              </div>
              {enabled && axis.options.map((option, n) => {
                const update = (tags: SelectedTag[]) => changeAxis(index, axis.options.map((o, i) => i === n ? tags : o));
                return <details key={n} className="variation-option" open={n === axis.options.length - 1}>
                  <summary>{axis.group ? (["전", "중", "후"][n] ?? `단계 ${n + 1}`) : `옵션 ${n + 1}`} · {option.map((tag) => tagDb.lookup(tag.entryId)?.nameKo ?? tag.entryId).join(", ") || "태그 없음"}</summary>
                  <button onClick={() => resizeOptions(index, n)}>{axis.group ? "단계 제거" : "옵션 제거"}</button>
                  <SelectedChips list={option}
                    onChange={(id, patch) => update(option.map((tag) => tag.entryId === id ? { ...tag, ...patch } : tag))}
                    onRemove={(id) => update(option.filter((tag) => tag.entryId !== id))} />
                  <TagPicker categories={axis.group === "stage" && enabled.slot.type === "composition" ? ["action"] : VARIATION_CATEGORIES[enabled.slot.type]}
                    isSelected={(entry) => option.some((tag) => tag.entryId === entry.id)}
                    onToggle={(entry) => {
                      if (option.some((tag) => tag.entryId === entry.id)) return update(option.filter((tag) => tag.entryId !== entry.id));
                      const kept = entry.exclusive ? option.filter((tag) => {
                        const other = tagDb.lookup(tag.entryId);
                        return other?.category !== entry.category || other.subcategory !== entry.subcategory;
                      }) : option;
                      update([...kept, { entryId: entry.id }]);
                    }} />
                </details>;
              })}
            </fieldset>
          );
        })}
        <label>시드 목록
          <input value={seedsText} onChange={(e) => setSeedsText(e.target.value)} placeholder="예: 1234, 5678" />
        </label>
        <span className="muted small">{recipe.seed ? `비워두면 고정 시드 ${recipe.seed}를 사용합니다.` : "비워두면 모든 조합이 같은 무작위 시드를 사용합니다."}</span>
        <p role="status">{summary.count.toLocaleString()}장 · 상한 {limit}장
          {!invalid && !previewError && ` · 예상 ${cost.estimated.toLocaleString()} Anlas`}
          {!invalid && !previewError && cost.estimated !== cost.paid && ` · Opus 할당량 소진 시 ${cost.paid.toLocaleString()} Anlas`}
        </p>
        {seedError && <p className="error">{seedError}</p>}
        {summary.duplicate && <p className="error">같은 축 또는 단계의 조합은 서로 달라야 합니다.</p>}
        {summary.groupMismatch && <p className="error">연결된 장면 단계의 옵션 개수가 다릅니다.</p>}
        {summary.exceedsLimit && <p className="error">변형 생성 상한을 넘었습니다.</p>}
        {cost.overflow && <p className="error">일부 조합이 요청당 레퍼런스 상한 {MAX_REFERENCES}장을 넘습니다.</p>}
        {previewError && <p className="error">{previewError}</p>}
        {failure && <p className="error">{failure}</p>}
        <div className="actions">
          <button disabled={!!seedError || submitting} onClick={() => { savePlan(plan); close(); }}>계획 저장</button>
          <button className="primary" disabled={invalid || !!previewError || cost.overflow || !inApp || !hasToken || !!queue?.paused || submitting || pendingPlaceholders(recipe)}
            onClick={() => {
              setFailure("");
              void generate(plan).then(() => { savePlan(plan); close(); }).catch((e) => setFailure(String(e)));
            }}>{summary.count.toLocaleString()}장 큐에 넣기</button>
        </div>
      </div>
    </Dialog>
  );
}
