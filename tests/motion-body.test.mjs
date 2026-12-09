import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bodyDriver,
  handReading,
  serialDriver,
  swingPose,
  syntheticBody,
  WIDTH,
  HEIGHT,
} from './helpers/motion-body.mjs';
import { extractBody, measureBody } from '../dist/src/motion-body.js';
import { BODY_GESTURES, BODY_INPUT, MotionBodyInput } from '../dist/src/motion-body-input.js';
import { armLean, Punch } from '../dist/src/motion-body-gestures.js';
import { MotionPetHold } from '../dist/src/motion-interaction.js';

const measure = (body) => measureBody({ body, width: WIDTH, height: HEIGHT });
const bent = { left: { elbow: 90 }, right: { elbow: 90 } };
const guard = (extra = {}) => syntheticBody({ right: { swing: 0, elbow: 60 }, ...extra });

test('measurement: torso yaw sign, mirrored lateral offsets, reach and arm straightness', () => {
  const front = measure(syntheticBody());
  assert.ok(Math.abs(front.yaw) < 0.02);
  assert.ok(Math.abs(measure(syntheticBody({ yaw: 30 })).yaw - Math.PI / 6) < 0.02);
  assert.ok(measure(syntheticBody({ yaw: -30 })).yaw < -0.45, 'turning right is negative');
  const punch = measure(syntheticBody({ right: { swing: 90, elbow: 180 } })).arms.right;
  assert.ok(punch.reach > 0.5 && punch.extension > 0.98);
  const rightAngle = measure(syntheticBody({ right: { elbow: 90 } })).arms.right;
  assert.ok(Math.abs(rightAngle.extension - 0.708) < 0.02);
  // The elbow sits below the shoulder with the arm down, level with it on a straight punch.
  assert.ok(rightAngle.elbowDy / front.shoulderWidth > 0.75);
  assert.ok(Math.abs(punch.elbowDy / front.shoulderWidth) < 0.2);
  // The player's right hand moving to the player's right moves right on the mirrored preview.
  const out = measure(syntheticBody({ right: { lateral: -0.15 } })).arms.right;
  assert.ok(out.dx > front.arms.right.dx + 0.02);
  const hidden = syntheticBody();
  hidden.landmarks[11].v = 0.1;
  assert.equal(measure(hidden), null, 'both shoulders are required');
});

test('extraction keeps one person and the image/world pair, never masks', () => {
  const body = syntheticBody();
  const toResult = (points) => points.map(({ x, y, z, v }) => ({ x, y, z, visibility: v }));
  const result = extractBody({
    landmarks: [toResult(body.landmarks), toResult(body.landmarks)],
    worldLandmarks: [toResult(body.world)],
  });
  assert.equal(result.landmarks.length, 33);
  assert.deepEqual(result.world[11], body.world[11]);
  assert.equal(extractBody({ landmarks: [], worldLandmarks: [] }), null);
  assert.equal(
    extractBody({ landmarks: [toResult(body.landmarks).slice(1)], worldLandmarks: [[]] }),
    null,
  );
});

for (const hz of [10, 15, 20, 30])
  test(`${hz} Hz: alternating arm swings walk, faster swings run, resting arms stop`, () => {
    const d = bodyDriver(hz);
    d.hold(syntheticBody(bent), 600);
    assert.equal(d.intent.forward, 0, 'bending the elbows does not walk');
    let start = d.time,
      walkingAt = null;
    while (d.time - start < 2500) {
      d.frame(swingPose(d.time - start, { hz: 0.9 }));
      if (walkingAt === null && d.intent.forward > 0) walkingAt = d.time - start;
    }
    assert.ok(walkingAt !== null && walkingAt <= 800, `walking started after ${walkingAt} ms`);
    assert.ok(d.intent.forward > 0.6);
    assert.equal(d.intent.running, false);
    assert.equal(d.intent.turn, 0);
    start = d.time;
    d.hold((t) => swingPose(t - start, { hz: 1.7, degrees: 35 }), 2000);
    assert.ok(d.intent.forward > 0.6);
    assert.equal(d.intent.running, true, 'faster swings run');
    start = d.time;
    d.hold((t) => swingPose(t - start, { hz: 0.9 }), 2000);
    assert.equal(d.intent.running, false, 'slowing down walks again');
    assert.ok(d.intent.forward > 0.6);
    const stop = d.time;
    let stoppedAt = null;
    while (d.time - stop < 1500) {
      d.frame(syntheticBody(bent));
      if (stoppedAt === null && d.intent.forward === 0) stoppedAt = d.time - stop;
    }
    assert.ok(stoppedAt !== null && stoppedAt <= 900, `stopped after ${stoppedAt} ms`);
    assert.deepEqual(d.take(), [], 'swinging never attacks, jumps or pets');
  });

test('walking keeps going through the slow ends of each swing', () => {
  const d = bodyDriver(15);
  const start = d.time;
  d.hold((t) => swingPose(t - start, { hz: 0.65, degrees: 20 }), 1600);
  let paused = 0;
  while (d.time - start < 6000) {
    d.frame(swingPose(d.time - start, { hz: 0.65, degrees: 20 }));
    if (d.intent.forward === 0) paused++;
  }
  assert.equal(paused, 0, 'a slow, steady walk never stutters');
});

test('one arm, both arms together and tiny swings never walk', () => {
  for (const pose of [
    (t) => syntheticBody({ left: { swing: 30 * Math.sin((2 * Math.PI * t) / 1000), elbow: 90 } }),
    (t) => {
      const swing = 30 * Math.sin((2 * Math.PI * t) / 1000);
      return syntheticBody({ left: { swing, elbow: 90 }, right: { swing, elbow: 90 } });
    },
    (t) => swingPose(t, { degrees: 3 }),
  ]) {
    const d = bodyDriver(20);
    const start = d.time;
    let walked = 0;
    while (d.time - start < 3000) {
      d.frame(pose(d.time - start));
      if (d.intent.forward) walked++;
    }
    assert.equal(walked, 0);
  }
});

test('the wrists dipping out of the image at the bottom of each swing keep walking', () => {
  const d = bodyDriver(20);
  const start = d.time;
  d.hold((t) => swingPose(t - start), 1500);
  let paused = 0;
  while (d.time - start < 4000) {
    const phase = Math.sin((2 * Math.PI * 0.9 * (d.time - start)) / 1000);
    // Hide the wrists for the lowest part of either arm's swing.
    d.frame(swingPose(d.time - start, { hideWrists: Math.abs(phase) > 0.85 }));
    if (d.intent.forward === 0) paused++;
  }
  assert.equal(paused, 0);
});

test('facing diagonally turns that way, alone or while walking; facing the camera goes straight', () => {
  const d = bodyDriver(20);
  d.hold(syntheticBody({ yaw: 30 }), 800);
  assert.ok(d.intent.turn < -0.35 && d.intent.turn > -0.55, 'turning the body left turns left');
  assert.equal(d.intent.forward, 0);
  d.hold(syntheticBody({ yaw: -30 }), 800);
  assert.ok(d.intent.turn > 0.35 && d.intent.turn < 0.55, 'turning the body right turns right');
  d.hold(syntheticBody({ yaw: 55 }), 800);
  assert.ok(
    Math.abs(d.intent.turn + BODY_GESTURES.turnGain) < 0.03,
    '40° or more turns at the full rate of the default speed',
  );
  d.hold(syntheticBody({ yaw: 8 }), 800);
  assert.equal(d.intent.turn, 0, 'a small lean goes straight');
  const start = d.time;
  d.hold((t) => swingPose(t - start, { yaw: -30 }), 2500);
  assert.ok(d.intent.forward > 0.6 && d.intent.turn > 0.15, 'walks while turning right');
  d.hold((t) => swingPose(t - start, { yaw: 30, hz: 1.7, degrees: 35 }), 2000);
  assert.ok(d.intent.running && d.intent.turn < -0.15, 'runs while turning left');
  d.hold((t) => swingPose(t - start), 1200);
  assert.ok(d.intent.forward > 0.6);
  assert.equal(d.intent.turn, 0);
  assert.deepEqual(d.take(), []);
});

test('the calibrated facing is straight ahead, and the turn direction can be mirrored', () => {
  const input = new MotionBodyInput();
  input.start();
  input.calibrate();
  let time = 0,
    id = 0;
  const feed = (body, ms) => {
    for (const end = time + ms; time < end;) {
      time += 50;
      input.accept(
        {
          sessionId: input.sessionId,
          frameId: ++id,
          sampledAtMainMs: time,
          width: WIDTH,
          height: HEIGHT,
          body,
        },
        time,
      );
    }
    return input.read(time);
  };
  feed(syntheticBody({ yaw: 12 }), 3000);
  assert.equal(input.state, 'ACTIVE');
  assert.equal(feed(syntheticBody({ yaw: 12 }), 600).turn, 0);
  assert.ok(feed(syntheticBody({ yaw: 45 }), 800).turn < -0.2);
  input.invertTurn = true;
  assert.ok(feed(syntheticBody({ yaw: 45 }), 800).turn > 0.2);
});

