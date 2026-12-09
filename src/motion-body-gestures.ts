import type { Side } from './motion-body.js';

/**
 * Initial thresholds for whole-body controls. They come from body proportions and the
 * synthetic tests, not from measured players; the preview panel shows the live values.
 * Distances are in shoulder widths unless noted; punch reach is in arm lengths.
 */
export const BODY_GESTURES = Object.freeze({
  // Arm swing in the walking form (elbows near 90°): the two arms move in opposite phase.
  swingReversal: 0.18,
  swingMinStroke: 0.6,
  swingMinStrokeMs: 120,
  swingMaxStrokeMs: 1400,
  swingHoldMinMs: 800,
  swingHoldMaxMs: 1600,
  /** Use a fraction of recent stroke size to distinguish resting arm jitter from continued swinging. */
  swingStillRange: 0.08,
  swingStillShare: 0.15,
  swingStillMs: 300,
  swingStillStrokes: 0.75,
  /** Detect the arms resting near the middle of their swing using a short history window. */
  swingRestMs: 200,
  swingRestShare: 0.25,
  /** How far back the first stroke may start after the arms were resting. */
  swingStartWindowMs: 600,
  /** Average half swing at or below this duration runs (2.5 half swings per second). */
  runStrokeMs: 400,
  runExitMarginMs: 70,
  /** Turn rate grows with the angle from the calibrated facing, up to the selected turn speed. */
  turnEnterDeg: 12,
  turnExitDeg: 8,
  turnFullDeg: 40,
  turnCurve: 1,
  /** Default share of the full turn rate; the 曲がる速さ setting offers 0.45, 0.65 and 1. */
  turnGain: 0.65,
  /** Walking twists the shoulders slightly with every swing; 100 ms smooths that (was 180). */
  turnSmoothingMs: 100,
  /** Both wrists must move to the same side of their shoulders. Their average offset is converted to a torso angle. */
  turnArmHandMin: 0.15,
  turnArmDegPerWidth: 60,
  /** Follow the arms quickly and return to straight even faster when they come back. */
  turnArmRiseMs: 50,
  turnArmFallMs: 30,
  /** Treat one moving hand and one still hand as a stroke so petting does not steer. */
  turnArmSweep: 0.35,
  turnArmStill: 0.15,
  /** Detect a returning stroke while the other arm comes to rest, so the stroke does not steer. */
  turnArmBack: 0.15,
  // Punch: from the bent-arm pose, the fist goes forward quickly and
  // the arm straightens with the elbow raised toward shoulder height. Arm swings keep the
  // elbows down by the body.
  punchReach: 0.5,
  punchGain: 0.3,
  punchWindowMs: 350,
  /** The thrust starts from a bent arm: bent this much within punchFromBentMs before it. */
  punchBentExtension: 0.78,
  punchFromBentMs: 600,
  punchExtension: 0.82,
  /** While walking or running, only a fully straight arm attacks. */
  punchWalkingExtension: 0.9,
  /**
   * The elbow may be at most this far below its shoulder (shoulder widths): the upper arm
   * points forward, up to about 35° below level. A walking swing keeps it near 0.7.
   */
  punchMaxElbowDrop: 0.5,
  /** While walking or running, the wrist too stays this near its shoulder (as on 11-27). */
  punchWalkingMaxDrop: 0.55,
  /** A punch is one hand: both arms going forward together is the arm jump, not a punch. */
  punchOtherMaxGain: 0.2,
  /** The elbow lift detects punches aimed at the camera when depth changes are small. */
  punchElbowLift: 0.2,
  /** Maximum time window for measuring the elbow lift, in milliseconds. */
  punchLiftWindowMs: 200,
  punchLiftTop: 0.6,
  /** A clearly recognised fist can finish lower than a hand of uncertain shape. */
  punchFistLiftTop: 0.7,
  punchLiftReach: 0.4,
  /** The other wrist stays within this distance during the punch, in shoulder widths. */
  punchOtherStill: 0.25,
  /** Give an ambiguous thrust time to resolve into a fist or an open sideways stroke. */
  punchHoldMs: 300,
  /** Waving: the hand comes back sideways this far (shoulder widths) at about the same height. */
  punchWaveBack: 0.15,
  /** A punch must keep the wrist high enough to distinguish it from reaching out. */
  punchLiftWristTop: 0.45,
  /** A punch lifts one elbow. This limits how much the other elbow can rise. */
  punchOtherLiftShare: 0.5,
  punchOtherMaxLift: 0.12,
  /** Both wrists rising together prepares a jump and suppresses a punch. */
  punchBothRise: 0.25,
  /** Not a hand raised overhead: the wrist at most this far above its shoulder. */
  punchHighestWrist: -0.6,
  punchRearmReach: 0.3,
  punchRearmExtension: 0.72,
  /** The elbow back down by the body (shoulder widths below), as in the guard, re-arms too. */
  punchRearmElbowDrop: 0.65,
  punchRearmMs: 100,
  punchGapMs: 300,
  // Pet: one hand held out in front strokes side to side.
  petReversal: 0.1,
  petMinStroke: 0.22,
  petMinStrokeMs: 120,
  petMaxStrokeMs: 1200,
  petStrokes: 2,
  petChainMs: 1600,
  /** The wrist at least this far in front of its shoulder (arm lengths). */
  petReach: 0.3,
  /** The wrist at most this far above its shoulder (shoulder widths): not a raised wave. */
  petHighest: 0.3,
  /** A stroke moves the hand toward or away from the camera by at most this (arm lengths). */
  petMaxReachChange: 0.2,
  petCooldownMs: 1500,
  /** After a side-to-side stroke, that hand does not punch for this long. */
  petStrokingMs: 800,
  // Jump: the shoulders rise quickly above their recent standing height.
  jumpRise: 0.3,
  jumpQuickMs: 400,
  jumpBaselineMs: 1500,
  jumpBaselineGapMs: 250,
  jumpHistoryMs: 700,
  jumpLandRise: 0.12,
  jumpLandMs: 120,
  jumpWidthChange: 0.15,
  // Jump with the arms: from the stance, both arms swung up together.
  // A walking swing lifts them in turn and a punch only one, never both at once.
  /** Each wrist rises at least this much (shoulder widths) within armJumpWithinMs... */
  armJumpRise: 0.5,
  armJumpWithinMs: 450,
  /** ...to at most this far below its shoulder (shoulder widths; negative = above it). */
  armJumpTop: 0.25,
  /** Both wrists return below the shoulders before another arm jump can start. */
  armJumpRearm: 0.1,
  armJumpRearmMs: 150,
  /** Hold an open hand out in front, measured in arm lengths from the shoulder. */
  grabReach: 0.3,
  grabLowest: 1,
  grabHighest: 0.8,
  /** For an ambiguous open hand, require a second reading close in time and position. */
  grabOpenGapMs: 300,
  grabOpenNear: 0.2,
  /**
   * ...then a fist within grabCloseMs of the last open reading, the hand at most grabMaxMove
   * shoulder widths from where it was read open: closed where it was held, not dropped to the
   * side or thrown. Pulling the fist back toward the body moves it mostly in depth.
   */
  grabCloseMs: 1000,
  grabMaxMove: 0.35,
  /** Ignore closing hands that are returning from a punch or a stroke. */
  grabAfterAttackMs: 1000,
  grabAfterStrokeMs: 1000,
  /** A hand that grabbed does not attack for this long, though its fist was just seen. */
  grabAttackQuietMs: 600,
});
const G = BODY_GESTURES;
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const average = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

