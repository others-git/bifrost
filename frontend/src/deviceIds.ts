// The ONE place a saved device id (board widget config, room quick-control
// target) becomes a live device. Saved ids outlive the inventory they were
// picked from: cross-provider de-dup can later shadow the copy a widget points
// at (`shadowed_by` -> the native row), and a device can be disabled or removed.
// Surfaces resolve through here — never an inline `list.filter(d => ids.includes(d.id))`
// — so a stale id can neither be commanded (the server 404s a shadowed or
// disabled row, and the optimistic revert would repaint it "on" forever) nor
// count toward an aggregate's on/off state.
//
// Only de-dup shadowing is followed. A media *companion* (`companion_of`) has its
// own hiding mechanism and is left exactly as the caller found it.

type Resolvable = { id: string; enabled?: boolean; shadowed_by?: string | null };

/** Follow `shadowed_by` to the canonical row; undefined when unknown or looped. */
function canonical<T extends Resolvable>(byId: Map<string, T>, id: string): T | undefined {
  const seen = new Set<string>();
  let d = byId.get(id);
  while (d?.shadowed_by) {
    if (seen.has(d.id)) return undefined;
    seen.add(d.id);
    d = byId.get(d.shadowed_by);
  }
  return d;
}

/** Resolve one saved id; undefined when it has no controllable device. */
export function resolveSavedId<T extends Resolvable>(
  devices: readonly T[],
  id: string | undefined | null,
): T | undefined {
  if (!id) return undefined;
  const d = canonical(new Map(devices.map((x) => [x.id, x])), id);
  return d && d.enabled !== false ? d : undefined;
}

/**
 * Resolve saved ids to the devices a control may act on: a shadowed id becomes
 * its canonical (`shadowed_by`) row, duplicates collapse (first appearance
 * wins, so a saved `[shadowed, native]` is one device), and disabled or unknown
 * rows drop out.
 */
export function resolveSavedIds<T extends Resolvable>(devices: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(devices.map((x) => [x.id, x]));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const d = canonical(byId, id);
    if (!d || d.enabled === false || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push(d);
  }
  return out;
}

/**
 * Normalise a saved id list against the offerable devices (a picker's options):
 * what an editor loads as its selection, so every saved id is one the user can
 * see and deselect.
 */
export function normalizeSavedIds<T extends Resolvable>(
  all: readonly T[],
  offerable: readonly { id: string }[],
  ids: readonly string[],
): string[] {
  const ok = new Set(offerable.map((o) => o.id));
  return resolveSavedIds(all, ids)
    .map((d) => d.id)
    .filter((id) => ok.has(id));
}