test('turning starts at 12° and grows in step with the angle to the full rate at 40°; the turn speed setting scales it', () => {
  const at = (yaw, gain) => {
    const d = bodyDriver(20);
    if (gain !== undefined) d.input.turnGain = gain;
    d.hold(syntheticBody({ yaw }), 900);
    return -d.intent.turn;
  };
  const [t11, t14, t20, t30, t40, t55] = [11, 14, 20, 30, 40, 55].map((yaw) => at(yaw));
  assert.ok(t11 === 0, `under 12° goes straight (${t11})`);
  // Until 2026-12-01 turning began at 15° and eased in to the full rate at 50°: 14° did not
  // turn, 20° turned at 0.11 and 30° at 0.26 of the default speed's 0.65.
  assert.ok(t14 > 0.1, `a slight lean of 14° turns already (${t14.toFixed(2)})`);
  assert.ok(t20 > 0.2 && t30 > 0.4, `20° turns at ${t20.toFixed(2)}, 30° at ${t30.toFixed(2)}`);
  assert.ok(t14 < t20 && t20 < t30 && t30 < t40, 'more angle turns faster');
  const { turnExitDeg: exit, turnFullDeg: full, turnGain: gain } = BODY_GESTURES;
  for (const [yaw, turn] of [
    [20, t20],
    [30, t30],
  ])
    assert.ok(
      Math.abs(turn - (gain * (yaw - exit)) / (full - exit)) < 0.02,
      `${yaw}° turns in step with the angle (${turn.toFixed(2)})`,
    );
  assert.ok(Math.abs(t40 - gain) < 0.03 && Math.abs(t55 - gain) < 0.03, '40° on: the full rate');
  assert.ok(Math.abs(at(55, 0.45) - 0.45) < 0.03, 'ゆっくり');
  assert.ok(Math.abs(at(55, 1) - 1) < 0.03, 'はやい');
  const input = new MotionBodyInput();
  input.turnGain = 5;
  assert.equal(input.turnGain, 1);
  input.turnGain = 0;
  assert.equal(input.turnGain, 0.2);
});

/** Both arms held out in front, each wrist moved `lateral` metres toward the player's left. */
const armsToward = (lateral, extra = {}) =>
  syntheticBody({
    left: { swing: 45, elbow: 150, lateral },
    right: { swing: 45, elbow: 150, lateral },
    ...extra,
  });
/** Raises both arms from the side to the given lean over ms, as a person would. */
function raiseArms(d, lateral, ms = 600) {
  const steps = Math.round(ms / 50);
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    d.frame(
      syntheticBody({
        left: { swing: 45 * k, elbow: 170 - 20 * k, lateral: lateral * k },
        right: { swing: 45 * k, elbow: 170 - 20 * k, lateral: lateral * k },
      }),
    );
  }
}

test('arm lean: both wrists to the same side, by the smaller hand at least', () => {
  assert.equal(armLean(0.5, 0.7), 0.6);
  assert.equal(armLean(-0.4, -0.2), -0.30000000000000004);
  assert.equal(armLean(0.5, -0.5), 0, 'arms spread or hands together cancel');
  assert.equal(armLean(0.6, 0.05), 0, 'one hand alone is not the arms');
  assert.equal(armLean(null, 0.6), 0);
});

test('pointing both arms to one side turns that way with the torso facing the camera', () => {
  const d = bodyDriver(20);
  raiseArms(d, 0.3);
  d.hold(armsToward(0.3), 800);
  assert.ok(d.intent.turn < -0.5, `both arms to the left turn left (${d.intent.turn})`);
  assert.equal(d.intent.forward, 0, 'turning on the spot');
  assert.ok(Math.abs(d.input.turning.degrees) < 3, 'the torso still faces the camera');
  assert.ok(d.input.turning.steer > BODY_GESTURES.turnFullDeg, 'the meter shows a full left turn');
  d.hold(armsToward(-0.3), 800);
  assert.ok(d.intent.turn > 0.5, `both arms to the right turn right (${d.intent.turn})`);
  d.hold(armsToward(0), 800);
  assert.equal(d.intent.turn, 0, 'arms ahead go straight');
  // A little to one side turns slowly; the turn speed setting scales the arms too.
  d.hold(armsToward(0.09), 900);
  const slight = -d.intent.turn;
  assert.ok(slight > 0 && slight < 0.25, `a slight lean of the arms turns slowly (${slight})`);
  d.input.turnGain = 1;
  d.hold(armsToward(0.3), 800);
  assert.ok(Math.abs(d.intent.turn + 1) < 0.03, 'はやい');
  d.input.turnGain = BODY_GESTURES.turnGain;
  d.input.invertTurn = true;
  d.hold(armsToward(0.3), 800);
  assert.ok(d.intent.turn > 0.5, 'the mirrored setting mirrors the arms as well');
  d.input.invertTurn = false;
  d.hold(syntheticBody(), 800);
  assert.equal(d.intent.turn, 0, 'arms down go straight');
  assert.deepEqual(d.take(), []);
});

test('walking or running with both forearms angled to one side turns that way', () => {
  const d = bodyDriver(20);
  const start = d.time;
  const angled =
    (lateral, extra = {}) =>
    (t) =>
      swingPose(t - start, { left: { lateral }, right: { lateral }, ...extra });
  d.hold(angled(0.15), 2500);
  assert.ok(
    d.intent.forward > 0.6 && d.intent.turn < -0.1,
    `walks while turning left (${d.intent.turn})`,
  );
  assert.ok(Math.abs(d.input.turning.degrees) < 3, 'the torso faces the camera');
  d.hold(angled(-0.15, { hz: 1.7, degrees: 35 }), 2000);
  assert.ok(d.intent.running && d.intent.turn > 0.1, `runs while turning right (${d.intent.turn})`);
  d.hold(angled(0), 1500);
  assert.ok(d.intent.forward > 0.6);
  assert.equal(d.intent.turn, 0, 'forearms ahead again go straight');
  assert.deepEqual(d.take(), []);
});

test('turning with both arms starts at once and stops dead when they come back', () => {
  // The user: the camera should follow the arms at once and stop dead, with little inertia.
  // Pictures every 67 ms; the arms go to one side, stay, and come back. With the lean
  // smoothed over 250 ms both ways, the turn began on the third picture and ran on for five.
  const d = bodyDriver(15);
  d.hold(armsToward(0), 1000);
  const tilted = d.time;
  let started = null;
  while (d.time - tilted < 1500) {
    d.frame(armsToward(0.2));
    if (started === null && d.intent.turn !== 0) started = d.time - tilted;
  }
  const turning = d.intent.turn;
  const back = d.time;
  let stopped = null;
  while (d.time - back < 1000) {
    d.frame(armsToward(0));
    if (stopped === null && d.intent.turn === 0) stopped = d.time - back;
  }
  assert.ok(turning < -0.25, `turns left (${turning})`);
  assert.ok(started !== null && started < 100, `starts on the first picture (${started} ms)`);
  assert.ok(stopped !== null && stopped < 100, `stops on the first picture (${stopped} ms)`);
});

test('a small turn of the body or the arms turns soon and clearly', () => {
  // The user: turning should react sooner and more, the camera sticking to it. Until then,
  // 0.5 s after the body turned 14° it did not turn, after 20° it turned at 0.09, and with
  // both arms 0.1 m to one side at 0.11 (pictures every 67 ms).
  const lean = (pose) => {
    const d = bodyDriver(15);
    d.hold(syntheticBody(), 1000);
    const start = d.time;
    let first = null;
    while (d.time - start < 500) {
      d.frame(pose);
      if (first === null && d.intent.turn) first = d.time - start;
    }
    return { first, turn: -d.intent.turn };
  };
  const body14 = lean(syntheticBody({ yaw: 14 }));
  const body20 = lean(syntheticBody({ yaw: 20 }));
  const arms = lean(armsToward(0.1));
  assert.ok(body14.first !== null && body14.turn > 0.1, `the body 14°: ${JSON.stringify(body14)}`);
  assert.ok(body20.first <= 200 && body20.turn > 0.2, `the body 20°: ${JSON.stringify(body20)}`);
  assert.ok(arms.first < 100 && arms.turn > 0.2, `both arms 0.1 m: ${JSON.stringify(arms)}`);
});