export interface ZigPoint<T> {
  value: number;
  at: number;
  data: T;
}
export interface ZigStroke<T> {
  from: ZigPoint<T>;
  to: ZigPoint<T>;
  amplitude: number;
  duration: number;
  direction: 1 | -1;
}
/**
 * Turning points with a reversal threshold: jitter below it never forms a stroke. Before the
 * first turn, the starting point is the latest rest sample within `window` ms, so a motion that
 * begins after a long pause starts its first stroke where the movement began.
 */
export class Zigzag<T> {
  private anchor: ZigPoint<T> | null = null;
  private extreme: ZigPoint<T> | null = null;
  private low: ZigPoint<T> | null = null;
  private high: ZigPoint<T> | null = null;
  private direction: 0 | 1 | -1 = 0;
  constructor(
    private reversal: number,
    private window = Infinity,
  ) {}
  reset() {
    this.anchor = this.extreme = this.low = this.high = null;
    this.direction = 0;
  }
  /** Size of the stroke in progress since the last turning point. */
  get excursion() {
    return this.direction && this.anchor && this.extreme
      ? Math.abs(this.extreme.value - this.anchor.value)
      : 0;
  }
  update(value: number, at: number, data: T): ZigStroke<T> | null {
    const point = { value, at, data };
    if (!this.direction) {
      if (!this.low || value <= this.low.value || at - this.low.at > this.window) this.low = point;
      if (!this.high || value >= this.high.value || at - this.high.at > this.window)
        this.high = point;
      if (value - this.low.value >= this.reversal) {
        this.direction = 1;
        this.anchor = this.low;
        this.extreme = point;
      } else if (this.high.value - value >= this.reversal) {
        this.direction = -1;
        this.anchor = this.high;
        this.extreme = point;
      }
      return null;
    }
    const extreme = this.extreme!;
    if ((value - extreme.value) * this.direction >= 0) {
      this.extreme = point;
      return null;
    }
    if (Math.abs(value - extreme.value) < this.reversal) return null;
    const from = this.anchor!;
    const stroke: ZigStroke<T> = {
      from,
      to: extreme,
      amplitude: Math.abs(extreme.value - from.value),
      duration: extreme.at - from.at,
      direction: this.direction,
    };
    this.anchor = extreme;
    this.extreme = point;
    this.direction = this.direction === 1 ? -1 : 1;
    return stroke;
  }
}

