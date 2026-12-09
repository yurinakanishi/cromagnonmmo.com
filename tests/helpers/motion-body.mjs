// Synthetic BlazePose bodies for deterministic tests, never camera data.
// A 3D skeleton in MediaPipe world axes (metres, origin between the hips, x toward the image
// right, y down, z away from the camera) is projected through a 640×480 pinhole camera.
import assert from 'node:assert/strict';
import { MotionBodyInput } from '../../dist/src/motion-body-input.js';

export const WIDTH = 640,
  HEIGHT = 480;
const FOCAL = 600,
  DISTANCE = 2.5,
  HIP_HEIGHT = 0.2;
const rad = (deg) => (deg * Math.PI) / 180;

/**
 * One arm in body-local axes: L = player's left, U = down, F = forward. lateral/forward move
 * the wrist (and partly the elbow) sideways or toward the camera at the same height; wave
 * turns the hand at the wrist, moving the knuckles this far sideways (metres, + = left).
 */
function arm(sign, { swing = 0, elbow = 170, lateral = 0, forward = 0, wave = 0 } = {}) {
  const shoulder = { L: 0.18 * sign, U: -0.5, F: 0 };
  const a = rad(swing);
  const elbowAt = {
    L: shoulder.L + lateral * 0.4,
    U: shoulder.U + 0.3 * Math.cos(a),
    F: shoulder.F + 0.3 * Math.sin(a) + forward * 0.4,
  };
  const b = a + rad(180 - elbow);
  const wrist = {
    L: shoulder.L + lateral,
    U: shoulder.U + 0.3 * Math.cos(a) + 0.27 * Math.cos(b),
    F: shoulder.F + 0.3 * Math.sin(a) + 0.27 * Math.sin(b) + forward,
  };
  const hand = {
    L: wrist.L + wave,
    U: wrist.U + 0.08 * Math.cos(b),
    F: wrist.F + 0.08 * Math.sin(b),
  };
  return { shoulder, elbow: elbowAt, wrist, hand };
}

/**
 * yaw: degrees turned toward the player's own left. left/right: arm poses
 * ({ swing: degrees forward, elbow: interior angle, lateral: metres to the player's left }).
 * rise: metres the whole body is lifted (a jump). closer: metres toward the camera.
 */
export function syntheticBody({
  yaw = 0,
  left = {},
  right = {},
  rise = 0,
  closer = 0,
  offsetX = 0,
  jitter = 0,
  seed = 1,
  hideWrists = false,
  hands = null,
} = {}) {
  const t = rad(yaw);
  const local = {
    0: { L: 0, U: -0.72, F: 0.1 },
    23: { L: 0.1, U: 0, F: 0 },
    24: { L: -0.1, U: 0, F: 0 },
    25: { L: 0.1, U: 0.45, F: 0.02 },
    26: { L: -0.1, U: 0.45, F: 0.02 },
    27: { L: 0.1, U: 0.9, F: 0 },
    28: { L: -0.1, U: 0.9, F: 0 },
  };
  for (const [side, sign, ids] of [
    [left, 1, [11, 13, 15, 17, 19, 21]],
    [right, -1, [12, 14, 16, 18, 20, 22]],
  ]) {
    const a = arm(sign, side);
    [local[ids[0]], local[ids[1]], local[ids[2]]] = [a.shoulder, a.elbow, a.wrist];
    for (const id of ids.slice(3)) local[id] = a.hand;
  }
  for (let i = 1; i <= 10; i++) local[i] ??= { L: (i % 2 ? 1 : -1) * 0.04, U: -0.74, F: 0.08 };
  for (let i = 29; i <= 32; i++) local[i] ??= local[i % 2 ? 27 : 28];
  let state = seed >>> 0;
  const noise = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 2 ** 32 - 0.5) * 2 * jitter;
  };
  const landmarks = [],
    world = [];
  for (let i = 0; i < 33; i++) {
    const p = local[i];
    // Turning left carries the player's left side away from the camera (+z).
    const w = {
      x: p.L * Math.cos(t) + p.F * Math.sin(t),
      y: p.U,
      z: p.L * Math.sin(t) - p.F * Math.cos(t),
    };
    const cx = w.x + offsetX,
      cy = w.y + HIP_HEIGHT - rise,
      cz = w.z + DISTANCE - closer;
    // The raw (unmirrored) camera shows the player's left on the image right.
    const x = (WIDTH / 2 + (FOCAL * cx) / cz) / WIDTH + noise() * 0.004,
      y = (HEIGHT / 2 + (FOCAL * cy) / cz) / HEIGHT + noise() * 0.004;
    const inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    const hidden = hideWrists && [15, 16, 17, 18, 19, 20, 21, 22].includes(i);
    const v = hidden ? 0.05 : inside ? 0.98 : 0.1;
    landmarks.push({ x, y, z: (w.z * FOCAL) / DISTANCE / WIDTH, v });
    world.push({ x: w.x + noise() * 0.01, y: w.y + noise() * 0.01, z: w.z + noise() * 0.01, v });
  }
  const body = { landmarks, world };
  // The fingers as the Worker reads them (motion-hand-shape.ts): 'fist', 'open' or null.
  if (hands) body.hands = { left: handReading(hands.left), right: handReading(hands.right) };
  return body;
}

