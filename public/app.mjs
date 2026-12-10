import { createCamera } from './camera.mjs';
import { createScene } from './scene.mjs';

const element = (id) => document.getElementById(id);
const stage = document.querySelector('.stage');
const sceneElement = element('scene');
const scene = createScene(sceneElement);
const scatter = element('scatter');
const gather = element('gather');
const cameraButton = element('camera-button');
const cameraStatus = element('camera-status');
const cameraPill = element('camera-pill');
const cameraFeedback = element('camera-feedback');
const preview = element('camera-preview');
const gestureStatus = element('gesture-status');
const motionNote = element('motion-note');
let mode = 'tree';
let seenGesture;

function setMode(next) {
  if (mode === next) return;
  mode = next;
  const nebula = mode === 'nebula';
  stage.dataset.mode = mode;
  sceneElement.setAttribute('aria-label', nebula ? '翡翠色、暖金色与蓝色粒子散成星云' : '翡翠色和暖金色粒子聚成一棵圣诞树');
  element('scene-status').textContent = nebula ? '散开 · 星云' : '聚合 · 圣诞树';
  scatter.setAttribute('aria-pressed', String(nebula));
  gather.setAttribute('aria-pressed', String(!nebula));
  scene.setMode(mode);
}

const cameraStates = {
  off: ['相机未开启', '开启手势相机', 'idle'],
  requesting: ['等待相机许可', '取消开启相机', 'pending'],
  loading: ['正在加载手势模型', '关闭手势相机', 'pending'],
  active: ['手势识别已开启', '关闭手势相机', 'active'],
  denied: ['相机权限被拒绝', '重试手势相机', 'error'],
  unavailable: ['相机不可用', '重试手势相机', 'error'],
  'model-error': ['手势模型不可用', '重试手势相机', 'error'],
};
const camera = createCamera({
  video: element('camera-video'),
  report(state, detail) {
    const [status, button, tone] = cameraStates[state];
    cameraStatus.textContent = status;
    cameraPill.dataset.tone = tone;
    cameraButton.querySelector('span').textContent = button;
    cameraButton.setAttribute('aria-pressed', String(tone === 'active' || tone === 'pending'));
    preview.hidden = state !== 'active';
    cameraFeedback.hidden = !detail;
    cameraFeedback.textContent = detail ?? '';
  },
  showGesture(gesture) {
    if (gesture === seenGesture) return;
    seenGesture = gesture;
    gestureStatus.textContent = ({
      Open_Palm: '检测到张掌',
      Closed_Fist: '检测到握拳',
    })[gesture] ?? '等待单手手势';
  },
  changeMode: setMode,
});

function manualMode(next) {
  camera.manualOverride();
  setMode(next);
}
scatter.addEventListener('click', () => manualMode('nebula'));
gather.addEventListener('click', () => manualMode('tree'));
cameraButton.addEventListener('click', () => camera.toggle());
window.addEventListener('pagehide', () => camera.stop());
window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target instanceof Element && event.target.closest('input, select, textarea, [contenteditable="true"]')) return;
  if (event.key === 'ArrowRight') manualMode('nebula');
  else if (event.key === 'ArrowLeft') manualMode('tree');
  else if (event.code === 'Space' && !(event.target instanceof Element && event.target.closest('button, a'))) {
    manualMode(mode === 'tree' ? 'nebula' : 'tree');
  } else return;
  event.preventDefault();
});
const motion = matchMedia('(prefers-reduced-motion: reduce)');
function describeMotion() {
  motionNote.hidden = !motion.matches;
}
motionNote.textContent = '减少动态效果已启用';
motion.addEventListener('change', describeMotion);
describeMotion();
