import { useCallback, useEffect, useRef } from "react";

export const uid = () => Math.random().toString(16).slice(2, 10);
export const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };
export const totalBlocks = (list) => list.reduce((n, b) => n + 1 + (b.children ? b.children.length : 0), 0);
/** Put block `from` before block `before` (null = the end). */
export const reorderBlocks = (blocks, from, before) => {
  const list = [...blocks];
  const [item] = list.splice(from, 1);
  list.splice(before === null ? list.length : before > from ? before - 1 : before, 0, item);
  return list;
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
