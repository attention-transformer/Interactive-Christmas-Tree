import { createGestureGate, readGesture } from './gesture.mjs';

export async function loadRecognizer() {
  const base = '/vendor/mediapipe/';
  const { FilesetResolver, GestureRecognizer } = await import(base + 'vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(base + 'wasm');
  return GestureRecognizer.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + 'gesture_recognizer.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: .6,
    minHandPresenceConfidence: .65,
    minTrackingConfidence: .6,
  });
}

export function createCamera({ video, report, showGesture, changeMode }) {
  let session = null;
  const gate = createGestureGate();

  function release(current) {
    cancelAnimationFrame(current.frame);
    current.stream?.getTracks().forEach((track) => track.stop());
    video.pause();
    video.srcObject = null;
    current.recognizer?.close();
  }

  function stop(state = 'off', detail = '') {
    const current = session;
    session = null;
    if (current) release(current);
    gate.reset();
    report(state, detail);
  }

  function run(current) {
    if (current !== session) return;
    const now = performance.now();
    if (now - current.lastCheck >= 65 && video.readyState >= 2 && video.videoWidth && video.currentTime !== current.lastFrame) {
      current.lastCheck = now;
      current.lastFrame = video.currentTime;
      try {
        const result = current.recognizer.recognizeForVideo(video, now);
        const reading = readGesture(result, video.videoWidth / video.videoHeight);
        const gesture = reading.gesture ?? (reading.palmPose ? 'Open_Palm' : null);
        const confirmed = gate.sample(reading, now);
        if (!current.hasProcessedFrame) {
          current.hasProcessedFrame = true;
          report('active');
        }
        if (gesture !== current.confirmation?.gesture) current.confirmation = null;
        if (confirmed) {
          current.confirmation = confirmed;
          changeMode(confirmed.gesture === 'Open_Palm' ? 'nebula' : 'tree');
        }
        showGesture({
          ...reading,
          gesture,
          source: current.confirmation?.source,
          state: current.confirmation ? 'confirmed' : reading.state,
        });
      } catch {
        stop('model-error', '手势识别已中断，相机已关闭。仍可使用按钮或键盘。');
        return;
      }
    } else if (now - Math.max(current.lastCheck, current.readyAt) > 1600) {
      current.confirmation = null;
      showGesture({ state: 'stalled' });
    }
    current.frame = requestAnimationFrame(() => run(current));
  }

  async function start() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      stop('unavailable', '相机需要 localhost 或 HTTPS，并且浏览器须支持摄像头。');
      return;
    }
    const current = { frame: 0, lastFrame: -1, lastCheck: -Infinity };
    session = current;
    report('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      if (current !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      current.stream = stream;
      stream.getVideoTracks().forEach((track) => track.addEventListener('ended', () => {
        if (current === session) stop('unavailable', '相机连接已断开，仍可使用按钮或键盘。');
      }, { once: true }));
      video.srcObject = stream;
      report('starting');
      showGesture({ state: 'waiting-frame' });
      await video.play();
    } catch (error) {
      if (current !== session) return;
      if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
        stop('denied', '相机权限被拒绝。可在浏览器地址栏调整权限，也可继续用按钮或键盘。');
      } else {
        stop('unavailable', '无法使用相机。请检查设备是否连接或被其他应用占用。');
      }
      return;
    }
    if (current !== session) return;
    report('loading');
    showGesture({ state: 'loading' });
    let timeout;
    let expired = false;
    const model = loadRecognizer().then((recognizer) => {
      if (current !== session || expired) {
        recognizer.close();
        return null;
      }
      current.recognizer = recognizer;
      return recognizer;
    });
    try {
      await Promise.race([
        model,
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            expired = true;
            reject(new Error('Model timed out'));
          }, 20000);
        }),
      ]);
      if (current !== session) return;
      current.readyAt = performance.now();
      report('starting');
      showGesture({ state: 'waiting-frame' });
      current.frame = requestAnimationFrame(() => run(current));
    } catch {
      if (current === session) stop('model-error', '手势模型加载失败，相机已关闭。仍可使用按钮或键盘。');
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    toggle() {
      if (session) stop();
      else void start();
    },
    stop,
    manualOverride() {
      gate.defer(performance.now());
      if (session) session.confirmation = null;
    },
  };
}
