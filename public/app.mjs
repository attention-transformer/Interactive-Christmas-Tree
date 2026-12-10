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
const gestureFeedback = element('gesture-feedback');
const gestureStatus = element('gesture-status');
const gestureScore = element('gesture-score');
const motionNote = element('motion-note');
const gestureLabels = {
  Open_Palm: '张掌', Closed_Fist: '握拳', Victory: '剪刀手',
  Pointing_Up: '单指', Thumb_Up: '竖拇指', Thumb_Down: '拇指向下',
  ILoveYou: '手语手势', None: '未定',
};
let mode = 'tree';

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
  starting: ['正在读取相机画面', '关闭手势相机', 'pending'],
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
    const showPreview = state === 'starting' || state === 'loading' || state === 'active';
    preview.hidden = !showPreview;
    gestureFeedback.hidden = !showPreview;
    cameraFeedback.hidden = !detail;
    cameraFeedback.textContent = detail ?? '';
  },
  showGesture({ state, gesture, score, modelLabel, source }) {
    const palm = gesture === 'Open_Palm';
    const hand = palm ? '张掌' : '握拳';
    const message = {
      'waiting-frame': '等待相机画面',
      loading: '正在准备离线手势模型',
      stalled: '相机画面暂未更新，请检查设备',
      'no-hand': '未看到手，请把一只手完整放入画面',
      multiple: '检测到多只手，请只保留一只手',
      other: '已看到手，请朝向镜头张掌或握拳',
      uncertain: '手势不清晰，请展开手指并保持不动',
      tentative: `可能是${hand}，请再保持片刻`,
      recognized: `${hand}，请保持片刻`,
      geometry: '关键点像张掌，请保持不动',
      confirmed: palm
        ? (source === 'geometry' ? '已确认张掌（关键点），散成星云' : '已确认张掌，散成星云')
        : '已确认握拳，聚拢成树',
    }[state];
    if (gestureFeedback.dataset.state !== state) gestureFeedback.dataset.state = state;
    if (gestureStatus.textContent !== message) gestureStatus.textContent = message;
    const confidence = Number.isFinite(score)
      ? `候选 ${gestureLabels[modelLabel] ?? '其他'} ${Math.floor(score * 100)}%`
      : '';
    if (gestureScore.textContent !== confidence) gestureScore.textContent = confidence;
    gestureScore.hidden = !confidence;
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
