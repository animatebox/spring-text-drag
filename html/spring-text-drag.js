/**
 * AnimateBox.dev — Spring Text Drag (HTML/JS)
 * https://animatebox.dev
 *
 * Drag any letter; neighbors follow with geometric spring falloff, then bounce home.
 * © AnimateBox.dev — free / licensed use per product terms.
 */

const DEFAULTS = {
  /** Headline text; falls back to root textContent */
  text: null,
  color: null,
  /**
   * Neighbor pull strength 0–20.
   * Mapped to geometric falloff: strength = (follow/20)^distance along the glyph chain.
   */
  follow: 10,
  /** Align: left | center | right */
  align: "center",
  /** Drag spring (while following pointer / neighbors) */
  dragStiffness: 520,
  dragDamping: 38,
  dragMass: 0.4,
  /** Release spring (bounce home) */
  releaseStiffness: 240,
  releaseDamping: 13,
  releaseMass: 0.75,
};

/**
 * @param {string} char
 */
function isLineBreak(char) {
  return char === "\n";
}

/**
 * @param {string} char
 */
function isSpaceLike(char) {
  return char === " " || char === "\t";
}

/**
 * Distance along the glyph chain on the same line; null if a newline breaks the path.
 * Spaces count as characters.
 * @param {number} from
 * @param {number} to
 * @param {string[]} chars
 * @returns {number | null}
 */
function getChainDistance(from, to, chars) {
  if (from === to) return 0;
  if (isLineBreak(chars[from]) || isLineBreak(chars[to])) return null;

  const lo = Math.min(from, to);
  const hi = Math.max(from, to);

  for (let i = lo + 1; i < hi; i += 1) {
    if (isLineBreak(chars[i])) return null;
  }

  return hi - lo;
}

/**
 * Semi-implicit Euler spring step toward a target.
 * @param {{ value: number; velocity: number }} state
 * @param {number} target
 * @param {number} stiffness
 * @param {number} damping
 * @param {number} mass
 * @param {number} dt
 */
function stepSpring(state, target, stiffness, damping, mass, dt) {
  const force = -stiffness * (state.value - target);
  const damp = -damping * state.velocity;
  const accel = (force + damp) / Math.max(mass, 0.001);
  state.velocity += accel * dt;
  state.value += state.velocity * dt;

  // Settle tiny residuals
  if (
    Math.abs(state.value - target) < 0.05 &&
    Math.abs(state.velocity) < 0.05
  ) {
    state.value = target;
    state.velocity = 0;
  }
}

/**
 * @param {HTMLElement} root
 * @param {typeof DEFAULTS} opts
 */
function applyTheme(root, opts) {
  if (opts.color) root.style.setProperty("--ab-std-color", opts.color);
  if (opts.align === "left" || opts.align === "start") {
    root.style.setProperty("--ab-std-align", "left");
  } else if (opts.align === "right" || opts.align === "end") {
    root.style.setProperty("--ab-std-align", "right");
  } else {
    root.style.setProperty("--ab-std-align", "center");
  }
}

/**
 * @typedef {{
 *   el: HTMLElement | null,
 *   char: string,
 *   x: { value: number; velocity: number },
 *   y: { value: number; velocity: number },
 *   targetX: number,
 *   targetY: number,
 *   jump: boolean,
 * }} LetterState
 */

/**
 * @param {HTMLElement | string} target
 * @param {Partial<typeof DEFAULTS>} options
 * @returns {{
 *   destroy: () => void,
 *   setOptions: (next: object) => void,
 *   startDrag: (index: number, clientX: number, clientY: number) => void,
 *   moveDrag: (clientX: number, clientY: number) => void,
 *   endDrag: () => void,
 * }}
 */