test('a pet begun just after the other hand came to rest on the belly never turns', () => {
  // The other hand rests on the belly, toward the stroking side, and has not rested for
  // restingArmMs yet when the strokes begin: each stroke back carries both hands to that side.
  // It turned for up to 0.3 s (11°) with the turn starting at 12°; a stroke goes out and comes
  // back, pointing both arms goes one way.
  for (const belly of [-0.12, -0.18])
    for (const lead of [0, 200])
      for (const [amplitude, period] of [
        [0.12, 700],
        [0.16, 700],
        [0.12, 1000],
      ]) {
        const d = bodyDriver(20);
        const left = { swing: 20, elbow: 100, lateral: belly };
        d.hold(syntheticBody({ left }), lead);
        const start = d.time;
        let turned = 0;
        while (d.time - start < 2500) {
          const t = d.time + 50 - start;
          d.frame(
            syntheticBody({
              left,
              right: {
                swing: 55,
                elbow: 160,
                lateral: amplitude * Math.sin((2 * Math.PI * t) / period),
              },
            }),
          );
          if (d.intent.turn) turned++;
        }
        assert.equal(turned, 0, `belly ${belly}, ${lead} ms, ${amplitude} m every ${period} ms`);
      }
});

test('both arms going sideways together steer and never pet', () => {
  // Tilting the arms to turn and back read as a stroke out and back: a pet in 3 of 15 turns
  // with ordinary recognition noise. A pet is one hand; the other stays still sideways.
  const d = bodyDriver(15);
  d.hold(armsToward(0), 800);
  let turned = 0;
  for (let n = 0; n < 4; n++) {
    d.hold(armsToward(0.2), 500);
    if (d.intent.turn < 0) turned++;
    d.hold(armsToward(0), 500);
  }
  assert.equal(turned, 4, 'each tilt turns');
  assert.deepEqual(d.take(), []);
});

test('one arm to the side, arms spread, hands together and a pet stroke never turn', () => {
  const d = bodyDriver(20);
  let turned = 0;
  const watch = (make, ms) => {
    const end = d.time + ms;
    while (d.time < end - 0.001) {
      d.frame(typeof make === 'function' ? make(d.time) : make);
      if (d.intent.turn) turned++;
    }
  };
  watch(syntheticBody({ right: { swing: 45, elbow: 150, lateral: 0.3 } }), 1500);
  watch(syntheticBody({ left: { swing: 45, elbow: 150, lateral: -0.3 } }), 1500);
  watch(
    syntheticBody({
      left: { swing: 10, elbow: 175, lateral: 0.35 },
      right: { swing: 10, elbow: 175, lateral: -0.35 },
    }),
    1500,
  );
  watch(
    syntheticBody({
      left: { swing: 60, elbow: 110, lateral: -0.15 },
      right: { swing: 60, elbow: 110, lateral: 0.15 },
    }),
    1500,
  );
  watch(syntheticBody(), 1000);
  assert.equal(turned, 0);
  d.take();
  // Petting with the right hand while the left rests on the belly, a little toward the right:
  // each stroke carries both hands to the right for a moment, which is not pointing the arms.
  const start = d.time;
  watch(
    (t) =>
      syntheticBody({
        left: { swing: 20, elbow: 100, lateral: -0.08 },
        right: {
          swing: 55,
          elbow: 160,
          lateral: 0.12 * Math.sin((2 * Math.PI * (t - start)) / 1000),
        },
      }),
    2500,
  );
  assert.equal(turned, 0);
  assert.deepEqual(d.take(), ['interact']);
});

test('a quick straight thrust attacks once; holding it never repeats; pulling back re-arms', () => {
  for (const side of ['right', 'left']) {
    const d = bodyDriver(20);
    const pose = (swing, elbow) => syntheticBody({ [side]: { swing, elbow } });
    d.hold(pose(0, 60), 400);
    d.frame(pose(45, 120));
    d.frame(pose(90, 180));
    d.hold(pose(90, 180), 800);
    assert.deepEqual(d.take(), ['attack']);
    assert.equal(d.intent.forward, 0, 'a punch does not walk');
    d.hold(pose(0, 60), 400);
    assert.deepEqual(d.take(), []);
    d.frame(pose(45, 120));
    d.frame(pose(90, 180));
    d.hold(pose(0, 60), 600);
    assert.deepEqual(d.take(), ['attack']);
    assert.equal(d.intent.forward, 0);
  }
});

test('slow reaches, lowered arms and open-elbow running swings do not attack', () => {
  const d = bodyDriver(20);
  d.hold(guard(), 400);
  // Reaching out slowly over 1.5 s.
  for (let i = 1; i <= 30; i++)
    d.frame(syntheticBody({ right: { swing: 3 * i, elbow: 60 + 4 * i } }));
  d.hold(guard(), 400);
  // A fast but low straight arm (toward the knees).
  d.frame(syntheticBody({ right: { swing: 20, elbow: 150 } }));
  d.frame(syntheticBody({ right: { swing: 40, elbow: 180 } }));
  d.hold(syntheticBody({ right: { swing: 40, elbow: 180 } }), 300);
  d.hold(syntheticBody(), 400);
  assert.deepEqual(d.take(), []);
  const start = d.time;
  d.hold((t) => swingPose(t - start, { hz: 1.7, degrees: 35, elbow: 120 }), 3000);
  assert.ok(d.intent.running);
  assert.deepEqual(d.take(), [], 'running with fairly open elbows is not a punch');
});

test('arm swings never show attack progress; a real thrust does', () => {
  for (const [elbow, hz, degrees] of [
    [90, 0.9, 25],
    [90, 1.7, 35],
    [120, 1.7, 35],
  ]) {
    const d = bodyDriver(20);
    const start = d.time;
    let shown = 0;
    while (d.time - start < 3000) {
      d.frame(swingPose(d.time - start, { hz, degrees, elbow }));
      if (d.input.candidate === 'attack') shown++;
    }
    assert.equal(shown, 0, `elbow ${elbow}° at ${hz} Hz`);
  }
  const d = bodyDriver(20);
  d.hold(syntheticBody({ right: { swing: 0, elbow: 90 } }), 400);
  d.frame(syntheticBody({ right: { swing: 40, elbow: 130 } }));
  d.frame(syntheticBody({ right: { swing: 60, elbow: 150 } }));
  assert.equal(d.input.candidate, 'attack');
});

test('a thrust from the bent walking form attacks, also aimed a little low', () => {
  for (const side of ['right', 'left']) {
    const d = bodyDriver(20);
    const pose = (swing, elbow) => syntheticBody({ [side]: { swing, elbow } });
    // The arm bent at about 90° in front, as when walking; then the fist goes forward.
    for (const [swing, label] of [
      [80, 'level'],
      [65, 'about 25° low'],
      [55, 'about 35° low'],
    ]) {
      d.hold(pose(0, 90), 500);
      d.frame(pose(swing * 0.5, 130));
      d.frame(pose(swing, 170));
      d.hold(pose(swing, 170), 300);
      assert.deepEqual(d.take(), ['attack'], `${side} ${label}`);
    }
    // The old rule refused these: the wrist was more than 0.55 shoulder widths low.
    assert.equal(d.intent.forward, 0, 'punching does not walk');
  }
});

test('a hand held out in front stroking side to side pets, low or at shoulder height', () => {
  for (const [swing, elbow, label, fromWalkingForm] of [
    [30, 140, 'low in front'],
    [55, 160, 'chest height'],
    [80, 170, 'shoulder height'],
    [55, 160, 'reached out from the bent walking form', true],
  ]) {
    const d = bodyDriver(20);
    if (fromWalkingForm) {
      // Hand out at an ordinary pace (0.8 s) from the arm bent at 90°: no punch.
      d.hold(syntheticBody({ right: { swing: 0, elbow: 90 } }), 500);
      for (let i = 1; i <= 16; i++)
        d.frame(
          syntheticBody({
            right: { swing: (swing * i) / 16, elbow: 90 + ((elbow - 90) * i) / 16 },
          }),
        );
    }
    const start = d.time;
    let walked = 0;
    while (d.time - start < 2200) {
      const lateral = 0.12 * Math.sin((2 * Math.PI * (d.time - start)) / 1000);
      d.frame(syntheticBody({ right: { swing, elbow, lateral } }));
      if (d.intent.forward) walked++;
    }
    assert.deepEqual(d.take(), ['interact'], label);
    assert.equal(walked, 0);
  }
});

test('a hand stroked from the wrist pets, though the wrist itself hardly moves', () => {
  // The clip's first stroke: 2.5 strokes a second, the wrist going 0.15 shoulder widths from
  // side to side, the hand (its knuckles) 0.3 and the fingertips 0.8. The hand strokes.
  for (const [shape, expected] of [
    ['open', ['interact']],
    ['fist', []],
  ]) {
    const d = bodyDriver(15);
    const held = (k) =>
      syntheticBody({
        right: { swing: 55, elbow: 160, lateral: 0.025 * k, wave: 0.05 * k },
        hands: { right: shape },
      });
    d.hold(held(0), 600);
    const start = d.time;
    while (d.time - start < 1200) d.frame(held(Math.sin((2 * Math.PI * (d.time - start)) / 400)));
    assert.deepEqual(d.take(), expected, `${shape} hand`);
  }
});