/** A hand reading of the given shape, as the Worker would send it; null for no hand. */
export function handReading(shape) {
  if (!shape) return null;
  const value = shape === 'fist' ? 0.02 : shape === 'open' ? 0.95 : 0.45;
  return {
    fingers: [value, value, value, value],
    shape: shape === 'fist' || shape === 'open' ? shape : null,
    points: Array.from({ length: 21 }, (_, i) => ({ x: 0.5 + i * 0.001, y: 0.5 })),
    score: 0.95,
    ahead: 0.2,
  };
}

/** Elbows near 90° swinging in opposite phase; positive phase = left arm forward. */
export function swingPose(time, { hz = 1, degrees = 25, elbow = 90, ...rest } = {}) {
  const swing = degrees * Math.sin(2 * Math.PI * hz * (time / 1000));
  return syntheticBody({
    ...rest,
    left: { swing, elbow, ...(rest.left ?? {}) },
    right: { swing: -swing, elbow, ...(rest.right ?? {}) },
  });
}

/**
 * Recognition one picture at a time, as the camera really runs it: the next picture is taken
 * when the previous result arrives, an analysis takes took(i) ms, and the game reads the
 * controls every 70 ms (main.ts) whenever it likes. Records what the game saw.
 */
export function serialDriver(took) {
  const input = new MotionBodyInput();
  input.start();
  input.calibrate();
  let sampled = 0,
    nextRead = 70,
    id = 0,
    lastRead = null;
  const seen = { states: new Set(), actions: [], walkMs: 0, runMs: 0 };
  const read = (now) => {
    input.read(now);
    seen.actions.push(...input.consumeActions(now).map((e) => e.action));
    seen.states.add(input.state);
    if (lastRead !== null) {
      if (input.walking) seen.walkMs += now - lastRead;
      if (input.running) seen.runMs += now - lastRead;
    }
    lastRead = now;
  };
  /** make: a body, or a function of the picture's time (ms) returning one. */
  const hold = (make, ms) => {
    const end = sampled + ms;
    while (sampled < end) {
      const arrival = sampled + took(id);
      while (nextRead < arrival) {
        read(nextRead);
        nextRead += 70;
      }
      input.accept(
        {
          sessionId: input.sessionId,
          frameId: ++id,
          sampledAtMainMs: sampled,
          width: WIDTH,
          height: HEIGHT,
          body: typeof make === 'function' ? make(sampled) : make,
        },
        arrival,
      );
      sampled = arrival;
    }
  };
  hold(syntheticBody(), 1500);
  assert.equal(input.state, 'ACTIVE');
  return {
    input,
    hold,
    seen,
    /** Forget what the game saw so far. */
    reset() {
      seen.states.clear();
      seen.actions.length = 0;
      seen.walkMs = seen.runMs = 0;
    },
    get time() {
      return sampled;
    },
  };
}

/** Drives MotionBodyInput at a fixed recognition rate and records every emitted action. */
export function bodyDriver(hz = 20, setup = {}) {
  const input = new MotionBodyInput();
  Object.assign(input, setup);
  input.start();
  input.calibrate();
  let time = 0,
    id = 0,
    intent;
  const events = [];
  const frame = (body = syntheticBody(), dt = 1000 / hz) => {
    time += dt;
    input.accept(
      {
        sessionId: input.sessionId,
        frameId: ++id,
        sampledAtMainMs: time,
        width: WIDTH,
        height: HEIGHT,
        body,
      },
      time,
    );
    intent = input.read(time);
    events.push(...input.consumeActions(time).map((e) => e.action));
    return intent;
  };
  /** make: a body, or a function of the current time (ms) returning one. */
  const hold = (make = syntheticBody(), ms = 500) => {
    const end = time + ms;
    while (time < end - 0.001) frame(typeof make === 'function' ? make(time) : make);
    return intent;
  };
  hold(syntheticBody(), 3000);
  assert.equal(input.state, 'ACTIVE');
  return {
    input,
    frame,
    hold,
    events,
    /** Actions recorded since the last call. */
    take() {
      return events.splice(0);
    },
    get time() {
      return time;
    },
    get intent() {
      return intent;
    },
  };
}
