import { MOTION_MOVES, motionIconUrl } from './motion-icons.js';

const glyph = (shape: string, kind = '') =>
  `<svg viewBox="0 0 72 64" class="motion-gesture motion-figure ${kind}" aria-hidden="true">${shape}</svg>`;
const head = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="6"/>`;
/** Side views facing right; arrows use the accent colour. */
const walk =
  head(36, 10) +
  '<path d="M36 17v20M36 21l5 9 7-4M36 21l-6 9-6 4M36 37l6 9-2 10M36 37l-5 10-6 8"/>';
const run =
  head(39, 10) +
  '<path d="M38 17l-4 19M37 21l7 8 9-5M37 21l-8 6-7 7M34 36l10 6-3 12M34 36l-7 9-10 3"/><path class="motion-arrow" d="M4 22h10M2 32h11M6 42h8"/>';
const turn =
  head(36, 10) +
  '<path d="M36 17v19M36 21l-7 12M36 21l7 12M36 36l-5 18M36 36l5 18"/><path class="motion-arrow" d="M14 52c8 9 36 9 44 0m-7-3 7 3-6 5"/>';
const punch =
  head(28, 10) +
  '<path d="M28 17v20M28 21h22M28 22l-6 9 5 5M28 37l6 9-2 10M28 37l-5 10-6 8"/><path class="motion-arrow" d="M56 14l5-5M58 21h8M56 28l5 5"/>';
const pet =
  '<path d="m13 27 14-6h28c5 0 5 5 0 5H37l22 1c4 0 4 5 0 5H37l18 1c4 0 4 5 0 5H35l15 1c4 0 4 5 0 5H25l-12-5Z"/><path class="motion-arrow" d="M15 55h44m-5-5 5 5-5 5m-34-10-5 5 5 5"/>';
const jump =
  head(40, 9) +
  '<path d="M40 16v17M40 20l-8-8M40 20l8-8M40 33l-7 5 4 7M40 33l7 5-4 7"/><path class="motion-arrow" d="M14 52V20m-5 6 5-6 5 6"/>';
/** An open hand, then the same hand closed (2026-12-04: パー then グー grabs). */
const grab =
  '<rect x="8" y="30" width="17" height="17" rx="6"/><path d="M11 30V18M15.5 30V14M20 30V15M24 31V20M8 39l-5-6"/>' +
  '<rect x="47" y="26" width="20" height="21" rx="7"/><path d="M52 26v8M57 26v8M62 26v8M48 38h11"/>' +
  '<path class="motion-arrow" d="M30 37h11m-4-4 4 4-4 4"/>';
const card = (art: string, gesture: string, result: string) =>
  `<div class="motion-lesson-card">${art}<span>${gesture}</span><strong>${result}</strong></div>`;

/** Player-facing guidance is separate from the closed troubleshooting panel. */
export function motionControlsMarkup() {
  return `<div class="motion-toolbar">
    <button type="button" id="motion-open" aria-expanded="false" aria-controls="motion-panel">体の動作で遊ぶ</button>
    <button type="button" id="motion-quick-stop" hidden>やめる</button>
  </div>
  <div id="motion-hud" hidden>
    <div class="motion-hud-caption"><span>体の動作で遊ぶ</span><span>視点は自動</span></div>
    <div class="motion-self" id="motion-self-wrap"><canvas id="motion-self" aria-label="カメラに映った自分"></canvas><button type="button" id="motion-self-face" aria-pressed="true">顔：かくす</button></div>
    <div class="motion-moves" id="motion-moves">${MOTION_MOVES.map(
      ({ move, label }) =>
        `<img data-move="${move}" data-state="off" src="${motionIconUrl(move)}" alt="${label}" draggable="false">`,
    ).join('')}</div>
    <div class="motion-meters" aria-hidden="true">
      <div class="motion-meter" id="motion-swing-meter"><span>腕ふり</span><span class="motion-meter-track"><i class="motion-meter-fill"></i><i class="motion-meter-mark"></i></span><span id="motion-swing-value">—</span></div>
      <div class="motion-meter" id="motion-turn-meter"><span>体の向き</span><span class="motion-meter-track motion-turn-track"><i class="motion-meter-zone"></i><i class="motion-meter-dot"></i></span><span id="motion-turn-value">—</span></div>
    </div>
    <!-- Words for screen readers (and the checks) only: the screen shows icons and bars. -->
    <p class="motion-sr" id="motion-live-status" role="status" aria-live="polite">とまっています</p>
    <p class="motion-sr" id="motion-hands-status"></p>
    <p class="motion-sr" id="motion-interaction-target"></p>
    <p class="motion-sr" id="motion-grab-target"></p>
  </div>
  <div id="motion-panel" hidden>
    <div class="motion-heading"><strong id="motion-panel-title">立ち位置を合わせよう</strong><button type="button" id="motion-fold">ゲームへ戻る</button></div>
    <div id="motion-setup">
      <div class="motion-steps" aria-label="準備"><span data-step="recognize">腰から上を映すと、すぐ遊べます</span></div>
      <p id="motion-status" role="status" aria-live="polite"></p><p id="motion-setup-hint"></p>
      <progress id="motion-calibration" value="0" max="1" aria-label="立ち位置を確認中"></progress>
    </div>
    <div id="motion-preview-wrap">
      <div class="motion-preview" data-masked="true"><video id="motion-video" muted playsinline aria-label="自分の体を確認する映像"></video><canvas id="motion-frame" aria-label="顔をキャラクターの顔で隠した自分の体の映像"></canvas><svg id="motion-skeleton" preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg><span id="motion-preview-placeholder">カメラを準備しています</span></div>
      <label class="motion-option motion-check motion-face-option"><span>顔をキャラクターの顔で隠す</span><input type="checkbox" id="motion-face-mask" checked></label>
    </div>
    <div class="motion-buttons" id="motion-recovery-buttons"><button type="button" id="motion-start">もう一度ためす</button></div>
    <div id="motion-lessons" hidden>
      <p class="motion-help-note">いまは止まっています。視点はゲームにおまかせ。</p>
      <div class="motion-lesson-cards">
        ${card(glyph(walk), 'ひじを90度に曲げて腕をふる', '歩く')}
        ${card(glyph(run), '腕を速くふる', '走る')}
        ${card(glyph(turn), '体か両腕を、曲がりたい向きへ斜めに向ける', '曲がる')}
        ${card(glyph(punch), 'グーのまま、ひじを曲げた構えからこぶしを前へ突き出す', '攻撃')}
        ${card(glyph(pet, 'motion-hand'), '手を開いて（パー）前に出し、横にふる', 'なでる・調べる')}
        ${card(glyph(grab), '手を開いて（パー）前に出し、そのままにぎる（グー）', 'つかむ・拾う')}
        ${card(glyph(jump), 'その場でジャンプ、または構えたまま両腕を上にふる', 'ジャンプ')}
      </div>
      <p class="motion-stop-hint">止まるときは腕ふりをやめます。体と両腕をカメラの正面へ戻すと、まっすぐ進みます。</p>
      <p class="motion-help-note">カメラから少し離れ、両ひじと手首まで映るように立ちます。周りに物や人がないか確かめてから動いてください。</p>
    </div>
    <details id="motion-settings"><summary>カメラ・立ち位置を調整</summary>
      <label class="motion-option">カメラ <select id="motion-device"><option value="">ブラウザーの既定</option></select></label>
      <small id="motion-camera-status"></small><small id="motion-camera-help"></small>
      <label class="motion-option">走りになる腕ふり <select id="motion-run-speed"><option value="470">少し速くふる</option><option value="400" selected>速くふる</option><option value="330">とても速くふる</option></select></label>
      <label class="motion-option motion-check"><span>遊んでいる間も自分を映す</span><input type="checkbox" id="motion-show-self" checked></label>
      <label class="motion-option">曲がる速さ <select id="motion-turn-speed"><option value="0.45">ゆっくり</option><option value="0.65" selected>ふつう</option><option value="1">はやい</option></select></label>
      <div class="motion-buttons"><button type="button" id="motion-calibrate" hidden>正面を合わせ直す</button><button type="button" id="motion-stop" hidden>体の操作をやめる</button></div>
      <details id="motion-debug-details"><summary>詳しい設定・認識の確認</summary>
        <div class="motion-debug-toolbar"><strong id="motion-debug-detection"></strong><label><input type="checkbox" id="motion-show-skeleton" checked> 体の関節を表示</label><button type="button" id="motion-expand" aria-pressed="false">映像を拡大</button></div>
        <label class="motion-option motion-check"><span>曲がる向きを左右反転</span><input type="checkbox" id="motion-invert-turn"></label>
        <label class="motion-option">認識 <select id="motion-delegate"><option value="CPU">CPU</option><option value="GPU">GPU（比較用）</option><option value="preview">映像だけ（操作なし）</option></select></label>
        <label class="motion-option">1秒の認識回数 <select id="motion-hz"><option value="10">10</option><option value="15">15</option><option value="20" selected>20</option></select></label><small id="motion-performance"></small><small>認識処理の変更は終了してから行えます。</small>
        <dl id="motion-measures">
          <dt>腕ふり</dt><dd id="motion-measure-swing"></dd>
          <dt>体の向き</dt><dd id="motion-measure-turn"></dd>
          <dt>突き</dt><dd id="motion-measure-punch"></dd>
          <dt>なでる</dt><dd id="motion-measure-pet"></dd>
          <dt>つかむ</dt><dd id="motion-measure-grab"></dd>
          <dt>手の形</dt><dd id="motion-measure-hands"></dd>
          <dt>ジャンプ</dt><dd id="motion-measure-jump"></dd>
        </dl>
        <div id="motion-debug"><strong id="motion-debug-input"></strong><span id="motion-debug-model"></span><span id="motion-debug-missing"></span><small id="motion-debug-timing"></small><small>関節の点は推定位置です。数値は調整用の目安です。</small></div>
      </details>
      <small>映像はこのブラウザー内で処理し、送信・録画・保存しません。</small>
    </details>
  </div>
  <p class="motion-sr" id="motion-action-feedback" role="status" aria-live="polite" hidden></p>`;
}