test('toward-and-away strokes, punches and a hand at the side never pet', () => {
  const d = bodyDriver(20);
  let start = d.time;
  // Pushing the hand toward the camera and back is a punch's motion, not petting.
  d.hold(
    (t) =>
      syntheticBody({
        right: {
          swing: 30,
          elbow: 140,
          forward: 0.12 * Math.sin((2 * Math.PI * (t - start)) / 1000),
        },
      }),
    2500,
  );
  assert.deepEqual(d.take(), [], 'toward and away');
  // Punches across the body from the bent form, again and again: attacks, never a pet.
  for (let i = 0; i < 4; i++) {
    d.hold(syntheticBody({ right: { swing: 0, elbow: 90, lateral: -0.05 } }), 400);
    d.frame(syntheticBody({ right: { swing: 40, elbow: 130, lateral: 0.05 } }));
    d.frame(syntheticBody({ right: { swing: 75, elbow: 175, lateral: 0.15 } }));
    d.hold(syntheticBody({ right: { swing: 75, elbow: 175, lateral: 0.15 } }), 150);
  }
  d.hold(syntheticBody({ right: { swing: 0, elbow: 90 } }), 1000);
  const punches = d.take();
  assert.ok(!punches.includes('interact'), `punching: ${punches}`);
  assert.ok(punches.filter((a) => a === 'attack').length >= 3, `punching: ${punches}`);
  // A slow push across and back that is not a punch either.
  start = d.time;
  d.hold((t) => {
    const phase = Math.sin((2 * Math.PI * (t - start)) / 1200);
    return syntheticBody({
      right: { swing: 30, elbow: 140, forward: 0.15 * phase, lateral: 0.08 * phase },
    });
  }, 3000);
  assert.deepEqual(d.take(), [], 'a slow push across and back');
  // A straight arm lifted quickly from the side is not a punch from the bent form.
  d.hold(syntheticBody(), 600);
  d.frame(syntheticBody({ right: { swing: 40, elbow: 175 } }));
  d.frame(syntheticBody({ right: { swing: 80, elbow: 175 } }));
  d.hold(syntheticBody({ right: { swing: 80, elbow: 175 } }), 300);
  d.hold(syntheticBody(), 600);
  assert.deepEqual(d.take(), [], 'a straight arm lifted from the side');
  // Waving sideways with the hand down at the side: the hand is not held out.
  start = d.time;
  d.hold(
    (t) =>
      syntheticBody({
        right: {
          swing: 0,
          elbow: 175,
          lateral: 0.12 * Math.sin((2 * Math.PI * (t - start)) / 1000),
        },
      }),
    2500,
  );
  assert.deepEqual(d.take(), [], 'hand at the side');
});

test('waving above the shoulder, or stroking while the other arm swings, does not pet', () => {
  const d = bodyDriver(20);
  const start = d.time;
  d.hold(
    (t) =>
      syntheticBody({
        right: {
          swing: 150,
          elbow: 150,
          lateral: 0.12 * Math.sin((2 * Math.PI * (t - start)) / 1000),
        },
      }),
    2500,
  );
  assert.deepEqual(d.take(), []);
  d.hold(
    (t) =>
      syntheticBody({
        left: { swing: 30 * Math.sin((2 * Math.PI * (t - start)) / 1000), elbow: 90 },
        right: {
          swing: 30,
          elbow: 140,
          lateral: 0.12 * Math.sin((2 * Math.PI * (t - start)) / 1000),
        },
      }),
    2500,
  );
  assert.deepEqual(d.take(), []);
});

test('a real jump fires once per landing; stepping closer or standing up slowly does not', () => {
  const d = bodyDriver(20);
  const jump = () => {
    d.hold(syntheticBody({ rise: -0.05 }), 200);
    for (const rise of [0.04, 0.1, 0.15]) d.frame(syntheticBody({ rise }));
    d.hold(syntheticBody({ rise: 0.14 }), 200);
    d.hold(syntheticBody(), 700);
  };
  d.hold(syntheticBody(), 600);
  jump();
  assert.deepEqual(d.take(), ['jump']);
  jump();
  assert.deepEqual(d.take(), ['jump']);
  // Stepping 0.8 m toward the camera also moves the shoulders up in the image.
  for (let i = 1; i <= 6; i++) d.frame(syntheticBody({ closer: 0.13 * i }));
  d.hold(syntheticBody({ closer: 0.8 }), 1500);
  for (let i = 5; i >= 0; i--) d.frame(syntheticBody({ closer: 0.13 * i }));
  d.hold(syntheticBody(), 1500);
  // Straightening up slowly from a crouch.
  d.hold(syntheticBody({ rise: -0.12 }), 1500);
  for (let i = 1; i <= 30; i++) d.frame(syntheticBody({ rise: -0.12 + 0.004 * i }));
  d.hold(syntheticBody(), 600);
  assert.deepEqual(d.take(), []);
  // Running in place bobs the body a few centimetres with every step; that is not a jump.
  let start = d.time;
  d.hold(
    (t) =>
      swingPose(t - start, {
        hz: 1.7,
        degrees: 35,
        rise: 0.04 * Math.abs(Math.sin((2 * Math.PI * 1.7 * (t - start)) / 1000)),
      }),
    3000,
  );
  assert.ok(d.intent.running);
  assert.deepEqual(d.take(), []);
  // Jumping while running is allowed.
  start = d.time;
  d.hold((t) => swingPose(t - start, { hz: 1.7, degrees: 35 }), 1500);
  for (const rise of [0.05, 0.12, 0.16])
    d.frame(swingPose(d.time - start, { hz: 1.7, degrees: 35, rise }));
  d.hold((t) => swingPose(t - start, { hz: 1.7, degrees: 35 }), 600);
  assert.deepEqual(d.take(), ['jump']);
});

test('both arms swung up together from the stance jump too; walking, one arm or a slow raise do not', () => {
  const d = bodyDriver(20);
  const stance = () => syntheticBody({ left: { elbow: 90 }, right: { elbow: 90 } });
  const up = (swing, elbow) => syntheticBody({ left: { swing, elbow }, right: { swing, elbow } });
  const armJump = (poses) => {
    d.hold(stance(), 500);
    for (const [swing, elbow] of poses) d.frame(up(swing, elbow));
    d.hold(up(...poses.at(-1)), 200);
    d.hold(stance(), 600);
  };
  const bent = [
    [40, 100],
    [90, 110],
    [140, 120],
  ];
  armJump(bent);
  assert.deepEqual(d.take(), ['jump'], 'both arms swung up with the elbows bent');
  armJump(bent);
  assert.deepEqual(d.take(), ['jump'], 'again once the hands come down');
  // Straight arms swung forward and up together: one jump, not two punches.
  armJump([
    [45, 170],
    [90, 170],
    [135, 170],
  ]);
  assert.deepEqual(d.take(), ['jump'], 'straight arms swung up');
  // One arm up, or both raised slowly over three seconds, is not a jump.
  d.hold(stance(), 500);
  for (const swing of [40, 90, 140])
    d.frame(syntheticBody({ left: { elbow: 90 }, right: { swing, elbow: 110 } }));
  d.hold(stance(), 800);
  for (let i = 1; i <= 60; i++) d.frame(up(2.3 * i, 90 + i / 2));
  d.hold(stance(), 800);
  assert.deepEqual(d.take(), [], 'one arm, or a slow raise');
  // The walking swing lifts one wrist while the other is down.
  const start = d.time;
  d.hold((t) => swingPose(t - start, { hz: 1.7, degrees: 45 }), 3000);
  assert.ok(d.intent.running);
  assert.deepEqual(d.take(), [], 'running arm swings');
});

test('play starts as soon as the upper body is seen, even while moving', () => {
  const input = new MotionBodyInput();
  input.start();
  input.calibrate();
  let time = 0,
    id = 0;
  const feed = (body) => {
    time += 50;
    input.accept(
      {
        sessionId: input.sessionId,
        frameId: ++id,
        sampledAtMainMs: time,
        width: WIDTH,
        height: HEIGHT,
        body,
      },
      time,
    );
    return input.read(time);
  };
  // Swinging the arms from the very first picture: no standing still to register.
  let intent;
  while (time < 450) intent = feed(swingPose(time, { hz: 1 }));
  assert.equal(input.state, 'ACTIVE', 'playing within half a second');
  while (time < 2000) intent = feed(swingPose(time, { hz: 1 }));
  assert.ok(intent.forward > 0.6, 'and walking with the same swings');
  // Nothing seen but the shoulders: it asks for the arms and waits.
  const other = new MotionBodyInput();
  other.start();
  other.calibrate();
  for (let t = 50, n = 1; t <= 1000; t += 50)
    other.accept(
      {
        sessionId: other.sessionId,
        frameId: n++,
        sampledAtMainMs: t,
        width: WIDTH,
        height: HEIGHT,
        body: syntheticBody({ hideWrists: true }),
      },
      t,
    );
  assert.equal(other.state, 'CALIBRATING');
  assert.match(other.reason, /離れて/);
});

