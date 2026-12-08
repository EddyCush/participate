import { createContext } from "react";

/** What the page-wide elements (banner, headline, introduction) read and edit: { pg, edit }. */
export const PageEditContext = createContext(null);
/** What the landing page renders them from: { pg, ev, title, sub, heroSel, onHeroEdit, preview, hasBanner }. */
export const PageViewContext = createContext(null);
