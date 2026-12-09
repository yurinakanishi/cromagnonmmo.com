import type { HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import { extractHands } from './motion-hands.js';
import { extractBody, type DetectedBody } from './motion-body.js';
import {
  fingerExtensions,
  handCrop,
  handShape,
  placeHand,
  pointsAhead,
  type HandReadings,
} from './motion-hand-shape.js';

// A module Worker has no page import map. Both JS and module WASM are local and versioned.
const scope = self as unknown as {
  onmessage: (event: MessageEvent) => void;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  close: () => void;
};
/** Bundled, integrity-checked models. Nothing is fetched from outside this site. */
const MODELS = {
  hands: {
    file: '../motion/hand_landmarker-float16-v1.task',
    sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
  },
  body: {
    file: '../motion/pose_landmarker_lite-float16-v1.task',
    sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
  },
} as const;
/** Each hand's crop is enlarged to this square before the hand model reads it. */
const CELL = 256;
let hands: HandLandmarker | null = null;
let body: PoseLandmarker | null = null;
let mode: 'hands' | 'body' = 'hands';
let bootId = 0;
let closing = false;
let lastTimestamp = -Infinity;
let cells: OffscreenCanvas | null = null;

async function verified(model: keyof typeof MODELS) {
  const response = await fetch(new URL(MODELS[model].file, import.meta.url));
  if (!response.ok) throw new Error('model-fetch');
  const bytes = await response.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  if (hash !== MODELS[model].sha256) throw new Error('model-integrity');
  return new Uint8Array(bytes);
}

/**
 * The fingers of both hands (body mode, 2026-11-29): each hand's square around its wrist,
 * side by side on one image the hand model follows from frame to frame.
 */
function readHands(bitmap: ImageBitmap, detected: DetectedBody, timestamp: number) {
  const w = bitmap.width,
    h = bitmap.height;
  const crops = [handCrop(detected, 'left', w, h), handCrop(detected, 'right', w, h)];
  if (!crops[0] && !crops[1]) return null;
  cells ??= new OffscreenCanvas(CELL * 2, CELL);
  const ctx = cells.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, CELL * 2, CELL);
  crops.forEach((crop, i) => {
    if (crop) ctx.drawImage(bitmap, crop.x, crop.y, crop.size, crop.size, i * CELL, 0, CELL, CELL);
  });
  const found = hands!.detectForVideo(cells, timestamp);
  const readings: HandReadings = { left: null, right: null };
  found.landmarks.forEach((points, i) => {
    const placed = placeHand(points, crops, w, h);
    if (!placed) return;
    const score = found.handedness?.[i]?.[0]?.score ?? 0;
    // Two hands in one crop: the surer one is that arm's hand.
    if ((readings[placed.side]?.score ?? -1) >= score) return;
    const world = found.worldLandmarks?.[i] ?? [];
    const fingers = fingerExtensions(world);
    readings[placed.side] = {
      fingers: fingers.map((f) => (f === null ? null : Math.round(f * 1000) / 1000)),
      shape: handShape(fingers),
      points: placed.points.map((q) => ({
        x: Math.round(q.x * 1e5) / 1e5,
        y: Math.round(q.y * 1e5) / 1e5,
      })),
      score: Math.round(score * 1000) / 1000,
      ahead: Math.round(pointsAhead(world) * 1000) / 1000,
    };
  });
  return readings;
}

scope.onmessage = async ({ data }) => {
  if (data.type === 'close') {
    closing = true;
    hands?.close();
    body?.close();
    hands = body = null;
    scope.postMessage({ type: 'closed', bootId });
    scope.close();
    return;
  }
  if (data.type === 'init') {
    if (bootId) return;
    bootId = data.bootId;
    mode = data.mode === 'body' ? 'body' : 'hands';
    let stage = 'model';
    const start = performance.now();
    try {
      // Body mode reads the body and, around each wrist, the fingers.
      const [handBytes, bodyBytes] = await Promise.all([
        verified('hands'),
        mode === 'body' ? verified('body') : Promise.resolve(null),
      ]);
      stage = 'wasm';
      const vision: typeof import('@mediapipe/tasks-vision') = await import(
        new URL('../vendor/mediapipe/vision_bundle.mjs', import.meta.url).href
      );
      const files = await vision.FilesetResolver.forVisionTasks(
        new URL('../vendor/mediapipe/wasm', import.meta.url).href,
        true,
      );
      const delegate = data.delegate === 'GPU' ? ('GPU' as const) : ('CPU' as const);
      const nextHands = await vision.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: handBytes, delegate },
        canvas: new OffscreenCanvas(1, 1),
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      // Each task takes the WASM factory the loader module sets once on evaluation; a module
      // already imported is not evaluated again, so the second task loads its own copy.
      const bodyFiles = { ...files, wasmLoaderPath: `${files.wasmLoaderPath}?task=body` };
      const nextBody = bodyBytes
        ? await vision.PoseLandmarker.createFromOptions(bodyFiles, {
            baseOptions: { modelAssetBuffer: bodyBytes, delegate },
            canvas: new OffscreenCanvas(1, 1),
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.5,
            minPosePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
            outputSegmentationMasks: false,
          })
        : null;
      if (closing) {
        nextHands.close();
        nextBody?.close();
        return;
      }
      hands = nextHands;
      body = nextBody;
      scope.postMessage({ type: 'ready', bootId, modelLoadMs: performance.now() - start });
    } catch (error) {
      scope.postMessage({ type: 'error', bootId, stage, detail: String(error).slice(0, 300) });
    }
    return;
  }
  if (data.type !== 'frame') return;
  const bitmap: ImageBitmap = data.bitmap;
  let returned = false;
  try {
    if (
      closing ||
      !(hands || body) ||
      data.bootId !== bootId ||
      data.sampledAtMainMs <= lastTimestamp
    )
      return;
    lastTimestamp = data.sampledAtMainMs;
    const start = performance.now();
    let result,
      handMs = 0;
    if (body) {
      const pose = body.detectForVideo(bitmap, data.sampledAtMainMs);
      const detected = extractBody(pose);
      pose.close();
      if (detected && hands) {
        const handStart = performance.now();
        const readings = readHands(bitmap, detected, data.sampledAtMainMs);
        if (readings) detected.hands = readings;
        handMs = performance.now() - handStart;
      }
      result = { body: detected, hands: null };
    } else result = { hands: extractHands(hands!.detectForVideo(bitmap, data.sampledAtMainMs)) };
    const message = {
      type: 'result',
      bootId,
      sessionId: data.sessionId,
      frameId: data.frameId,
      sampledAtMainMs: data.sampledAtMainMs,
      width: bitmap.width,
      height: bitmap.height,
      ...result,
      inferenceMs: performance.now() - start,
      handMs,
    };
    // Return the analysed picture for the face-masked preview.
    if (data.returnFrame) {
      try {
        scope.postMessage({ ...message, bitmap }, [bitmap]);
        returned = true;
      } catch {
        // A picture that cannot travel back still leaves its result for the controls.
        scope.postMessage(message);
      }
    } else scope.postMessage(message);
  } catch {
    scope.postMessage({ type: 'error', bootId, stage: 'inference' });
  } finally {
    if (!returned) bitmap.close();
  }
};