test('a camera a little to one side settles to straight ahead; a held turn keeps turning', () => {
  const d = bodyDriver(20);
  // 8° off, under the turn threshold: straight ahead follows the body.
  d.hold(syntheticBody({ yaw: 8 }), 8000);
  assert.equal(d.intent.turn, 0);
  assert.ok(Math.abs(d.input.turning.degrees) < 2, `${d.input.turning.degrees}° from straight`);
  // A real turn is never taken for the new straight ahead.
  d.hold(syntheticBody({ yaw: 38 }), 6000);
  assert.ok(d.intent.turn < -0.15, `still turning after six seconds (${d.intent.turn})`);
});

/**
 * A fist thrown straight at the camera hardly shows in depth: the
 * wrist and the hand keep the guard's depth while the elbow comes up.
 */
function atGuardDepth(body, guardBody, side) {
  for (const i of side === 'left' ? [15, 17, 19, 21] : [16, 18, 20, 22])
    body.world[i] = { ...body.world[i], z: guardBody.world[i].z };
  return body;
}

test('a punch thrown at the camera from the guard attacks, though the depth hardly changes', () => {
  // The clip's guard: fists in front of the chest, about 0.6 shoulder widths below the shoulders.
  const guardPose = { left: { elbow: 70 }, right: { elbow: 70 } };
  const guard = (extra = {}) => syntheticBody({ ...guardPose, ...extra });
  const thrown = (swing, elbow, extra = {}) =>
    atGuardDepth(
      syntheticBody({ ...guardPose, right: { swing, elbow }, ...extra }),
      guard(),
      'right',
    );
  const punch = (d, extra) => {
    d.hold(guard(extra), 600);
    // The elbow comes up within 0.13 s, as the clip's punches did (0.06–0.17 s).
    d.frame(thrown(35, 90, extra));
    d.frame(thrown(70, 120, extra));
    d.hold(thrown(70, 120, extra), 400);
    d.hold(guard(extra), 600);
  };
  const d = bodyDriver(15);
  punch(d);
  assert.deepEqual(d.take(), ['attack']);
  punch(d);
  assert.deepEqual(d.take(), ['attack'], 'again from the guard');
  // The fingers read open: the same lift does not attack.
  punch(d, { hands: { left: null, right: 'open' } });
  assert.deepEqual(d.take(), [], 'an open hand');
  // Lifted slowly over 1.2 s, it does not attack either.
  d.hold(guard(), 600);
  for (let i = 1; i <= 18; i++) d.frame(thrown((70 * i) / 18, 70 + (50 * i) / 18));
  d.hold(guard(), 600);
  assert.deepEqual(d.take(), [], 'a slow lift');
  // Both elbows lifted together are the arm jump, not a punch.
  d.hold(guard(), 600);
  const both = (swing, elbow) =>
    atGuardDepth(
      atGuardDepth(
        syntheticBody({ left: { swing, elbow }, right: { swing, elbow } }),
        guard(),
        'right',
      ),
      guard(),
      'left',
    );
  d.frame(both(35, 90));
  d.frame(both(70, 120));
  d.hold(both(70, 120), 400);
  d.hold(guard(), 600);
  assert.ok(!d.take().includes('attack'), 'both arms');
});

test('both arms raised from a guard with the fists at the chest jump, each time', () => {
  // The clip's guard: fists only 0.3 shoulder widths below the shoulders (the 0.5 of 11-29
  // never re-armed the arm jump).
  const d = bodyDriver(15);
  const guard = () => syntheticBody({ left: { elbow: 45 }, right: { elbow: 45 } });
  const raised = (k) =>
    syntheticBody({
      left: { swing: 100 * k, elbow: 45 + 30 * k },
      right: { swing: 100 * k, elbow: 45 + 30 * k },
    });
  for (let n = 0; n < 2; n++) {
    d.hold(guard(), 700);
    d.frame(raised(0.5));
    d.frame(raised(1));
    d.hold(raised(1), 400);
  }
  d.hold(guard(), 700);
  assert.deepEqual(d.take(), ['jump', 'jump']);
});

test('while walking, a punch must also keep the wrist up near the shoulder (as on 11-27)', () => {
  const thrust = (walking, wristDrop) => {
    const punch = new Punch();
    let fired = false;
    // Bent in the stance, then the fist goes forward with the elbow raised.
    for (let t = 0; t <= 300; t += 50) punch.update('right', 0.45, 0.7, 0.8, t, walking, 0.8);
    fired = punch.update('right', 0.95, 0.97, 0.3, 350, walking, wristDrop) || fired;
    return fired;
  };
  assert.equal(thrust(false, 0.79), true, 'standing: a punch 35° low attacks');
  assert.equal(thrust(true, 0.79), false, 'walking: the same punch does not');
  assert.equal(thrust(true, 0.3), true, 'walking: a punch at shoulder height does');
});

test('with the fingers read, only a fist attacks and only an open hand pets', () => {
  // A thrust from the stance: with an open hand it is a reach, not an attack.
  for (const [shape, expected] of [
    ['open', []],
    ['fist', ['attack']],
    [null, ['attack']],
  ]) {
    const d = bodyDriver(20);
    const pose = (swing, elbow) =>
      syntheticBody({ right: { swing, elbow }, hands: { right: shape } });
    d.hold(pose(0, 90), 500);
    d.frame(pose(40, 130));
    d.frame(pose(80, 170));
    d.hold(pose(80, 170), 300);
    assert.deepEqual(d.take(), expected, `a thrust with ${shape ?? 'no hand read'}`);
  }
  // Sideways strokes with the hand held out: an open hand pets, a fist does not.
  for (const [shape, expected] of [
    ['open', ['interact']],
    ['fist', []],
    [null, ['interact']],
  ]) {
    const d = bodyDriver(20);
    const start = d.time;
    while (d.time - start < 2200) {
      const lateral = 0.12 * Math.sin((2 * Math.PI * (d.time - start)) / 1000);
      d.frame(
        syntheticBody({ right: { swing: 55, elbow: 160, lateral }, hands: { right: shape } }),
      );
    }
    assert.deepEqual(d.take(), expected, `strokes with ${shape ?? 'no hand read'}`);
  }
});

test('an open hand reached out quickly and stroked sideways pets and never attacks; a fist thrown the same way attacks', () => {
  // From the guard with both fists, the right hand goes out in front quickly, its elbow coming
  // up like a punch's (the fingers read open, or half open as a flat hand toward the camera
  // reads), then strokes side to side. Only a fist makes the same throw an attack.
  const guardPose = { left: { elbow: 70 }, right: { elbow: 70 } };
  const guard = syntheticBody(guardPose);
  for (const [hand, expected] of [
    ['open', ['interact']],
    ['half', ['interact']],
    ['fist', ['attack']],
  ]) {
    const d = bodyDriver(15);
    d.hold(syntheticBody({ ...guardPose, hands: { left: 'fist', right: 'fist' } }), 600);
    const out = (swing, elbow, lateral = 0) =>
      atGuardDepth(
        syntheticBody({
          ...guardPose,
          right: { swing, elbow, lateral },
          hands: { left: 'fist', right: hand },
        }),
        guard,
        'right',
      );
    // Out to chest height in front: the elbow comes up 0.29 shoulder widths in 0.13 s.
    d.frame(out(25, 100));
    d.frame(out(50, 130));
    const start = d.time;
    while (d.time - start < 2400)
      d.frame(out(50, 130, 0.12 * Math.sin((2 * Math.PI * (d.time - start)) / 1000)));
    assert.deepEqual(d.take(), expected, `a ${hand} hand`);
  }
});

