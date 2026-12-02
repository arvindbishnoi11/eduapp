/** Animations: counters, confetti, XP floaters, level-up celebration. */
import { h } from "./dom.js";
import { icon } from "./icons.js";

export const reduceMotion = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Animate a number from its current value to `to`. */
export function animateCounter(el, to, { duration = 900, format = value => String(Math.round(value)) } = {}) {
  const target = Number(to) || 0;
  if (!el) return;
  if (reduceMotion()) { el.textContent = format(target); return; }
  const from = Number(String(el.dataset.value ?? el.textContent).replace(/[^0-9.-]/g, "")) || 0;
  if (from === target) { el.textContent = format(target); return; }
  const start = performance.now();
  const tick = now => {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = format(from + (target - from) * eased);
    if (progress < 1) requestAnimationFrame(tick);
    else el.dataset.value = String(target);
  };
  requestAnimationFrame(tick);
}

/**
 * Animate every stat card marked `data-counter` inside a container.
 * Called once per navigation (see core/router.js) so dashboards — including the
 * admin overview — count up instead of appearing as static text.
 */
export function animateCounters(root) {
  const nodes = root?.querySelectorAll ? root.querySelectorAll("[data-counter]") : [];
  let index = 0;
  for (const el of nodes) {
    const raw = String(el.dataset.target ?? "").trim();
    const match = /^([^0-9-]*)(-?[\d.,]+)(.*)$/.exec(raw);
    if (!match) { el.textContent = raw; continue; }
    const [, prefix, numberText, suffix] = match;
    const grouped = numberText.includes(",");
    const decimals = (numberText.split(".")[1] || "").length;
    const target = Number(numberText.replace(/,/g, ""));
    if (!Number.isFinite(target)) { el.textContent = raw; continue; }
    const format = value => `${prefix}${formatPlainNumber(value, decimals, grouped)}${suffix}`;
    el.textContent = format(0);
    const delay = Math.min(index, 10) * 45;
    index += 1;
    if (reduceMotion()) { el.textContent = format(target); continue; }
    setTimeout(() => animateCounter(el, target, { duration: 820, format }), delay);
  }
}

function formatPlainNumber(value, decimals, grouped) {
  const rounded = decimals ? value.toFixed(decimals) : String(Math.round(value));
  if (!grouped) return rounded;
  const [whole, fraction] = rounded.split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${withCommas}.${fraction}` : withCommas;
}

/** Small "+5 XP" floater near a screen position. */
export function floatXp(text, x, y) {
  if (reduceMotion()) return;
  const el = h("div", { class: "xp-float", text });
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

const CONFETTI_COLORS = ["#8b5cf6", "#22d3ee", "#34d399", "#fbbf24", "#fb7185", "#a78bfa"];

export function confetti({ count = 90, duration = 2600 } = {}) {
  if (reduceMotion()) return;
  const container = h("div", { "aria-hidden": "true" });
  container.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:179;overflow:hidden";
  for (let i = 0; i < count; i++) {
    const piece = h("i", { class: "confetti-piece" });
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    piece.style.setProperty("--dx", `${(Math.random() - 0.5) * 220}px`);
    piece.style.animationDuration = `${duration * (0.6 + Math.random() * 0.7)}ms`;
    piece.style.animationDelay = `${Math.random() * 320}ms`;
    piece.style.transform = `rotate(${Math.random() * 360}deg)`;
    container.appendChild(piece);
  }
  document.body.appendChild(container);
  setTimeout(() => container.remove(), duration + 900);
}

/** Full-screen level-up celebration with a sound toggle. */
export function levelUpModal({ level, levelName, xp, soundEnabled = true, onClose }) {
  const card = h("div", { class: "level-up-card", role: "dialog", "aria-modal": "true", "aria-label": `Level ${level} reached` });
  card.append(
    h("div", { class: "level-up-badge", text: String(level) }),
    h("p", { class: "eyebrow", style: "justify-content:center;margin-bottom:8px" }, "LEVEL UP"),
    h("h2", { style: "margin-bottom:6px" }, `You reached ${levelName}`),
    h("p", { class: "muted", text: `${xp} XP earned. Keep the streak alive.` }),
    h("div", { class: "row center gap-12", style: "margin-top:22px;flex-wrap:wrap" },
      h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: toggleSound }, `${soundEnabled ? "🔊 Sound on" : "🔇 Sound off"}`),
      h("button", { class: "btn btn-primary", type: "button", onclick: close }, "Continue")
    )
  );
  const overlay = h("div", { class: "level-up" }, card);
  document.body.appendChild(overlay);
  confetti();
  if (soundEnabled) playChime();

  function toggleSound(event) {
    const next = !soundEnabled;
    soundEnabled = next;
    try { localStorage.setItem("easygame-levelup-sound", next ? "on" : "off"); } catch { /* ignore */ }
    event.currentTarget.textContent = next ? "🔊 Sound on" : "🔇 Sound off";
    if (next) playChime();
  }

  function close() {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
    onClose?.();
  }
  function onKey(e) { if (e.key === "Escape" || e.key === "Enter") close(); }
  document.addEventListener("keydown", onKey);
  const focusBtn = card.querySelector(".btn-primary");
  requestAnimationFrame(() => focusBtn.focus());
  return { close, el: overlay };
}

/** Tiny WebAudio chime — no asset downloads. */
function playChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.09 + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.09);
      osc.stop(ctx.currentTime + i * 0.09 + 0.55);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1400);
  } catch { /* audio is a nicety, never fatal */ }
}

export function levelUpSoundEnabled() {
  try { return localStorage.getItem("easygame-levelup-sound") !== "off"; } catch { return true; }
}

/** Reveal-on-scroll for cards and sections. */
export function revealOnScroll(root = document) {
  if (reduceMotion() || typeof IntersectionObserver === "undefined") return;
  const targets = root.querySelectorAll("[data-reveal]");
  if (!targets.length) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("rise-in");
        observer.unobserve(entry.target);
      }
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
  targets.forEach(t => observer.observe(t));
}

export { icon };
