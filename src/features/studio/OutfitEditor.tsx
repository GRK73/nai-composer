import { isPlaceholder, type CharIndex, type OutfitOverride, type Slot, type TagEntry } from "../../core/model";
import { getOutfitTagList, OUTFIT_PART_OF, resolveOutfit } from "../../core/outfit";
import { tagDb } from "../../data/loadTagDb";
import { useStudio } from "../../store/studio";
import { SelectedChips } from "../common/SelectedChips";
import { TagPicker } from "../common/TagPicker";

export function OutfitEditor({ slot, index }: { slot: Extract<Slot, { type: "outfit" }>; index: CharIndex }) {
  const char = useStudio((s) => s.recipe.slots.find((row) => row.type === "character" && row.index === index && row.enabled));
  const setOutfit = useStudio((s) => s.setOutfit);
  if (char?.type !== "character" || isPlaceholder(char.source)) return <p>의상을 적용할 캐릭터를 켜 주세요.</p>;

  const character = char.source.data;
  const override = slot.perCharacter[index];
  const resolved = resolveOutfit(character, override);
  const list = [...Object.values(resolved.parts).flat(), ...resolved.wearState];

  function editTags(entry: TagEntry, change: (tags: typeof list) => void) {
    const group = OUTFIT_PART_OF[entry.subcategory] ?? "other";
    const update: OutfitOverride = structuredClone(override ?? { start: "template" });
    const edited = group === "wear" ? { parts: {}, wearState: structuredClone(resolved.wearState) }
      : { parts: { [group]: structuredClone(resolved.parts[group] ?? []) }, wearState: [] };
    change(getOutfitTagList(edited, entry));
    if (group === "wear") update.wearState = edited.wearState;
    else update.parts = { ...update.parts, ...edited.parts };
    setOutfit(index, update);
  }

  const selectedStart = override?.start === "set" ? `set:${override.setName}` : override?.start ?? "template";
  return (
    <div className="form">
      <div className="row">
        <label>
          의상 기준
          <select value={selectedStart} onChange={(e) => {
            const key = e.target.value;
            if (key === "template") setOutfit(index);
            else if (key === "empty") setOutfit(index, { start: "empty" });
            else setOutfit(index, { start: "set", setName: key.slice(4) });
          }}>
            <option value="template">캐릭터 기본 의상</option>
            <option value="empty">빈 의상</option>
            {resolved.missingSet && <option value={selectedStart}>삭제된 착장 세트</option>}
            {character.outfitSets.map((set) => <option key={set.name} value={`set:${set.name}`}>{set.name}</option>)}
          </select>
        </label>
        {override && <button onClick={() => setOutfit(index)}>기본 의상으로 되돌리기</button>}
      </div>
      <SelectedChips list={list} onChange={(id, patch) => {
        const entry = tagDb.lookup(id);
        if (entry) editTags(entry, (tags) => Object.assign(tags.find((tag) => tag.entryId === id)!, patch));
      }} onRemove={(id) => {
        const entry = tagDb.lookup(id);
        if (entry) editTags(entry, (tags) => {
          const at = tags.findIndex((tag) => tag.entryId === id);
          if (at >= 0) tags.splice(at, 1);
        });
      }} />
      <TagPicker categories={["outfit"]} isSelected={(entry) => list.some((tag) => tag.entryId === entry.id)}
        onToggle={(entry) => editTags(entry, (tags) => {
          const at = tags.findIndex((tag) => tag.entryId === entry.id);
          if (at >= 0) tags.splice(at, 1);
          else {
            if (entry.exclusive) {
              for (let i = tags.length - 1; i >= 0; i--) {
                if (tagDb.lookup(tags[i].entryId)?.subcategory === entry.subcategory) tags.splice(i, 1);
              }
            }
            tags.push({ entryId: entry.id });
          }
        })} />
    </div>
  );
}