test('a fist punches through a noisy finger, but not once the hand was seen opening', () => {
  const guardPose = { left: { elbow: 70 }, right: { elbow: 70 } };
  const guard = syntheticBody(guardPose);
  const thrown = (swing, elbow) =>
    atGuardDepth(syntheticBody({ ...guardPose, right: { swing, elbow } }), guard, 'right');
  const reading = (fingers, shape = null) => ({ ...handReading('fist'), fingers, shape });
  const withHand = (body, right) => Object.assign(body, { hands: { left: null, right } });
  for (const [label, last, expected] of [
    // One finger reads 0.45 in the guard (the clips' fists: a pinky at 0.3–0.48).
    ['a noisy finger', reading([0.02, 0.02, 0.02, 0.45]), ['attack']],
    // Read half open (average 0.45) just before, then lost in the throw.
    ['seen opening', reading([0.45, 0.45, 0.45, 0.45]), []],
  ]) {
    const d = bodyDriver(15);
    d.hold(withHand(syntheticBody(guardPose), handReading('fist')), 600);
    d.frame(withHand(syntheticBody(guardPose), last));
    d.frame(withHand(thrown(35, 90), null));
    d.frame(withHand(thrown(70, 120), null));
    d.hold(withHand(thrown(70, 120), null), 400);
    assert.deepEqual(d.take(), expected, label);
  }
});

test('a fist the fingers read open mid-throw still attacks; a hand opened before it moves does not', () => {
  // An open reading during a fast thrust can be blur. An open reading at the guard is deliberate.
  const guardPose = { left: { elbow: 70 }, right: { elbow: 70 } };
  const guard = syntheticBody(guardPose);
  const pose = (right, hand) =>
    atGuardDepth(
      syntheticBody({ ...guardPose, right, hands: { left: 'fist', right: hand } }),
      guard,
      'right',
    );
  for (const [label, before, expected] of [
    ['a fist, blurred open in the throw', 'fist', ['attack']],
    ['a hand opened at the guard first', 'open', []],
  ]) {
    const d = bodyDriver(15);
    d.hold(pose({ elbow: 70 }, 'fist'), 600);
    d.hold(pose({ elbow: 70 }, before), 200);
    d.frame(pose({ swing: 35, elbow: 90 }, 'open'));
    d.frame(pose({ swing: 70, elbow: 120 }, 'open'));
    d.hold(pose({ swing: 70, elbow: 120 }, null), 400);
    assert.deepEqual(d.take(), expected, label);
  }
});

test('a throw read open only on the move waits: waved sideways open it pets, seen as a fist it attacks', () => {
  // The user: whether the hand is open where it finally waves sideways decides. A punch whose
  // hand read open only while it moved fast (a blurred fist, or a hand opening on its way out
  // to pet) waits up to 0.3 s to see. Thrown quickly from the guard up to chest height, where
  // the clip's hands petted (0.3–0.4 shoulder widths below the shoulder).
  const pose = (right, hand) =>
    syntheticBody({ left: { elbow: 90 }, right, hands: { left: 'fist', right: hand } });
  const thrown = (d) => {
    d.hold(pose({ elbow: 90 }, 'fist'), 600);
    d.frame(pose({ swing: 30, elbow: 105 }, 'open'));
    d.frame(pose({ swing: 55, elbow: 120 }, 'open'));
    return d.time;
  };
  // Waved sideways at once, open, at 2.5 strokes per second: a pet only.
  let d = bodyDriver(15);
  let start = thrown(d);
  while (d.time - start < 1500)
    d.frame(
      pose(
        { swing: 55, elbow: 120, lateral: 0.09 * Math.sin((2 * Math.PI * (d.time - start)) / 400) },
        'open',
      ),
    );
  assert.deepEqual(d.take(), ['interact'], 'waved open');
  // Held out and then seen clearly as a fist: the attack comes at once.
  d = bodyDriver(15);
  start = thrown(d);
  d.frame(pose({ swing: 55, elbow: 120 }, 'fist'));
  assert.deepEqual(d.take(), ['attack'], 'a fist, seen');
  assert.ok(d.time - start < 100);
  // Held out with an unread hand shape: the attack comes after the 0.3 s wait.
  d = bodyDriver(15);
  start = thrown(d);
  const at = [];
  while (d.time - start < 600) {
    d.frame(pose({ swing: 55, elbow: 120 }, null));
    if (d.take().length) at.push(d.time - start);
  }
  assert.equal(at.length, 1, 'one attack');
  assert.ok(at[0] >= BODY_GESTURES.punchHoldMs && at[0] < BODY_GESTURES.punchHoldMs + 100);
});

test('the elbow lift is measured over exactly 0.2 s, between the pictures', () => {
  // The clip's fourth punch, pictures 64–70 ms apart: the elbow came up 0.28 in 204 ms, while
  // the pictures inside 200 ms showed only 0.19 of it.
  const lifted = (times) => {
    const punch = new Punch();
    for (let t = 0; t <= 600; t += 68) punch.update('right', 0.65, 0.68, 0.86, t, false, 0.35);
    const drops = [0.82, 0.73, 0.64, 0.54],
      wrists = [0.26, 0.17, 0.04, -0.03];
    let fired = false;
    times.forEach((t, i) => {
      fired = punch.update('right', 0.65, 0.7, drops[i], 600 + t, false, wrists[i]) || fired;
    });
    return fired;
  };
  assert.equal(lifted([68, 132, 202, 272]), true, 'up 0.28 in 204 ms');
  assert.equal(lifted([100, 200, 300, 400]), false, 'the same over 300 ms');
});

test('a fist may end its lift lower than a hand the fingers cannot read', () => {
  // The clip's third punch went straight at the camera from chest height: the elbow came up
  // within 0.2 s to only 0.63 below the shoulder. Without the fingers, a hand raised quickly
  // overhead passes there on its way up, so only a fist attacks from that height.
  const thrown = (hand) => {
    const punch = new Punch();
    for (let t = 0; t <= 600; t += 70) punch.update('left', 0.6, 0.64, 0.89, t, false, 0.36, hand);
    return punch.update('left', 0.6, 0.67, 0.63, 670, false, 0.21, hand);
  };
  assert.equal(thrown('fist'), true, 'a fist');
  assert.equal(thrown('unread'), false, 'fingers not read');
  assert.equal(thrown('other'), false, 'not a fist');
});

test('a punch is one arm: the other wrist moving at the same time is no punch', () => {
  // In the nine punches of the review clips the other fist stayed at the guard (it moved at
  // most 0.07 shoulder widths within 0.2 s); a walking swing or the arm jump moves it.
  const guard = syntheticBody({ left: { elbow: 70 }, right: { elbow: 70 } });
  for (const [label, left, expected] of [
    ['the other fist stays at the guard', [{ elbow: 70 }, { elbow: 70 }], ['attack']],
    [
      'the other arm swings down meanwhile',
      [
        { swing: -10, elbow: 150 },
        { swing: -10, elbow: 170 },
      ],
      [],
    ],
  ]) {
    const d = bodyDriver(15);
    const pose = (right, other) =>
      atGuardDepth(syntheticBody({ left: other, right }), guard, 'right');
    d.hold(pose({ elbow: 70 }, { elbow: 70 }), 600);
    d.frame(pose({ swing: 35, elbow: 90 }, left[0]));
    d.frame(pose({ swing: 70, elbow: 120 }, left[1]));
    d.hold(pose({ swing: 70, elbow: 120 }, left[1]), 400);
    assert.deepEqual(d.take(), expected, label);
  }
});

test('losing the body stops at once and resumes only after it is seen again', () => {
  const d = bodyDriver(20);
  const start = d.time;
  d.hold((t) => swingPose(t - start), 2000);
  assert.ok(d.intent.forward > 0.6);
  d.frame(null);
  assert.equal(d.input.state, 'RECOVERING');
  assert.equal(d.intent.forward, 0);
  d.hold(null, 400);
  d.frame(syntheticBody());
  assert.equal(d.input.state, 'RECOVERING', 'one frame cannot resume');
  d.hold(syntheticBody(), 300);
  assert.equal(d.input.state, 'ACTIVE');
  assert.equal(d.intent.forward, 0);
  assert.deepEqual(d.take(), []);
  // A stalled result stream also stops: after three usual intervals, at least stallMinMs.
  d.hold((t) => swingPose(t - start), 2000);
  assert.ok(d.intent.forward > 0);
  assert.equal(d.input.stallMs, BODY_INPUT.stallMinMs);
  assert.ok(d.input.read(d.time + 300).forward > 0, 'a result 300 ms late is not a stall');
  assert.equal(d.input.read(d.time + BODY_INPUT.stallMinMs).forward, 0);
  assert.equal(d.input.state, 'RECOVERING');
});