function createSpringTextDrag(target, options = {}) {
  const root =
    typeof target === "string" ? document.querySelector(target) : target;
  if (!root) throw new Error("createSpringTextDrag: root element not found");

  const opts = { ...DEFAULTS, ...options };
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  /** @type {LetterState[]} */
  let letters = [];
  /** @type {string[]} */
  let chars = [];
  let destroyed = false;
  let dragging = false;
  let activeIndex = null;
  let originX = 0;
  let originY = 0;
  let raf = 0;
  let lastTs = 0;
  let releaseMode = false;

  root.classList.add("ab-spring-text-drag");
  root.dataset.animatebox = "spring-text-drag";
  root.dataset.abBrand = "AnimateBox.dev";
  root.dataset.reduced = reducedMotion ? "true" : "false";
  root.dataset.dragging = "false";

  applyTheme(root, opts);

  const content =
    (opts.text != null && String(opts.text)) ||
    (root.textContent || "").trim() ||
    "ELASTIC TEXT";

  /**
   * @param {string} text
   */
  function buildMarkup(text) {
    root.replaceChildren();
    root.setAttribute("aria-label", text);
    chars = Array.from(text);
    letters = [];

    chars.forEach((char, index) => {
      if (isLineBreak(char)) {
        const br = document.createElement("span");
        br.className = "ab-spring-text-drag__break";
        br.setAttribute("aria-hidden", "true");
        br.textContent = "\n";
        root.append(br);
        letters.push({
          el: null,
          char,
          x: { value: 0, velocity: 0 },
          y: { value: 0, velocity: 0 },
          targetX: 0,
          targetY: 0,
          jump: false,
        });
        return;
      }

      const el = document.createElement("span");
      el.className = "ab-spring-text-drag__char";
      el.setAttribute("aria-hidden", "true");
      el.dataset.index = String(index);
      el.textContent = char === " " ? "\u00A0" : char;
      if (isSpaceLike(char)) el.style.whiteSpace = "pre";

      root.append(el);
      letters.push({
        el,
        char,
        x: { value: 0, velocity: 0 },
        y: { value: 0, velocity: 0 },
        targetX: 0,
        targetY: 0,
        jump: false,
      });
    });
  }

  buildMarkup(content);

  function followStrength() {
    const safe = Math.min(20, Math.max(0, Math.round(opts.follow)));
    return safe / 20;
  }

  function applyTransforms() {
    for (const letter of letters) {
      if (!letter.el) continue;
      const x = letter.x.value;
      const y = letter.y.value;
      if (x === 0 && y === 0) {
        letter.el.style.transform = "";
      } else {
        letter.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
    }
  }

  function tick(ts) {
    if (destroyed) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min((ts - lastTs) / 1000, 0.032);
    lastTs = ts;

    const stiffness = releaseMode ? opts.releaseStiffness : opts.dragStiffness;
    const damping = releaseMode ? opts.releaseDamping : opts.dragDamping;
    const mass = releaseMode ? opts.releaseMass : opts.dragMass;

    let moving = false;
    for (const letter of letters) {
      if (!letter.el) continue;

      if (letter.jump) {
        letter.x.value = letter.targetX;
        letter.y.value = letter.targetY;
        letter.x.velocity = 0;
        letter.y.velocity = 0;
        letter.jump = false;
      } else {
        stepSpring(letter.x, letter.targetX, stiffness, damping, mass, dt);
        stepSpring(letter.y, letter.targetY, stiffness, damping, mass, dt);
      }

      if (
        letter.x.value !== letter.targetX ||
        letter.y.value !== letter.targetY ||
        letter.x.velocity !== 0 ||
        letter.y.velocity !== 0
      ) {
        moving = true;
      }
    }

    applyTransforms();

    if (dragging || moving) {
      raf = requestAnimationFrame(tick);
    } else {
      raf = 0;
      lastTs = 0;
      releaseMode = false;
    }
  }

  function ensureLoop() {
    if (raf || reducedMotion) return;
    lastTs = 0;
    raf = requestAnimationFrame(tick);
  }

  /**
   * @param {number} clientX
   * @param {number} clientY
   */
  function applyDragTargets(clientX, clientY) {
    if (activeIndex == null) return;

    const deltaX = clientX - originX;
    const deltaY = clientY - originY;
    const strengthBase = followStrength();

    letters.forEach((letter, index) => {
      if (!letter.el || isLineBreak(letter.char)) return;

      const distance = getChainDistance(activeIndex, index, chars);
      if (distance == null) {
        letter.targetX = 0;
        letter.targetY = 0;
        letter.jump = false;
        return;
      }

      if (distance === 0) {
        letter.targetX = deltaX;
        letter.targetY = deltaY;
        letter.jump = true;
        return;
      }

      const strength = Math.pow(strengthBase, distance);
      letter.targetX = deltaX * strength;
      letter.targetY = deltaY * strength;
      letter.jump = false;
    });

    ensureLoop();
  }

  /**
   * @param {number} index
   * @param {number} clientX
   * @param {number} clientY
   */
  function startDrag(index, clientX, clientY) {
    if (destroyed || reducedMotion) return;
    const letter = letters[index];
    if (!letter || !letter.el) return;

    releaseMode = false;
    dragging = true;
    activeIndex = index;
    originX = clientX;
    originY = clientY;
    root.dataset.dragging = "true";

    // Zero velocities so a new grab feels immediate
    for (const l of letters) {
      l.x.velocity = 0;
      l.y.velocity = 0;
    }

    applyDragTargets(clientX, clientY);
  }

  /**
   * @param {number} clientX
   * @param {number} clientY
   */
  function moveDrag(clientX, clientY) {
    if (!dragging || activeIndex == null) return;
    applyDragTargets(clientX, clientY);
  }

  function endDrag() {
    if (!dragging) return;
    dragging = false;
    activeIndex = null;
    root.dataset.dragging = "false";
    releaseMode = true;

    for (const letter of letters) {
      letter.targetX = 0;
      letter.targetY = 0;
      letter.jump = false;
    }

    ensureLoop();
  }

  /**
   * @param {PointerEvent} event
   */
  function onPointerMove(event) {
    moveDrag(event.clientX, event.clientY);
  }

  function onPointerUp() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    endDrag();
  }

  /**
   * @param {PointerEvent} event
   */
  function onPointerDown(event) {
    if (reducedMotion) return;
    if (event.button !== 0) return;

    const el = event.target;
    if (!(el instanceof HTMLElement)) return;
    if (!el.classList.contains("ab-spring-text-drag__char")) return;

    const index = Number(el.dataset.index);
    if (!Number.isFinite(index)) return;

    event.preventDefault();
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }

    startDrag(index, event.clientX, event.clientY);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  }

  if (!reducedMotion) {
    root.addEventListener("pointerdown", onPointerDown);
  }

  return {
    startDrag,
    moveDrag,
    endDrag,
    setOptions(next) {
      Object.assign(opts, next);
      applyTheme(root, opts);
      if (next.text != null) {
        buildMarkup(String(next.text));
      }
    },
    destroy() {
      destroyed = true;
      dragging = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      root.removeEventListener("pointerdown", onPointerDown);
      root.replaceChildren();
      root.removeAttribute("aria-label");
      delete root.dataset.animatebox;
      delete root.dataset.abBrand;
      delete root.dataset.reduced;
      delete root.dataset.dragging;
      root.classList.remove("ab-spring-text-drag");
    },
  };
}

globalThis.createSpringTextDrag = createSpringTextDrag;
