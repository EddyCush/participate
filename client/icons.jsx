const PATHS = {
  cal: "M4 5h16v15H4zM4 10h16M9 3v4M15 3v4",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  users: "M15 11a3 3 0 1 0-6 0 3 3 0 0 0 6 0M4 21a8 8 0 0 1 16 0",
  bld: "M4 21V4h10v17M14 9h6v12M8 8h2M8 12h2M8 16h2",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M5 21a7 7 0 0 1 14 0",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "M6 6l12 12M18 6L6 18",
  out: "M9 4H5v16h4M16 8l4 4-4 4M20 12H9",
  in: "M15 4h4v16h-4M8 8l-4 4 4 4M4 12h11",
  data: "M4 19V9M10 19V5M16 19v-7M22 19H2",
  globe: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  form: "M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3",
  mail: "M3 6h18v12H3zM3 7l9 7 9-7",
  ask: "M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 115 0c0 1.7-2.5 2-2.5 4M12 17h.01",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 018 0v3",
  pages: "M8 3h10v14H8zM5 7v14h10",
  set: "M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4",
};
export const Icon = ({ name, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="ico"><path d={PATHS[name]} /></svg>
);