export interface SwingStroke {
  at: number;
  amplitude: number;
  duration: number;
  /** The swing value halfway between the stroke's ends. */
  mid: number;
}
/**
 * Walking/running from alternating arm swings. Each arm's "forwardness" rises when the hand
 * swings up and forward. Only strokes where the arms move in opposite directions count, so
 * one raised hand, a punch or a stroke never walks. Walking continues while the arms keep
 * moving and stops as soon as they rest, without waiting for a fixed timeout.
 */
export class ArmSwing {
  walking = false;
  running = false;
  /** Half swings per second over the recent strokes; 0 when stopped. */
  cadence = 0;
  amplitude = 0;
  strokes: SwingStroke[] = [];
  /** Average half-swing duration at or below which the swing counts as running. */
  runStrokeMs: number = G.runStrokeMs;
  private zigzag = new Zigzag<{ left: number; right: number }>(
    G.swingReversal,
    G.swingStartWindowMs,
  );
  private recent: { at: number; value: number }[] = [];
  private lastTurnAt = -Infinity;
  private suppressedUntil = -Infinity;
  reset() {
    this.zigzag.reset();
    this.recent = [];
    this.lastTurnAt = -Infinity;
    this.suppressedUntil = -Infinity;
    this.stop();
  }
  /** Ignore swings for a moment, e.g. while a punch pulls the other arm back. */
  suppress(until: number) {
    this.suppressedUntil = until;
    this.zigzag.reset();
    this.recent = [];
    this.stop();
  }
  private stop() {
    this.walking = this.running = false;
    this.cadence = this.amplitude = 0;
    this.strokes = [];
  }
  /** The first stroke of a chain usually starts from rest and is only part of a swing. */
  private strokeMs() {
    const full = this.strokes.slice(1).slice(-3);
    return full.length
      ? average(full.map((s) => s.duration))
      : Math.min(this.strokes[0].duration * 2, G.swingMaxStrokeMs);
  }
  /** How far a swing may move and still read as resting (see BODY_GESTURES.swingStillShare). */
  private stillRange() {
    const amplitude = average(this.strokes.slice(-3).map((s) => s.amplitude));
    return Math.max(G.swingStillRange, G.swingStillShare * amplitude);
  }
  /** See BODY_GESTURES.swingStillShare. */
  private still(at: number) {
    const window = Math.max(G.swingStillMs, G.swingStillStrokes * this.strokeMs());
    const recent = this.recent.filter((s) => at - s.at <= window);
    if (recent.length < 3 || at - recent[0].at < window * 0.75) return false;
    const values = recent.map((s) => s.value);
    return Math.max(...values) - Math.min(...values) < this.stillRange();
  }
  /** See BODY_GESTURES.swingRestMs: the arms resting in the middle of their swing. */
  private rested(at: number) {
    const i = this.recent.findIndex((s) => at - s.at <= G.swingRestMs);
    if (i < 1 || this.recent.length - (i - 1) < 3) return false;
    const values = this.recent.slice(i - 1).map((s) => s.value);
    const strokes = this.strokes.slice(-3);
    const mid = average(strokes.map((s) => s.mid)),
      near = G.swingRestShare * average(strokes.map((s) => s.amplitude));
    return (
      Math.max(...values) - Math.min(...values) < this.stillRange() &&
      values.every((value) => Math.abs(value - mid) <= near)
    );
  }
  private holdMs() {
    return this.strokes.length
      ? clamp(this.strokeMs() * 2 + 300, G.swingHoldMinMs, G.swingHoldMaxMs)
      : G.swingHoldMinMs;
  }
  update(left: number | null, right: number | null, at: number) {
    if (at < this.suppressedUntil) return;
    if (left === null || right === null) {
      // A wrist left the image: the next visible samples continue the same strokes.
      this.recent = [];
      if (at - this.lastTurnAt > this.holdMs()) this.stop();
      return;
    }
    const value = left - right;
    const stroke = this.zigzag.update(value, at, { left, right });
    if (stroke) {
      const dl = stroke.to.data.left - stroke.from.data.left,
        dr = stroke.to.data.right - stroke.from.data.right;
      const opposite =
        dl * dr < 0 &&
        Math.min(Math.abs(dl), Math.abs(dr)) >= 0.25 * Math.max(Math.abs(dl), Math.abs(dr));
      if (
        opposite &&
        stroke.amplitude >= G.swingMinStroke &&
        stroke.duration >= G.swingMinStrokeMs &&
        stroke.duration <= G.swingMaxStrokeMs
      ) {
        this.strokes = [
          ...this.strokes,
          {
            at: stroke.to.at,
            amplitude: stroke.amplitude,
            duration: stroke.duration,
            mid: (stroke.from.value + stroke.to.value) / 2,
          },
        ].slice(-5);
        this.lastTurnAt = stroke.to.at;
      } else this.strokes = [];
    }
    this.recent.push({ at, value });
    while (this.recent.length && at - this.recent[0].at > G.swingMaxStrokeMs) this.recent.shift();
    if (
      !this.strokes.length ||
      this.rested(at) ||
      this.still(at) ||
      at - this.lastTurnAt > this.holdMs()
    ) {
      this.stop();
      return;
    }
    const duration = this.strokeMs();
    this.walking = true;
    this.cadence = 1000 / duration;
    this.amplitude = average(this.strokes.slice(-3).map((s) => s.amplitude));
    // A single (partial) stroke never decides the gait.
    this.running =
      this.strokes.length >= 2 &&
      (this.running
        ? duration < this.runStrokeMs + G.runExitMarginMs
        : duration <= this.runStrokeMs);
  }
}

