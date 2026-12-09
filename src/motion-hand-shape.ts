import type { DetectedBody, Side } from './motion-body.js';

/**
 * Fingers for the whole-body controls: a fist pushed forward attacks,
 * an open hand waved sideways pets. The hand model reads 21 points per hand, but a player
 * two metres away shows hands of only some 40–90 pixels, too small for it to find in the
 * whole picture. So each hand is looked for in a square cut around its wrist, which the body
 * model has already placed, enlarged before the hand model reads it.
 */
export interface HandPoint {
  x: number;
  y: number;
  z: number;
}
export type HandShapeName = 'fist' | 'open';
export interface HandReading {
  /** Index, middle, ring and little finger: 0 curled – 1 straight; null when unmeasured. */
  fingers: (number | null)[];
  shape: HandShapeName | null;
  /** The 21 points on the camera picture (normalised, unmirrored), for drawing. */
  points: { x: number; y: number }[];
  /** The hand model's confidence that this is a hand. */
  score: number;
  /** How far the hand (wrist to middle knuckle) points at the camera: 1 straight at it. */
  ahead: number;
}
export type HandReadings = Record<Side, HandReading | null>;

/** The hand model's 21 points: wrist 0, then four per digit, thumb first. */
export const HAND_CONNECTIONS = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
] as const;

const finite = (p: HandPoint | undefined): p is HandPoint =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
const distance = (a: HandPoint, b: HandPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const angle = (a: HandPoint, b: HandPoint, c: HandPoint) => {
  const u = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z },
    v = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
  const n = Math.hypot(u.x, u.y, u.z) * Math.hypot(v.x, v.y, v.z);
  return (
    (Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y + u.z * v.z) / Math.max(n, 1e-9)))) *
      180) /
    Math.PI
  );
};

/**
 * Finger extension combines the middle-joint angle with the knuckle-to-tip span.
 */
export function fingerExtensions(world: HandPoint[]): (number | null)[] {
  if (world.length !== 21 || !finite(world[0]) || !finite(world[9]))
    return [null, null, null, null];
  const palm = distance(world[0], world[9]);
  if (palm < 1e-6) return [null, null, null, null];
  return [5, 9, 13, 17].map((start) => {
    const joints = [start, start + 1, start + 2, start + 3].map((i) => world[i]);
    if (!joints.every(finite)) return null;
    if (joints.slice(1).some((p, i) => distance(joints[i], p) <= palm * 1e-4)) return null;
    const bend = angle(joints[0], joints[1], joints[3]);
    const bones =
      distance(joints[0], joints[1]) +
      distance(joints[1], joints[2]) +
      distance(joints[2], joints[3]);
    return Math.min(
      clamp((bend - 75) / 90),
      clamp((distance(joints[0], joints[3]) / Math.max(bones, 1e-6) - 0.35) / 0.57),
    );
  });
}

/**
 * Measures how directly the palm points toward the camera. Foreshortening can make fingers look folded.
 */
export function pointsAhead(world: HandPoint[]) {
  if (!finite(world[0]) || !finite(world[9])) return 0;
  const d = { x: world[9].x - world[0].x, y: world[9].y - world[0].y, z: world[9].z - world[0].z };
  const n = Math.hypot(d.x, d.y, d.z);
  // World z grows away from the camera.
  return n > 1e-9 ? -d.z / n : 0;
}

/**
 * The thresholds account for open hands looking partially folded when pointed at the camera.
 */
export const HAND_SHAPE = Object.freeze({
  curled: 0.3,
  extended: 0.5,
  fingers: 3,
  /** Open-ish: see openish(). */
  openishMean: 0.35,
  openishFinger: 0.4,
  openishFingers: 2,
  /** A fist read this long ago still counts for a punch (see HandShapes.fist). */
  fistMemoryMs: 1500,
  /** A hand not read clearly for this long: attack and pet go by the motion alone. */
  unreadMs: 2000,
  /**
   * A reading counts only while the wrist moves slowly enough to distinguish the finger shapes.
   */
  steadySpeed: 1.5,
});

