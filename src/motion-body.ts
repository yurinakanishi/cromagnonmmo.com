/**
 * Whole-body camera controls built on MediaPipe Pose Landmarker (BlazePose, 33 points).
 *
 * Image landmarks are raw camera coordinates (never mirrored) normalized to the frame.
 * World landmarks are metres with the origin between the hips; a smaller z is closer to
 * the camera. Landmark names follow the person: "left" is the player's own left side.
 */
import type { HandReading, HandReadings } from './motion-hand-shape.js';

export type Side = 'left' | 'right';
export interface BodyPoint {
  x: number;
  y: number;
  z: number;
  /** The model's visibility estimate (0..1), not a calibrated probability. */
  v: number;
}
export interface DetectedBody {
  landmarks: BodyPoint[];
  world: BodyPoint[];
  /** Each arm's hand and fingers, read around its wrist (motion-hand-shape.ts). */
  hands?: HandReadings;
}
export const BODY_POINTS = 33;
export const BODY_LANDMARKS = Object.freeze({
  nose: 0,
  shoulder: { left: 11, right: 12 },
  elbow: { left: 13, right: 14 },
  wrist: { left: 15, right: 16 },
  pinky: { left: 17, right: 18 },
  index: { left: 19, right: 20 },
  hip: { left: 23, right: 24 },
} as const);
/** The knuckles count for the hand's position from this visibility. */
const KNUCKLE_VISIBILITY = 0.5;
/**
 * What the player sees of the recognition over their own picture (the
 * arms and hands only, no face points): shoulder to elbow to wrist on each side, and the
 * wrist to the index knuckle for a hand the hand model did not read.
 */
export const ARM_CONNECTIONS = [
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
] as const;
export const ARM_HAND_CONNECTIONS = { left: [15, 19], right: [16, 20] } as const;
/** The elbows and wrists, marked with a dot. */
export const ARM_POINTS = [13, 14, 15, 16] as const;

export interface ArmSample {
  /** The lower of the elbow and wrist visibility. */
  visibility: number;
  /** The wrist lies inside the camera image. */
  inFrame: boolean;
  /** Wrist offset from the same-side shoulder in image-width units. x follows the mirrored
   * preview (+ = toward the player's right); y is + downward. */
  dx: number;
  dy: number;
  /**
   * The hand itself (between the index and little-finger knuckles), offset from the shoulder
   * like dx/dy; null when the body model does not see both knuckles. A hand stroking from the
   * wrist swings much further than the wrist (gesture testing: 0.3 against 0.15).
   */
  handDx: number | null;
  handDy: number | null;
  /** Elbow below the same-side shoulder in image-width units (+ = lower). */
  elbowDy: number;
  /** World metres the wrist is in front of (closer to the camera than) the shoulder. */
  reach: number | null;
  /** World upper arm + forearm length in metres. */
  length: number | null;
  /** Shoulder→wrist distance / arm length: about 0.7 at a right-angled elbow, 1 when straight. */
  extension: number | null;
  /** The hand on this arm with its fingers, when the hand model found it. */
  hand: HandReading | null;
}
export interface BodySample {
  /** Shoulder distance in image-width units (the vertical axis is scaled by height/width). */
  shoulderWidth: number;
  /** Shoulder midpoint; x follows the mirrored preview. */
  centerX: number;
  centerY: number;
  /** Torso yaw from the world shoulders in radians; + = turned toward the player's own left. */
  yaw: number | null;
  worldShoulderWidth: number | null;
  arms: Record<Side, ArmSample | null>;
}

