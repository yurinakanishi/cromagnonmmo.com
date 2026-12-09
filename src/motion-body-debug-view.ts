import type { MotionCamera } from './motion-camera.js';
import type { MotionState } from './motion-input.js';
import type { MotionBodyInput } from './motion-body-input.js';
import { ARM_CONNECTIONS, ARM_POINTS } from './motion-body.js';
import { projectDebugPoint } from './motion-debug.js';

const states: Record<MotionState, string> = {
  OFF: '停止',
  STARTING: '準備中',
  CALIBRATING: '立ち位置を調整中',
  READY: '体の認識を確認中',
  ACTIVE: '操作可能',
  RECOVERING: '体が映ると自動復帰',
  PAUSED: '一時停止',
  ERROR: 'エラー',
};
const quality = (v: number | undefined, p: { x: number; y: number } | null | undefined) =>
  !p || v === undefined || v < 0.25
    ? 'missing'
    : v >= 0.5 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
      ? 'tracked'
      : 'uncertain';

/** Reuses SVG nodes; the live preview is never rebuilt for a recognition result. */
export class MotionBodyDebugView {
  private svg: SVGSVGElement;
  private lines: SVGLineElement[];
  private circles: SVGCircleElement[];
  private lastFrame: unknown;
  private lastVisible = false;
  constructor(private root: HTMLElement) {
    this.svg = root.querySelector<SVGSVGElement>('#motion-skeleton')!;
    this.svg.innerHTML =
      ARM_CONNECTIONS.map(() => '<line/>').join('') + ARM_POINTS.map(() => '<circle/>').join('');
    this.lines = [...this.svg.querySelectorAll('line')];
    this.circles = [...this.svg.querySelectorAll('circle')];
  }
  private text(id: string, value: string) {
    const node = this.root.querySelector<HTMLElement>(id)!;
    if (node.textContent !== value) node.textContent = value;
  }
  render(camera: MotionCamera, input: MotionBodyInput, now: number) {
    const frame = camera.debugFrame;
    const fresh =
      !!frame &&
      Number.isFinite(frame.sampledAtMainMs) &&
      frame.sampledAtMainMs <= now &&
      now - frame.sampledAtMainMs < input.stallMs;
    const detected = fresh && !!frame?.landmarks;
    const live = camera.previewLive;
    const previewOnly = camera.options.delegate === 'preview';
    const enabled = this.root.querySelector<HTMLInputElement>('#motion-show-skeleton')!.checked;
    const visible = live && detected && enabled && !document.hidden;
    this.svg.style.display = visible ? '' : 'none';
    const arms = (['left', 'right'] as const).filter((side) => input.armsVisible[side]).length;
    this.text(
      '#motion-debug-detection',
      !live
        ? '映像待ち'
        : previewOnly
          ? '認識なし（映像のみ）'
          : !frame
            ? '認識結果待ち'
            : !fresh
              ? '結果の更新待ち'
              : !detected || !input.bodyVisible
                ? '体を映してください'
                : arms < 2
                  ? '両腕を確認中'
                  : '体を認識中',
    );
    const badge = this.root.querySelector<HTMLElement>('#motion-debug-detection')!;
    badge.dataset.quality =
      live && detected && input.bodyVisible ? 'tracked' : live ? 'uncertain' : 'missing';
    this.text(
      '#motion-debug-model',
      camera.phase === 'model'
        ? '認識モデルを準備中'
        : camera.phase === 'permission'
          ? 'カメラ許可待ち'
          : camera.phase === 'video'
            ? '映像を準備中'
            : camera.phase === 'error'
              ? '起動エラー'
              : camera.phase === 'off'
                ? 'カメラ停止中'
                : previewOnly
                  ? '映像のみ'
                  : `Pose Lite · ${camera.options.delegate} · 認識稼働中`,
    );
    this.text(
      '#motion-debug-input',
      `操作：${states[input.state]} · 肩 ${input.bodyVisible ? 'OK' : '未検出'} · 腕 ${arms}/2`,
    );
    this.text(
      '#motion-debug-missing',
      !live || previewOnly || !frame
        ? '認識結果を待っています。'
        : !fresh
          ? '結果が古いため関節の表示を消しています。'
          : !input.bodyVisible
            ? '両肩が見えません。カメラから少し離れて、腰から上を映してください。'
            : arms < 2
              ? `${input.armsVisible.left ? '' : '左'}${input.armsVisible.left || input.armsVisible.right ? '' : '・'}${input.armsVisible.right ? '' : '右'}の手首が画面外か不確かです。`
              : '両肩・両腕を確認できています。',
    );
    const ms = (key: string) => Math.round(camera.metrics.latest(key));
    const interval = camera.metrics.latest('resultIntervalMs');
    this.text(
      '#motion-debug-timing',
      frame
        ? `取得から ${Math.round(Math.max(0, now - frame.sampledAtMainMs))} ms · 認識 ${ms('inferenceMs')} ms · ${fresh && interval ? `${(1000 / interval).toFixed(1)} 回/秒` : '更新待ち'} · 結果 ${camera.metrics.frames} 件`
        : '認識結果：まだありません',
    );
    if (visible && (frame !== this.lastFrame || !this.lastVisible)) {
      const w = frame!.width,
        h = frame!.height,
        points = frame!.landmarks!,
        visibility = frame!.visibility ?? [];
      this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      for (const [i, index] of ARM_POINTS.entries()) {
        const point = points[index],
          node = this.circles[i];
        const q = quality(visibility[index], point);
        node.style.display = q === 'missing' ? 'none' : '';
        if (q === 'missing' || !point) continue;
        const at = projectDebugPoint(point, w, h);
        node.setAttribute('cx', String(at.x));
        node.setAttribute('cy', String(at.y));
        node.setAttribute('r', String(w / 110));
        node.dataset.quality = q;
      }
      for (const [i, [a, b]] of ARM_CONNECTIONS.entries()) {
        const node = this.lines[i];
        const show =
          quality(visibility[a], points[a]) !== 'missing' &&
          quality(visibility[b], points[b]) !== 'missing';
        node.style.display = show ? '' : 'none';
        if (!show) continue;
        const from = projectDebugPoint(points[a]!, w, h),
          to = projectDebugPoint(points[b]!, w, h);
        node.setAttribute('x1', String(from.x));
        node.setAttribute('y1', String(from.y));
        node.setAttribute('x2', String(to.x));
        node.setAttribute('y2', String(to.y));
        node.setAttribute('stroke-width', String(w / 70));
        node.dataset.quality =
          quality(visibility[a], points[a]) === 'tracked' &&
          quality(visibility[b], points[b]) === 'tracked'
            ? 'tracked'
            : 'uncertain';
      }
    }
    this.lastFrame = frame;
    this.lastVisible = visible;
  }
}