/**
 * グー: at least three measured fingers, every one folded. パー: at least three fingers
 * straight. Anything else, or too few fingers measured, is not decided.
 */
/**
 * A hand held out flat toward the camera reads half open: the photo check's palm-down open
 * hands averaged 0.40–0.52, while a fist with one noisy finger read 0.3–0.48 on that finger
 * and averaged at most 0.23 in the gesture testing. So open-ish is an average of at
 * least openishMean with openishFingers fingers at openishFinger or more (an open hand too).
 */
export function openish(fingers: (number | null)[]) {
  const measured = fingers.filter((f): f is number => f !== null);
  return (
    measured.length >= HAND_SHAPE.fingers &&
    measured.reduce((sum, f) => sum + f, 0) / measured.length >= HAND_SHAPE.openishMean &&
    measured.filter((f) => f >= HAND_SHAPE.openishFinger).length >= HAND_SHAPE.openishFingers
  );
}
export function handShape(fingers: (number | null)[]): HandShapeName | null {
  const measured = fingers.filter((f): f is number => f !== null);
  if (measured.length < HAND_SHAPE.fingers) return null;
  if (measured.every((f) => f < HAND_SHAPE.curled)) return 'fist';
  if (measured.filter((f) => f >= HAND_SHAPE.extended).length >= HAND_SHAPE.fingers) return 'open';
  return null;
}

/**
 * Each hand's shape over the last moments: the hand model misses some pictures (a fast fist
 * blurs), so a shape it decided holds for HOLD_MS for the picture. An undecided reading does
 * not erase it. What decides an attack or a pet is only the readings taken while the hand was
 * steady (see HAND_SHAPE.steadySpeed).
 */
export class HandShapes {
  static readonly HOLD_MS = 400;
  /** The latest reading as the picture shows it, steady or not. */
  shape: Record<Side, HandShapeName | null> = { left: null, right: null };
  fingers: Record<Side, (number | null)[] | null> = { left: null, right: null };
  private decidedAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  /** When each hand was last read clearly at all, read as a fist, and read (half) open. */
  private readAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  private fistAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  private openAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  /** When each hand was last read (half) open at all, moving or not. */
  private anyOpenAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  reset() {
    this.shape = { left: null, right: null };
    this.fingers = { left: null, right: null };
    for (const times of [this.decidedAt, this.readAt, this.fistAt, this.openAt, this.anyOpenAt])
      times.left = times.right = -Infinity;
  }
  /** speed: how fast the wrist moved to this picture (shoulder widths per second). */
  update(side: Side, reading: HandReading | null, at: number, speed = 0) {
    if (reading) this.fingers[side] = reading.fingers;
    if (reading?.shape) {
      this.shape[side] = reading.shape;
      this.decidedAt[side] = at;
    } else if (at - this.decidedAt[side] > HandShapes.HOLD_MS) this.shape[side] = null;
    if (!reading && at - this.decidedAt[side] > HandShapes.HOLD_MS) this.fingers[side] = null;
    if (!reading || reading.fingers.filter((f) => f !== null).length < HAND_SHAPE.fingers) return;
    const open = reading.shape !== 'fist' && openish(reading.fingers);
    if (open) this.anyOpenAt[side] = at;
    if (speed < HAND_SHAPE.steadySpeed) {
      this.readAt[side] = at;
      if (reading.shape === 'fist') this.fistAt[side] = at;
      else if (open) this.openAt[side] = at;
    }
  }
  /**
   * The hand read open since its latest clear fist, if only while it moved: a blurred fist, or
   * a hand opening on its way out to pet. A punch from it waits to see the hand (Punch hold).
   */
  openedSinceFist(side: Side) {
    return this.anyOpenAt[side] > this.fistAt[side];
  }
  /** Read open (moving or not) at or after `since`. */
  openSince(side: Side, since: number) {
    return this.anyOpenAt[side] >= since;
  }
  /** Read clearly as a fist at or after `since`. */
  fistSince(side: Side, since: number) {
    return this.fistAt[side] >= since;
  }
  /**
   * The latest the fingers clearly said of this hand is a fist, within fistMemoryMs: a fast
   * fist blurs, is often lost mid-thrust (0.8 s in the gesture testing) or misread as open,
   * but it does not open.
   */
  fist(side: Side, at: number) {
    return (
      at - this.fistAt[side] <= HAND_SHAPE.fistMemoryMs && this.fistAt[side] > this.openAt[side]
    );
  }
  /** No clear finger reading of this hand for unreadMs: actions go by the motion alone. */
  unread(side: Side, at: number) {
    return at - this.readAt[side] > HAND_SHAPE.unreadMs;
  }
}

