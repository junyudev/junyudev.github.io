// @ts-check
// Interaction adapted from the cube.jyu.app playground; the fitted geometry,
// 48° morph, spring tuning, and paint-safe SVG handoff come from Nodex.
import {
  animate as animateValue,
  motionValue,
  createRenderer,
  retireRenderer,
  glyphScene,
  baseRotation,
  rotation,
  identity,
  multiply,
  normalize,
  compose,
  distance,
  morph,
  clickAxis,
  canMerge,
} from "./cube.js";

/** @typedef {readonly [number, number, number]} Axis */
/** @typedef {readonly number[]} Matrix */
/** @typedef {"auto" | "logo" | "cube"} Mode */
/** @typedef {ReturnType<typeof animateValue>} Animation */
/** @typedef {{ get: () => number, set: (value: number) => void }} Value */
/** @typedef {{ axis: Axis, turns: Value, target: number, animation: Animation | null }} Rotor */
/** @typedef {{ axis: Axis, angle: Value, animation: Animation | null }} Return */
/** @typedef {{ id: number, x: number, y: number, px: number, py: number, time: number, dragging: boolean, velocity: Axis }} Gesture */

const stage = /** @type {HTMLButtonElement} */ (
  document.querySelector("#cube")
);
const visual = /** @type {HTMLElement} */ (stage.querySelector(".visual"));
const svg = /** @type {SVGSVGElement} */ (visual.querySelector("svg"));
const hint = /** @type {HTMLElement} */ (document.querySelector("#hint"));
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const scale = motionValue(1);
/** @type {Rotor[]} */
const rotors = [];
/** @type {ReturnType<typeof createRenderer>} */
let renderer = null;
/** @type {Return | null} */
let returning = null;
/** @type {Matrix | null} */
let held = null;
/** @type {Gesture | null} */
let gesture = null;
/** @type {Animation | null} */
let scaleAnimation = null;
let frame = 0;
let generation = 0;
let unavailable = false;
let resting = true;

/** @param {unknown} value @returns {value is Mode} */
function isMode(value) {
  return value === "auto" || value === "logo" || value === "cube";
}

/** @param {number} value */
function clampSpeed(value) {
  return Math.max(0.05, Math.min(1, value));
}

const params = new URLSearchParams(location.search);
const requestedMode = params.get("mode");
const requestedSpeed = Number(params.get("speed")?.trim() || "1");
const size = Number(params.get("scale"));
const bg = params.get("bg");
let mode = isMode(requestedMode) ? requestedMode : "auto";
let playbackSpeed = Number.isFinite(requestedSpeed)
  ? clampSpeed(requestedSpeed)
  : 1;

if (size > 0 && size <= 1) {
  const dimension = `${size * 100}vmin`;
  stage.style.width = dimension;
  stage.style.height = dimension;
}
if (bg && /^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(bg))
  document.documentElement.style.backgroundColor = `#${bg}`;
hint.hidden = params.get("hint") === "0";

/** @type {(...args: Parameters<typeof animateValue>) => Animation} */
const animate = (...args) => {
  const animation = animateValue(...args);
  if (playbackSpeed !== 1) animation.speed = playbackSpeed;
  return animation;
};

/** @param {number} value */
function setPlaybackSpeed(value) {
  const next = clampSpeed(value);
  if (next === playbackSpeed) return;
  playbackSpeed = next;
  for (const { animation } of rotors) {
    if (animation) animation.speed = next;
  }
  if (returning?.animation) returning.animation.speed = next;
  if (scaleAnimation) scaleAnimation.speed = next;
}

function hideHint() {
  hint.classList.add("hidden");
}

function pose() {
  const base = returning
    ? rotation(returning.axis, returning.angle.get())
    : held || identity();
  return multiply(
    compose(rotors.map((r) => ({ axis: r.axis, turns: r.turns.get() }))),
    base,
  );
}

function draw() {
  frame = 0;
  if (!renderer) return;
  const current = pose();
  visual.style.transform = `scale(${scale.get()})`;
  renderer.render({
    rotation: current,
    morph: mode === "logo" ? 0 : mode === "cube" ? 1 : morph(distance(current)),
    paintedLogo: mode === "logo",
    chargedScale: 1,
    color: [17 / 255, 17 / 255, 17 / 255],
    glyphScene,
  });
}

function schedule() {
  frame ||= requestAnimationFrame(draw);
}

/** @param {() => void} [onComplete] */
function spring(onComplete) {
  return {
    type: /** @type {const} */ ("spring"),
    duration: 0.56,
    bounce: 0.15,
    onUpdate: schedule,
    onComplete,
  };
}

