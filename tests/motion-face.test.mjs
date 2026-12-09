import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { FACE_COVER, FaceCover, headCover } from '../dist/src/motion-face.js';
import {
  FACE_IMAGE_HEAD_SHARE,
  FACE_IMAGE_REVISION,
  faceImageUrl,
} from '../dist/src/motion-face-images.js';
import { characterSpeciesReleased } from '../dist/shared/character-roster.mjs';
import { PLAYABLE_CHARACTER_MODELS } from '../dist/shared/characters.mjs';

const W = 640,
  H = 480;
/**
 * A body facing the camera in picture pixels: eyes and ears level around (x, y), shoulders
 * below. tilt turns the head clockwise as the camera sees it; turn narrows the face.
 */
function body({ x = 320, y = 150, ears = 70, tilt = 0, turn = 1, shoulders = 170, face = true }) {
  const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, v: 0 }));
  const put = (i, dx, dy, v = 0.98) => {
    const c = Math.cos(tilt),
      s = Math.sin(tilt);
    points[i] = { x: (x + dx * c - dy * s) / W, y: (y + dx * s + dy * c) / H, z: 0, v };
  };
  // The person's left is on the camera picture's right.
  const half = (ears / 2) * turn;
  if (face) {
    put(0, 0, ears * 0.25);
    put(2, half * 0.45, 0);
    put(5, -half * 0.45, 0);
    put(7, half, ears * 0.05);
    put(8, -half, ears * 0.05);
  }
  points[11] = { x: (x + shoulders / 2) / W, y: (y + 120) / H, z: 0, v: 0.99 };
  points[12] = { x: (x - shoulders / 2) / W, y: (y + 120) / H, z: 0, v: 0.99 };
  return { landmarks: points, world: points.map((p) => ({ ...p })) };
}

test('the head cover sits on the face and hides the whole head generously', () => {
  const cover = headCover(body({}), W, H);
  assert.equal(cover.from, 'face');
  assert.ok(Math.abs(cover.x - 320) < 1, 'centred between the eyes and ears');
  assert.ok(cover.y < 150, 'lifted toward the hair');
  assert.ok(cover.size >= 70 * 2, `at least twice the ear distance (${cover.size.toFixed(0)}px)`);
  assert.ok(
    cover.size >= 170 * FACE_COVER.perShoulders - 1,
    'never smaller than the shoulders say',
  );
  assert.ok(Math.abs(cover.roll) < 1e-6);
});

test('a tilted head tilts the cover; a turned-away head keeps a sensible tilt', () => {
  const tilted = headCover(body({ tilt: 0.3 }), W, H);
  assert.ok(Math.abs(tilted.roll - 0.3) < 0.02, `roll ${tilted.roll.toFixed(3)}`);
  // Seen from behind, left and right swap places: the tilt must not flip by half a turn.
  const back = body({ tilt: 0.2 });
  for (const [a, b] of [
    [2, 5],
    [7, 8],
  ])
    [back.landmarks[a], back.landmarks[b]] = [back.landmarks[b], back.landmarks[a]];
  assert.ok(Math.abs(headCover(back, W, H).roll - 0.2) < 0.02);
  assert.ok(
    Math.abs(headCover(body({ tilt: 1.2 }), W, H).roll) <= FACE_COVER.maxRoll + 1e-9,
    'tilt is limited',
  );
});

test('turning the head or body never shrinks the cover below its recent size', () => {
  const cover = new FaceCover();
  const facing = cover.update(body({}), W, H, 0).size;
  const turned = cover.update(body({ turn: 0.3, shoulders: 110 }), W, H, 500);
  assert.equal(turned.size, facing, 'a narrower face keeps the facing size');
  // Walking away for a while lets it shrink to the new distance.
  const later = cover.update(body({ ears: 40, shoulders: 100 }), W, H, 500 + FACE_COVER.holdMs + 1);
  assert.ok(later.size < facing);
});

test('without face points the cover sits above the shoulders; without a body there is none', () => {
  const cover = headCover(body({ face: false }), W, H);
  assert.equal(cover.from, 'shoulders');
  assert.ok(cover.y < 270 - 100, 'well above the shoulder line');
  assert.ok(cover.size >= 170 * FACE_COVER.perShoulders - 1);
  assert.equal(headCover(null, W, H), null);
  assert.equal(headCover({ landmarks: [], world: [] }, W, H), null);
  // A lone nose gives no size to cover the head with.
  const nose = body({ face: false });
  nose.landmarks[11].v = nose.landmarks[12].v = 0;
  nose.landmarks[0] = { x: 0.5, y: 0.3, z: 0, v: 0.99 };
  assert.equal(headCover(nose, W, H), null);
});

test('every public playable character has its face image for the mask, square with transparency', async () => {
  assert.equal(FACE_IMAGE_REVISION, 'face-r02');
  const { excludedCharacters } = JSON.parse(readFileSync('cloudflare/public-release.json', 'utf8'));
  const publicCharacters = PLAYABLE_CHARACTER_MODELS.filter(
    ({ species }) => characterSpeciesReleased(species) && !excludedCharacters.includes(species),
  );
  assert.ok(publicCharacters.length);
  for (const model of publicCharacters) {
    const url = faceImageUrl(model.key);
    const file = `public${url}`;
    assert.ok(existsSync(file), `${model.key}: ${file}`);
    const meta = await sharp(file).metadata();
    assert.equal(meta.width, meta.height, `${model.key} is square`);
    assert.ok(meta.hasAlpha, `${model.key} has a transparent background`);
    // The head fills FACE_IMAGE_HEAD_SHARE of the square along its larger side, centred.
    const { data, info } = await sharp(file)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let left = info.width,
      right = -1,
      top = info.height,
      bottom = -1;
    for (let y = 0; y < info.height; y++)
      for (let x = 0; x < info.width; x++)
        if (data[(y * info.width + x) * 4 + 3] > 24) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
    const share = Math.max(right - left + 1, bottom - top + 1) / info.width;
    assert.ok(Math.abs(share - FACE_IMAGE_HEAD_SHARE) < 0.04, `${model.key}: head fills ${share}`);
    assert.ok(
      Math.abs((left + right) / 2 - info.width / 2) < info.width * 0.04,
      `${model.key} centred`,
    );
  }
});

test('the play HUD has its seven action icons, square with transparency', async () => {
  const { MOTION_MOVES, motionIconUrl } = await import('../dist/src/motion-icons.js');
  assert.deepEqual(
    MOTION_MOVES.map((m) => m.move),
    ['stand', 'walk', 'run', 'attack', 'jump', 'pet', 'grab'],
  );
  for (const { move } of MOTION_MOVES) {
    const file = `public${motionIconUrl(move)}`;
    assert.ok(existsSync(file), file);
    const meta = await sharp(file).metadata();
    assert.equal(meta.width, meta.height, `${move} is square`);
    assert.ok(meta.hasAlpha, `${move} has a transparent background`);
  }
});