test('slow, uneven recognition one picture at a time keeps walking and running', () => {
  // The clips: 80–260 ms per analysis while the game ran, so each picture was up to ~450 ms old
  // when the next result came; a fixed 250 ms limit stopped the walk every few pictures.
  const d = serialDriver((i) => [80, 120, 90, 160, 100, 140, 260, 85, 130, 110][i % 10]);
  d.reset();
  let start = d.time;
  d.hold((t) => swingPose(t - start, { hz: 0.9 }), 4000);
  assert.deepEqual([...d.seen.states], ['ACTIVE'], 'never drops out');
  assert.ok(d.seen.walkMs > 3000, `walked ${d.seen.walkMs} ms of 4000`);
  assert.equal(d.seen.runMs, 0);
  d.reset();
  start = d.time;
  d.hold((t) => swingPose(t - start, { hz: 1.7, degrees: 35 }), 3000);
  assert.deepEqual([...d.seen.states], ['ACTIVE']);
  assert.ok(d.seen.runMs > 1800, `ran ${d.seen.runMs} ms of 3000`);
  assert.deepEqual(d.seen.actions, [], 'swinging never attacks, jumps or pets');
  // Still a stall when the results stop: three usual intervals (here at least 0.4 s).
  const last = d.time;
  assert.ok(d.input.stallMs >= BODY_INPUT.stallMinMs && d.input.stallMs <= 500);
  assert.equal(d.input.read(last + d.input.stallMs).forward, 0);
  assert.equal(d.input.state, 'RECOVERING');
});

test('an action from a result that arrives late still reaches the game', () => {
  for (const ms of [100, 160, 240]) {
    // Every picture takes ms to analyse; the game takes the action up to 70 ms after that.
    const d = serialDriver(() => ms);
    const guard = syntheticBody({ right: { swing: 0, elbow: 60 } });
    d.hold(guard, 900);
    d.reset();
    const t0 = d.time;
    d.hold((t) => {
      const k = Math.min(1, (t - t0) / 180);
      return syntheticBody({ right: { swing: 90 * k, elbow: 60 + 120 * k } });
    }, 900);
    d.hold(guard, 900);
    assert.deepEqual(d.seen.actions, ['attack'], `${ms} ms per picture`);
  }
});

test('jittery resting arms after a walk stop soon; slow jittery swings never pause', () => {
  // Resting arms jitter (the 2026-11-30 walk clip: about a tenth of a stroke); the walk ended
  // only when the 1.6 s hold ran out.
  for (const hz of [10, 15, 20])
    for (const pose of [{}, bent]) {
      const d = bodyDriver(hz);
      const start = d.time;
      d.hold((t) => swingPose(t - start, { hz: 0.9 }), 3000);
      assert.ok(d.intent.forward > 0);
      const stop = d.time;
      let stoppedAt = null,
        seed = 3;
      while (d.time - stop < 2000) {
        d.frame(syntheticBody({ ...pose, jitter: 2, seed: seed++ }));
        if (stoppedAt === null && d.intent.forward === 0) stoppedAt = d.time - stop;
      }
      assert.ok(stoppedAt !== null && stoppedAt <= 900, `${hz} Hz: stopped after ${stoppedAt} ms`);
    }
  for (const [hz, degrees, elbow] of [
    [0.4, 30, 90],
    [0.5, 20, 90],
    [0.65, 20, 140],
    [0.5, 25, 160],
  ]) {
    const d = bodyDriver(12);
    const start = d.time;
    let seed = 11,
      paused = 0;
    const swing = (t) => degrees * Math.sin((2 * Math.PI * hz * (t - start)) / 1000);
    d.hold((t) => swingPose(t - start, { hz, degrees, elbow }), 2500);
    while (d.time - start < 9000) {
      const s = swing(d.time);
      d.frame(
        syntheticBody({
          left: { swing: s, elbow },
          right: { swing: -s, elbow },
          jitter: 2,
          seed: seed++,
        }),
      );
      if (d.intent.forward === 0) paused++;
    }
    assert.equal(paused, 0, `${hz} Hz ±${degrees}° elbow ${elbow}°`);
  }
});

test('pause and resume need the body to be seen again; old actions are never replayed', () => {
  const d = bodyDriver(20);
  d.hold(guard(), 300);
  d.input.pause();
  d.frame(syntheticBody({ right: { swing: 90, elbow: 180 } }));
  assert.equal(d.input.state, 'PAUSED');
  assert.equal(d.intent.active, false);
  d.input.resume();
  assert.equal(d.input.state, 'READY');
  d.hold(guard(), 200);
  assert.equal(d.input.state, 'READY');
  d.hold(guard(), 200);
  assert.equal(d.input.state, 'ACTIVE');
  d.hold(guard(), 300);
  assert.deepEqual(d.take(), []);
});

test('setup asks to step back until both elbows and wrists are visible', () => {
  const input = new MotionBodyInput();
  input.start();
  input.calibrate();
  let time = 0,
    id = 0;
  const feed = (body, ms) => {
    for (const end = time + ms; time < end;) {
      time += 50;
      input.accept(
        {
          sessionId: input.sessionId,
          frameId: ++id,
          sampledAtMainMs: time,
          width: WIDTH,
          height: HEIGHT,
          body,
        },
        time,
      );
    }
  };
  feed(null, 1000);
  assert.match(input.reason, /腰から上/);
  feed(syntheticBody({ hideWrists: true }), 3000);
  assert.equal(input.state, 'CALIBRATING');
  assert.match(input.reason, /ひじと手首/);
  feed(syntheticBody(), 3000);
  assert.equal(input.state, 'ACTIVE');
  assert.ok(Math.abs(input.calibration.armLength.left - 0.57) < 0.02);
});

test('jittery recognition while standing still produces no movement or actions', () => {
  const d = bodyDriver(20);
  let seed = 7,
    moved = 0;
  const start = d.time;
  while (d.time - start < 6000) {
    d.frame(syntheticBody({ ...bent, jitter: 1, seed: seed++ }));
    if (d.intent.forward || d.intent.turn) moved++;
  }
  assert.equal(moved, 0);
  assert.deepEqual(d.take(), []);
});

test('whole-body pet hold keeps still while petting; walking or a clear turn cancels it', () => {
  const hold = new MotionPetHold();
  const intent = (forward, turn, at) => ({
    active: true,
    forward,
    turn,
    running: false,
    sessionId: 3,
    sampledAtMainMs: at,
  });
  hold.begin(3, 0, null);
  assert.deepEqual(hold.filter(intent(0, 0, 20), null, true, 20), intent(0, 0, 20));
  const filtered = hold.filter(intent(1, 0, 40), null, true, 40);
  assert.equal(filtered.forward, 0, 'a single walking sample is held');
  assert.equal(hold.filter(intent(1, 0, 100), null, true, 100).forward, 0);
  assert.equal(hold.filter(intent(1, 0, 130), null, true, 130).forward, 1);
  assert.equal(hold.active, false);
  hold.begin(3, 200, null);
  hold.filter(intent(0, 0.2, 220), null, true, 220);
  assert.equal(hold.active, true, 'a small turn keeps petting');
  hold.filter(intent(0, -0.6, 240), null, true, 240);
  assert.equal(hold.filter(intent(0, -0.6, 330), null, true, 330).turn, -0.6);
  hold.begin(3, 400, null);
  hold.filter(intent(0, 0, 420), null, true, 420);
  hold.filter(intent(0, 0, 440), null, false, 440);
  assert.equal(hold.active, false, 'finishing the pet releases the hold');
});

// Grab: to pick up a stone or take meat, put the hand forward open (パー)
// and close it (グー).
const reachedOut = { swing: 55, elbow: 120 };
const grabPose = (right, hand, left = { elbow: 90 }, leftHand = null) =>
  syntheticBody({ left, right, hands: { left: leftHand, right: hand } });

test('an open hand held out and closed grabs, once each time it is shown open again', () => {
  const d = bodyDriver(15);
  d.hold(grabPose({ elbow: 90 }, 'fist'), 600);
  // Out in front at an ordinary pace, opening on the way.
  for (let i = 1; i <= 8; i++)
    d.frame(grabPose({ swing: (55 * i) / 8, elbow: 90 + (30 * i) / 8 }, i < 3 ? 'fist' : 'open'));
  d.hold(grabPose(reachedOut, 'open'), 300);
  assert.deepEqual(d.take(), [], 'an open hand held out does nothing yet');
  assert.equal(d.input.candidate, 'grab', 'the つかむ icon charges');
  // The fingers close: half open for a picture, then a fist.
  d.frame(grabPose(reachedOut, 'half'));
  d.frame(grabPose(reachedOut, 'fist'));
  assert.deepEqual(d.take(), ['grab']);
  d.hold(grabPose(reachedOut, 'fist'), 1000);
  assert.deepEqual(d.take(), [], 'a fist kept closed grabs once');
  d.hold(grabPose(reachedOut, 'open'), 300);
  d.hold(grabPose(reachedOut, 'fist'), 300);
  assert.deepEqual(d.take(), ['grab'], 'opened and closed again');
  // At the guard, the fists at the chest, too: the hand is in front of the body.
  d.hold(grabPose({ elbow: 70 }, 'fist'), 800);
  d.hold(grabPose({ elbow: 70 }, 'open'), 300);
  d.hold(grabPose({ elbow: 70 }, 'fist'), 300);
  assert.deepEqual(d.take(), ['grab'], 'at the guard');
});

