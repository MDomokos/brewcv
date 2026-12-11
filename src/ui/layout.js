// Where the page and the sidebar go. Pure: numbers in, numbers out (checks/shell-check.mjs).
// The sidebar is one skinny column at the right (316px under 1400px windows, 340px from there, wider on a large screen: sideWidth); the page is centred
// in the room left of it (folded, left of the 54px strips), so no selection and no switch between Edit, Design and Export moves it. A page is always as big as the window's height allows;
// several pages sit beside each other, all in view when the row fits the room (with the sidebar folded, a little smaller), otherwise the view travels sideways from page to page
// (the sidebar floats over the rest). Under PHONE_MAX the column is a bottom sheet.

// The gutter round the page and the sidebar: 16 up to 1280 wide, then 1px more per 40 of width, so a large screen keeps them off the edge (32 at 1920, 48 at 2560, the most).
// A live binding: computeLayout and sideWidth set it from the width they are given, and shell.js copies it to --G.
export let G = 16;
export const gutterFor = vw => Math.max(16, Math.min(48, Math.round(16 + (vw - 1280) / 40)));
// The sidebar's width: what is left beside two pages of the widest paper, side by side at the height a page is fitted to, so a two-page
// resume is never covered and the width does not change from one resume to the next; never less than it was (316 on a laptop, 340 from
// 1400 wide) and never more than SIDE_MAX, so it does not take over a very large screen. A resume limited to one page (oneUp) never shows
// two, so it may have up to SIDE_ONE_EXTRA more, as long as its one page stays uncovered.
export const SIDE_MAX = 520, SIDE_ONE_EXTRA = 100;
export function sideWidth(vw, vh = 900, oneUp = false){
  G = gutterFor(vw);
  const min = vw < 1400 ? 316 : 340, H = vh - 2 * G, free = n => vw - FOLD_W - 4 * G - SIDE_EDGE - Math.max(...Object.values(PAGE_SIZE).map(p => n * H * p.w / p.h + (n - 1) * PAGE_GAP * H / p.h));
  const two = Math.max(min, free(2)), w = oneUp ? Math.max(two, Math.min(free(1), min + SIDE_ONE_EXTRA)) : two;
  return Math.round(Math.min(SIDE_MAX, w));
}
// The width the person set with the sidebar's handle (sidewidth.js): never under the narrowest the views are checked at, never over SIDE_CAP or half the window.
export const SIDE_MIN = 316, SIDE_CAP = 640;
export const sideMax = vw => Math.max(SIDE_MIN, Math.min(SIDE_CAP, Math.floor(vw / 2)));
export const clampSide = (w, vw) => Math.max(SIDE_MIN, Math.min(sideMax(vw), Math.round(w)));
export const FOLD_W = 54;                               // the folded sidebar's two strips; sideWidth keeps this room too, so the open sidebar keeps its width
export const SIDE_EDGE = 8;                             // the sidebar's extra gutter at the window's right edge: room for the card's stacked sheets
export const ZOOM_MIN = 0.4, ZOOM_MAX = 4;
export const PAGE_GAP = 24;           // between pages, in page px
export const FOLDED_SPREAD = 0.8;     // the sidebar folded: two pages share the room if each keeps this share of a page's full size

export const PAGE_SIZE = {
  'us-letter': { w: 816, h: 1056, mm: [215.9, 279.4] },
  a4: { w: 794, h: 1123, mm: [210, 297] },
  'a4-hu': { w: 794, h: 1123, mm: [210, 297] },
};
export const pageSize = format => PAGE_SIZE[format] ?? PAGE_SIZE.a4;

// Below this width the window is a phone: the page fills the width and the column becomes a bottom sheet.
export const PHONE_MAX = 720;
export const SHEET_VH = 0.42;          // the bottom sheet's share of the height
// A touch screen the size of a tablet: an iPad's shorter side is 744 px or more, a phone's under 500. Read from the screen, not the window,
// so Split View, Stage Manager or the on-screen keyboard never make a tablet a phone.
export const touchTablet = () => !!globalThis.matchMedia?.('(pointer: coarse)').matches && Math.min(globalThis.screen?.width ?? 0, globalThis.screen?.height ?? 0) >= 600;
export const phoneScreen = () => !!globalThis.matchMedia?.('(pointer: coarse)').matches && Math.min(globalThis.screen?.width ?? 0, globalThis.screen?.height ?? 0) < 500;

