import test from 'node:test';
import assert from 'node:assert/strict';
import { syntheticBody, WIDTH, HEIGHT } from './helpers/motion-body.mjs';
import {
  fingerExtensions,
  handCrop,
  handShape,
  HandShapes,
  placeHand,
  pointsAhead,
  HAND_CROP,
} from '../dist/src/motion-hand-shape.js';

/**
 * A right hand in the hand model's world axes (metres, x right, y down, z away from the
 * camera), palm toward the camera, fingers up; each finger bends `curl` degrees at every joint.
 * toward: the whole hand tipped toward the camera by this many degrees.
 */
function hand(curls, toward = 0) {
  const points = [{ x: 0, y: 0, z: 0 }];
  // Thumb: four points off to the side, never measured here.
  for (let i = 1; i <= 4; i++) points.push({ x: -0.02 - 0.015 * i, y: -0.01 * i, z: 0 });
  const knuckles = [-0.02, 0, 0.02, 0.04];
  curls.forEach((curl, f) => {
    let x = knuckles[f],
      y = -0.09,
      z = 0,
      angle = 0;
    points.push({ x, y, z });
    for (const length of [0.04, 0.025, 0.02]) {
      angle += (curl * Math.PI) / 180;
      // Bending folds the finger toward the palm, i.e. toward the camera (−z).
      y -= length * Math.cos(angle);
      z -= length * Math.sin(angle);
      points.push({ x, y, z });
    }
  });
  const t = (toward * Math.PI) / 180;
  return points.map((p) => ({
    x: p.x,
    y: p.y * Math.cos(t) - p.z * Math.sin(t),
    z: p.y * Math.sin(t) + p.z * Math.cos(t),
  }));
}

test('finger extensions: straight, folded, and a pointing hand', () => {
  const open = fingerExtensions(hand([0, 0, 0, 0]));
  assert.ok(
    open.every((f) => f > 0.95),
    `open ${open}`,
  );
  assert.equal(handShape(open), 'open');
  const fist = fingerExtensions(hand([95, 95, 95, 95]));
  assert.ok(
    fist.every((f) => f < 0.1),
    `fist ${fist}`,
  );
  assert.equal(handShape(fist), 'fist');
  const pointing = fingerExtensions(hand([0, 95, 95, 95]));
  assert.equal(handShape(pointing), null, 'a pointing hand is neither');
  // Half bent fingers, as an open hand held out toward the camera can read: not a fist.
  assert.equal(handShape([0.35, 0.4, 0.45, 0.5]), null);
  assert.equal(handShape([0.18, 0.21, 0.31, 0.52]), null, 'measured on a real photo at 2 m');
  assert.equal(handShape([0.02, 0.0, 0.07, 0.05]), 'fist');
  assert.equal(handShape([null, null, 0.01, 0.02]), null, 'too few fingers measured');
  assert.deepEqual(fingerExtensions([]), [null, null, null, null]);
});

test('how far a hand points at the camera', () => {
  assert.ok(Math.abs(pointsAhead(hand([0, 0, 0, 0]))) < 0.01, 'fingers up');
  assert.ok(pointsAhead(hand([0, 0, 0, 0], 80)) > 0.95, 'tipped toward the camera');
});

test('each hand is looked for in a square around its own wrist', () => {
  const body = syntheticBody({ right: { swing: 90, elbow: 170 } });
  const crop = handCrop(body, 'right', WIDTH, HEIGHT);
  const left = handCrop(body, 'left', WIDTH, HEIGHT);
  const wrist = body.landmarks[16];
  const shoulders = Math.hypot(
    (body.landmarks[11].x - body.landmarks[12].x) * WIDTH,
    (body.landmarks[11].y - body.landmarks[12].y) * HEIGHT,
  );
  assert.ok(crop.size >= shoulders * HAND_CROP.perShoulder - 1);
  const cx = crop.x + crop.size / 2,
    cy = crop.y + crop.size / 2;
  assert.ok(
    Math.hypot(cx - wrist.x * WIDTH, cy - wrist.y * HEIGHT) < crop.size / 2,
    'around the wrist',
  );
  assert.ok(Math.abs(left.x - crop.x) > crop.size / 2, 'the other hand has its own square');
  const hidden = syntheticBody();
  hidden.landmarks[16].v = 0.1;
  assert.equal(handCrop(hidden, 'right', WIDTH, HEIGHT), null, 'no wrist, no square');
});

test('a hand found on the side-by-side crops goes back to its arm and the picture', () => {
  const crops = [
    { x: 100, y: 50, size: 200 },
    { x: 400, y: 60, size: 180 },
  ];
  // The middle of the right half is the middle of the right arm's crop.
  const right = placeHand([{ x: 0.75, y: 0.5 }], crops, 640, 480);
  assert.equal(right.side, 'right');
  assert.ok(Math.abs(right.points[0].x * 640 - 490) < 1e-6);
  assert.ok(Math.abs(right.points[0].y * 480 - 150) < 1e-6);
  const left = placeHand([{ x: 0.25, y: 0 }], crops, 640, 480);
  assert.equal(left.side, 'left');
  assert.ok(Math.abs(left.points[0].x * 640 - 200) < 1e-6);
  assert.equal(placeHand([{ x: 0.25, y: 0 }], [null, crops[1]], 640, 480), null);
});

test('only readings of a steady hand decide: a fast fist read open stays a fist (2026-11-30 15:39 clip)', () => {
  const shapes = new HandShapes();
  const reading = (shape, value) => ({
    fingers: [value, value, value, value],
    shape,
    points: [],
    score: 1,
    ahead: 0.6,
  });
  // The guard: a fist read with the wrist almost still.
  shapes.update('left', reading('fist', 0.02), 0, 0.4);
  assert.equal(shapes.fist('left', 0), true);
  // Thrown: the blurred fist reads open at 1.6–4.9 shoulder widths per second.
  shapes.update('left', reading('open', 1), 60, 1.6);
  shapes.update('left', reading('open', 1), 120, 2.7);
  assert.equal(shapes.shape.left, 'open', 'the picture still shows what was read');
  assert.equal(shapes.fist('left', 120), true, 'the attack keeps the fist');
  assert.equal(shapes.unread('left', 120), false);
  // An open hand read while it moves slowly (the pet clip: 0.8–1.0 per second) opens it.
  shapes.update('left', reading('open', 0.9), 180, 1.0);
  assert.equal(shapes.fist('left', 180), false);
  // A hand only read on the move for 2 s goes by the motion alone.
  for (let t = 240; t <= 2400; t += 60) shapes.update('left', reading('open', 1), t, 3);
  assert.equal(shapes.unread('left', 2400), true);
  assert.equal(shapes.fist('left', 2400), false);
});

test('a decided shape holds through missed pictures for a moment, then clears', () => {
  const shapes = new HandShapes();
  const reading = (shape) => ({ fingers: [0, 0, 0, 0], shape, points: [], score: 1, ahead: 0 });
  shapes.update('right', reading('fist'), 0);
  assert.equal(shapes.shape.right, 'fist');
  shapes.update('right', null, 200);
  shapes.update('right', reading(null), 300);
  assert.equal(shapes.shape.right, 'fist', 'a blurred punch keeps its fist');
  shapes.update('right', null, 500);
  assert.equal(shapes.shape.right, null);
  shapes.update('right', reading('open'), 600);
  assert.equal(shapes.shape.right, 'open');
  assert.equal(shapes.shape.left, null);
});