function stopMotion() {
  generation++;
  for (const rotor of rotors) rotor.animation?.stop();
  rotors.length = 0;
  returning?.animation?.stop();
  returning = null;
  scaleAnimation?.stop();
}

function reset() {
  stopMotion();
  const pointer = gesture?.id;
  gesture = null;
  if (pointer !== undefined && stage.hasPointerCapture(pointer))
    stage.releasePointerCapture(pointer);
  held = null;
  resting = true;
  scale.set(1);
  cancelAnimationFrame(frame);
  frame = 0;
  svg.style.display = "";
  visual.style.transform = "";
  renderer?.dispose();
  renderer = null;
}

function begin() {
  if (unavailable) return false;
  if (!renderer) {
    renderer = createRenderer({
      devicePixelRatio: ((devicePixelRatio || 1) * stage.offsetWidth) / 56,
      onContextLost: reset,
    });
    if (!renderer) {
      unavailable = true;
      stage.setAttribute(
        "aria-label",
        "Cube. Interactive rendering is unavailable in this browser.",
      );
      hideHint();
      return false;
    }
    Object.assign(renderer.canvas.style, {
      width: "140%",
      height: "140%",
      left: "-20%",
      top: "-20%",
    });
    visual.append(renderer.canvas);
  }
  // Paint the new canvas before hiding the resting icon.
  draw();
  svg.style.display = "none";
  renderer.canvas.style.visibility = "visible";
  return true;
}

function showRestingLogo() {
  const retired = renderer;
  if (!retired) return;
  renderer = null;
  svg.style.display = "";
  visual.style.transform = "";
  retired.canvas.style.visibility = "hidden";
  retireRenderer({ renderer: retired });
}

function restoreRestingCube() {
  if (mode === "cube" && resting && !renderer && !document.hidden) begin();
}

function settle() {
  if (rotors.length || returning || held) return;
  const token = ++generation;
  scaleAnimation?.stop();
  scaleAnimation = animate(
    scale,
    1,
    spring(() => {
      if (token !== generation) return;
      draw();
      requestAnimationFrame(() => {
        if (token !== generation) return;
        resting = true;
        if (mode !== "cube") showRestingLogo();
      });
    }),
  );
}

function charge() {
  resting = false;
  generation++;
  scaleAnimation?.stop();
  scaleAnimation = animate(scale, 1.17, spring());
}

/** @param {Rotor} rotor */
function spin(rotor) {
  rotor.animation?.stop();
  rotor.animation = animate(
    rotor.turns,
    rotor.target,
    spring(() => {
      const index = rotors.indexOf(rotor);
      if (index < 0) return;
      rotors.splice(index, 1);
      schedule();
      settle();
    }),
  );
}

/** @param {number} x @param {number} y */
function click(x, y) {
  if (!begin()) return;
  hideHint();
  charge();
  const bounds = stage.getBoundingClientRect();
  const axis = clickAxis({
    clientX: x,
    clientY: y,
    left: bounds.left,
    top: bounds.top,
    width: bounds.width,
    height: bounds.height,
  });
  const last = rotors.at(-1);
  if (last && canMerge(last.axis, axis)) {
    last.target++;
    spin(last);
    return;
  }
  const rotor = { axis, turns: motionValue(0), target: 1, animation: null };
  rotors.push(rotor);
  spin(rotor);
}

/** @param {number[]} vector @returns {Axis} */
function unit(vector) {
  const normalized = normalize(vector);
  return [normalized[0], normalized[1], normalized[2]];
}

/** Stable axis extraction also at a half-turn, where the skew terms vanish.
 * @param {Matrix} matrix
 */
function axisAngle(matrix) {
  const angle = Math.acos(
    Math.max(-1, Math.min(1, (matrix[0] + matrix[4] + matrix[8] - 1) / 2)),
  );
  if (Math.PI - angle > 1e-5) {
    return {
      axis: unit([
        matrix[7] - matrix[5],
        matrix[2] - matrix[6],
        matrix[3] - matrix[1],
      ]),
      angle,
    };
  }
  const i = [0, 1, 2].reduce((best, next) =>
    matrix[next * 4] > matrix[best * 4] ? next : best,
  );
  const j = (i + 1) % 3,
    k = (i + 2) % 3;
  const axis = [0, 0, 0];
  axis[i] = Math.sqrt(Math.max(0, (matrix[i * 4] + 1) / 2));
  axis[j] = (matrix[i * 3 + j] + matrix[j * 3 + i]) / (4 * axis[i]);
  axis[k] = (matrix[i * 3 + k] + matrix[k * 3 + i]) / (4 * axis[i]);
  return { axis: unit(axis), angle };
}

