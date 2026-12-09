import { useCallback, useEffect, useRef } from "react";

export const uid = () => Math.random().toString(16).slice(2, 10);
export const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };
export const totalBlocks = (list) => list.reduce((n, b) => n + 1 + (b.children ? b.children.length : 0), 0);
export const findLoc = (blocks, id) => {
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].id === id) return { i, ci: null };
    const ci = (blocks[i].children || []).findIndex((c) => c.id === id);
    if (ci >= 0) return { i, ci };
  }
  return null;
};
export const getBlock = (blocks, id) => { const l = findLoc(blocks, id); return l ? (l.ci === null ? blocks[l.i] : blocks[l.i].children[l.ci]) : null; };
export const updateBlock = (blocks, id, patch) => blocks.map((b) => (b.id === id ? { ...b, ...patch } : b.children ? { ...b, children: b.children.map((c) => (c.id === id ? { ...c, ...patch } : c)) } : b));

/** Take a block (top level or inside a row) out of the tree. A row left empty disappears. */
export const removeById = (blocks, id) => extract(blocks, id).blocks;
const extract = (blocks, id) => {
  const l = findLoc(blocks, id);
  if (!l) return { blocks, item: null };
  if (l.ci === null) return { blocks: blocks.filter((_, j) => j !== l.i), item: blocks[l.i] };
  const row = blocks[l.i];
  const children = row.children.filter((_, k) => k !== l.ci);
  return { blocks: children.length ? blocks.map((b, j) => (j === l.i ? { ...row, children } : b)) : blocks.filter((_, j) => j !== l.i), item: row.children[l.ci] };
};
const newRow = (children) => ({ id: uid(), type: "row", hidden: false, menuLabel: "", style: {}, perRow: Math.min(4, Math.max(2, children.length)), widths: "equal", valign: "center", gap: "medium", layout: children.every((c) => c.type === "button") ? "inline" : "grid", justify: "start", children });

/**
 * Move a block. dest is { end: true } or { id, kind } where kind is before, after (above or below that block)
 * or left, right (beside it: this puts the two on the same line, in a row).
 */
export const moveItem = (blocks, srcId, dest) => {
  const src = getBlock(blocks, srcId);
  if (!src || dest.id === srcId) return blocks;
  if (src.type === "row" && (src.children || []).some((c) => c.id === dest.id)) return blocks; // not into itself
  const { blocks: rest, item } = extract(blocks, srcId);
  if (dest.end) return [...rest, item];
  const l = findLoc(rest, dest.id);
  if (!l) return blocks;
  let kind = dest.kind;
  if ((kind === "left" || kind === "right") && item.type === "row") kind = kind === "left" ? "before" : "after"; // rows can't go inside rows
  if (kind === "left" || kind === "right") {
    const left = kind === "left";
    if (l.ci !== null) {
      const row = rest[l.i];
      const children = [...row.children];
      children.splice(l.ci + (left ? 0 : 1), 0, item);
      return rest.map((b, j) => (j === l.i ? { ...row, children, perRow: Math.min(4, Math.max(row.perRow || 2, children.length)) } : b));
    }
    const target = rest[l.i];
    if (target.type === "row") {
      const children = left ? [item, ...target.children] : [...target.children, item];
      return rest.map((b, j) => (j === l.i ? { ...target, children, perRow: Math.min(4, Math.max(target.perRow || 2, children.length)) } : b));
    }
    return rest.map((b, j) => (j === l.i ? newRow(left ? [item, target] : [target, item]) : b));
  }
  const at = l.i + (kind === "after" ? 1 : 0);
  return [...rest.slice(0, at), item, ...rest.slice(at)];
};
export const removeBlock = (blocks, i) => blocks.filter((_, j) => j !== i);
export const removeChild = (blocks, i, ci) => blocks.map((b, j) => (j === i ? { ...b, children: b.children.filter((_, k) => k !== ci) } : b));

/** Keeps the editor tab and the live preview tab in step (same browser, same event) through a broadcast channel. */
export function usePageSync(eventId, handlers) {
  const me = useRef(uid());
  const chan = useRef(null);
  const h = useRef(handlers);
  h.current = handlers;
  useEffect(() => {
    if (!eventId || typeof BroadcastChannel === "undefined") return undefined;
    const c = new BroadcastChannel(`participate-page-${eventId}`);
    chan.current = c;
    c.onmessage = (m) => {
      const d = m.data || {};
      if (d.from === me.current) return;
      if (d.type === "state") h.current.onState?.(d.page);
      if (d.type === "hello") h.current.onHello?.();
      if (d.type === "saved") h.current.onSaved?.();
    };
    return () => { c.close(); chan.current = null; };
  }, [eventId]);
  return useCallback((type, extra = {}) => chan.current?.postMessage({ type, from: me.current, ...extra }), []);
}

/** Put a new block before the block with this id (or at the end when beforeId is empty). */
export const insertBefore = (blocks, beforeId, nb) => { const i = beforeId ? blocks.findIndex((b) => b.id === beforeId) : -1; return i < 0 ? [...blocks, nb] : [...blocks.slice(0, i), nb, ...blocks.slice(i)]; };
const cloneDeep = (b) => ({ ...JSON.parse(JSON.stringify(b)), id: uid(), ...(b.children ? { children: b.children.map(cloneDeep) } : {}) });
/** Copy a block (top level or inside a row) and put the copy right after it. Returns { blocks, id }. */
export const duplicateBlock = (blocks, id) => {
  const l = findLoc(blocks, id);
  if (!l) return { blocks, id: null };
  if (l.ci === null) { const c = cloneDeep(blocks[l.i]); return { blocks: [...blocks.slice(0, l.i + 1), c, ...blocks.slice(l.i + 1)], id: c.id }; }
  const row = blocks[l.i]; const c = cloneDeep(row.children[l.ci]);
  const children = [...row.children.slice(0, l.ci + 1), c, ...row.children.slice(l.ci + 1)];
  return { blocks: blocks.map((b, j) => (j === l.i ? { ...row, children, perRow: Math.min(4, Math.max(row.perRow || 2, children.length)) } : b)), id: c.id };
};