/**
 * How far both arms point to one side: the mean sideways offset of the two wrists from their
 * shoulders (shoulder widths, + = toward the player's right), or 0 unless both lie that way
 * by at least turnArmHandMin.
 */
export function armLean(left: number | null, right: number | null) {
  if (left === null || right === null || Math.sign(left) !== Math.sign(right)) return 0;
  if (Math.min(Math.abs(left), Math.abs(right)) < G.turnArmHandMin) return 0;
  return (left + right) / 2;
}

const smoothed = (last: number | null, next: number | null, dt: number, ms: number) =>
  next === null || !Number.isFinite(next)
    ? null
    : last === null
      ? next
      : last + (next - last) * (1 - Math.exp(-dt / ms));

/**
 * Steering: face diagonally, or point both arms to one side, to turn; face the
 * camera with the arms ahead to go straight. The torso and the arms are smoothed apart, and
 * whichever turns more steers.
 */
export class BodyTurn {
  /** Game turn: + = right, matching the keyboard/stick convention. */
  value = 0;
  /** Share of the full turn rate at turnFullDeg (the 曲がる速さ setting). */
  gain: number = G.turnGain;
  /** Smoothed torso angle in degrees, + = toward the player's left. */
  degrees: number | null = null;
  /** Smoothed lean of both arms (armLean), shoulder widths, + = toward the player's right. */
  arms: number | null = null;
  /**
   * What steers, as a torso angle (degrees, + = toward the player's left): the torso, or the
   * arms when they turn more. null while neither is measured.
   */
  steer: number | null = null;
  private active = false;
  private at = 0;
  reset() {
    this.value = 0;
    this.degrees = this.arms = this.steer = null;
    this.active = false;
  }
  update(relative: number | null, at: number, arms: number | null = null) {
    // Walking twists the shoulders slightly with every swing; smooth that out.
    const dt = clamp(at - this.at, 0, 250);
    this.at = at;
    this.degrees = smoothed(this.degrees, relative, dt, G.turnSmoothingMs);
    // Quick to lean, quicker to come back (turnArmRiseMs, turnArmFallMs).
    const rising =
      this.arms !== null &&
      arms !== null &&
      Math.abs(arms) > Math.abs(this.arms) &&
      Math.sign(arms) === Math.sign(this.arms);
    this.arms = smoothed(
      this.arms,
      arms,
      dt,
      rising || this.arms === 0 ? G.turnArmRiseMs : G.turnArmFallMs,
    );
    const fromArms = this.arms === null ? null : -this.arms * G.turnArmDegPerWidth;
    this.steer =
      fromArms === null || (this.degrees !== null && Math.abs(this.degrees) >= Math.abs(fromArms))
        ? this.degrees
        : fromArms;
    const size = this.steer === null ? 0 : Math.abs(this.steer);
    this.active = size >= (this.active ? G.turnExitDeg : G.turnEnterDeg);
    this.value = this.active
      ? -Math.sign(this.steer!) *
        this.gain *
        clamp((size - G.turnExitDeg) / (G.turnFullDeg - G.turnExitDeg)) ** G.turnCurve
      : 0;
  }
}

/**
 * The arm over exactly the last `ms`: the pictures inside, after the arm as it was `ms` ago,
 * interpolated between the pictures around that moment. Pictures arrive every 50–100 ms, so
 * the pictures alone measure "within 200 ms" over anything from 150 to 250 ms (a 2026-11-30
 * review punch lifted 0.28 in 204 ms and measured 0.19 over the 140 ms that remained).
 */