export const stackHeight = (format, n) => { const { h } = pageSize(format); return n * h + Math.max(0, n - 1) * PAGE_GAP; };
export const clampZoom = z => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number.isFinite(z) ? z : 1));

// `wide`: on a phone, the panel is the whole screen.
// zoom: 1 is the whole page fitted to the window.
// `slim`: the start screen and the first questions: the column is 27% of the window (340 to 392px).
// `side`: the person's choice ({ w, off }): a width of their own, or folded to its strips (the column takes no room; the page has the rest).
// `band`: the macOS desktop window's buttons float over the page's top (tauri.conf.json: titleBarStyle Overlay): nothing starts above it.
// `final`: the Export place: the column as wide as the sidebar (never folded); `finalWide`: its panel does not fit that narrow, so it is
// FINAL_X as wide (never over half the window).
export const SLIM_MIN = 340, SLIM_MAX = 392, FINAL_X = 1.5;
export function computeLayout({ vw, vh, format, pages = 1, zoom = 1, wide = false, slim = false, oneUp = false, side = null, final = false, finalWide = false, band = 0, portrait = null }){
  G = gutterFor(vw);
  const { w, h } = pageSize(format);
  const n = Math.max(1, pages);
  const z = clampZoom(zoom);
  if (portrait && vw >= PHONE_MAX && !slim) return portraitLayout({ vw, vh, w, h, n, z, final, ...portrait });
  if (vw < PHONE_MAX){
    const scale = (vw - G) / w * z;
    const colH = Math.round(vh * SHEET_VH);
    const height = stackHeight(format, n) * scale;
    return {
      phone: true, wide, scale, fit: (vw - G) / w, zoom: z, spread: false, stack: n > 1,
      sheet: { left: G / 2, top: G / 2, width: w * scale, height },
      col: wide ? { left: 0, top: 0, width: vw, height: vh } : { left: 0, top: vh - colH, width: vw, height: colH },
      pages: { left: 0, top: 0, width: vw, height: G + height, content: G + height, contentW: vw },
      pageStep: (h + PAGE_GAP) * scale, areaW: vw, colW: vw,
      view: null, fullHeight: false,
    };
  }
  const T = Math.max(G, band);                              // the top gutter
  const tall = (vh - T - G) / h;
  const rowW = k => k * w + (k - 1) * PAGE_GAP;
  const own = side?.w ? clampSide(side.w, vw) : sideWidth(vw, vh, oneUp);
  let colW = slim ? Math.max(SLIM_MIN, Math.min(SLIM_MAX, Math.round(vw * 0.272))) : final ? (finalWide ? Math.min(Math.round(FINAL_X * own), Math.floor(vw / 2)) : own) : side?.off ? 0 : own;
  // Export with more than one page: the column gives up its extra width (down to the sidebar's) so the pages sit whole side by side, each at least
  // FOLDED_SPREAD of a page's full size; where even that is too little, it keeps its width and the view travels from page to page
  if (final && n > 1){ const most = Math.floor(vw - 4 * G - FOLDED_SPREAD * tall * rowW(n)); if (most >= own) colW = Math.min(colW, most); }
  const railW = side?.off && !slim && !final ? FOLD_W : 0;
  if (final) side = null;
  // the room the page may have: left of the column (or the folded strips), a gutter at each side
  const edge = slim || final ? 0 : SIDE_EDGE;
  const room = vw - colW - railW - 4 * G - edge;
  const one = Math.max(0.1, Math.min(tall, room / w)), row = Math.max(0.1, Math.min(tall, room / rowW(n)));
  // side by side when the row fits at a page's full size, or, the sidebar folded or in Export, at FOLDED_SPREAD of it; else the view travels from page to page, at the same size
  const spread = n > 1 && (rowW(n) * one <= room + 1e-6 || ((!!side?.off || final) && !slim && row >= FOLDED_SPREAD * one - 1e-9));
  const fit = spread ? row : one;
  const scale = fit * z;
  const sheetW = rowW(spread ? n : 1) * fit, pageH = h * fit;      // laid for the fitted page; a zoom is the camera's
  const sheetH = pageH * z;
  const colLeft = vw - G - edge - colW;
  const areaW = colLeft - railW - G;                        // the pages' room: everything left of the column
  const mid = areaW / 2;
  const left = Math.max(G / 2, mid - sheetW / 2);
  const top = sheetH + T + G > vh ? T : Math.max(T, (vh - pageH) / 2);
  return {
    scale, fit, zoom: z, spread, phone: false, wide: false, bare: slim || final, final, colW, railW, areaW, mid,
    sheet: { left, top, width: sheetW * z, height: sheetH },
    col: { left: colLeft, top: T, width: colW, height: vh - T - G },
    // the camera's view: the room left of the column, and the width the page is fitted to
    view: { left: 0, top: T - G, width: Math.max(1, areaW), height: vh - T + G, mid, fitW: room + 2 * G },
    pages: { left: 0, top: 0, width: areaW, height: vh, content: top + sheetH + G > vh ? top + sheetH + G : vh, contentW: Math.max(areaW, left + sheetW * z + G) },
    pageStep: (h + PAGE_GAP) * scale,
    fullHeight: z === 1 && Math.abs(fit - tall) < 1e-9,
  };
}

