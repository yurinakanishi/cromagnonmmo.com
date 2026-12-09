import { measureBody, type BodySample, type DetectedBody, type Side } from './motion-body.js';
import {
  ArmJump,
  ArmSwing,
  armLean,
  BodyTurn,
  Grab,
  Jump,
  PetStroke,
  Punch,
  BODY_GESTURES,
  type GrabHand,
} from './motion-body-gestures.js';
import type { MotionAction } from './motion-actions.js';
import { HAND_SHAPE, HandShapes, openish } from './motion-hand-shape.js';
import type { MotionState } from './motion-input.js';

export interface BodyFrame {
  sessionId: number;
  frameId: number;
  sampledAtMainMs: number;
  width: number;
  height: number;
  body?: DetectedBody | null;
}
export interface BodyIntent {
  active: boolean;
  /** 1 while the arms swing, otherwise 0. The body controls never walk backward. */
  forward: number;
  /** + = right, from the torso angle or both arms pointing to one side. */
  turn: number;
  running: boolean;
  sessionId: number;
  sampledAtMainMs: number;
}
export interface BodyActionEvent {
  sessionId: number;
  eventId: number;
  action: MotionAction;
  sampledAtMainMs: number;
  emittedAtMainMs: number;
}
export interface BodyCalibration {
  /** Shoulder width in image-width units while facing the camera. */
  scale: number;
  worldShoulderWidth: number;
  /** Torso yaw (radians) while facing the camera; turning is measured from here. */
  yaw: number;
  armLength: Record<Side, number>;
}
export const BODY_INPUT = Object.freeze({
  /**
   * The player stops when no result has arrived for stallFactor times the usual interval
   * between results (at least stallMinMs, at most stallMaxMs). Counted from when results
   * arrive, not from when their pictures were taken: recognition runs one picture at a time,
   * so the newest picture is about two analyses old when the next result lands. The review
   * clips of 2026-11-30 took 80–260 ms per analysis while the game ran, so their pictures
   * were 160–460 ms old by then and a fixed 250 ms stopped the walk every few pictures.
   */
  stallFactor: 3,
  stallMinMs: 400,
  stallMaxMs: 1000,
  /** Intervals between results that make up the usual interval. */
  stallIntervals: 15,
  /** A recognised action waits this long after its result arrived for the game to take it. */
  actionWaitMs: 250,
  /** Smoothing and following never step further than this at once. */
  stepMaxMs: 250,
  /**
   * Play starts once the shoulders and both arms have been seen this long, whatever the body
   * does: no standing still to register.
   */
  recognizeMs: 300,
  recognizeSamples: 3,
  /** The straight-ahead facing follows the body slowly while it stays this near to it. */
  facingFollowDeg: 10,
  facingFollowMs: 5000,
  /** Arm lengths and the world shoulder width follow the measured body this slowly. */
  bodyFollowMs: 3000,
  freshMs: 250,
  reacquireMs: 150,
  smoothingMs: 90,
  /**
   * Turning eases in faster than walking: the camera follows the arms at once (2026-11-30,
   * 40 ms; 25 ms since 2026-12-01).
   */
  turnSmoothingMs: 25,
  scaleSmoothingMs: 600,
  swingVisibility: 0.25,
  actionVisibility: 0.5,
  attackQuietMs: 650,
  petAfterAttackMs: 800,
  restingArmMs: 700,
  restingArmRange: 0.6,
});
const SIDES = ['left', 'right'] as const;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const degrees = (radians: number) =>
  (Math.atan2(Math.sin(radians), Math.cos(radians)) * 180) / Math.PI;

/**
 * Whole-body controls: swing the arms (elbows near 90°) to walk, swing faster to run, face
 * diagonally or point both arms to one side to turn, thrust a hand forward to attack, stroke
 * low to pet, hold a hand out open and close it to grab, jump to jump.
 */
