import { MotionBodyInput } from './motion-body-input.js';
import { BODY_GESTURES } from './motion-body-gestures.js';
import { HAND_SHAPE } from './motion-hand-shape.js';
import {
  MotionCamera,
  type MotionCameraDevice,
  type MotionDelegate,
  type MotionTrackerFrame,
} from './motion-camera.js';
import { MotionBodyDebugView } from './motion-body-debug-view.js';
import { motionControlsMarkup } from './motion-controls-markup.js';
import { FaceCover } from './motion-face.js';
import { FaceImages } from './motion-face-images.js';
import { MotionFrameView } from './motion-frame-view.js';
import type { MotionAction } from './motion-actions.js';
import { MOVE_ACTIONS, type MotionMove } from './motion-icons.js';
import { ScreenWakeLock } from './motion-wake-lock.js';

interface MotionHooks {
  stop: () => void;
  begin: () => void;
  canStart: () => boolean;
  updateInput: () => void;
  /** The player's character, whose face hides the player's own on the camera picture. */
  characterKey?: () => string | null;
}
const RUN_KEY = 'cro-magnon-body-run-stroke-v1';
const INVERT_KEY = 'cro-magnon-body-turn-invert-v1';
const TURN_KEY = 'cro-magnon-body-turn-speed-v1';
const FACE_KEY = 'cro-magnon-body-face-mask-v1';
const SELF_KEY = 'cro-magnon-body-self-view-v1';
/** The self view during play is drawn this many pixels across. */
const SELF_WIDTH = 320;
const RUN_CHOICES = [330, 400, 470];
const TURN_CHOICES = [0.45, 0.65, 1];
/** The turn meter spans this many degrees to each side. */
const TURN_METER_DEG = 60;
/** A recognised action's icon lights this long (red when the game says no). */
const ACTION_FLASH_MS = 900;
const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Preferences are a convenience; the controls work without storage.
  }
};
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Whole-body camera controls: guided setup, compact play feedback, optional adjustments. */
export class MotionControls {
  readonly input = new MotionBodyInput();
  readonly camera: MotionCamera;
  readonly root = document.createElement('section');
  interactionHint = '';
  attackStatus = '';
  /** Hide the player's face behind their character's on every camera picture shown. */
  faceMask = true;
  /** Show the player's own camera picture beside the game while playing. */
  showSelf = true;
  readonly frameView = new MotionFrameView();
  private faceCover = new FaceCover();
  private faces = new FaceImages();
  private wakeLock = new ScreenWakeLock();
  /** The camera's picture as width / height, for the boxes that show it. */
  private aspect = '';
  private picturesShown = false;
  private startCamera: () => void = () => {};
  private maskedFrameAt = -Infinity;
  private timer: number;
  private cleanup: () => void;
  private renderedDevices: MotionCameraDevice[] | null = null;
  private debugView: MotionBodyDebugView;
  private panel: 'setup' | 'help' | 'none' = 'none';
  private actionFeedback: {
    message: string;
    accepted: boolean;
    until: number;
    session: number;
    /** When it was reported, and for which action (its icon flashes). */
    at: number;
    action: MotionAction | null;
  } | null = null;
  /** The game is petting (main.ts): the なでる icon stays lit meanwhile. */
  petting = false;
  /** What a grab would take now (main.ts); the つかむ icon is dim without one. */
  grabHint = '';
  constructor(
    parent: HTMLElement,
    private hooks: MotionHooks,
  ) {
    this.root.id = 'motion-controls';
    this.root.dataset.mode = 'body';
    this.root.setAttribute('aria-label', '体の動作で遊ぶ');
    this.root.innerHTML = motionControlsMarkup();
    parent.append(this.root);
    this.debugView = new MotionBodyDebugView(this.root);
    const find = <T extends HTMLElement>(id: string) => this.root.querySelector<T>(id)!;
    const runSpeed = find<HTMLSelectElement>('#motion-run-speed');
    const savedRun = Number(stored(RUN_KEY));
    if (RUN_CHOICES.includes(savedRun)) runSpeed.value = String(savedRun);
    this.input.runStrokeMs = Number(runSpeed.value);
    runSpeed.onchange = () => {
      this.input.runStrokeMs = Number(runSpeed.value);
      store(RUN_KEY, runSpeed.value);
      this.render();
    };
    const turnSpeed = find<HTMLSelectElement>('#motion-turn-speed');
    const savedTurn = Number(stored(TURN_KEY));
    if (TURN_CHOICES.includes(savedTurn)) turnSpeed.value = String(savedTurn);
    this.input.turnGain = Number(turnSpeed.value);
    turnSpeed.onchange = () => {
      this.input.turnGain = Number(turnSpeed.value);
      store(TURN_KEY, turnSpeed.value);
      this.render();
    };
    const invert = find<HTMLInputElement>('#motion-invert-turn');
    invert.checked = this.input.invertTurn = stored(INVERT_KEY) === 'on';
    invert.onchange = () => {
      this.input.invertTurn = invert.checked;
      store(INVERT_KEY, invert.checked ? 'on' : 'off');
      this.render();
    };
    const faceMask = find<HTMLInputElement>('#motion-face-mask');
    const setFaceMask = (on: boolean) => {
      this.faceMask = faceMask.checked = on;
      store(FACE_KEY, on ? 'on' : 'off');
      this.maskedFrameAt = -Infinity;
      this.render();
    };
    faceMask.checked = this.faceMask = stored(FACE_KEY) !== 'off';
    faceMask.onchange = () => setFaceMask(faceMask.checked);
    // The same choice from the self view during play: one tap shows or hides the face.
    find('#motion-self-face').onclick = () => setFaceMask(!this.faceMask);
    const showSelf = find<HTMLInputElement>('#motion-show-self');
    showSelf.checked = this.showSelf = stored(SELF_KEY) !== 'off';
    showSelf.onchange = () => {
      this.showSelf = showSelf.checked;
      store(SELF_KEY, showSelf.checked ? 'on' : 'off');
      this.render();
    };
    this.camera = new MotionCamera(
      this.input,
      find<HTMLVideoElement>('#motion-video'),
      () => this.render(),
      hooks.stop,
      hooks.updateInput,
    );
    this.camera.frameSink = (picture, frame) => this.picture(picture, frame);
    const fold = (open: boolean) => {
      this.panel = open ? 'help' : 'none';
      if (open) {
        find<HTMLDetailsElement>('#motion-settings').open = false;
        find<HTMLDetailsElement>('#motion-debug-details').open = false;
        find('#motion-panel').scrollTop = 0;
      }
      if (open && this.ownsInput) {
        this.input.pause('操作・調整中');
        hooks.stop();
      }
      this.render();
      if (!open) find('#motion-open').focus({ preventScroll: true });
    };
    // A failed start can be closed too: on a phone its message covers the rail.
    find('#motion-fold').onclick = () => {
      if (this.input.state !== 'ERROR') return fold(false);
      this.stop();
      this.render();
      find('#motion-open').focus({ preventScroll: true });
    };
    find('#motion-show-skeleton').onchange = () => this.render();
    find('#motion-debug-details').ontoggle = () => this.render();
    find('#motion-settings').ontoggle = () => this.render();
    find('#motion-expand').onclick = () => {
      const expanded = this.root.classList.toggle('motion-expanded');
      find('#motion-expand').setAttribute('aria-pressed', String(expanded));
      find('#motion-expand').textContent = expanded ? '元の大きさ' : '映像を拡大';
    };
    const start = () => {
      if (!hooks.canStart()) return;
      this.panel = 'setup';
      find<HTMLDetailsElement>('#motion-settings').open = false;
      find<HTMLDetailsElement>('#motion-debug-details').open = false;
      hooks.begin();
      document.exitPointerLock?.();
      // The character's face loads with the models, so the very first picture is masked.
      this.face();
      void this.camera.start({
        delegate: find<HTMLSelectElement>('#motion-delegate').value as MotionDelegate,
        hz: Number(find<HTMLSelectElement>('#motion-hz').value) as 10 | 15 | 20,
        deviceId: find<HTMLSelectElement>('#motion-device').value || undefined,
      });
      find('#motion-panel').scrollTop = 0;
    };
    this.startCamera = start;
    // The camera entry point is the explicit opt-in. Opening an empty preview
    // must not require finding a second start button below the fold.
    find('#motion-open').onclick = () => {
      if (!this.ownsInput) start();
      else fold(find('#motion-panel').hidden === true);
    };
    find('#motion-start').onclick = start;
    find('#motion-device').onchange = () => {
      if (this.ownsInput) start();
    };
    find('#motion-quick-stop').onclick = () => this.stop();
    find('#motion-stop').onclick = () => {
      this.stop();
      this.panel = 'help';
      this.render();
    };
    find('#motion-calibrate').onclick = () => {
      if (!hooks.canStart()) return;
      hooks.stop();
      hooks.begin();
      this.panel = 'setup';
      find<HTMLDetailsElement>('#motion-settings').open = false;
      this.input.calibrate();
      this.render();
    };
    const hide = () => {
      if (document.hidden) this.pause('停止中 · 画面に戻ってカメラの前に立つと再開します。');
    };
    const blur = () => this.pause();
    const pagehide = () => this.stop();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('blur', blur);
    window.addEventListener('pagehide', pagehide);
    this.cleanup = () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('blur', blur);
      window.removeEventListener('pagehide', pagehide);
    };
    this.timer = window.setInterval(() => this.render(), 150);
    this.render();
  }
  get ownsInput() {
    return this.input.ownsInput;
  }
  /** The phone's menu rail starts the camera like the PC's 体の動作で遊ぶ button. */
  open() {
    if (!this.ownsInput) this.startCamera();
  }
  /** The face that hides the player's (null until loaded, or when it cannot load). */
  private face() {
    return this.faces.get(this.hooks.characterKey?.() ?? null);
  }
  private picture(picture: ImageBitmap, frame: MotionTrackerFrame) {
    const cover = this.faceCover.update(
      frame.body,
      picture.width,
      picture.height,
      frame.sampledAtMainMs,
    );
    const masked = this.faceMask,
      face = masked ? this.face() : null;
    this.picturesShown = true;
    if (masked && !this.root.querySelector<HTMLElement>('#motion-preview-wrap')!.hidden) {
      this.frameView.draw(
        this.root.querySelector<HTMLCanvasElement>('#motion-frame')!,
        picture,
        picture.width,
        picture.height,
        { mask: true, face, cover },
      );
      this.maskedFrameAt = performance.now();
    }
    // The player during play, with the joints when they are shown in the preview too.
    if (this.showSelf && !this.root.querySelector<HTMLElement>('#motion-hud')!.hidden)
      this.frameView.draw(
        this.root.querySelector<HTMLCanvasElement>('#motion-self')!,
        picture,
        picture.width,
        picture.height,
        {
          mask: masked,
          face,
          cover,
          skeleton: this.root.querySelector<HTMLInputElement>('#motion-show-skeleton')!.checked
            ? (frame.body ?? null)
            : null,
        },
        SELF_WIDTH / picture.width,
      );
  }
  reportAction(message: string, accepted: boolean, action: MotionAction | null = null) {
    const at = performance.now();
    this.actionFeedback = {
      message,
      accepted,
      until: at + 1800,
      session: this.input.sessionId,
      at,
      action,
    };
    this.render();
  }
  pause(reason?: string) {
    if (!this.ownsInput) return;
    const previous = this.input.state;
    this.input.pause(reason);
    if (previous !== this.input.state) {
      this.hooks.stop();
      this.render();
    }
  }
  stop() {
    this.panel = 'none';
    this.camera.stop();
    this.faceCover.reset();
    this.maskedFrameAt = -Infinity;
    this.wakeLock.set(false);
    this.clearPictures();
  }
  /** The last pictures do not stay behind the next start's messages, or a failed start's. */
  private clearPictures() {
    if (!this.picturesShown) return;
    this.picturesShown = false;
    for (const id of ['#motion-frame', '#motion-self']) {
      const canvas = this.root.querySelector<HTMLCanvasElement>(id)!;
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  destroy() {
    this.stop();
    clearInterval(this.timer);
    this.cleanup();
    this.root.remove();
  }
  private resumeWhenReady() {
    if (
      this.input.state !== 'PAUSED' ||
      this.panel === 'help' ||
      this.camera.options.delegate === 'preview' ||
      this.camera.phase !== 'live' ||
      !this.camera.previewLive ||
      !this.hooks.canStart() ||
      !document.hasFocus()
    )
      return;
    const focusedField = document.activeElement?.closest('input,textarea,select,[contenteditable]');
    const track = (this.camera.video.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (focusedField || !track || track.readyState !== 'live' || track.muted) return;
    this.hooks.stop();
    this.hooks.begin();
    // The body must be seen again before movement or actions resume.
    this.input.resume();
  }
  render() {
    this.resumeWhenReady();
    const find = <T extends HTMLElement>(id: string) => this.root.querySelector<T>(id)!;
    // Inference and the status timer share this view. Leave unchanged text nodes
    // intact instead of rebuilding the entire accessible panel every frame.
    const text = (id: string, value: string) => {
      const node = find(id);
      if (node.textContent !== value) node.textContent = value;
    };
    const input = this.input,
      state = input.state,
      on = input.ownsInput,
      phase = this.camera.phase,
      touch = document.body.classList.contains('touch-mode');
    // The screen stays on while the camera runs: nobody touches a phone propped up to watch.
    this.wakeLock.set(phase !== 'off' && phase !== 'error');
    if (phase === 'off' || phase === 'error') this.clearPictures();
    // The boxes take the picture's shape: a phone held upright films upright.
    const { videoWidth, videoHeight } = this.camera.video;
    const aspect = videoWidth && videoHeight ? `${videoWidth} / ${videoHeight}` : '';
    if (aspect && aspect !== this.aspect) {
      this.aspect = aspect;
      this.root.style.setProperty('--motion-aspect', aspect);
    }
    if (state === 'ERROR') this.panel = 'setup';
    if (state === 'ACTIVE' && this.panel === 'setup') this.panel = 'none';
    const setup = this.panel === 'setup',
      help = this.panel === 'help',
      panelOpen = this.panel !== 'none';
    const settingsOpen = find<HTMLDetailsElement>('#motion-settings').open;
    this.root.dataset.panel = this.panel;
    find('#motion-panel').hidden = !panelOpen;
    find('#motion-hud').hidden = !on || panelOpen;
    find('#motion-self-wrap').hidden = !this.showSelf;
    const faceButton = find('#motion-self-face');
    if (faceButton.getAttribute('aria-pressed') !== String(this.faceMask)) {
      faceButton.setAttribute('aria-pressed', String(this.faceMask));
      faceButton.textContent = this.faceMask ? '顔：かくす' : '顔：見せる';
    }
    find('#motion-open').setAttribute('aria-expanded', String(panelOpen));
    find('#motion-open').hidden = help;
    find('#motion-setup').hidden = !setup;
    find('#motion-lessons').hidden = !help;
    find('#motion-fold').hidden = setup && state !== 'ERROR';
    find('#motion-preview-wrap').hidden = !setup && !settingsOpen;
    text('#motion-panel-title', setup ? '立ち位置を合わせよう' : '体の動かし方');
    text('#motion-fold', on ? 'ゲームへ戻る' : '閉じる');
    this.debugView.render(this.camera, input, performance.now());
    if (this.root.dataset.state !== state) this.root.dataset.state = state;
    text(
      '#motion-open',
      !on
        ? '体の動作で遊ぶ'
        : setup
          ? '準備中'
          : help
            ? 'ゲームへ戻る'
            : touch
              ? '動かし方'
              : '動かし方・調整',
    );
    const device = find<HTMLSelectElement>('#motion-device');
    if (this.renderedDevices !== this.camera.devices) {
      const selected = this.camera.activeDeviceId || device.value;
      device.replaceChildren(new Option('ブラウザーの既定', ''));
      for (const camera of this.camera.devices)
        device.add(new Option(camera.label, camera.deviceId));
      device.value = this.camera.devices.some((camera) => camera.deviceId === selected)
        ? selected
        : '';
      this.renderedDevices = this.camera.devices;
    }
    device.disabled = !this.hooks.canStart() || ['permission', 'video'].includes(phase);
    const live = this.camera.previewLive;
    find('.motion-preview').dataset.masked = String(this.faceMask);
    // The masked picture appears only once recognition has placed the head on one.
    const maskWaiting = this.faceMask && live && performance.now() - this.maskedFrameAt > 1500;
    find('#motion-preview-placeholder').hidden = live && !maskWaiting;
    text(
      '#motion-preview-placeholder',
      maskWaiting
        ? this.camera.options.delegate === 'preview'
          ? '顔を隠す設定のため、映像だけの確認では表示しません'
          : '顔を隠す準備をしています…'
        : phase === 'permission'
          ? 'ブラウザーでカメラを許可してください'
          : phase === 'error'
            ? 'カメラ映像を表示できません'
            : phase === 'off'
              ? '「体の動作で遊ぶ」でカメラを開始'
              : 'カメラ映像を準備しています…',
    );
    find('#motion-camera-status').hidden = !live;
    text(
      '#motion-camera-status',
      live
        ? `${this.camera.deviceLabel} · ${this.camera.video.videoWidth} × ${this.camera.video.videoHeight} · 映像受信中`
        : '',
    );
    text(
      '#motion-camera-help',
      live
        ? '黒く映る場合はレンズカバーを開けるか、使用するカメラを切り替えてください。'
        : phase === 'permission'
          ? 'ブラウザーの許可画面で、このサイトのカメラ使用を許可してください。'
          : phase === 'error'
            ? '下のメッセージを確認し、カメラを選んで「もう一度ためす」を押してください。'
            : phase === 'off'
              ? 'カメラを開始すると、ここに映像が表示されます。'
              : 'カメラが準備できると、ここに映像が表示されます。',
    );
    text(
      '#motion-status',
      state === 'ERROR'
        ? 'カメラを確認してください'
        : phase === 'permission'
          ? 'カメラの使用を許可してください'
          : phase === 'video' || phase === 'model'
            ? 'カメラを準備しています'
            : state === 'READY'
              ? 'そのまま、もう少し'
              : touch
                ? 'スマホを立てて、少し離れよう'
                : '腰から上をカメラに映してね',
    );
    text(
      '#motion-setup-hint',
      state === 'ERROR'
        ? input.reason
        : phase === 'permission'
          ? 'ブラウザーの「許可」を選びます。'
          : phase === 'video' || phase === 'model'
            ? 'そのままお待ちください。'
            : input.calibrationProgress > 0
              ? '体が映りました。そのまま遊べます。'
              : input.reason ||
                `${touch ? 'スマホを立てて置き、少し離れて' : 'カメラから少し離れ、'}両ひじと手首まで画面に入るように立ちます。止まらなくて大丈夫です。`,
    );
    for (const step of this.root.querySelectorAll<HTMLElement>('[data-step]'))
      step.classList.toggle('is-current', step.dataset.step === input.calibrationStage);
    if (settingsOpen) {
      const ms = (key: string) => Math.round(this.camera.metrics.latest(key));
      text(
        '#motion-performance',
        this.camera.metrics.frames
          ? `認識処理 ${ms('inferenceMs')} ms / 取得から結果 ${ms('captureToResultMs')} ms / 結果の間隔 ${ms('resultIntervalMs')} ms / 短い遅延 ${input.briefInterruptions} 回`
          : '認識結果を待っています。',
      );
    }
    find('#motion-start').hidden = on;
    find<HTMLButtonElement>('#motion-start').disabled = !this.hooks.canStart();
    find<HTMLButtonElement>('#motion-open').disabled =
      (!on && !this.hooks.canStart()) || (on && setup);
    for (const id of ['#motion-stop', '#motion-quick-stop']) find(id).hidden = !on;
    find('#motion-recovery-buttons').hidden = !!find('#motion-start').hidden;
    find('#motion-calibrate').hidden =
      !on || state === 'STARTING' || this.camera.options.delegate === 'preview';
    for (const id of ['#motion-delegate', '#motion-hz']) find<HTMLSelectElement>(id).disabled = on;
    find<HTMLProgressElement>('#motion-calibration').value = input.calibrationProgress;
    find('#motion-calibration').hidden = state !== 'CALIBRATING';
    this.renderPlay(find, text);
    if (find<HTMLDetailsElement>('#motion-debug-details').open) this.renderMeasures(text);
    const feedback = this.actionFeedback;
    const showFeedback =
      on &&
      !panelOpen &&
      !!feedback &&
      feedback.session === input.sessionId &&
      feedback.until > performance.now();
    find('#motion-action-feedback').hidden = !showFeedback;
    if (showFeedback) {
      text('#motion-action-feedback', feedback.message);
      find('#motion-action-feedback').dataset.accepted = String(feedback.accepted);
    }
  }
  private renderPlay(
    find: <T extends HTMLElement>(id: string) => T,
    text: (id: string, value: string) => void,
  ) {
    const input = this.input,
      state = input.state;
    const walking = input.walking,
      running = input.running,
      turn = input.turn;
    const active = state === 'ACTIVE';
    const gait = running ? '走る' : walking ? '歩く' : '';
    const turning = turn < 0 ? '左へ曲がる' : turn > 0 ? '右へ曲がる' : '';
    // Read aloud (and by the checks); the screen shows the icons and the bars only.
    text(
      '#motion-live-status',
      state === 'PAUSED' || state === 'READY'
        ? 'カメラの前へ'
        : state === 'RECOVERING'
          ? '体を映してね'
          : [gait, turning].filter(Boolean).join('・') || 'とまっています',
    );
    // The icons (no words): the way of moving lights up, and an action
    // flashes as it is recognised (red when the game says no). Nothing lights without a body.
    const now = performance.now();
    const feedback = this.actionFeedback;
    const flash =
      feedback && feedback.session === input.sessionId && now - feedback.at < ACTION_FLASH_MS
        ? feedback
        : null;
    for (const icon of this.root.querySelectorAll<HTMLElement>('#motion-moves [data-move]')) {
      const move = icon.dataset.move as MotionMove;
      const action = MOVE_ACTIONS[move];
      let lit = 'off',
        charge = 0;
      if (active) {
        if (!action)
          lit = (move === 'run' ? running : move === 'walk' ? walking && !running : !walking)
            ? 'lit'
            : 'idle';
        else if (flash?.action === action) lit = flash.accepted ? 'lit' : 'denied';
        else if (action === 'interact' && this.petting) lit = 'lit';
        else if (input.candidate === action && input.actionProgress > 0) {
          lit = 'charge';
          charge = input.actionProgress;
        } else
          lit =
            (action === 'interact' && !this.interactionHint) ||
            (action === 'grab' && !this.grabHint)
              ? 'off'
              : 'idle';
      }
      if (icon.dataset.state !== lit) icon.dataset.state = lit;
      icon.style.setProperty('--charge', charge.toFixed(2));
    }
    // Half swings per second; the mark is where walking turns into running.
    const cadence = active && walking ? input.swing.cadence : 0;
    const swingMeter = find('#motion-swing-meter');
    swingMeter.dataset.gait = running ? 'run' : walking ? 'walk' : 'stop';
    find('#motion-swing-meter .motion-meter-fill').style.width =
      `${clamp(cadence / 4, 0, 1) * 100}%`;
    find('#motion-swing-meter .motion-meter-mark').style.left =
      `${clamp(1000 / input.runStrokeMs / 4, 0, 1) * 100}%`;
    text('#motion-swing-value', walking ? (running ? '走る' : '歩く') : '—');
    // What steers: the torso angle, or both arms on the same scale when they turn more.
    const degrees = active ? input.turning.steer : null;
    const dot = find('#motion-turn-meter .motion-meter-dot');
    dot.hidden = degrees === null;
    // The mirrored preview shows the player's left on the left.
    if (degrees !== null) dot.style.left = `${50 - clamp(degrees / TURN_METER_DEG, -1, 1) * 50}%`;
    find('#motion-turn-meter').dataset.turning = String(!!turn);
    text(
      '#motion-turn-value',
      degrees === null
        ? '—'
        : Math.abs(degrees) < 4
          ? '正面'
          : `${degrees > 0 ? '左' : '右'} ${Math.round(Math.abs(degrees))}°`,
    );
    const zone = find('#motion-turn-meter .motion-meter-zone');
    zone.style.left = `${50 - (BODY_GESTURES.turnEnterDeg / TURN_METER_DEG) * 50}%`;
    zone.style.width = `${(BODY_GESTURES.turnEnterDeg / TURN_METER_DEG) * 100}%`;
    // The fingers as read, for screen readers and the checks.
    const handWord = (side: 'left' | 'right') => {
      const shape = input.hands.shape[side];
      return shape === 'fist'
        ? 'グー'
        : shape === 'open'
          ? 'パー'
          : input.hands.fingers[side]
            ? '…'
            : '—';
    };
    text('#motion-hands-status', `手：左 ${handWord('left')} · 右 ${handWord('right')}`);
    text('#motion-interaction-target', active ? this.interactionHint : '');
    text('#motion-grab-target', active ? this.grabHint : '');
  }
  private renderMeasures(text: (id: string, value: string) => void) {
    const input = this.input,
      swing = input.swing;
    const runPerSecond = (1000 / input.runStrokeMs).toFixed(1);
    text(
      '#motion-measure-swing',
      swing.walking
        ? `${swing.cadence.toFixed(1)} 回/秒（走る ${runPerSecond} 以上）· 幅 ${swing.amplitude.toFixed(2)} · ${swing.running ? '走る' : '歩く'}`
        : `停止 · 連続した腕ふり ${swing.strokes.length} 回（走る ${runPerSecond} 回/秒以上）`,
    );
    const { degrees, arms } = input.turning;
    const armsShown =
      arms === null || Math.abs(arms) < 0.01
        ? '正面'
        : `${arms < 0 ? '左' : '右'} ${Math.abs(arms).toFixed(2)}（${Math.round(Math.abs(arms) * BODY_GESTURES.turnArmDegPerWidth)}°分）`;
    text(
      '#motion-measure-turn',
      degrees === null && arms === null
        ? '肩の奥行きを確認中'
        : `体 ${degrees === null ? '—' : `${degrees >= 0 ? '左' : '右'} ${Math.abs(degrees).toFixed(0)}°`} · 両腕 ${armsShown} · 曲がる量 ${input.turn.toFixed(2)}（${BODY_GESTURES.turnEnterDeg}°から、${BODY_GESTURES.turnFullDeg}°で最大${input.turnGain}）${input.invertTurn ? ' · 反転中' : ''}`,
    );
    const arm = (side: 'left' | 'right') => {
      const reach = input.punch.reach[side],
        extension = input.punch.extension[side],
        elbow = input.punch.elbowDrop[side];
      return reach === null || extension === null
        ? `${side === 'left' ? '左' : '右'} —`
        : `${side === 'left' ? '左' : '右'} 前へ${reach.toFixed(2)} 伸び${extension.toFixed(2)} ひじ${elbow === null ? '—' : elbow.toFixed(2)}`;
    };
    text(
      '#motion-measure-punch',
      `${arm('left')} / ${arm('right')}（ひじを曲げた構えから、前へ${BODY_GESTURES.punchReach}・伸び${BODY_GESTURES.punchExtension}以上・ひじが肩から${BODY_GESTURES.punchMaxElbowDrop}以内で攻撃）· ${this.attackStatus || '—'}`,
    );
    text(
      '#motion-measure-pet',
      `なでる往復 ${input.pet.count}/${BODY_GESTURES.petStrokes}（手を前へ${BODY_GESTURES.petReach}以上出して横にふる。前後の動きは数えない）`,
    );
    const now = performance.now();
    const shown = (side: 'left' | 'right') =>
      `${side === 'left' ? '左' : '右'} ${input.grab.ready(side, now) ? 'パーで前に出ている' : '—'}`;
    text(
      '#motion-measure-grab',
      `${shown('left')} / ${shown('right')}（前に出した手を、パー（指3本が${HAND_SHAPE.extended}以上）か半分開き2回と読んだあと、${BODY_GESTURES.grabCloseMs / 1000}秒以内に、${BODY_GESTURES.grabMaxMove}肩幅以内でグーにするとつかむ。歩いているとき・横になでた手（${BODY_GESTURES.grabAfterStrokeMs / 1000}秒）・攻撃から${BODY_GESTURES.grabAfterAttackMs / 1000}秒は数えない）`,
    );
    const fingers = (side: 'left' | 'right') => {
      const values = input.hands.fingers[side];
      const shape = input.hands.shape[side];
      return `${side === 'left' ? '左' : '右'} ${shape === 'fist' ? 'グー' : shape === 'open' ? 'パー' : '—'}${
        values ? `（指 ${values.map((f) => (f === null ? '-' : f.toFixed(2))).join(' ')}）` : ''
      }`;
    };
    text(
      '#motion-measure-hands',
      `${fingers('left')} / ${fingers('right')}（4本とも0.3未満でグー、3本以上0.5以上でパー。攻撃はグーと読めた手の突きだけ。撫でるはグーでない手の横の往復。2秒読めない手は動きだけで決める）`,
    );
    text(
      '#motion-measure-jump',
      `体の上昇 ${input.jump.rise.toFixed(2)}（${BODY_GESTURES.jumpRise}以上）· 腕の上昇 左${input.armJump.rise.left.toFixed(2)} 右${input.armJump.rise.right.toFixed(2)}（両方${BODY_GESTURES.armJumpRise}以上で肩の高さへ）でジャンプ`,
    );
  }
}