function lastMs(samples: { at: number; drop: number; wrist: number }[], at: number, ms: number) {
  const start = at - ms;
  const i = samples.findIndex((s) => s.at >= start);
  const inside = samples.slice(i);
  if (i > 0) {
    const a = samples[i - 1],
      b = samples[i];
    const k = b.at > a.at ? (start - a.at) / (b.at - a.at) : 1;
    inside.unshift({
      at: start,
      drop: a.drop + (b.drop - a.drop) * k,
      wrist: a.wrist + (b.wrist - a.wrist) * k,
    });
  }
  return inside;
}

/** What the fingers say of a hand for a punch (see Punch.update). */
export type PunchHand = 'fist' | 'unread' | 'other';

/** A quick, nearly straight thrust of either hand toward the camera. */
export class Punch {
  progress = 0;
  reach: Record<Side, number | null> = { left: null, right: null };
  extension: Record<Side, number | null> = { left: null, right: null };
  elbowDrop: Record<Side, number | null> = { left: null, right: null };
  private history: Record<Side, { at: number; reach: number }[]> = { left: [], right: [] };
  private armed: Record<Side, boolean> = { left: false, right: false };
  private retractAt: Record<Side, number | null> = { left: null, right: null };
  private seenAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  private bentAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  private gainBySide: Record<Side, number> = { left: 0, right: 0 };
  private progressBySide: Record<Side, number> = { left: 0, right: 0 };
  /** The elbow's and the wrist's recent drops below the shoulder, and how far the elbow rose. */
  private elbows: Record<Side, { at: number; drop: number; wrist: number }[]> = {
    left: [],
    right: [],
  };
  private liftBySide: Record<Side, number> = { left: 0, right: 0 };
  reset() {
    for (const side of ['left', 'right'] as const) {
      this.history[side] = [];
      this.elbows[side] = [];
      this.liftBySide[side] = 0;
      this.armed[side] = false;
      this.retractAt[side] = null;
      this.seenAt[side] = -Infinity;
      this.bentAt[side] = -Infinity;
      this.gainBySide[side] = 0;
      this.progressBySide[side] = 0;
      this.reach[side] = this.extension[side] = this.elbowDrop[side] = null;
    }
    this.progress = 0;
  }
  /**
   * reach: wrist in front of the shoulder in arm lengths; elbowDrop and wristDrop: elbow and
   * wrist below the shoulder in shoulder widths. null when the arm is unreliable. Walking
   * demands a straighter arm with the wrist up near the shoulder.
   */
  update(
    side: Side,
    reach: number | null,
    extension: number | null,
    elbowDrop: number,
    at: number,
    walking = false,
    wristDrop = 0,
    /**
     * What the fingers say (2026-11-30: an attack is a fist, a stroke an open hand): 'fist',
     * 'unread' (the motion decides alone), or 'other' (not a fist, or stroking: no attack).
     */
    hand: PunchHand = 'unread',
    /** Both wrists are rising together (see punchBothRise): the arm jump, not a punch. */
    bothRising = false,
    /** How far the other wrist moved within punchLiftWindowMs (see punchOtherStill). */
    otherMoved = 0,
  ): boolean {
    this.reach[side] = reach;
    this.extension[side] = extension;
    this.elbowDrop[side] = reach === null ? null : elbowDrop;
    if (reach === null || extension === null) {
      // A fast hand blurs; keep the arm's state through a short gap, never longer.
      if (at - this.seenAt[side] > G.punchGapMs) {
        this.history[side] = [];
        this.elbows[side] = [];
        this.retractAt[side] = null;
      }
      this.progressBySide[side] = this.gainBySide[side] = this.liftBySide[side] = 0;
      this.progress = Math.max(this.progressBySide.left, this.progressBySide.right);
      return false;
    }
    this.seenAt[side] = at;
    if (extension <= G.punchBentExtension) this.bentAt[side] = at;
    const history = this.history[side];
    history.push({ at, reach });
    while (history.length && at - history[0].at > G.punchWindowMs) history.shift();
    let fired = false;
    const gain = reach - Math.min(...history.map((h) => h.reach));
    this.gainBySide[side] = gain;
    const elbows = this.elbows[side];
    elbows.push({ at, drop: elbowDrop, wrist: wristDrop });
    while (elbows.length && at - elbows[0].at > G.punchWindowMs) elbows.shift();
    const recent = lastMs(elbows, at, G.punchLiftWindowMs);
    const lift = Math.max(...recent.map((e) => e.drop)) - elbowDrop;
    const wristUp = wristDrop <= recent[0].wrist && wristDrop <= G.punchLiftWristTop;
    this.liftBySide[side] = lift;
    const other = side === 'left' ? 'right' : 'left';
    if (!this.armed[side]) {
      this.progressBySide[side] = 0;
      if (
        reach <= G.punchRearmReach ||
        extension <= G.punchRearmExtension ||
        elbowDrop >= G.punchRearmElbowDrop
      ) {
        this.retractAt[side] ??= at;
        if (at - this.retractAt[side]! >= G.punchRearmMs) this.armed[side] = true;
      } else this.retractAt[side] = null;
    } else {
      const straight = walking ? G.punchWalkingExtension : G.punchExtension;
      // Only an arm straightening from a bend with its elbow raised shows progress; an arm
      // swing never does, and neither does a straight arm lifted from the side. Both arms
      // thrusting together are the arm jump.
      const handOk = hand !== 'other';
      const top = hand === 'fist' ? G.punchFistLiftTop : G.punchLiftTop;
      const raised =
        elbowDrop <= G.punchMaxElbowDrop &&
        (!walking || wristDrop <= G.punchWalkingMaxDrop) &&
        handOk;
      const fromBent =
        at - this.bentAt[side] <= G.punchFromBentMs && this.gainBySide[other] < G.punchOtherMaxGain;
      // Pushed: the fist goes forward in depth and the arm straightens (11-28).
      const pushed = reach >= G.punchReach && extension >= straight && gain >= G.punchGain;
      // Lifted: thrown at the camera, the elbow comes up from the guard (11-30).
      const liftable =
        !walking &&
        !bothRising &&
        otherMoved < G.punchOtherStill &&
        wristUp &&
        handOk &&
        reach >= G.punchLiftReach &&
        wristDrop >= G.punchHighestWrist &&
        this.liftBySide[other] < Math.max(G.punchOtherMaxLift, G.punchOtherLiftShare * lift);
      const lifted = liftable && lift >= G.punchElbowLift && elbowDrop <= top;
      this.progressBySide[side] = Math.max(
        gain > 0.08 && extension >= straight - 0.1 && raised && fromBent
          ? Math.min(clamp(gain / G.punchGain), clamp(reach / G.punchReach))
          : 0,
        liftable && fromBent && lift > 0.05 && elbowDrop <= top + 0.1
          ? clamp(lift / G.punchElbowLift) * (elbowDrop <= top ? 1 : 0.8)
          : 0,
      );
      if (fromBent && ((raised && pushed) || lifted)) {
        // One thrust, one attack: bring the hand back before the next.
        this.armed[side] = false;
        this.retractAt[side] = null;
        this.history[side] = [];
        this.progressBySide[side] = 1;
        fired = true;
      }
    }
    this.progress = Math.max(this.progressBySide.left, this.progressBySide.right);
    return fired;
  }
}

