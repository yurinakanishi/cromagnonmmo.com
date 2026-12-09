import type { BodyPoint, DetectedBody } from './motion-body.js';

/** Where the face mask covers the head, in pixels of the analysed (unmirrored) picture. */
export interface HeadCover {
  x: number;
  y: number;
  /** Side of the square that must hide the head with its hair and chin. */
  size: number;
  /** Head tilt in radians in image axes (+ = clockwise as the camera sees it). */
  roll: number;
  /** face: from the face points; shoulders: estimated above the shoulders. */
  from: 'face' | 'shoulders';
}

/**
 * Proportions for hiding a head of about 15 cm by 25 cm (with hair), generously: the mask is
 * a privacy cover first. Measured in the distances BlazePose reports between its points.
 */
export const FACE_COVER = Object.freeze({
  visibility: 0.3,
  /** Mask side per ear-to-ear, eye-to-eye and shoulder-to-shoulder distance. */
  perEars: 2.1,
  perEyes: 4.8,
  perShoulders: 0.9,
  /** Without face points, the eye line lies this many shoulder distances above the shoulders. */
  shoulderToEyes: 0.72,
  /** The head's centre lies this share of the side above the eye line (hair). */
  lift: 0.06,
  /** A turned head looks narrower; keep the largest recent size for this long (ms). */
  holdMs: 2500,
  maxRoll: Math.PI / 4,
});

const NOSE = 0,
  LEFT_EYE = 2,
  RIGHT_EYE = 5,
  LEFT_EAR = 7,
  RIGHT_EAR = 8,
  LEFT_SHOULDER = 11,
  RIGHT_SHOULDER = 12;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Follows the head of the one recognised body. Position and tilt come from each picture
 * itself (the mask is drawn on that same picture), while the size keeps its largest recent
 * value: turning the head or body makes it look narrower, never smaller.
 */
export class FaceCover {
  private largest = 0;
  private largestAt = -Infinity;
  reset() {
    this.largest = 0;
    this.largestAt = -Infinity;
  }
  update(body: DetectedBody | null | undefined, width: number, height: number, at: number) {
    const cover = headCover(body, width, height);
    if (!cover) return null;
    const fresh = at - this.largestAt <= FACE_COVER.holdMs;
    if (!fresh || cover.size >= this.largest) {
      this.largest = cover.size;
      this.largestAt = at;
    } else cover.size = this.largest;
    return cover;
  }
}

/** One picture's head cover, or null when no head can be placed (hide the whole picture). */
export function headCover(
  body: DetectedBody | null | undefined,
  width: number,
  height: number,
): HeadCover | null {
  const points = body?.landmarks;
  if (!points || !(width > 0) || !(height > 0)) return null;
  const at = (index: number) => {
    const p: BodyPoint | undefined = points[index];
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.v ?? 0) >= FACE_COVER.visibility
      ? { x: p.x * width, y: p.y * height }
      : null;
  };
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);
  const eyes = [at(LEFT_EYE), at(RIGHT_EYE)],
    ears = [at(LEFT_EAR), at(RIGHT_EAR)],
    shoulders = [at(LEFT_SHOULDER), at(RIGHT_SHOULDER)],
    nose = at(NOSE);
  const sizes: number[] = [];
  if (ears[0] && ears[1]) sizes.push(distance(ears[0], ears[1]) * FACE_COVER.perEars);
  if (eyes[0] && eyes[1]) sizes.push(distance(eyes[0], eyes[1]) * FACE_COVER.perEyes);
  const shoulderSpan = shoulders[0] && shoulders[1] ? distance(shoulders[0], shoulders[1]) : null;
  if (shoulderSpan) sizes.push(shoulderSpan * FACE_COVER.perShoulders);
  const middle = [...eyes, ...ears].filter((p) => !!p);
  let x: number, y: number, from: HeadCover['from'];
  if (middle.length || nose) {
    const used = middle.length ? middle : [nose!];
    x = used.reduce((sum, p) => sum + p.x, 0) / used.length;
    y = used.reduce((sum, p) => sum + p.y, 0) / used.length;
    from = 'face';
  } else if (shoulderSpan) {
    x = (shoulders[0]!.x + shoulders[1]!.x) / 2;
    y = (shoulders[0]!.y + shoulders[1]!.y) / 2 - shoulderSpan * FACE_COVER.shoulderToEyes;
    from = 'shoulders';
  } else return null;
  // A lone nose or eye gives no size; without shoulders or a pair there is nothing to scale by.
  if (!sizes.length) return null;
  const size = Math.max(...sizes);
  // The tilt of the line through a pair, whichever side each point is on (a turned-away
  // head swaps them): + when the picture's right point is lower.
  const pair =
    eyes[0] && eyes[1]
      ? eyes
      : ears[0] && ears[1]
        ? ears
        : shoulders[0] && shoulders[1]
          ? shoulders
          : null;
  const dx = pair ? pair[0]!.x - pair[1]!.x : 0,
    dy = pair ? pair[0]!.y - pair[1]!.y : 0;
  const roll =
    Math.abs(dx) > 1e-6 ? clamp(Math.atan(dy / dx), -FACE_COVER.maxRoll, FACE_COVER.maxRoll) : 0;
  return { x, y: y - size * FACE_COVER.lift, size, roll, from };
}
