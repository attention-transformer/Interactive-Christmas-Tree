import { openPalmPose, palmStayedStill } from './palm.mjs';

export function readGesture(result, aspect = 1) {
  const hands = Math.max(result?.landmarks?.length ?? 0, result?.gestures?.length ?? 0);
  if (hands === 0) return { state: 'no-hand' };
  if (hands > 1) return { state: 'multiple' };

  const category = result.gestures?.[0]?.[0];
  const label = category?.categoryName;
  const hasScore = Number.isFinite(category?.score);
  const score = hasScore ? category.score : 0;
  const details = hasScore ? { modelLabel: label, score } : {};
  const isTarget = label === 'Open_Palm' || label === 'Closed_Fist';
  // A confident named gesture takes priority. "None" carries no pose evidence.
  const compatible = !label || label === 'None' || label === 'Open_Palm' || score < .75;
  const palmPose = compatible ? openPalmPose(result.landmarks?.[0], aspect) : null;
  if (isTarget && score >= .75) return { state: 'recognized', gesture: label, ...details, ...(palmPose && { palmPose }) };
  if (label === 'Open_Palm' && score >= .65) return { state: 'tentative', gesture: label, ...details, ...(palmPose && { palmPose }) };
  if (palmPose) return { state: 'geometry', palmPose, ...details };
  return { state: isTarget && hasScore ? 'uncertain' : 'other', ...details };
}

export function createGestureGate() {
  const confidentHoldMs = 400;
  const tentativeHoldMs = 650;
  const geometryHoldMs = 900;
  const cooldownMs = 900;
  const maxSampleGapMs = 500;
  let candidate = null;
  let previousTime = -Infinity;
  let emitted = false;
  let nextAllowed = -Infinity;
  let model = null;
  let geometry = null;

  return {
    sample({ gesture, state, palmPose }, now) {
      const target = gesture ?? (palmPose ? 'Open_Palm' : null);
      if (target !== candidate || now - previousTime > maxSampleGapMs) {
        candidate = target;
        model = null;
        geometry = null;
        emitted = false;
      }
      previousTime = now;
      if (!candidate || emitted) return null;

      let modelReady = false;
      if (gesture) {
        model ??= { since: now, matches: 0, confident: 0 };
        model.matches++;
        if (state === 'recognized') model.confident++;
        const elapsed = now - model.since;
        const confident = elapsed >= confidentHoldMs && model.matches >= 3 && model.confident >= 2 && state === 'recognized';
        const tentative = elapsed >= tentativeHoldMs && model.matches >= 4;
        modelReady = confident || tentative;
      } else {
        model = null;
      }

      let geometryReady = false;
      if (palmPose) {
        if (!geometry || !palmStayedStill(geometry.anchor, palmPose) || !palmStayedStill(geometry.previous, palmPose)) {
          geometry = { since: now, matches: 0, anchor: palmPose, previous: palmPose };
        }
        geometry.previous = palmPose;
        geometry.matches++;
        geometryReady = geometry.matches >= 5 && now - geometry.since >= geometryHoldMs;
      } else {
        geometry = null;
      }

      if ((!modelReady && !geometryReady) || now < nextAllowed) return null;
      emitted = true;
      nextAllowed = now + cooldownMs;
      return { gesture: candidate, source: modelReady ? 'model' : 'geometry' };
    },
    defer(now) {
      candidate = null;
      nextAllowed = now + cooldownMs;
    },
    reset() {
      candidate = null;
      previousTime = -Infinity;
      nextAllowed = -Infinity;
    },
  };
}