export interface PetSample {
  /** Mirrored lateral wrist offset, shoulder widths. */
  lateral: number;
  /** Wrist in front of the shoulder, arm lengths (world). null without depth. */
  reach: number | null;
  /** Wrist below the shoulder, shoulder widths (negative = above). */
  vertical: number;
}
/** Where the hand was at a turning point of its side-to-side stroke. */
interface PetPoint {
  vertical: number;
  reach: number;
}
/**
 * One hand held out in front strokes side to side. Toward and away
 * is not petting: a punch and its pull-back move that way.
 */
export class PetStroke {
  progress = 0;
  count = 0;
  private zigzags: Record<Side, Zigzag<PetPoint>> = {
    left: new Zigzag(G.petReversal, G.petMaxStrokeMs),
    right: new Zigzag(G.petReversal, G.petMaxStrokeMs),
  };
  private chains: Record<Side, { n: number; at: number }> = {
    left: { n: 0, at: -Infinity },
    right: { n: 0, at: -Infinity },
  };
  private cooldownUntil = -Infinity;
  /** When each hand last made a side-to-side stroke, the one that pets included. */
  strokedAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  /** The hand has just made a side-to-side stroke: it is petting (no punch from it). */
  stroking(side: Side, at: number) {
    const chain = this.chains[side];
    return chain.n >= 1 && at - chain.at <= G.petStrokingMs;
  }
  reset() {
    for (const side of ['left', 'right'] as const) this.clear(side);
    this.strokedAt = { left: -Infinity, right: -Infinity };
    this.cooldownUntil = -Infinity;
    this.progress = this.count = 0;
  }
  clear(side: Side) {
    this.zigzags[side].reset();
    this.chains[side] = { n: 0, at: -Infinity };
    this.refresh();
  }
  private refresh() {
    this.count = Math.max(this.chains.left.n, this.chains.right.n);
    this.progress = clamp(this.count / G.petStrokes);
  }
  update(side: Side, sample: PetSample | null, at: number, allowed: boolean): boolean {
    if (
      !sample ||
      !allowed ||
      sample.reach === null ||
      sample.reach < G.petReach ||
      sample.vertical < -G.petHighest
    ) {
      this.clear(side);
      return false;
    }
    let fired = false;
    const stroke = this.zigzags[side].update(sample.lateral, at, {
      vertical: sample.vertical,
      reach: sample.reach,
    });
    const chain = this.chains[side];
    if (stroke) {
      const valid =
        stroke.amplitude >= G.petMinStroke &&
        stroke.duration >= G.petMinStrokeMs &&
        stroke.duration <= G.petMaxStrokeMs &&
        // Side to side: neither a mostly vertical swing nor a thrust toward the camera.
        Math.abs(stroke.to.data.vertical - stroke.from.data.vertical) <=
          stroke.amplitude * 0.6 + 0.08 &&
        Math.abs(stroke.to.data.reach - stroke.from.data.reach) <= G.petMaxReachChange;
      chain.n = valid ? (at - chain.at <= G.petChainMs ? chain.n + 1 : 1) : 0;
      chain.at = at;
      if (valid) this.strokedAt[side] = at;
      if (valid && chain.n >= G.petStrokes && at >= this.cooldownUntil) {
        this.cooldownUntil = at + G.petCooldownMs;
        this.chains.left.n = this.chains.right.n = 0;
        fired = true;
      }
    }
    if (at - chain.at > G.petChainMs) chain.n = 0;
    this.refresh();
    if (fired) this.progress = 1;
    return fired;
  }
}

