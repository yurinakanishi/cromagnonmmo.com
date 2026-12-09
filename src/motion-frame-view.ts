import {
  ARM_CONNECTIONS,
  ARM_HAND_CONNECTIONS,
  ARM_POINTS,
  type DetectedBody,
} from './motion-body.js';
import { FACE_IMAGE_HEAD_SHARE } from './motion-face-images.js';
import { HAND_CONNECTIONS } from './motion-hand-shape.js';
import type { HeadCover } from './motion-face.js';

export interface FrameView {
  /**
   * Hide the head under the character's face (the face only, no mosaic).
   * A picture whose head cannot be placed shows nothing rather than a face.
   */
  mask: boolean;
  face: CanvasImageSource | null;
  cover: HeadCover | null;
  /** Joints drawn over the picture (the camera preview). */
  skeleton?: DetectedBody | null;
  /** Lines in the top-left corner (the camera preview). */
  caption?: string[];
  /** A large word in the middle (a recognised action, for a moment). */
  flash?: string | null;
}

const SKELETON_VISIBILITY = 0.25;
/**
 * Cave-painting pigments for the arms and hands (Cro-Magnon-like):
 * red ochre arms, a hand coloured as its fingers read (グー deep red, パー yellow ochre,
 * undecided bone white), each stroke on a dark edge so it reads on any picture.
 */
const PIGMENT = Object.freeze({
  arm: '#d0703a',
  fist: '#a8331f',
  open: '#f0c46a',
  unsure: '#efe3c9',
  edge: 'rgba(28, 15, 8, 0.85)',
});
type Segment = readonly [{ x: number; y: number }, { x: number; y: number }];
/** Strokes on a dark edge, round like a finger-painted line. */
function paint(ctx: CanvasRenderingContext2D, segments: Segment[], width: number, colour: string) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [stroke, size] of [
    [PIGMENT.edge, width + Math.max(2, width * 0.55)],
    [colour, width],
  ] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = size;
    ctx.beginPath();
    for (const [a, b] of segments) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }
}
/** A picture that loses the head keeps the last cover this long, then shows nothing. */
const COVER_HOLD_MS = 500;

/**
 * Draws one analysed picture mirrored like the live preview (the player's left on the left),
 * with the face mask from that same picture's landmarks, so the two never drift apart.
 */
export class MotionFrameView {
  /** The last head cover drawn: a moment's loss of the head keeps it in place. */
  private lastCover: { cover: HeadCover; at: number } | null = null;
  draw(
    canvas: HTMLCanvasElement,
    picture: CanvasImageSource,
    w: number,
    h: number,
    view: FrameView,
    /** The canvas holds the picture at this size (all drawing stays in picture pixels). */
    scale = 1,
  ) {
    const cw = Math.max(1, Math.round(w * scale)),
      ch = Math.max(1, Math.round(h * scale));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.setTransform(-scale, 0, 0, scale, cw, 0);
    const now = performance.now();
    let cover = view.cover;
    if (view.mask) {
      if (cover) this.lastCover = { cover, at: now };
      else if (this.lastCover && now - this.lastCover.at <= COVER_HOLD_MS)
        cover = this.lastCover.cover;
    }
    if (view.mask && !cover) {
      // No head to cover: no picture, so a face never shows.
      ctx.fillStyle = '#0a1510';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.drawImage(picture, 0, 0, w, h);
      if (view.mask && cover) {
        const { x, y, size, roll } = cover;
        ctx.save();
        ctx.translate(x, y);
        // Undo the mirror for the face itself; a mirrored picture tilts the other way.
        ctx.scale(-1, 1);
        ctx.rotate(-roll);
        if (view.face) {
          const side = size / FACE_IMAGE_HEAD_SHARE;
          ctx.drawImage(view.face, -side / 2, -side / 2, side, side);
        } else {
          // The face is still loading (or failed): a plain head shape hides it meanwhile.
          ctx.fillStyle = '#3a2a1e';
          ctx.beginPath();
          ctx.ellipse(0, 0, size * 0.5, size * 0.6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    if (view.skeleton) {
      this.arms(ctx, view.skeleton, w, h);
      this.fingers(ctx, view.skeleton, w, h);
    }
    ctx.restore();
    // Words are sized on the canvas, whatever share of the picture it holds.
    w = cw;
    h = ch;
    if (view.caption?.length) {
      const size = Math.max(12, Math.round(h / 24));
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      const width = Math.max(...view.caption.map((line) => ctx.measureText(line).width));
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(0, 0, width + size, view.caption.length * size * 1.3 + size * 0.5);
      ctx.fillStyle = '#fff';
      view.caption.forEach((line, i) => ctx.fillText(line, size / 2, size * 0.35 + i * size * 1.3));
    }
    if (view.flash) {
      const size = Math.round(h / 7);
      ctx.font = `800 ${size}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = size / 8;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.strokeText(view.flash, w / 2, h * 0.82);
      ctx.fillStyle = '#ffd34d';
      ctx.fillText(view.flash, w / 2, h * 0.82);
      ctx.textAlign = 'start';
    }
  }
  /** Each read hand's fingers, coloured as they read (see PIGMENT). */
  private fingers(ctx: CanvasRenderingContext2D, body: DetectedBody, w: number, h: number) {
    for (const hand of [body.hands?.left, body.hands?.right]) {
      if (!hand || hand.points.length !== 21) continue;
      const at = (i: number) => ({ x: hand.points[i].x * w, y: hand.points[i].y * h });
      paint(
        ctx,
        HAND_CONNECTIONS.map(([a, b]): Segment => [at(a), at(b)]),
        Math.max(2.5, w / 220),
        hand.shape === 'fist'
          ? PIGMENT.fist
          : hand.shape === 'open'
            ? PIGMENT.open
            : PIGMENT.unsure,
      );
    }
  }
  /** Shoulder, elbow and wrist on each side; a short stroke for a hand not read. */
  private arms(ctx: CanvasRenderingContext2D, body: DetectedBody, w: number, h: number) {
    const points = body.landmarks;
    const seen = (i: number) => (points[i]?.v ?? 0) >= SKELETON_VISIBILITY;
    const at = (i: number) => ({ x: points[i].x * w, y: points[i].y * h });
    const pairs: (readonly [number, number])[] = [...ARM_CONNECTIONS];
    for (const side of ['left', 'right'] as const)
      if (!body.hands?.[side]) pairs.push(ARM_HAND_CONNECTIONS[side]);
    const width = Math.max(4, w / 70);
    paint(
      ctx,
      pairs.filter(([a, b]) => seen(a) && seen(b)).map(([a, b]): Segment => [at(a), at(b)]),
      width,
      PIGMENT.arm,
    );
    for (const i of ARM_POINTS) {
      if (!seen(i)) continue;
      const p = at(i);
      ctx.fillStyle = PIGMENT.edge;
      ctx.beginPath();
      ctx.arc(p.x, p.y, width * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PIGMENT.arm;
      ctx.beginPath();
      ctx.arc(p.x, p.y, width * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