// A tablet held upright: the page has the room above, the whole sidebar is a panel under it, as wide as the window.
// `share` the panel's part of the height the keyboard leaves (`kb` what it covers); `fold` the panel down to its top while a line is written
// (the editor card's top rows with the writing tools, and the bar under them); `left`, `right` the rail and the zoom column the page is centred between.
export const PANEL_MIN = 220, PANEL_FOLD = 172, TOP_MIN = 240, RAIL_ROOM = 76;
export const PANEL_SHARE = 0.42, PANEL_SHARE_NAMED = 0.37;      // the name card heading the panel takes a little of the page's room
export const portraitOn = (vw, vh) => vw >= PHONE_MAX && vw < 1100 && vh > vw;
// what the on-screen keyboard covers at the window's foot (0 where the browser shrinks the window for it)
export function keyboard(){
  const vv = globalThis.visualViewport;
  if (!vv || vv.scale > 1.01) return 0;      // the browser's own zoom, not a keyboard
  const c = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
  return c < 80 ? 0 : c;      // a toolbar, not a keyboard
}
function portraitLayout({ vw, vh, w, h, n, z, final, share, kb = 0, fold = false, left = 0, right = 0 }){
  const H = vh - kb;
  const ph = fold ? PANEL_FOLD : Math.round(Math.max(PANEL_MIN, Math.min(H - TOP_MIN, H * share)));
  const top = H - ph;                                       // the panel's top edge; the page's room is everything above it
  const roomW = vw - left - right, mid = left + roomW / 2;
  const fit = Math.min((roomW - 2 * G) / w, (top - 2 * G) / h);
  const sheetW = w * fit;
  return {
    scale: fit * z, fit, zoom: z, spread: false, phone: false, portrait: true, wide: false, bare: final, final, colW: vw - 2 * G, railW: 0, areaW: vw, mid: vw / 2,
    sheet: { left: mid - sheetW / 2, top: G, width: sheetW * z, height: h * fit * z },
    col: { left: G, top, width: vw - 2 * G, height: ph - G },
    view: { left, top: 0, width: roomW, height: top, mid, fitW: roomW, kb: !!kb },
    pages: { left: 0, top: 0, width: vw, height: vh, content: vh, contentW: vw },
    pageStep: (h + PAGE_GAP) * fit * z, fullHeight: false,
  };
}

// Which page is in view in a stacked sheet: the one under the window's middle.
export function pageInView(L, scrollTop, n){
  if (!L?.stack || n < 2) return 0;
  const mid = scrollTop + L.pages.height / 2 - L.sheet.top;
  return Math.max(0, Math.min(n - 1, Math.floor(mid / L.pageStep)));
}
export const pageTop = (L, i) => Math.max(0, L.sheet.top + i * L.pageStep - G);

// A CSS px is nominally 1/96 in, which no screen honours, hence the bank-card calibration.
export const CARD_MM = 85.6;
export const NOMINAL_PX_PER_MM = 96 / 25.4;
export const actualScale = pxPerMm => pxPerMm / NOMINAL_PX_PER_MM;
export const calibrationKey = (scr = globalThis.screen, dpr = globalThis.devicePixelRatio) =>
  `rb-calibration:${scr?.width ?? 0}x${scr?.height ?? 0}@${dpr ?? 1}`;