/** @param {PointerEvent} event */
function finish(event) {
  if (!gesture || gesture.id !== event.pointerId) return;
  const ended = gesture;
  gesture = null;
  if (stage.hasPointerCapture(event.pointerId))
    stage.releasePointerCapture(event.pointerId);
  if (!ended.dragging) {
    if (event.type === "pointerup") click(event.clientX, event.clientY);
    return;
  }
  if (!held) return;
  const { axis, angle } = axisAngle(held);
  const velocity =
    event.type === "pointerup" && event.timeStamp - ended.time < 80
      ? axis.reduce(
          (sum, component, index) => sum + component * ended.velocity[index],
          0,
        )
      : 0;
  const value = motionValue(angle);
  const current = {
    axis,
    angle: value,
    animation: /** @type {Animation | null} */ (null),
  };
  returning = current;
  held = null;
  // A quick release carries angular velocity into the spring instead of snapping home.
  current.animation = animate(value, 0, {
    type: "spring",
    stiffness: 110,
    damping: 15,
    velocity,
    onUpdate: schedule,
    onComplete: () => {
      if (returning !== current) return;
      returning = null;
      schedule();
      settle();
    },
  });
}

stage.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !event.isPrimary || gesture) return;
  hideHint();
  stage.setPointerCapture(event.pointerId);
  gesture = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    px: event.clientX,
    py: event.clientY,
    time: event.timeStamp,
    dragging: false,
    velocity: [0, 0, 0],
  };
});

stage.addEventListener("pointermove", (event) => {
  if (!gesture || gesture.id !== event.pointerId) return;
  if (
    !gesture.dragging &&
    Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 5
  )
    return;
  if (!gesture.dragging) {
    if (!begin()) return;
    const current = pose();
    stopMotion();
    held = current;
    gesture.dragging = true;
    charge();
  }
  const dx = event.clientX - gesture.px,
    dy = event.clientY - gesture.py;
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const camera = [dy / length, -dx / length, 0];
  const b = baseRotation;
  const axis = /** @type {Axis} */ ([
    b[0] * camera[0] + b[3] * camera[1],
    b[1] * camera[0] + b[4] * camera[1],
    b[2] * camera[0] + b[5] * camera[1],
  ]);
  const angle = (-length * 0.012 * 280) / stage.getBoundingClientRect().width;
  const elapsed = Math.max(8, event.timeStamp - gesture.time) / 1000;
  const speed = Math.max(-25, angle / elapsed);
  gesture.velocity = [axis[0] * speed, axis[1] * speed, axis[2] * speed];
  gesture.px = event.clientX;
  gesture.py = event.clientY;
  gesture.time = event.timeStamp;
  held = multiply(rotation(axis, angle), held);
  schedule();
});

stage.addEventListener("pointerup", finish);
stage.addEventListener("pointercancel", finish);
stage.addEventListener("lostpointercapture", finish);
stage.addEventListener("click", (event) => {
  if (event.detail !== 0) return; // Native keyboard and assistive-technology activation.
  const bounds = stage.getBoundingClientRect();
  click(bounds.left + bounds.width * 0.89, bounds.top + bounds.height * 0.11);
});

addEventListener("message", (event) => {
  if (event.origin !== location.origin || event.source !== window.parent)
    return;
  const data = event.data;
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.type !== "playground-config"
  )
    return;
  if ("mode" in data && !isMode(data.mode)) return;
  if (
    "speed" in data &&
    (typeof data.speed !== "number" || !Number.isFinite(data.speed))
  )
    return;

  if (typeof data.speed === "number") setPlaybackSpeed(data.speed);
  if (!data.mode || data.mode === mode) return;
  mode = data.mode;
  if (!resting) schedule();
  else if (mode === "cube") restoreRestingCube();
  else showRestingLogo();
});

addEventListener("message", (event) => {
  if (
    event.origin !== location.origin ||
    event.source !== window.parent ||
    reduced.matches
  )
    return;
  const data = event.data;
  if (
    !data ||
    data.type !== "playground-scroll" ||
    typeof data.progress !== "number"
  )
    return;
  if (!Number.isFinite(data.progress) || data.progress < 0 || data.progress > 1)
    return;
  stage.style.setProperty("--scroll-scale", String(1 - 0.3 * data.progress));
});

reduced.addEventListener("change", () =>
  stage.style.removeProperty("--scroll-scale"),
);
let initialResize = true;
new ResizeObserver(() => {
  if (initialResize) {
    initialResize = false;
    return;
  }
  reset();
  restoreRestingCube();
}).observe(stage);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) reset();
  else restoreRestingCube();
});
addEventListener("pagehide", reset);
addEventListener("pageshow", restoreRestingCube);

restoreRestingCube();
window.parent.postMessage({ type: "playground-ready" }, location.origin);
