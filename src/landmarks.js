// Turns raw detections into one point per frame. Shared by the worker and the main-thread fallback.
// x is mirrored (grows toward the player's own right).
export function faceSample(result, w, h, ms) {
  const found = result.detections;
  if (!found.length) return null;
  // Several people in view: follow the biggest face, i.e. whoever sits closest.
  const d = found.reduce((a, b) => (b.boundingBox.width > a.boundingBox.width ? b : a));
  const k = d.keypoints, use = k.length >= 6 ? [k[0], k[1], k[4], k[5]] : k;
  const x = use.reduce((a, p) => a + p.x, 0) / use.length, y = use.reduce((a, p) => a + p.y, 0) / use.length;
  return { x: (1 - x) * w, y: y * h, size: d.boundingBox.width, t: ms / 1000, w, h };
}
function palmSample(l, w, h, ms) {
  const palm = [0, 5, 9, 13, 17].map((i) => l[i]);
  const x = palm.reduce((a, p) => a + p.x, 0) / 5, y = palm.reduce((a, p) => a + p.y, 0) / 5;
  // Palm length or width, whichever is less foreshortened right now.
  const len = Math.hypot((l[0].x - l[9].x) * w, (l[0].y - l[9].y) * h);
  const wide = Math.hypot((l[5].x - l[17].x) * w, (l[5].y - l[17].y) * h) * 1.35;
  return { x: (1 - x) * w, y: y * h, size: Math.max(len, wide), t: ms / 1000, w, h };
}
export const handSample = (result, w, h, ms) => (result.landmarks[0] ? palmSample(result.landmarks[0], w, h, ms) : null);
export function handsSample(result, w, h, ms) {
  const hands = [];
  // Now and then one hand is reported twice; keep one of them.
  const names = result.handedness || result.handednesses || [];
  for (const s of result.landmarks.map((l, i) => ({ ...palmSample(l, w, h, ms), label: names[i]?.[0]?.categoryName }))) if (!hands.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < s.size * 0.5)) hands.push(s);
  return hands.length ? { hands, t: ms / 1000, w, h } : null;
}
export async function makeModel(lib, files, base, mode, prefer = 'GPU') {
  const make = (delegate) => mode === 'face'
    ? lib.FaceDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + 'models/blaze_face_short_range.tflite', delegate },
        runningMode: 'VIDEO', minDetectionConfidence: 0.5 })
    : lib.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + 'models/hand_landmarker.task', delegate },
        runningMode: 'VIDEO', numHands: mode === 'hands' ? 2 : 1, minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.35 });
  const model = await make(prefer).catch(() => make(prefer === 'GPU' ? 'CPU' : 'GPU'));
  const read = { face: faceSample, hand: handSample, hands: handsSample }[mode];
  return (image, w, h, ms) => read(model.detectForVideo(image, ms), w, h, ms);
}