/**
 * A jump with the arms: from the stance, both wrists swung up together
 * to about shoulder height or higher. A walking swing has one wrist up while the other is
 * down, and a punch moves one arm, so neither does this.
 */
export class ArmJump {
  progress = 0;
  /** How far each wrist rose within armJumpWithinMs (shoulder widths). */
  rise: Record<Side, number> = { left: 0, right: 0 };
  private history: Record<Side, { at: number; height: number }[]> = { left: [], right: [] };
  private armed = false;
  private lowAt: number | null = null;
  reset() {
    this.history = { left: [], right: [] };
    this.rise = { left: 0, right: 0 };
    this.armed = false;
    this.lowAt = null;
    this.progress = 0;
  }
  /** Each wrist's height below its shoulder (shoulder widths, + = lower); null when unseen. */
  update(left: number | null, right: number | null, at: number): boolean {
    const heights = { left, right };
    for (const side of ['left', 'right'] as const) {
      const height = heights[side];
      const history = this.history[side];
      if (height === null) {
        this.history[side] = [];
        this.rise[side] = 0;
        continue;
      }
      history.push({ at, height });
      while (history.length && at - history[0].at > G.armJumpWithinMs) history.shift();
      this.rise[side] = Math.max(...history.map((h) => h.height)) - height;
    }
    if (left === null || right === null) {
      this.progress = 0;
      return false;
    }
    if (!this.armed) {
      // Both hands back down before the next jump.
      if (left >= G.armJumpRearm && right >= G.armJumpRearm) {
        this.lowAt ??= at;
        if (at - this.lowAt >= G.armJumpRearmMs) this.armed = true;
      } else this.lowAt = null;
      this.progress = 0;
      return false;
    }
    this.progress = clamp(Math.min(this.rise.left, this.rise.right) / G.armJumpRise);
    if (
      this.rise.left >= G.armJumpRise &&
      this.rise.right >= G.armJumpRise &&
      left <= G.armJumpTop &&
      right <= G.armJumpTop
    ) {
      this.armed = false;
      this.lowAt = null;
      this.progress = 1;
      return true;
    }
    return false;
  }
}

/** Where a hand is, for a grab: shoulder widths from its shoulder, and its reach. */
export interface GrabSample {
  /** Sideways, + = toward the player's right (the hand itself where it is seen). */
  x: number;
  /** Below the shoulder (negative = above). */
  y: number;
  /** In front of the shoulder, arm lengths; null without depth. */
  reach: number | null;
}
/**
 * What the fingers say of a hand for a grab: plainly open (パー), half open, a fist (グー), or
 * nothing decided. `steady`: the wrist moved slowly enough for the reading to count.
 */
export interface GrabHand {
  shape: 'open' | 'half' | 'fist' | null;
  steady: boolean;
}
/**
 * Grab: a hand held out in front, open, closes into a fist. One grab
 * each time the hand is shown open again.
 */
