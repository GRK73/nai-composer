import { beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../core/testFixtures";
import { backend } from "../lib/backend";
import { addHistory } from "../lib/db";
import { useStudio } from "./studio";

vi.mock("../lib/backend", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/backend")>();
  return { ...original, backend: { ...original.backend, enqueue: vi.fn() } };
});
vi.mock("../lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/db")>();
  return { ...original, addHistory: vi.fn(async () => {}) };
});

describe("변형 큐 스냅샷", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStudio.setState({ jobs: [], pending: {}, lastError: null });
    useStudio.getState().resetRecipe();
  });

  it("작업별 요청을 한 번에 넣고 성공 기록에 제출 당시의 레시피와 시드를 남긴다", async () => {
    vi.mocked(backend.enqueue).mockResolvedValue([]);
    await useStudio.getState().generateVariations({
      axes: [{ slotId: "slot_expr", character: 1, options: [[t("smile")], [t("angry")], [t("surprised")]] }],
      seeds: [77],
    });
    const jobs = vi.mocked(backend.enqueue).mock.calls[0][0];
    expect(jobs).toHaveLength(3);
    expect(jobs[1].body.parameters).toMatchObject({ n_samples: 1, seed: 77 });
    useStudio.getState().renameRecipe("제출 뒤 바뀐 이름");
    const event = { id: jobs[1].id, status: "done" as const, path: "test.png" };
    useStudio.getState().onJobEvent(event);
    useStudio.getState().onJobEvent(event);
    expect(addHistory).toHaveBeenCalledTimes(1);
    expect(addHistory).toHaveBeenCalledWith(expect.objectContaining({
      seed: 77, recipe: expect.objectContaining({ name: "새 장면", seed: 77 }),
      assembled: expect.objectContaining({ characters: [expect.objectContaining({ prompt: "girl, angry" })] }),
    }));
  });

  it("전체 배치가 거절되면 보류 스냅샷과 대기 작업을 정리한다", async () => {
    vi.mocked(backend.enqueue).mockRejectedValue("큐 오류");
    await expect(useStudio.getState().generateVariations({ axes: [], seeds: [1, 2] })).rejects.toBe("큐 오류");
    expect(useStudio.getState()).toMatchObject({ pending: {}, jobs: [], submitting: false, lastError: "큐 오류" });
  });
});
