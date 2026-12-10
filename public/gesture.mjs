export function readGesture(result) {
  if (result?.gestures?.length !== 1) return null;
  const category = result.gestures[0]?.[0];
  if (!category || !Number.isFinite(category.score) || category.score < .75) return null;
  if (category.categoryName === 'Open_Palm' || category.categoryName === 'Closed_Fist') {
    return category.categoryName;
  }
  return null;
}

export function createGestureGate() {
  const holdMs = 400;
  const cooldownMs = 900;
  const maxSampleGapMs = 180;
  let candidate = null;
  let since = 0;
  let previousTime = -Infinity;
  let emitted = false;
  let nextAllowed = -Infinity;

  return {
    sample(gesture, now) {
      if (gesture !== candidate || now - previousTime > maxSampleGapMs) {
        candidate = gesture;
        since = now;
        emitted = false;
      }
      previousTime = now;
      if (!candidate || emitted || now - since < holdMs || now < nextAllowed) return null;
      emitted = true;
      nextAllowed = now + cooldownMs;
      return candidate;
    },
    defer(now) {
      candidate = null;
      nextAllowed = now + cooldownMs;
    },
  };
}