export class Grab {
  progress = 0;
  /** Where and when each hand was last read open in front, and how plainly. */
  private shown: Record<
    Side,
    { at: number; x: number; y: number; opens: number; plain: boolean } | null
  > = { left: null, right: null };
  reset() {
    this.shown = { left: null, right: null };
    this.progress = 0;
  }
  /** The hand is held out open, plainly enough to grab (it shows progress meanwhile). */
  ready(side: Side, at: number) {
    const shown = this.shown[side];
    return !!shown && at - shown.at <= G.grabCloseMs && (shown.plain || shown.opens >= 2);
  }
  /** Whether the hand was clearly open while held out. */
  plainlyOpen(side: Side, at: number) {
    const shown = this.shown[side];
    return !!shown && at - shown.at <= G.grabCloseMs && shown.plain;
  }
  private refresh(at: number) {
    this.progress = this.ready('left', at) || this.ready('right', at) ? 0.6 : 0;
  }
  /**
   * sample: the hand (null when unseen); allowed: the hand is free to grab (not walking, not
   * stroking, not just after an attack). A hand not seen keeps what was shown for a moment: the
   * hand model misses pictures while the fingers close.
   */
  update(
    side: Side,
    sample: GrabSample | null,
    hand: GrabHand,
    at: number,
    allowed: boolean,
  ): boolean {
    const shown = this.shown[side];
    if (!allowed) {
      this.shown[side] = null;
      this.refresh(at);
      return false;
    }
    if (shown && at - shown.at > G.grabCloseMs) this.shown[side] = null;
    if (!sample) {
      this.refresh(at);
      return false;
    }
    const inFront =
      sample.reach !== null &&
      sample.reach >= G.grabReach &&
      sample.y <= G.grabLowest &&
      sample.y >= -G.grabHighest;
    const moved = shown ? Math.hypot(sample.x - shown.x, sample.y - shown.y) : Infinity;
    let fired = false;
    if ((hand.shape === 'open' || hand.shape === 'half') && hand.steady && inFront) {
      const again = !!shown && at - shown.at <= G.grabOpenGapMs && moved <= G.grabOpenNear;
      this.shown[side] = {
        at,
        x: sample.x,
        y: sample.y,
        opens: again ? shown!.opens + 1 : 1,
        plain: hand.shape === 'open' || (again && shown!.plain),
      };
    } else if (hand.shape === 'fist') {
      // Any fist ends what was shown; only one closed where the hand was held grabs. A fist
      // blurs into an open hand, not the other way round, so a moving one counts too.
      fired = this.ready(side, at) && moved <= G.grabMaxMove;
      this.shown[side] = null;
      // Both hands closing together grab once.
      if (fired) this.shown = { left: null, right: null };
    }
    this.refresh(at);
    if (fired) this.progress = 1;
    return fired;
  }
}

/** A real jump: the shoulders rise quickly above their recent standing height. */
export class Jump {
  rise = 0;
  progress = 0;
  private history: { at: number; y: number; width: number }[] = [];
  private armed = false;
  private groundedAt: number | null = null;
  reset() {
    this.history = [];
    this.armed = false;
    this.groundedAt = null;
    this.rise = this.progress = 0;
  }
  /** y: shoulder height in image-width units (+ down); width: shoulder width, same units. */
  update(y: number | null, width: number | null, at: number): boolean {
    if (y === null || width === null || !Number.isFinite(y) || !(width > 0)) {
      this.reset();
      return false;
    }
    this.history.push({ at, y, width });
    while (this.history.length && at - this.history[0].at > G.jumpBaselineMs) this.history.shift();
    const base = this.history.filter((s) => at - s.at >= G.jumpBaselineGapMs);
    if (base.length < 5 || at - this.history[0].at < G.jumpHistoryMs) {
      this.rise = this.progress = 0;
      return false;
    }
    const baseline = median(base.map((s) => s.y)),
      baseWidth = median(base.map((s) => s.width));
    this.rise = (baseline - y) / baseWidth;
    const low = Math.max(...this.history.filter((s) => at - s.at <= G.jumpQuickMs).map((s) => s.y));
    const quick = (low - y) / baseWidth;
    // Stepping toward or away from the camera changes the size; a jump does not.
    const steady = Math.abs(width / baseWidth - 1) < G.jumpWidthChange;
    if (!this.armed) {
      this.progress = 0;
      if (this.rise <= G.jumpLandRise && steady) {
        this.groundedAt ??= at;
        if (at - this.groundedAt >= G.jumpLandMs) this.armed = true;
      } else this.groundedAt = null;
      return false;
    }
    this.progress = steady ? clamp(Math.min(this.rise, quick) / G.jumpRise) : 0;
    if (steady && this.rise >= G.jumpRise && quick >= G.jumpRise * 0.85) {
      // Land before the next jump.
      this.armed = false;
      this.groundedAt = null;
      this.progress = 1;
      return true;
    }
    return false;
  }
}