export class MotionBodyInput {
  readonly trackingMode = 'body' as const;
  state: MotionState = 'OFF';
  sessionId = 0;
  reason = '';
  calibrationProgress = 0;
  /** Kept for the setup view: the only stage is seeing the body. */
  calibrationStage: 'recognize' = 'recognize';
  trackingLosses = 0;
  briefInterruptions = 0;
  candidate: MotionAction | null = null;
  actionProgress = 0;
  calibration: BodyCalibration | null = null;
  /** The latest recognised action, for observers that must not consume it (reviews, replays). */
  recognized: BodyActionEvent | null = null;
  /** Mirrors the turn direction (troubleshooting setting). */
  invertTurn = false;
  bodyVisible = false;
  armsVisible: Record<Side, boolean> = { left: false, right: false };
  readonly swing = new ArmSwing();
  readonly turning = new BodyTurn();
  readonly punch = new Punch();
  readonly pet = new PetStroke();
  readonly jump = new Jump();
  readonly armJump = new ArmJump();
  /** An open hand held out, closed into a fist. */
  readonly grab = new Grab();
  /** グー or パー of each hand, from its fingers. */
  readonly hands = new HandShapes();
  private samples: { at: number; sample: BodySample }[] = [];
  private followAt: number | null = null;
  private lastFrame = -1;
  private lastSample = -Infinity;
  /** When the latest result arrived, and the recent intervals between results. */
  private lastArrival = -Infinity;
  private intervals: number[] = [];
  private visibleSince: number | null = null;
  private eventId = 0;
  private events: BodyActionEvent[] = [];
  private intent: BodyIntent = this.zero();
  private smoothed = { forward: 0, turn: 0 };
  private readAt: number | null = null;
  private scale = 0;
  private scaleAt = 0;
  private attackAt = -Infinity;
  /** When each hand last grabbed: it does not attack just after (grabAttackQuietMs). */
  private grabAt: Record<Side, number> = { left: -Infinity, right: -Infinity };
  private armHistory: Record<Side, { at: number; value: number }[]> = { left: [], right: [] };
  /** Each wrist's sideways offset (shoulder widths) over restingArmMs, for the arm steering. */
  private lateralHistory: Record<Side, { at: number; value: number }[]> = { left: [], right: [] };
  /**
   * Each wrist's recent positions (shoulder widths from its shoulder; hx: the hand's sideways
   * position), for its speed, its stillness and the way a punch went.
   */
  private wristTrail: Record<Side, { at: number; x: number; y: number; hx: number }[]> = {
    left: [],
    right: [],
  };
  /**
   * A punch waiting to see whether its hand waves sideways, open (BODY_GESTURES.punchHoldMs):
   * where the hand went (its sideways direction: -1, 0 or 1) and how far.
   */
  private heldPunch: {
    side: Side;
    at: number;
    direction: number;
    origin: number;
    extreme: number;
    extremeHeight: number;
  } | null = null;
  get runStrokeMs() {
    return this.swing.runStrokeMs;
  }
  set runStrokeMs(ms: number) {
    this.swing.runStrokeMs = clamp(ms, 250, 700);
  }
  /** Share of the full turn rate at turnFullDeg (the 曲がる速さ setting). */
  get turnGain() {
    return this.turning.gain;
  }
  set turnGain(gain: number) {
    this.turning.gain = clamp(gain, 0.2, 1);
  }
  get ownsInput() {
    return this.state !== 'OFF' && this.state !== 'ERROR';
  }
  /** Without a new result for this long, the player stops (see BODY_INPUT.stallFactor). */
  get stallMs() {
    const usual = this.intervals.length >= 3 ? median(this.intervals) : 0;
    return clamp(usual * BODY_INPUT.stallFactor, BODY_INPUT.stallMinMs, BODY_INPUT.stallMaxMs);
  }
  get walking() {
    return this.state === 'ACTIVE' && this.swing.walking;
  }
  get running() {
    return this.state === 'ACTIVE' && this.swing.walking && this.swing.running;
  }
  get forward() {
    return this.state === 'ACTIVE' ? this.intent.forward : 0;
  }
  get turn() {
    return this.state === 'ACTIVE' ? this.intent.turn : 0;
  }
  private zero(): BodyIntent {
    return {
      active: false,
      forward: 0,
      turn: 0,
      running: false,
      sessionId: this.sessionId,
      sampledAtMainMs: this.lastSample,
    };
  }
  private resetDetectors() {
    this.swing.reset();
    this.turning.reset();
    this.punch.reset();
    this.pet.reset();
    this.jump.reset();
    this.armJump.reset();
    this.grab.reset();
    this.hands.reset();
    this.grabAt = { left: -Infinity, right: -Infinity };
    this.armHistory = { left: [], right: [] };
    this.lateralHistory = { left: [], right: [] };
    this.wristTrail = { left: [], right: [] };
    this.heldPunch = null;
    this.scale = 0;
    this.attackAt = -Infinity;
  }
  private interrupt() {
    this.resetDetectors();
    this.intent = this.zero();
    this.smoothed = { forward: 0, turn: 0 };
    this.readAt = null;
    this.events = [];
    this.visibleSince = null;
    this.candidate = null;
    this.actionProgress = 0;
  }
  private transition(state: MotionState, reason: string) {
    this.sessionId++;
    this.state = state;
    this.reason = reason;
    this.interrupt();
  }
  start() {
    this.briefInterruptions = 0;
    // A new camera may run at another pace.
    this.intervals = [];
    this.transition('STARTING', 'カメラの許可を待っています。');
    this.calibration = null;
  }
  calibrate() {
    this.calibration = null;
    this.samples = [];
    this.calibrationStage = 'recognize';
    this.calibrationProgress = 0;
    this.transition('CALIBRATING', '腰から上がカメラに映るように立ってください。');
  }
  stop() {
    this.transition('OFF', '');
    this.calibration = null;
    this.samples = [];
  }
  fail(reason: string) {
    this.transition('ERROR', reason);
    this.calibration = null;
    this.samples = [];
  }
  pause(reason = 'カメラの前で正面を向くと再開します。') {
    if (!this.ownsInput || this.state === 'PAUSED') return;
    this.samples = [];
    this.transition('PAUSED', reason);
  }
  resume() {
    if (!this.calibration) this.calibrate();
    else this.transition('READY', 'カメラに体を映すと再開します。');
  }
  /**
   * Replays and tests: continue from a stored calibration, as if the take began mid-play.
   * `lastSampleAt` is when the picture before the first replayed one was taken.
   */
  restore(calibration: BodyCalibration, lastSampleAt = -Infinity) {
    this.start();
    this.calibration = { ...calibration, armLength: { ...calibration.armLength } };
    this.transition('ACTIVE', '');
    this.lastSample = lastSampleAt;
    this.lastArrival = lastSampleAt;
  }
  private recover(stale: boolean) {
    if (this.state !== 'RECOVERING') {
      if (stale) this.briefInterruptions++;
      else this.trackingLosses++;
    }
    this.state = 'RECOVERING';
    this.reason = '停止中 · 体がカメラに映ると再開します。';
    this.interrupt();
  }
  read(now: number): BodyIntent {
    if (this.state === 'ACTIVE' && now - this.lastArrival >= this.stallMs) this.recover(true);
    if (this.state !== 'ACTIVE') return this.zero();
    const dt = this.readAt === null ? 0 : clamp(now - this.readAt, 0, BODY_INPUT.stepMaxMs);
    this.readAt = now;
    for (const key of ['forward', 'turn'] as const) {
      const target = this.intent[key];
      const alpha =
        1 - Math.exp(-dt / (key === 'turn' ? BODY_INPUT.turnSmoothingMs : BODY_INPUT.smoothingMs));
      // Stopping is immediate; only starting and steering changes are eased.
      if (!target || this.smoothed[key] * target < 0) this.smoothed[key] = 0;
      if (target) this.smoothed[key] += (target - this.smoothed[key]) * alpha;
    }
    return { ...this.intent, ...this.smoothed };
  }
  consumeActions(now: number) {
    this.read(now);
    const result = this.events.filter(
      (e) =>
        this.state === 'ACTIVE' &&
        e.sessionId === this.sessionId &&
        now >= e.emittedAtMainMs &&
        now - e.emittedAtMainMs < BODY_INPUT.actionWaitMs,
    );
    this.events = [];
    return result;
  }
  accept(frame: BodyFrame, now: number): boolean {
    if (
      !this.ownsInput ||
      frame.sessionId !== this.sessionId ||
      !Number.isInteger(frame.frameId) ||
      frame.frameId <= this.lastFrame ||
      !Number.isFinite(frame.sampledAtMainMs) ||
      frame.sampledAtMainMs <= this.lastSample ||
      frame.sampledAtMainMs > now ||
      now - frame.sampledAtMainMs >= this.stallMs
    )
      return false;
    const at = frame.sampledAtMainMs,
      gap = at - this.lastSample,
      stall = this.stallMs;
    if (gap >= stall && ['ACTIVE', 'READY', 'RECOVERING'].includes(this.state)) this.recover(true);
    if (Number.isFinite(this.lastArrival)) {
      this.intervals.push(Math.min(now - this.lastArrival, BODY_INPUT.stallMaxMs));
      if (this.intervals.length > BODY_INPUT.stallIntervals) this.intervals.shift();
    }
    this.lastArrival = now;
    this.lastFrame = frame.frameId;
    this.lastSample = at;
    if (this.state === 'PAUSED' || this.state === 'STARTING') return true;
    const sample = measureBody(frame);
    this.bodyVisible = !!sample;
    for (const side of SIDES)
      this.armsVisible[side] =
        (sample?.arms[side]?.visibility ?? 0) >= BODY_INPUT.actionVisibility &&
        !!sample?.arms[side]?.inFrame;
    if (this.state === 'CALIBRATING') {
      this.calibrateWith(sample, at, gap);
      return true;
    }
    if (!this.calibration) return false;
    if (!sample) {
      if (this.state === 'ACTIVE') this.recover(false);
      else this.visibleSince = null;
      return true;
    }
    if (this.state !== 'ACTIVE') {
      // Resume after the body has stayed visible briefly; never replay older gestures.
      this.visibleSince ??= at;
      const wait = this.state === 'READY' ? BODY_INPUT.freshMs : BODY_INPUT.reacquireMs;
      if (at - this.visibleSince < wait) return true;
      this.state = 'ACTIVE';
    }
    this.update(sample, at, now);
    return true;
  }
  private calibrateWith(sample: BodySample | null, at: number, gap: number) {
    const ready =
      !!sample &&
      sample.yaw !== null &&
      SIDES.every((side) => {
        const arm = sample.arms[side];
        return !!arm && arm.visibility >= BODY_INPUT.actionVisibility && arm.length !== null;
      });
    if (!ready) {
      this.samples = [];
      this.calibrationProgress = 0;
      this.reason = sample
        ? '両ひじと手首まで映るように、もう少し離れてください。'
        : '腰から上がカメラに映るように立ってください。';
      return;
    }
    // Moving is fine: these few pictures only give the body's size and its facing to start
    // from, and both keep following the body during play.
    if (gap >= this.stallMs) this.samples = [];
    this.samples.push({ at, sample: sample! });
    this.reason = '体が映りました。';
    this.calibrationProgress = clamp((at - this.samples[0].at) / BODY_INPUT.recognizeMs, 0, 1);
    if (this.calibrationProgress >= 1 && this.samples.length >= BODY_INPUT.recognizeSamples)
      this.finishCalibration();
  }
  private finishCalibration() {
    const values = this.samples.map((s) => s.sample);
    const arm = (side: Side) => {
      const lengths = values.map((s) => s.arms[side]?.length).filter((x): x is number => !!x);
      return lengths.length ? median(lengths) : 0.55;
    };
    const widths = values.map((s) => s.worldShoulderWidth).filter((x): x is number => !!x);
    this.calibration = {
      scale: median(values.map((s) => s.shoulderWidth)),
      worldShoulderWidth: widths.length ? median(widths) : 0.33,
      yaw: median(values.map((s) => s.yaw!)),
      armLength: { left: arm('left'), right: arm('right') },
    };
    this.samples = [];
    this.interrupt();
    this.followAt = null;
    // Straight into play; every detector starts fresh from here.
    this.state = 'ACTIVE';
    this.reason = '腕をふると歩きます';
  }
  /**
   * The body keeps telling its size and its straight-ahead facing: a camera a little to one
   * side, or arms measured short at first, settle by themselves.
   */
  private follow(sample: BodySample, at: number) {
    const calibration = this.calibration!;
    const dt = this.followAt === null ? 0 : clamp(at - this.followAt, 0, BODY_INPUT.stepMaxMs);
    this.followAt = at;
    if (!dt) return;
    const body = 1 - Math.exp(-dt / BODY_INPUT.bodyFollowMs);
    for (const side of SIDES) {
      const arm = sample.arms[side];
      if (arm?.length && arm.visibility >= BODY_INPUT.actionVisibility)
        calibration.armLength[side] += (arm.length - calibration.armLength[side]) * body;
    }
    if (sample.worldShoulderWidth)
      calibration.worldShoulderWidth +=
        (sample.worldShoulderWidth - calibration.worldShoulderWidth) * body;
    if (sample.yaw !== null) {
      const off = degrees(sample.yaw - calibration.yaw);
      // Only near straight: a deliberate turn never becomes the new straight ahead.
      if (Math.abs(off) < BODY_INPUT.facingFollowDeg)
        calibration.yaw +=
          ((off * Math.PI) / 180) * (1 - Math.exp(-dt / BODY_INPUT.facingFollowMs));
    }
  }
  /** How far the wrist moved sideways over restingArmMs (shoulder widths). */
  private sideways(side: Side) {
    const values = this.lateralHistory[side].map((h) => h.value);
    return values.length ? Math.max(...values) - Math.min(...values) : 0;
  }
  /**
   * How far the wrist went out sideways and came back within restingArmMs (shoulder widths):
   * the shorter leg, out from where it was and back from the farthest point. 0 for a hand
   * that went one way only.
   */
  private cameBack(side: Side) {
    const values = this.lateralHistory[side].map((h) => h.value);
    if (!values.length) return 0;
    const first = values[0],
      last = values[values.length - 1],
      high = Math.max(...values),
      low = Math.min(...values);
    return Math.max(Math.min(high - first, high - last), Math.min(first - low, last - low));
  }
  /**
   * Both arms pointing to one side steer that way, with the torso still facing the camera
   *. Never while one hand works alone: a pet stroke, or one hand
   * sweeping sideways while the other stays put.
   */
  private armSteer(sample: BodySample, scale: number, at: number) {
    const lateral = (side: Side) => {
      const arm = sample.arms[side];
      return arm && arm.visibility >= BODY_INPUT.swingVisibility ? arm.dx / scale : null;
    };
    const left = lateral('left'),
      right = lateral('right');
    for (const [side, value] of [
      ['left', left],
      ['right', right],
    ] as const) {
      const history = this.lateralHistory[side];
      if (value === null) continue;
      history.push({ at, value });
      while (history.length && at - history[0].at > BODY_INPUT.restingArmMs) history.shift();
    }
    // One hand at work: it swept sideways while the other stayed still, or (not walking) it
    // stroked out and back while the other went one way only (turnArmBack, 2026-12-01).
    const alone = SIDES.some((side, i) => {
      const other = SIDES[1 - i];
      return (
        this.sideways(side) >= BODY_GESTURES.turnArmSweep &&
        (this.sideways(other) < BODY_GESTURES.turnArmStill ||
          (!this.swing.walking &&
            this.cameBack(side) >= BODY_GESTURES.turnArmBack &&
            this.cameBack(other) < BODY_GESTURES.turnArmStill))
      );
    });
    if (alone || SIDES.some((side) => this.pet.stroking(side, at))) return 0;
    return armLean(left, right) * (this.invertTurn ? -1 : 1);
  }
  /**
   * How fast the wrist moved since the previous picture (shoulder widths per second); 0 when
   * it was not seen just before. The fingers are read only while it is slow (steadySpeed).
   */
  private wristSpeed(side: Side, sample: BodySample, scale: number, at: number) {
    const arm = sample.arms[side];
    const trail = this.wristTrail[side];
    if (!arm || arm.visibility < BODY_INPUT.swingVisibility) {
      this.wristTrail[side] = [];
      return 0;
    }
    const last = trail[trail.length - 1];
    const x = arm.dx / scale,
      y = arm.dy / scale;
    trail.push({ at, x, y, hx: (arm.handDx ?? arm.dx) / scale });
    while (trail.length > 1 && at - trail[1].at >= BODY_GESTURES.punchLiftWindowMs) trail.shift();
    const dt = last ? at - last.at : 0;
    return last && dt > 0 && dt <= BODY_INPUT.stepMaxMs
      ? (Math.hypot(x - last.x, y - last.y) * 1000) / dt
      : 0;
  }
  /**
   * How far the wrist moved over the last punchLiftWindowMs (from the picture at or just
   * before its start; shoulder widths), 0 while it is not seen.
   */
  private wristMoved(side: Side) {
    const [first, ...rest] = this.wristTrail[side];
    return first ? Math.max(0, ...rest.map((p) => Math.hypot(p.x - first.x, p.y - first.y))) : 0;
  }
  /** Holds a punch whose hand read open while thrown, noting which way the hand went. */
  private holdPunch(side: Side, at: number) {
    const trail = this.wristTrail[side];
    if (!trail.length) return false;
    const first = trail[0],
      last = trail[trail.length - 1];
    const shift = last.hx - first.hx;
    this.heldPunch = {
      side,
      at,
      direction: Math.abs(shift) >= 0.05 ? Math.sign(shift) : 0,
      origin: last.hx,
      extreme: last.hx,
      extremeHeight: last.y,
    };
    return true;
  }
  /**
   * The held punch's hand came back sideways (punchWaveBack) from the farthest it went that
   * way, at about the same height: waving, not a fist coming back down to the guard.
   */
  private waved(sample: BodySample, scale: number) {
    const held = this.heldPunch!;
    const arm = sample.arms[held.side];
    if (!arm || arm.visibility < BODY_INPUT.swingVisibility) return false;
    const lateral = (arm.handDx ?? arm.dx) / scale,
      height = arm.dy / scale;
    const further = held.direction
      ? (lateral - held.extreme) * held.direction > 0
      : Math.abs(lateral - held.origin) > Math.abs(held.extreme - held.origin);
    if (further) {
      held.extreme = lateral;
      held.extremeHeight = height;
      return false;
    }
    const back = Math.abs(lateral - held.extreme);
    return (
      back >= BODY_GESTURES.punchWaveBack &&
      Math.abs(height - held.extremeHeight) <= back * 0.6 + 0.08
    );
  }
  /**
   * Each hand's grab (an open hand held out in front, closed into a fist).
   * Never while walking, while the hand strokes, or just after an attack. Returns the hand that
   * grabbed, if one did.
   */
  private grabbing(sample: BodySample, scale: number, at: number, speeds: Record<Side, number>) {
    const calibration = this.calibration!;
    let grabbed: Side | null = null;
    for (const side of SIDES) {
      const arm = sample.arms[side];
      const usable = !!arm && arm.visibility >= BODY_INPUT.actionVisibility && arm.inFrame;
      const reading = arm?.hand ?? null;
      const hand: GrabHand = {
        shape: !reading
          ? null
          : reading.shape === 'fist' || reading.shape === 'open'
            ? reading.shape
            : openish(reading.fingers)
              ? 'half'
              : null,
        steady: speeds[side] < HAND_SHAPE.steadySpeed,
      };
      const allowed =
        !this.swing.walking &&
        !this.pet.stroking(side, at) &&
        at - this.pet.strokedAt[side] >= BODY_GESTURES.grabAfterStrokeMs &&
        at - this.attackAt >= BODY_GESTURES.grabAfterAttackMs;
      if (
        this.grab.update(
          side,
          usable
            ? {
                // The wrist, as for its speed: the knuckles come and go as the fingers close.
                x: arm!.dx / scale,
                y: arm!.dy / scale,
                reach: arm!.reach === null ? null : arm!.reach / calibration.armLength[side],
              }
            : null,
          hand,
          at,
          allowed,
        )
      )
        grabbed ??= side;
    }
    return grabbed;
  }
  /** The other arm must rest while one hand pets, so a walking swing never pets. */
  private resting(side: Side, at: number) {
    const history = this.armHistory[side];
    if (!history.length || at - history[history.length - 1].at > 200) return true;
    const values = history.map((h) => h.value);
    return Math.max(...values) - Math.min(...values) < BODY_INPUT.restingArmRange;
  }
  private update(sample: BodySample, at: number, now: number) {
    this.follow(sample, at);
    const calibration = this.calibration!;
    const relative =
      sample.yaw === null
        ? null
        : degrees(sample.yaw - calibration.yaw) * (this.invertTurn ? -1 : 1);
    // Shoulder width shrinks when the body turns; correct it and follow distance changes slowly.
    const facing = relative === null ? 1 : Math.max(0.6, Math.cos((relative * Math.PI) / 180));
    const width = sample.shoulderWidth / facing;
    const dt = this.scale ? clamp(at - this.scaleAt, 0, 500) : 0;
    this.scale = this.scale
      ? this.scale + (width - this.scale) * (1 - Math.exp(-dt / BODY_INPUT.scaleSmoothingMs))
      : width;
    this.scaleAt = at;
    const scale = this.scale,
      worldWidth = calibration.worldShoulderWidth;
    const forwardness = (side: Side) => {
      const arm = sample.arms[side];
      if (!arm || arm.visibility < BODY_INPUT.swingVisibility) return null;
      return -arm.dy / scale + (arm.reach === null ? 0 : (0.5 * arm.reach) / worldWidth);
    };
    const left = forwardness('left'),
      right = forwardness('right');
    for (const [side, value] of [
      ['left', left],
      ['right', right],
    ] as const) {
      const history = this.armHistory[side];
      if (value === null) continue;
      history.push({ at, value });
      while (history.length && at - history[0].at > BODY_INPUT.restingArmMs) history.shift();
    }
    this.swing.update(left, right, at);
    this.turning.update(relative, at, this.armSteer(sample, scale, at));
    const speeds: Record<Side, number> = { left: 0, right: 0 };
    for (const side of SIDES) {
      speeds[side] = this.wristSpeed(side, sample, scale, at);
      this.hands.update(side, sample.arms[side]?.hand ?? null, at, speeds[side]);
    }
    let action: MotionAction | null = null;
    // Both arms swung up from the stance jump (2026-11-29); read first, so the elbows lifting
    // with them never count as a punch.
    const wrist = (side: Side) => {
      const arm = sample.arms[side];
      return arm && arm.visibility >= BODY_INPUT.actionVisibility && arm.inFrame
        ? arm.dy / scale
        : null;
    };
    const armJumped = this.armJump.update(wrist('left'), wrist('right'), at);
    const bothRising =
      Math.min(this.armJump.rise.left, this.armJump.rise.right) >= BODY_GESTURES.punchBothRise;
    // Read before the punch: the fist that closes a hand held out open grabs, never attacks.
    const grabbed = this.grabbing(sample, scale, at, speeds);
    if (grabbed) {
      action = 'grab';
      this.grabAt[grabbed] = at;
    }
    for (const side of SIDES) {
      const arm = sample.arms[side];
      const reliable =
        !!arm &&
        arm.visibility >= BODY_INPUT.actionVisibility &&
        arm.reach !== null &&
        arm.extension !== null;
      if (
        this.punch.update(
          side,
          reliable ? arm!.reach! / calibration.armLength[side] : null,
          reliable ? arm!.extension : null,
          reliable ? arm!.elbowDy / scale : 0,
          at,
          this.swing.walking,
          reliable ? arm!.dy / scale : 0,
          // A fist attacks (or a hand the fingers cannot read); a stroking hand does not, nor
          // one held out open to grab, or that has just grabbed.
          this.pet.stroking(side, at) ||
            this.grab.ready(side, at) ||
            at - this.grabAt[side] < BODY_GESTURES.grabAttackQuietMs
            ? 'other'
            : this.hands.fist(side, at)
              ? 'fist'
              : this.hands.unread(side, at)
                ? 'unread'
                : 'other',
          bothRising,
          this.wristMoved(side === 'left' ? 'right' : 'left'),
        )
      ) {
        // Read open while thrown: wait to see whether the hand waves sideways, open (a pet).
        if (!this.heldPunch && this.hands.openedSinceFist(side) && this.holdPunch(side, at))
          continue;
        action ??= 'attack';
      }
    }
    // A throw whose hand is then held out plainly open (or closes from that) reached out to
    // grab: no attack. Half open is not enough: a blurred fist reads that.
    if (
      this.heldPunch &&
      (grabbed === this.heldPunch.side || this.grab.plainlyOpen(this.heldPunch.side, at))
    )
      this.heldPunch = null;
    const held = this.heldPunch;
    if (held && held.at < at) {
      // Always, to follow how far the hand went.
      const waved = this.waved(sample, scale);
      if (this.hands.fistSince(held.side, held.at)) {
        // Seen clearly as a fist: the punch it was.
        this.heldPunch = null;
        action ??= 'attack';
      } else if (waved && this.hands.openSince(held.side, held.at)) {
        // Waving sideways with an open hand: a pet, never an attack.
        this.heldPunch = null;
      } else if (at - held.at >= BODY_GESTURES.punchHoldMs) {
        this.heldPunch = null;
        action ??= 'attack';
      }
    }
    if (action === 'attack') {
      this.attackAt = at;
      // A punch pulls the other arm back; that is not a walking swing.
      this.swing.suppress(at + BODY_INPUT.attackQuietMs);
      this.pet.reset();
    }
    for (const side of SIDES) {
      const arm = sample.arms[side];
      const other = side === 'left' ? 'right' : 'left';
      // A fist waved sideways is not petting (an open hand, or fingers not read, may be). One
      // hand strokes: both hands going sideways together point the way to turn (2026-11-30:
      // tilting the arms and back read as a stroke out and back, a pet in 3 of 15 turns).
      const allowed =
        !action &&
        !this.swing.walking &&
        at - this.attackAt >= BODY_INPUT.petAfterAttackMs &&
        this.resting(other, at) &&
        this.sideways(other) < BODY_GESTURES.turnArmStill &&
        !this.hands.fist(side, at);
      const usable = !!arm && arm.visibility >= BODY_INPUT.actionVisibility && arm.inFrame;
      if (
        this.pet.update(
          side,
          usable
            ? {
                // The hand, not the wrist: a stroke from the wrist moves the hand most.
                lateral: (arm!.handDx ?? arm!.dx) / scale,
                reach: arm!.reach === null ? null : arm!.reach / calibration.armLength[side],
                vertical: arm!.dy / scale,
              }
            : null,
          at,
          allowed,
        )
      )
        action ??= 'interact';
    }
    // A pet settles a held punch: it was the hand going out to pet.
    if (action === 'interact') this.heldPunch = null;
    if (this.jump.update(sample.centerY, width, at)) action ??= 'jump';
    // Or both arms swung up from the stance (read above): either way jumps.
    if (armJumped) action ??= 'jump';
    const progress: [MotionAction, number][] = [
      ['attack', this.punch.progress],
      ['jump', Math.max(this.jump.progress, this.armJump.progress)],
      ['interact', this.pet.progress],
      ['grab', this.grab.progress],
    ];
    const [candidate, value] = progress.reduce((a, b) => (b[1] > a[1] ? b : a));
    this.candidate = value >= 0.25 ? candidate : null;
    this.actionProgress = this.candidate ? value : 0;
    if (this.heldPunch) {
      // Almost an attack while the hand is watched.
      this.candidate = 'attack';
      this.actionProgress = Math.max(this.actionProgress, 0.9);
    }
    if (action) {
      this.candidate = action;
      this.actionProgress = 1;
      this.recognized = {
        sessionId: this.sessionId,
        eventId: ++this.eventId,
        action,
        sampledAtMainMs: at,
        emittedAtMainMs: now,
      };
      this.events = [this.recognized];
    }
    this.intent = {
      active: true,
      forward: this.swing.walking ? 1 : 0,
      turn: this.turning.value,
      running: this.swing.walking && this.swing.running,
      sessionId: this.sessionId,
      sampledAtMainMs: at,
    };
    this.reason = this.swing.walking
      ? this.swing.running
        ? '走っています'
        : '歩いています'
      : '腕をふると歩きます';
  }
}

export { BODY_GESTURES };