/** A square on the camera picture (pixels) where one hand should be. */
export interface HandCrop {
  x: number;
  y: number;
  size: number;
}
const POINTS = {
  left: { elbow: 13, wrist: 15, pinky: 17, index: 19 },
  right: { elbow: 14, wrist: 16, pinky: 18, index: 20 },
} as const;
export const HAND_CROP = Object.freeze({
  visibility: 0.3,
  /** Side of the square per shoulder width, and per wrist-to-knuckle distance. */
  perShoulder: 0.85,
  perKnuckles: 3.2,
  minPixels: 48,
});

/**
 * Where to look for one hand: centred on the knuckles the body model places (or beyond the
 * wrist along the forearm), wide enough for an open hand pointing any way.
 */
export function handCrop(
  body: DetectedBody,
  side: Side,
  width: number,
  height: number,
): HandCrop | null {
  const p = body.landmarks,
    at = POINTS[side];
  const seen = (i: number) => {
    const q = p[i];
    return q && Number.isFinite(q.x) && Number.isFinite(q.y) && q.v >= HAND_CROP.visibility
      ? { x: q.x * width, y: q.y * height }
      : null;
  };
  const wrist = seen(at.wrist),
    elbow = seen(at.elbow),
    index = seen(at.index),
    pinky = seen(at.pinky);
  const left = seen(11),
    right = seen(12);
  if (!wrist || !left || !right) return null;
  const shoulders = Math.hypot(left.x - right.x, left.y - right.y);
  let center: { x: number; y: number };
  let knuckles = 0;
  if (index && pinky) {
    const k = { x: (index.x + pinky.x) / 2, y: (index.y + pinky.y) / 2 };
    knuckles = Math.hypot(k.x - wrist.x, k.y - wrist.y);
    center = { x: (wrist.x + 3 * k.x) / 4, y: (wrist.y + 3 * k.y) / 4 };
  } else if (elbow) {
    // Without hand points, the hand lies beyond the wrist along the forearm.
    center = { x: wrist.x + 0.3 * (wrist.x - elbow.x), y: wrist.y + 0.3 * (wrist.y - elbow.y) };
  } else return null;
  const size = Math.min(
    Math.max(
      shoulders * HAND_CROP.perShoulder,
      knuckles * HAND_CROP.perKnuckles,
      HAND_CROP.minPixels,
    ),
    Math.min(width, height),
  );
  return { x: center.x - size / 2, y: center.y - size / 2, size };
}

/**
 * Which crop a hand found on the side-by-side image of both crops belongs to, and its points
 * on the camera picture (normalised). cells[0] holds the left arm's crop, cells[1] the right's.
 */
export function placeHand(
  points: { x: number; y: number }[],
  cells: (HandCrop | null)[],
  width: number,
  height: number,
): { side: Side; points: { x: number; y: number }[] } | null {
  if (!points.length) return null;
  const mean = points.reduce((sum, q) => sum + q.x, 0) / points.length;
  const cell = mean < 0.5 ? 0 : 1;
  const crop = cells[cell];
  if (!crop) return null;
  return {
    side: cell === 0 ? 'left' : 'right',
    points: points.map((q) => ({
      x: (crop.x + (q.x * 2 - cell) * crop.size) / width,
      y: (crop.y + q.y * crop.size) / height,
    })),
  };
}
