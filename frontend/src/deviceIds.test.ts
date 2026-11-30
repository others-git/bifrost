import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { normalizeSavedIds, resolveSavedId, resolveSavedIds } from "./deviceIds";
import { useKeyedToggleWrite } from "./components/useWrite";

type Dev = { id: string; enabled?: boolean; shadowed_by?: string | null };

const native: Dev = { id: "native", enabled: true };
const ha: Dev = { id: "ha", enabled: true, shadowed_by: "native" };
const off: Dev = { id: "off", enabled: false };
const all = [native, ha, off, { id: "other" }];

describe("resolveSavedIds", () => {
  it("resolves a shadowed id to its native row", () => {
    expect(resolveSavedIds(all, ["ha"]).map((d) => d.id)).toEqual(["native"]);
  });
  it("dedupes a shadowed + native pair, keeping first appearance", () => {
    expect(resolveSavedIds(all, ["ha", "other", "native"]).map((d) => d.id)).toEqual(["native", "other"]);
  });
  it("drops disabled and unknown rows; an unset enabled flag counts as enabled", () => {
    expect(resolveSavedIds(all, ["off", "nope", "other"]).map((d) => d.id)).toEqual(["other"]);
  });
  it("drops a shadow whose canonical row is missing, disabled, or in a loop", () => {
    const list: Dev[] = [
      { id: "x", shadowed_by: "gone" },
      { id: "y", shadowed_by: "off" },
      off,
      { id: "p", shadowed_by: "q" },
      { id: "q", shadowed_by: "p" },
    ];
    expect(resolveSavedIds(list, ["x", "y", "p"])).toEqual([]);
  });
});

describe("resolveSavedId", () => {
  it("resolves one id, or undefined when uncontrollable", () => {
    expect(resolveSavedId(all, "ha")?.id).toBe("native");
    expect(resolveSavedId(all, "off")).toBeUndefined();
    expect(resolveSavedId(all, undefined)).toBeUndefined();
  });
});

describe("normalizeSavedIds", () => {
  it("keeps only ids the picker can show, so none is invisible", () => {
    const offered = [native, { id: "other" }];
    expect(normalizeSavedIds(all, offered, ["ha", "off", "other", "native"])).toEqual(["native", "other"]);
  });
});

describe("saved group [shadowed, native] power toggle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  type P = Dev & { on: boolean };
  // The group widget's flow, minus rendering: resolve saved ids, anyOn -> next,
  // fan through the keyed write plane, revert on failure. The "server" 404s the
  // shadowed row exactly like apply_power_state.
  function setup(resolve: (list: P[], ids: string[]) => P[]) {
    const sent: [string, boolean][] = [];
    const { result } = renderHook(() => {
      const [list, setList] = useState<P[]>([
        { id: "ha", enabled: true, shadowed_by: "native", on: true },
        { id: "native", enabled: true, on: true },
        { id: "lamp", enabled: true, on: true },
      ]);
      const paint = (id: string, on: boolean) =>
        setList((l) => l.map((d) => (d.id === id ? { ...d, on } : d)));
      const write = useKeyedToggleWrite<boolean>({
        write: (id, on) => {
          sent.push([id, on]);
          return id === "ha" ? "404" : null;
        },
        onOptimistic: paint,
        onRevert: (id, on) => paint(id, !on),
      });
      const targets = resolve(list, ["ha", "native", "lamp"]);
      const toggle = () => {
        const next = !targets.some((t) => t.on);
        for (const t of targets) write(t.id, next);
      };
      return { toggle, targets };
    });
    return { result, sent };
  }
  const flush = async () => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => void vi.advanceTimersByTime(400));
  };

  it("toggles off then on, never commanding the shadowed copy", async () => {
    const { result, sent } = setup(resolveSavedIds);
    act(() => result.current.toggle());
    await flush();
    act(() => result.current.toggle());
    await flush();
    expect(sent).toEqual([
      ["native", false],
      ["lamp", false],
      ["native", true],
      ["lamp", true],
    ]);
  });

  it("(unfixed id matching) is stuck sending off: the reverted shadow stays on", async () => {
    const naive = (list: P[], ids: string[]) => list.filter((d) => ids.includes(d.id));
    const { result, sent } = setup(naive);
    act(() => result.current.toggle());
    await flush();
    act(() => result.current.toggle());
    await flush();
    expect(sent.filter(([, on]) => on)).toEqual([]);
  });
});
