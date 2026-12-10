import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGestureGate as createGate, readGesture } from '../public/gesture.mjs';

function createGestureGate() {
  const gate = createGate();
  return {
    defer: gate.defer,
    sample(gesture, now, tentative = false) {
      const reading = gesture ? { gesture, state: tentative ? 'tentative' : 'recognized' } : {};
      return gate.sample(reading, now)?.gesture ?? null;
    },
  };
}

test('distinguishes confident, tentative and weak categories in MediaPipe output', () => {
  const result = (categoryName, score) => ({ gestures: [[{ categoryName, score }]] });
  assert.deepEqual(readGesture(result('Open_Palm', .9)), { state: 'recognized', gesture: 'Open_Palm', modelLabel: 'Open_Palm', score: .9 });
  assert.deepEqual(readGesture(result('Closed_Fist', .8)), { state: 'recognized', gesture: 'Closed_Fist', modelLabel: 'Closed_Fist', score: .8 });
  assert.deepEqual(readGesture(result('Open_Palm', .675)), { state: 'tentative', gesture: 'Open_Palm', modelLabel: 'Open_Palm', score: .675 });
  assert.deepEqual(readGesture(result('Open_Palm', .52)), { state: 'uncertain', modelLabel: 'Open_Palm', score: .52 });
  assert.deepEqual(readGesture(result('Closed_Fist', .70)), { state: 'uncertain', modelLabel: 'Closed_Fist', score: .70 });
  assert.deepEqual(readGesture(result('Victory', .99)), { state: 'other', modelLabel: 'Victory', score: .99 });
  assert.deepEqual(readGesture({ gestures: [] }), { state: 'no-hand' });
  assert.deepEqual(readGesture({ gestures: [[], []] }), { state: 'multiple' });
  assert.deepEqual(readGesture({ ...result('Open_Palm', .9), landmarks: [[], []] }), { state: 'multiple' });
  assert.deepEqual(readGesture({ gestures: [], landmarks: [[]] }), { state: 'other' });
});

test('requires a stable hold and emits each held gesture once', () => {
  const gate = createGestureGate();
  for (let time = 0; time < 400; time += 50) {
    assert.equal(gate.sample('Open_Palm', time), null);
  }
  assert.equal(gate.sample('Open_Palm', 400), 'Open_Palm');
  for (let time = 450; time <= 1600; time += 50) {
    assert.equal(gate.sample('Open_Palm', time), null);
  }
});

test('blocks a quick opposite gesture but accepts a sustained fist after cooldown', () => {
  const gate = createGestureGate();
  for (let time = 0; time < 400; time += 50) gate.sample('Open_Palm', time);
  assert.equal(gate.sample('Open_Palm', 400), 'Open_Palm');
  for (let time = 450; time < 1300; time += 50) {
    assert.equal(gate.sample('Closed_Fist', time), null);
  }
  assert.equal(gate.sample('Closed_Fist', 1300), 'Closed_Fist');
});

test('jitter, missing hands and long gaps break an unfinished hold', () => {
  for (const interruption of ['Closed_Fist', null, 'gap']) {
    const gate = createGestureGate();
    for (let time = 0; time <= 350; time += 50) gate.sample('Open_Palm', time);
    if (interruption !== 'gap') gate.sample(interruption, 400);
    const restart = interruption === 'gap' ? 950 : 600;
    assert.equal(gate.sample('Open_Palm', restart), null);
    for (let time = restart + 50; time < restart + 400; time += 50) {
      assert.equal(gate.sample('Open_Palm', time), null);
    }
    assert.equal(gate.sample('Open_Palm', restart + 400), 'Open_Palm');
  }
});

test('manual input clears the current hold and temporarily overrides the camera', () => {
  const gate = createGestureGate();
  for (let time = 0; time <= 350; time += 50) gate.sample('Open_Palm', time);
  gate.defer(400);
  for (let time = 450; time < 1300; time += 50) {
    assert.equal(gate.sample('Open_Palm', time), null);
  }
  assert.equal(gate.sample('Open_Palm', 1300), 'Open_Palm');
});

test('stable classified video frames still fire under uneven or slow CPU inference', () => {
  for (const gesture of ['Open_Palm', 'Closed_Fist']) {
    const gate = createGestureGate();
    assert.equal(gate.sample(gesture, 0), null);
    assert.equal(gate.sample(gesture, 234), null);
    assert.equal(gate.sample(gesture, 544), gesture);
    assert.equal(gate.sample(gesture, 787), null);
  }
});

test('a delayed second frame alone cannot turn a brief glimpse into a confirmed gesture', () => {
  const gate = createGestureGate();
  assert.equal(gate.sample('Open_Palm', 0), null);
  assert.equal(gate.sample('Open_Palm', 425), null);
  assert.equal(gate.sample('Open_Palm', 500), 'Open_Palm');
});

test('a long camera stall restarts the hold even when classification is unchanged', () => {
  const gate = createGestureGate();
  assert.equal(gate.sample('Open_Palm', 0), null);
  assert.equal(gate.sample('Open_Palm', 150), null);
  assert.equal(gate.sample('Open_Palm', 900), null);
  assert.equal(gate.sample('Open_Palm', 1090), null);
  assert.equal(gate.sample('Open_Palm', 1310), 'Open_Palm');
});

test('a tentative palm requires steady evidence for longer than a confident palm', () => {
  const gate = createGestureGate();
  for (const now of [0, 80, 166, 250, 327, 416, 500, 610, 649]) {
    assert.equal(gate.sample('Open_Palm', now, true), null);
  }
  assert.equal(gate.sample('Open_Palm', 650, true), 'Open_Palm');
});

test('a brief tentative frame between confident matches does not reset a clear hold', () => {
  const gate = createGestureGate();
  assert.equal(gate.sample('Open_Palm', 0), null);
  assert.equal(gate.sample('Open_Palm', 165, true), null);
  assert.equal(gate.sample('Open_Palm', 430), 'Open_Palm');
});

test('conflicting gestures and no-hand frames prevent a tentative false trigger', () => {
  const gate = createGestureGate();
  const sequence = ['Open_Palm', 'Open_Palm', null, 'Open_Palm', 'Closed_Fist',
    null, 'Open_Palm', 'Closed_Fist', 'Closed_Fist', null];
  for (const [index, gesture] of sequence.entries()) {
    assert.equal(gate.sample(gesture, index * 135, true), null);
  }
});