test('both hands closing together grab once; a half-open hand needs two readings', () => {
  let d = bodyDriver(15);
  d.hold(grabPose(reachedOut, 'fist', reachedOut, 'fist'), 800);
  assert.deepEqual(d.take(), ['jump'], 'both arms raised at once from the start: the arm jump');
  d.hold(grabPose(reachedOut, 'open', reachedOut, 'open'), 400);
  d.hold(grabPose(reachedOut, 'fist', reachedOut, 'fist'), 600);
  assert.deepEqual(d.take(), ['grab'], 'both hands');
  // A flat hand toward the camera can read half open: read so twice, steady, it grabs...
  d = bodyDriver(15);
  d.hold(grabPose(reachedOut, 'half'), 200);
  d.hold(grabPose(reachedOut, 'fist'), 300);
  assert.deepEqual(d.take(), ['grab'], 'half open, twice');
  // A single half-open reading is insufficient.
  d = bodyDriver(15);
  d.hold(grabPose(reachedOut, 'fist'), 600);
  d.frame(grabPose(reachedOut, 'half'));
  d.hold(grabPose(reachedOut, 'fist'), 300);
  assert.deepEqual(d.take(), [], 'half open, once');
});

test('an open hand at the side, dropped before it closes, or closed while walking never grabs', () => {
  // Hanging at the side.
  let d = bodyDriver(15);
  d.hold(grabPose({ elbow: 170 }, 'open'), 400);
  d.hold(grabPose({ elbow: 170 }, 'fist'), 400);
  assert.deepEqual(d.take(), [], 'at the side');
  // Shown open in front, then closed only once it is down by the side.
  d = bodyDriver(15);
  d.hold(grabPose(reachedOut, 'open'), 300);
  for (let i = 1; i <= 4; i++)
    d.frame(grabPose({ swing: 55 - (55 * i) / 4, elbow: 120 + (50 * i) / 4 }, null));
  d.hold(grabPose({ elbow: 170 }, 'fist'), 400);
  assert.deepEqual(d.take(), [], 'dropped first');
  // Closed after more than a second.
  d = bodyDriver(15);
  d.hold(grabPose(reachedOut, 'open'), 300);
  d.hold(grabPose(reachedOut, null), 1100);
  d.hold(grabPose(reachedOut, 'fist'), 300);
  assert.deepEqual(d.take(), [], 'too late');
  // Walking: hands opening and closing with the swings.
  d = bodyDriver(15);
  const start = d.time;
  let walked = 0;
  while (d.time - start < 4500) {
    const t = d.time - start;
    const shape = t < 1500 ? null : Math.floor(t / 300) % 2 ? 'open' : 'fist';
    d.frame(swingPose(t, { hands: { left: shape, right: shape } }));
    if (t > 1500 && d.intent.forward) walked++;
  }
  assert.ok(walked > 30, 'walking all along');
  assert.deepEqual(d.take(), [], 'walking');
});

test('a hand that strokes, or that has just attacked, does not grab as it closes', () => {
  // The hand closes at the end of the stroke.
  let d = bodyDriver(15);
  const stroking = (k, hand) =>
    syntheticBody({ right: { swing: 55, elbow: 160, lateral: 0.12 * k }, hands: { right: hand } });
  let start = d.time;
  while (d.time - start < 2200)
    d.frame(stroking(Math.sin((2 * Math.PI * (d.time - start)) / 1000), 'open'));
  d.hold(stroking(0, 'open'), 200);
  d.hold(stroking(0, 'fist'), 600);
  assert.deepEqual(d.take(), ['interact'], 'a pet, no grab');
  // Shown open again a second after the last stroke, it grabs.
  d.hold(stroking(0, 'open'), 1200);
  d.hold(stroking(0, 'fist'), 300);
  assert.deepEqual(d.take(), ['grab'], 'later');
  // A punch from the guard; the fist comes back read open and closes at the guard.
  const guardPose = { left: { elbow: 70 }, right: { elbow: 70 } };
  const guardBody = syntheticBody(guardPose);
  const thrown = (right, hand) =>
    atGuardDepth(
      syntheticBody({ ...guardPose, right, hands: { left: 'fist', right: hand } }),
      guardBody,
      'right',
    );
  d = bodyDriver(15);
  d.hold(thrown({ elbow: 70 }, 'fist'), 600);
  d.frame(thrown({ swing: 35, elbow: 90 }, 'fist'));
  d.frame(thrown({ swing: 70, elbow: 120 }, 'fist'));
  d.hold(thrown({ swing: 70, elbow: 120 }, 'fist'), 200);
  d.hold(thrown({ elbow: 70 }, 'open'), 200);
  d.hold(thrown({ elbow: 70 }, 'fist'), 400);
  assert.deepEqual(d.take(), ['attack'], 'the attack only');
});

test('a hand reached out quickly and held open grabs as it closes, never attacks; a blurred punch still attacks', () => {
  // From the guard with fists, the right hand goes out quickly like a punch, read open on the
  // way (moving fast, so only a blur to the fingers), then held out plainly open, then closed.
  const guardPose = { left: { elbow: 70 }, right: { elbow: 70 } };
  const guardBody = syntheticBody(guardPose);
  const pose = (right, hand) =>
    atGuardDepth(
      syntheticBody({ ...guardPose, right, hands: { left: 'fist', right: hand } }),
      guardBody,
      'right',
    );
  let d = bodyDriver(15);
  d.hold(pose({ elbow: 70 }, 'fist'), 600);
  d.frame(pose({ swing: 35, elbow: 90 }, 'open'));
  d.frame(pose({ swing: 70, elbow: 120 }, 'open'));
  d.hold(pose({ swing: 70, elbow: 120 }, 'open'), 200);
  d.hold(pose({ swing: 70, elbow: 120 }, 'fist'), 1000);
  assert.deepEqual(d.take(), ['grab'], 'a grab, no attack');
  // The blurred fist reads half open twice as it slows at the top
  // of its throw, then nothing. It is still an attack, after the wait.
  d = bodyDriver(15);
  d.hold(pose({ elbow: 70 }, 'fist'), 600);
  d.frame(pose({ swing: 35, elbow: 90 }, 'open'));
  d.frame(pose({ swing: 70, elbow: 120 }, 'open'));
  d.frame(pose({ swing: 70, elbow: 120 }, 'half'));
  d.frame(pose({ swing: 70, elbow: 120 }, 'half'));
  d.hold(pose({ swing: 70, elbow: 120 }, null), 600);
  assert.deepEqual(d.take(), ['attack'], 'the blurred punch');
});

test('a walk or a run stops within 0.4 s of the arms resting in the middle of their swing', () => {
  // The walk clip of 2026-11-30: the arms came to rest at 8.16 s, the walk ended at 8.93 s.
  for (const [label, hz] of [
    ['walking', 0.9],
    ['running', 1.9],
  ])
    for (const rate of [10, 15, 20]) {
      const d = bodyDriver(rate);
      const start = d.time;
      d.hold((t) => swingPose(t - start, { hz }), 3000);
      assert.ok(d.intent.forward > 0, `${label} at ${rate} Hz`);
      if (label === 'running') assert.ok(d.input.running, 'running');
      const rest = d.time;
      let stoppedAt = null,
        seed = 5;
      while (d.time - rest < 1500) {
        // The walking form at rest: elbows bent, both arms level, a little recognition jitter.
        d.frame(syntheticBody({ ...bent, jitter: 2, seed: seed++ }));
        if (stoppedAt === null && d.intent.forward === 0) stoppedAt = d.time - rest;
      }
      assert.ok(
        stoppedAt !== null && stoppedAt <= 400,
        `${label} at ${rate} Hz: stopped after ${stoppedAt} ms`,
      );
    }
  // Frozen at the far end of a swing instead, the walk stops within about three quarters of a
  // stroke's time (it waited a whole stroke's time, at least 0.4 s, before).
  const d = bodyDriver(15);
  const start = d.time;
  const hz = 0.9;
  d.hold((t) => swingPose(t - start, { hz }), 3000);
  // Wait for the next far end of the swing, then hold it.
  while (Math.abs(Math.cos((2 * Math.PI * hz * (d.time - start)) / 1000)) > 0.1)
    d.frame(swingPose(d.time - start, { hz }));
  const frozen = swingPose(d.time - start, { hz });
  const rest = d.time;
  let stoppedAt = null;
  while (d.time - rest < 1500) {
    d.frame(frozen);
    if (stoppedAt === null && d.intent.forward === 0) stoppedAt = d.time - rest;
  }
  assert.ok(stoppedAt !== null && stoppedAt <= 700, `frozen at the end: ${stoppedAt} ms`);
});
