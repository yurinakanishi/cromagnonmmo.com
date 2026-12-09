/**
 * Keeps the screen on while the camera controls run (2026-12-03). A phone propped up to watch
 * the player is never touched, so it would dim and lock after its idle timeout and the game
 * would stop; a PC's screen saver does the same after a longer while.
 *
 * The browser drops the lock whenever the page is hidden; it is asked for again on return.
 * Without the Wake Lock API nothing is asked; a refusal (a battery saver, a policy, a request
 * that raced the page being hidden) is asked again after a while, never in a loop.
 */
export const WAKE_LOCK_RETRY_MS = 30_000;
export class ScreenWakeLock {
  private sentinel: WakeLockSentinel | null = null;
  private pending = false;
  private wanted = false;
  private refusedAt = -Infinity;
  constructor(
    private readonly lock: WakeLock | undefined = (globalThis.navigator as Navigator | undefined)
      ?.wakeLock,
    private readonly hidden: () => boolean = () => document.hidden,
    private readonly now: () => number = () => performance.now(),
  ) {}
  /** True while the screen is being kept on. */
  get held() {
    return !!this.sentinel && !this.sentinel.released;
  }
  /** Called with every render: on while `wanted`, released as soon as it is not. */
  set(wanted: boolean) {
    if (wanted && !this.wanted) this.refusedAt = -Infinity;
    this.wanted = wanted;
    if (!wanted) {
      const sentinel = this.sentinel;
      this.sentinel = null;
      sentinel?.release().catch(() => {});
      return;
    }
    if (
      !this.lock ||
      this.held ||
      this.pending ||
      this.hidden() ||
      this.now() - this.refusedAt < WAKE_LOCK_RETRY_MS
    )
      return;
    this.pending = true;
    this.lock.request('screen').then(
      (sentinel) => {
        this.pending = false;
        if (!this.wanted) {
          sentinel.release().catch(() => {});
          return;
        }
        this.sentinel = sentinel;
        sentinel.addEventListener('release', () => {
          if (this.sentinel === sentinel) this.sentinel = null;
        });
      },
      () => {
        this.pending = false;
        this.refusedAt = this.now();
      },
    );
  }
}
