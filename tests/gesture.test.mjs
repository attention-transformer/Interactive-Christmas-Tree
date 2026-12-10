import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGestureGate, readGesture } from '../public/gesture.mjs';

test('accepts supported MediaPipe categories above the confidence threshold', () => {
  const result = (categoryName, score) => ({ gestures: [[{ categoryName, score }]] });
  assert.equal(readGesture(result('Open_Palm', .9)), 'Open_Palm');
  assert.equal(readGesture(result('Closed_Fist', .8)), 'Closed_Fist');
  assert.equal(readGesture(result('Open_Palm', .7)), null);
  assert.equal(readGesture(result('Victory', .99)), null);
  assert.equal(readGesture({ gestures: [] }), null);
  assert.equal(readGesture({ gestures: [[], []] }), null);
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
    assert.equal(gate.sample('Open_Palm', 600), null);
    for (let time = 650; time < 1000; time += 50) {
      assert.equal(gate.sample('Open_Palm', time), null);
    }
    assert.equal(gate.sample('Open_Palm', 1000), 'Open_Palm');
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
