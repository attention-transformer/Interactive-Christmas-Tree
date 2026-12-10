import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createGestureGate, readGesture } from '../public/gesture.mjs';

const open = JSON.parse(readFileSync(new URL('./fixtures/synthetic-open-palm.json', import.meta.url)));
const aspect = 4 / 3;
const reading = (points, label = 'Open_Palm', score = .52, ratio = aspect) =>
  readGesture({ landmarks: [points], gestures: [[{ categoryName: label, score }]] }, ratio);

function rotate(points, radians, ratio = aspect, mirror = false) {
  return points.map(({ x, y, z }) => {
    const horizontal = (x - .5) * aspect * (mirror ? -1 : 1);
    const vertical = y - .5;
    return {
      x: .5 + (horizontal * Math.cos(radians) - vertical * Math.sin(radians)) / ratio,
      y: .5 + horizontal * Math.sin(radians) + vertical * Math.cos(radians),
      z: z * aspect / ratio,
    };
  });
}

function curl(points, fingers) {
  return points.map((point, index) => {
    const base = fingers.find((joint) => index > joint && index <= joint + 3);
    if (!base) return point;
    const offset = index - base;
    const knuckle = points[base];
    return { x: knuckle.x + .01 * offset, y: knuckle.y - .045 + .025 * (offset - 1), z: -.05 * offset };
  });
}

test('low model scores and unknown labels can use a clear 21-point open palm', () => {
  for (const score of [.4, .52, .64]) {
    const detection = reading(open, 'Open_Palm', score);
    assert.equal(detection.state, 'geometry');
    assert.equal(detection.score, score);
    assert.ok(detection.palmPose);
  }
  assert.equal(reading(open, 'None', .92).state, 'geometry');
});

test('geometry is invariant to mirroring, in-plane rotation and video aspect', () => {
  for (const ratio of [9 / 16, 4 / 3, 16 / 9]) {
    for (const angle of [-.6, .5, 1.4]) {
      assert.equal(reading(rotate(open, angle, ratio, true), 'Open_Palm', .52, ratio).state, 'geometry');
    }
  }
});

test('closed fingers, scissors, a tucked thumb, invalid or clipped points cannot pass', () => {
  const missing = open.slice(0, 20);
  const invalid = open.map((point, index) => index === 12 ? { ...point, z: NaN } : point);
  const clipped = open.map((point, index) => index === 12 ? { ...point, y: .002 } : point);
  const overlapping = open.map((point, index) => index === 16 ? open[12] : point);
  const tuckedThumb = open.map((point, index) => index === 4 ? { x: .47, y: .63, z: -.02 } : point);
  for (const points of [curl(open, [5, 9, 13, 17]), curl(open, [13, 17]), tuckedThumb, missing, invalid, clipped, overlapping]) {
    const detection = reading(points);
    assert.equal(detection.state, 'uncertain');
    assert.equal(detection.palmPose, undefined);
  }
});

test('multiple hands and high-confidence contradictory labels take priority', () => {
  const twoHands = readGesture({ landmarks: [open, open], gestures: [[{ categoryName: 'Open_Palm', score: .52 }]] }, aspect);
  assert.equal(twoHands.state, 'multiple');
  const fist = reading(open, 'Closed_Fist', .95);
  assert.equal(fist.state, 'recognized');
  assert.equal(fist.gesture, 'Closed_Fist');
  assert.equal(fist.palmPose, undefined);
  assert.equal(reading(open, 'Victory', .93).palmPose, undefined);
  assert.equal(reading([{ x: .5, y: .5, z: 0 }], 'Open_Palm', .92).gesture, 'Open_Palm');
});

test('a weak conflicting category can only be overridden by a clear palm shape', () => {
  assert.equal(reading(open, 'Closed_Fist', .64).state, 'geometry');
  assert.equal(reading(open, 'Victory', .52).state, 'geometry');
  assert.equal(reading(curl(open, [5, 9, 13, 17]), 'Closed_Fist', .64).state, 'uncertain');
  assert.equal(reading(curl(open, [13, 17]), 'Victory', .52).palmPose, undefined);
});

test('fallback confirms one stable hold after 900ms and at least five samples', () => {
  const gate = createGestureGate();
  const palm = reading(open);
  for (const time of [0, 300, 600, 899]) assert.equal(gate.sample(palm, time), null);
  assert.deepEqual(gate.sample(palm, 900), { gesture: 'Open_Palm', source: 'geometry' });
  assert.equal(gate.sample(palm, 1100), null);
  const sparse = createGestureGate();
  for (const time of [0, 450, 900, 1100]) assert.equal(sparse.sample(palm, time), null);
  assert.deepEqual(sparse.sample(palm, 1200), { gesture: 'Open_Palm', source: 'geometry' });
});

test('a weak frame, movement or interrupted camera frames break a geometry hold', () => {
  const palm = reading(open);
  const shifted = reading(open.map((p) => ({ ...p, x: p.x + .12 })));
  const rotated = reading(rotate(open, .72));
  const wave = createGestureGate();
  for (let time = 0; time <= 2400; time += 100) {
    assert.equal(wave.sample([palm, shifted, rotated][Math.floor(time / 100) % 3], time), null);
  }
  for (const outage of [null, reading(curl(open, [13, 17]))]) {
    const gate = createGestureGate();
    for (const time of [0, 200, 400, 600]) assert.equal(gate.sample(palm, time), null);
    if (outage) assert.equal(gate.sample(outage, 750), null);
    const restart = outage ? 800 : 1200;
    for (const elapsed of [0, 200, 400, 600, 899]) assert.equal(gate.sample(palm, restart + elapsed), null);
    assert.deepEqual(gate.sample(palm, restart + 900), { gesture: 'Open_Palm', source: 'geometry' });
  }
});

test('repeated side-to-side waving within the starting region cannot confirm', () => {
  const gate = createGestureGate();
  const left = reading(open.map((p) => ({ ...p, x: p.x - .032 })));
  const right = reading(open.map((p) => ({ ...p, x: p.x + .032 })));
  assert.equal(gate.sample(reading(open), 0), null);
  for (let sample = 1; sample <= 16; sample++) {
    assert.equal(gate.sample(sample % 2 ? left : right, sample * 100), null);
  }
});

test('alternating tentative scores can support geometry without making model confirmation fast', () => {
  const gate = createGestureGate();
  for (const time of [0, 150, 300, 450, 600, 750, 899]) {
    const score = time % 300 === 0 ? .64 : .66;
    assert.equal(gate.sample(reading(open, 'Open_Palm', score), time), null);
  }
  assert.deepEqual(gate.sample(reading(open), 900), { gesture: 'Open_Palm', source: 'geometry' });
});
