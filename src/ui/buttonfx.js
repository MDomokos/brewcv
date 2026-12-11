// How the start screen's filled way in feels. Drawn by src/ui/start.js and src/ui/intro-side.css; this file only moves it.
// The lean: the button leans up to FX.tilt degrees toward the pointer, lifts a little, slides toward it and moves its flat shadow away from it; pressing flattens
// it and sinks it. A touch has no hover, so it leans while it is pressed and only then. Nothing runs unless something moves: the frame loop stops when the
// button is still. Under reduced motion (src/ui/motion.js) it stays flat.

import { reduced, onMotionChange } from './motion.js';

// the knobs: the lean (deg), the slide and the lift (px), how fast a button follows the pointer (per frame), the perspective (px)
export const FX = { tilt: 4, pan: 7, lift: 3, ease: .2, persp: 640 };
const REST = { rx: 0, ry: 0, tx: 0, ty: 0, dx: 0, dy: 0, br: 1 };
const clamp = v => Math.max(-1, Math.min(1, v));

// ---- the lean ----
const live = new Set();              // the buttons that are moving, or about to
let raf = 0;
const kick = () => { raf ||= requestAnimationFrame(tick); };
function tick(){
  raf = 0;
  let go = false;
  for (const b of live) if (b.step()) go = true;
  if (go) kick();
}

class Btn {
  constructor(w){ this.w = w; this.mv = w.querySelector('.obmv'); this.cur = { ...REST }; this.tg = { ...REST }; this.hover = this.press = this.touch = false; this.px = this.py = 0; }
  track(e){
    const r = this.w.getBoundingClientRect();
    this.px = clamp(((e.clientX - r.left) / r.width) * 2 - 1); this.py = clamp(((e.clientY - r.top) / r.height) * 2 - 1);
  }
  // where it should be now: leaning toward the pointer, pressed flat, or at rest
  aim(){
    const { hover, press, touch, px, py } = this, T = FX.tilt;
    this.w.classList.toggle('pressed', press);        // the Coffee stamp's inner rule thickens, motion or not
    if (reduced()){ this.clear(); return; }
    if (press) this.tg = { rx: touch ? -py * T * .7 : 0, ry: touch ? px * T * .7 : 0, tx: 1, ty: 2.5, dx: -2.2, dy: -3, br: 1 };
    else if (hover) this.tg = { rx: -py * T, ry: px * T, tx: px * FX.pan, ty: py * FX.pan * .5 - FX.lift, dx: 1 - px * 1.2, dy: 1.4 - py * 1.2, br: 1.05 };
    else this.tg = { ...REST };
    live.add(this); kick();
  }
  clear(){
    this.mv.style.transform = ''; for (const p of ['--dx', '--dy', '--br']) this.mv.style.removeProperty(p);
    this.cur = { ...REST }; this.tg = { ...REST }; live.delete(this);
  }
  step(){
    const c = this.cur, t = this.tg;
    let moving = false;
    for (const k in c){ const d = t[k] - c[k]; if (Math.abs(d) > .002){ c[k] += d * FX.ease; moving = true; } else c[k] = t[k]; }
    if (!moving && !this.hover && !this.press){ this.clear(); return false; }          // back at rest: no transform left to blur the text
    this.mv.style.transform = `perspective(${FX.persp}px) translate3d(${c.tx.toFixed(2)}px, ${c.ty.toFixed(2)}px, 0) rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg)`;
    this.mv.style.setProperty('--dx', `${c.dx.toFixed(2)}px`); this.mv.style.setProperty('--dy', `${c.dy.toFixed(2)}px`); this.mv.style.setProperty('--br', c.br.toFixed(3));
    return moving;
  }
}

// ---- starting up ----
const states = new WeakMap();
const btn = el => {
  const w = el?.closest?.('.obw');
  if (!w || w.classList.contains('t')) return null;        // the third is a text link: its underline answers the pointer, and it does not move
  if (!states.has(w)) states.set(w, new Btn(w));
  return states.get(w);
};

let started = false;
export function initButtonFx(){
  if (started) return;
  started = true;
  // the buttons are drawn again from time to time (the language, the drink), so the events are on the document
  document.addEventListener('pointerover', e => { const b = btn(e.target); if (b && e.pointerType !== 'touch' && !b.w.contains(e.relatedTarget)){ b.hover = true; b.track(e); b.aim(); } });
  document.addEventListener('pointermove', e => { const b = btn(e.target); if (b && (b.hover || b.press)){ b.track(e); b.aim(); } });
  document.addEventListener('pointerout', e => { const b = btn(e.target); if (b && !b.w.contains(e.relatedTarget)){ b.hover = false; b.aim(); } });
  document.addEventListener('pointerdown', e => { const b = btn(e.target); if (b){ b.press = true; b.touch = e.pointerType === 'touch'; b.track(e); b.aim(); } });
  const release = e => document.querySelectorAll('.obw.pressed').forEach(w => { const b = states.get(w); b.press = false; if (e.pointerType === 'touch') b.hover = false; b.aim(); });
  document.addEventListener('pointerup', release); document.addEventListener('pointercancel', release);
  onMotionChange(() => { document.querySelectorAll('.obw').forEach(w => states.get(w)?.aim()); });
}

