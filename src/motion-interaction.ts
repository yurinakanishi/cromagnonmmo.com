import type { MotionIntent, Offset } from './motion-input.js';

export { interactionTarget as motionTarget } from './interaction-target.js';
export type {
  InteractionTarget as MotionPet,
  InteractionTarget as MotionTarget,
} from './interaction-target.js';
interface MovementSample {
  offset: Offset | null;
  push: number | null;
  roll: number | null;
}

/** Give a pet interaction a stable standing pose, while retaining deliberate movement to cancel. */
export class MotionPetHold {
  private held: { session: number; at: number; seen: boolean; reference: MovementSample } | null =
    null;
  private changeAt: number | null = null;
  get active() {
    return !!this.held;
  }
  /** sample is null for whole-body controls, which have no hand position to compare. */
  begin(session: number, now: number, sample: MovementSample | null) {
    this.held = {
      session,
      at: now,
      seen: false,
      reference: sample ? { ...sample } : { offset: null, push: null, roll: null },
    };
    this.changeAt = null;
  }
  reset() {
    this.held = null;
    this.changeAt = null;
  }
  filter<T extends MotionIntent>(
    intent: T,
    sample: MovementSample | null,
    petting: boolean,
    now: number,
  ): T {
    const held = this.held;
    if (!held) return intent;
    if (held.session !== intent.sessionId) {
      this.reset();
      return intent;
    }
    if (!intent.active) return intent;
    held.seen ||= petting;
    if (!held.seen && now - held.at > 900) {
      this.reset();
      return intent;
    }
    if (!sample) {
      // Whole body: swinging the arms to walk or clearly facing aside cancels the pet pose.
      const deliberate = intent.forward > 0.1 || Math.abs(intent.turn) > 0.35;
      this.changeAt = deliberate ? (this.changeAt ?? intent.sampledAtMainMs) : null;
      if (this.changeAt !== null && intent.sampledAtMainMs - this.changeAt >= 80) {
        this.reset();
        return intent;
      }
      if (held.seen && !petting && !deliberate) this.reset();
      return { ...intent, forward: 0, turn: 0 };
    }
    const ref = held.reference;
    if (sample.offset) {
      if (!ref.offset) held.reference = { ...sample };
      else {
        // Deliberate forward/backward movement or a new steering gesture cancels.
        const deliberate =
          (Math.abs(intent.forward) > 0.1 &&
            sample.push !== null &&
            ref.push !== null &&
            Math.abs(sample.push - ref.push) >= 0.18) ||
          (Math.abs(intent.turn) > 0.35 && Math.abs(sample.offset.x - ref.offset.x) >= 0.25);
        this.changeAt = deliberate ? (this.changeAt ?? intent.sampledAtMainMs) : null;
        if (this.changeAt !== null && intent.sampledAtMainMs - this.changeAt >= 80) {
          this.reset();
          return intent;
        }
        if (held.seen && !petting && intent.forward === 0 && intent.turn === 0) this.reset();
      }
    }
    return { ...intent, forward: 0, turn: 0 };
  }
}