const finite = (p: BodyPoint | undefined): p is BodyPoint =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
const distance = (a: BodyPoint, b: BodyPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Only the first person's image and world landmarks; masks are never requested. */
export function extractBody(result: {
  landmarks: readonly (readonly { x: number; y: number; z: number; visibility?: number }[])[];
  worldLandmarks: readonly (readonly { x: number; y: number; z: number; visibility?: number }[])[];
}): DetectedBody | null {
  const image = result.landmarks[0],
    world = result.worldLandmarks[0];
  if (!image || !world || image.length !== BODY_POINTS || world.length !== BODY_POINTS) return null;
  const point = (p: { x: number; y: number; z: number; visibility?: number }): BodyPoint => ({
    x: p.x,
    y: p.y,
    z: Number.isFinite(p.z) ? p.z : Number.NaN,
    v: Number.isFinite(p.visibility) ? Math.max(0, Math.min(1, p.visibility!)) : 0,
  });
  return { landmarks: image.map(point), world: world.map(point) };
}

/** Geometry for one frame. Shoulders must be visible; arms are reported when estimated. */
export function measureBody(frame: {
  body?: DetectedBody | null;
  width: number;
  height: number;
}): BodySample | null {
  const body = frame.body;
  if (
    !body ||
    body.landmarks.length !== BODY_POINTS ||
    body.world.length !== BODY_POINTS ||
    !Number.isFinite(frame.width) ||
    !Number.isFinite(frame.height) ||
    frame.width <= 0 ||
    frame.height <= 0
  )
    return null;
  const image = body.landmarks,
    world = body.world,
    aspect = frame.height / frame.width;
  const L = BODY_LANDMARKS;
  const shoulders = [image[L.shoulder.left], image[L.shoulder.right]];
  if (
    !shoulders.every(
      (p) =>
        p &&
        Number.isFinite(p.x) &&
        Number.isFinite(p.y) &&
        p.v >= 0.5 &&
        p.x >= -0.02 &&
        p.x <= 1.02 &&
        p.y >= -0.02 &&
        p.y <= 1.02,
    )
  )
    return null;
  const [left, right] = shoulders;
  const shoulderWidth = Math.hypot(left.x - right.x, (left.y - right.y) * aspect);
  if (shoulderWidth < 0.03 || shoulderWidth > 0.9) return null;
  let yaw: number | null = null,
    worldShoulderWidth: number | null = null;
  const worldLeft = world[L.shoulder.left],
    worldRight = world[L.shoulder.right];
  if (finite(worldLeft) && finite(worldRight)) {
    const width = distance(worldLeft, worldRight);
    if (width > 0.08 && width < 0.8) {
      worldShoulderWidth = width;
      // Depth is unambiguous (smaller z = closer); |dx| keeps the sign independent of the
      // world x orientation. Turning left moves the left shoulder away from the camera.
      yaw = Math.atan2(worldLeft.z - worldRight.z, Math.abs(worldLeft.x - worldRight.x));
    }
  }
  const arm = (side: Side): ArmSample | null => {
    const shoulder = image[L.shoulder[side]],
      elbow = image[L.elbow[side]],
      wrist = image[L.wrist[side]];
    if (
      !elbow ||
      !wrist ||
      !Number.isFinite(elbow.x) ||
      !Number.isFinite(elbow.y) ||
      !Number.isFinite(wrist.x) ||
      !Number.isFinite(wrist.y)
    )
      return null;
    const pinky = image[L.pinky[side]],
      index = image[L.index[side]];
    const knuckles = [pinky, index].every(
      (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.v >= KNUCKLE_VISIBILITY,
    );
    const S = world[L.shoulder[side]],
      E = world[L.elbow[side]],
      W = world[L.wrist[side]];
    let reach: number | null = null,
      length: number | null = null,
      extension: number | null = null;
    if (finite(S) && finite(E) && finite(W)) {
      const total = distance(S, E) + distance(E, W);
      if (total > 0.15 && total < 1.4) {
        length = total;
        extension = Math.min(1, distance(S, W) / total);
        reach = S.z - W.z;
      }
    }
    return {
      visibility: Math.min(elbow.v, wrist.v),
      inFrame: wrist.x >= 0 && wrist.x <= 1 && wrist.y >= 0 && wrist.y <= 1,
      dx: shoulder.x - wrist.x,
      dy: (wrist.y - shoulder.y) * aspect,
      handDx: knuckles ? shoulder.x - (pinky.x + index.x) / 2 : null,
      handDy: knuckles ? ((pinky.y + index.y) / 2 - shoulder.y) * aspect : null,
      elbowDy: (elbow.y - shoulder.y) * aspect,
      hand: body.hands?.[side] ?? null,
      reach,
      length,
      extension,
    };
  };
  return {
    shoulderWidth,
    centerX: 1 - (left.x + right.x) / 2,
    centerY: ((left.y + right.y) / 2) * aspect,
    yaw,
    worldShoulderWidth,
    arms: { left: arm('left'), right: arm('right') },
  };
}

/** Latest 2D points for the optional preview overlay only; never sent or stored. */
export function debugBodyLandmarks(body: DetectedBody | null | undefined) {
  if (!body || body.landmarks.length !== BODY_POINTS) return null;
  return body.landmarks.map((p) =>
    Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null,
  );
}
export function debugBodyVisibility(body: DetectedBody | null | undefined) {
  if (!body || body.landmarks.length !== BODY_POINTS) return null;
  return body.landmarks.map((p) => p.v);
}
