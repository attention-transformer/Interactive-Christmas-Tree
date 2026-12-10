const fingers = [5, 9, 13, 17];

function delta(from, to) {
  return { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
}

function length(vector) {
  return Math.hypot(vector.x, vector.y, vector.z);
}

function jointCosine(first, second) {
  return (first.x * second.x + first.y * second.y + first.z * second.z) / (length(first) * length(second));
}

function projectedLength(vector) {
  return Math.hypot(vector.x, vector.y);
}

export function openPalmPose(landmarks, aspect) {
  if (!Array.isArray(landmarks) || landmarks.length !== 21 || !Number.isFinite(aspect) || aspect <= 0) return null;
  const points = [];
  for (const point of landmarks) {
    if (!point || ![point.x, point.y, point.z].every(Number.isFinite)) return null;
    // Include the wrist and every fingertip. An edge crop is too ambiguous for fallback.
    if (point.x < .012 || point.x > .988 || point.y < .012 || point.y > .988) return null;
    points.push({ x: point.x * aspect, y: point.y, z: point.z * aspect });
  }

  const wrist = points[0];
  const axis = delta(wrist, points[9]);
  const height = projectedLength(axis);
  const width = delta(points[17], points[5]);
  const palmWidth = projectedLength(width);
  // A thin or almost edge-on palm does not give enough visible separation.
  if (height < .045 || palmWidth < height * .38) return null;
  if (Math.abs(axis.x * width.y - axis.y * width.x) < height * palmWidth * .48) return null;

  const forwardX = axis.x / height;
  const forwardY = axis.y / height;
  const palmSize = length(axis);
  for (const base of fingers) {
    const [mcp, pip, dip, tip] = points.slice(base, base + 4);
    const segments = [delta(mcp, pip), delta(pip, dip), delta(dip, tip)];
    if (segments.some((segment) => {
      const ratio = length(segment) / palmSize;
      return ratio < .045 || ratio > .9;
    })) return null;
    if (jointCosine(segments[0], segments[1]) < .70 || jointCosine(segments[1], segments[2]) < .63) return null;
    const extension = delta(mcp, tip);
    if (extension.x * forwardX + extension.y * forwardY < height * (base === 17 ? .32 : .40)) return null;
    if (length(delta(wrist, tip)) - length(delta(wrist, pip)) < palmSize * .16) return null;
  }

  for (const base of fingers.slice(1)) {
    if (projectedLength(delta(points[base - 1], points[base + 3])) < height * .10) return null;
  }
  const thumbSpread = delta(points[5], points[4]);
  if (projectedLength(thumbSpread) < height * .42) return null;
  if ((thumbSpread.x * width.x + thumbSpread.y * width.y) / palmWidth < height * .12) return null;
  if (!(jointCosine(delta(points[2], points[3]), delta(points[3], points[4])) >= .30)) return null;

  // Only this compact position and orientation summary is needed across frames.
  return { x: (wrist.x + points[9].x) / 2, y: (wrist.y + points[9].y) / 2, height, forwardX, forwardY };
}

export function palmStayedStill(anchor, pose) {
  const movement = Math.hypot(anchor.x - pose.x, anchor.y - pose.y);
  const rotation = anchor.forwardX * pose.forwardX + anchor.forwardY * pose.forwardY;
  const scale = pose.height / anchor.height;
  return movement <= anchor.height * .27 && rotation >= .94 && scale >= .8 && scale <= 1.25;
}
