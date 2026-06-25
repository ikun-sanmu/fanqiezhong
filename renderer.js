// ===== 状态 =====
const STATE = {
  IDLE: 'idle',
  RUNNING: 'running',
  PAUSED: 'paused',
};

const MODE = {
  POMODORO: 'pomodoro',
  SHORT_BREAK: 'shortBreak',
  LONG_BREAK: 'longBreak',
};

// ===== DOM 引用 =====
const timerDisplay = document.getElementById('timerDisplay');
const phaseLabel = document.getElementById('phaseLabel');
const startBtn = document.getElementById('startBtn');
const resetBtn = document.getElementById('resetBtn');
const progressCircle = document.getElementById('progressCircle');
const pomodoroCountEl = document.getElementById('pomodoroCount');
const sessionCountEl = document.getElementById('sessionCount');
const taskInput = document.getElementById('taskInput');
const settingsToggle = document.getElementById('settingsToggle');
const settingsPanel = document.getElementById('settingsPanel');
const modeBtns = document.querySelectorAll('.mode-btn');
const pinBtn = document.getElementById('pinBtn');
const minBtn = document.getElementById('minBtn');
const closeBtn = document.getElementById('closeBtn');

const CIRCUMFERENCE = 553.1; // 2 * π * 88

// ===== 数据 =====
const defaultSettings = {
  pomodoro: 25,
  shortBreak: 5,
  longBreak: 15,
  longBreakInterval: 4,
};

let settings = { ...defaultSettings };
let currentMode = MODE.POMODORO;
let state = STATE.IDLE;
let timeLeft = settings.pomodoro * 60;
let totalTime = settings.pomodoro * 60;
let timerInterval = null;
let pomodoroCount = 0;
let sessionPomodoroCount = 0; // 本轮完成番茄数（用于判断长休）
let isResting = false; // 当前是否在休息

// ===== 音频通知 =====
function playSound() {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    oscillator.frequency.setValueAtTime(880, audioCtx.currentTime);
    oscillator.frequency.setValueAtTime(660, audioCtx.currentTime + 0.15);
    oscillator.type = 'sine';

    gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.6);

    oscillator.start(audioCtx.currentTime);
    oscillator.stop(audioCtx.currentTime + 0.6);

    // 第二次提示
    setTimeout(() => {
      const osc2 = audioCtx.createOscillator();
      const gain2 = audioCtx.createGain();
      osc2.connect(gain2);
      gain2.connect(audioCtx.destination);
      osc2.frequency.setValueAtTime(880, audioCtx.currentTime);
      osc2.type = 'sine';
      gain2.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain2.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
      osc2.start();
      osc2.stop(audioCtx.currentTime + 0.4);
    }, 300);
  } catch (e) {
    console.log('Audio not available:', e.message);
  }
}

// ===== 系统通知 =====
function sendNotification(title, body) {
  if (window.electronAPI) {
    window.electronAPI.showNotification(title, body);
  }
  playSound();
  // Flash窗口 - 闪烁标题
  flashTitle();
}

function flashTitle() {
  const original = document.title;
  document.title = '⏰ 时间到！';
  setTimeout(() => { document.title = original; }, 3000);
}

// ===== 计时器逻辑 =====
function getModeTimes() {
  if (currentMode === MODE.POMODORO) return settings.pomodoro;
  if (currentMode === MODE.SHORT_BREAK) return settings.shortBreak;
  return settings.longBreak;
}

function getModeLabel() {
  switch (currentMode) {
    case MODE.POMODORO: return '专注时间';
    case MODE.SHORT_BREAK: return '短休息';
    case MODE.LONG_BREAK: return '长休息';
  }
}

function getNextMode() {
  if (currentMode === MODE.POMODORO) {
    sessionPomodoroCount++;
    const interval = settings.longBreakInterval;
    if (sessionPomodoroCount >= interval) {
      return MODE.LONG_BREAK;
    }
    return MODE.SHORT_BREAK;
  }
  // 休息结束回到专注
  return MODE.POMODORO;
}

function updateDisplay() {
  const mins = Math.floor(timeLeft / 60);
  const secs = timeLeft % 60;
  timerDisplay.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  // 更新进度环
  const progress = timeLeft / totalTime;
  const offset = CIRCUMFERENCE * (1 - progress);
  progressCircle.style.strokeDashoffset = offset;
}

function updatePhaseLabel() {
  phaseLabel.textContent = getModeLabel();

  // 更新进度环颜色
  const color = currentMode === MODE.POMODORO ? '#ff6b6b' : '#4ecdc4';
  progressCircle.style.stroke = color;

  // 更新模式标签高亮
  modeBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === currentMode);
  });
}

function updateStats() {
  pomodoroCountEl.textContent = pomodoroCount;
  sessionCountEl.textContent = `${sessionPomodoroCount}/${settings.longBreakInterval}`;
}

function setState(newState) {
  state = newState;
  switch (state) {
    case STATE.IDLE:
      startBtn.textContent = '开始';
      startBtn.classList.remove('running');
      break;
    case STATE.RUNNING:
      startBtn.textContent = '暂停';
      startBtn.classList.add('running');
      break;
    case STATE.PAUSED:
      startBtn.textContent = '继续';
      startBtn.classList.remove('running');
      break;
  }
}

function switchMode(mode) {
  if (state === STATE.RUNNING || state === STATE.PAUSED) {
    stopTimer();
  }
  currentMode = mode;
  totalTime = getModeTimes() * 60;
  timeLeft = totalTime;
  updatePhaseLabel();
  updateDisplay();
  setState(STATE.IDLE);
}

function startTimer() {
  if (timeLeft <= 0) {
    // 已经结束，重置当前模式
    totalTime = getModeTimes() * 60;
    timeLeft = totalTime;
    updateDisplay();
  }

  setState(STATE.RUNNING);

  timerInterval = setInterval(() => {
    timeLeft--;
    updateDisplay();

    if (timeLeft <= 0) {
      stopTimer();
      onTimerComplete();
    }
  }, 1000);
}

function pauseTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  setState(STATE.PAUSED);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function resetTimer() {
  stopTimer();
  totalTime = getModeTimes() * 60;
  timeLeft = totalTime;
  updateDisplay();
  setState(STATE.IDLE);
}

function onTimerComplete() {
  // 通知
  const modeNames = {
    [MODE.POMODORO]: '专注',
    [MODE.SHORT_BREAK]: '短休息',
    [MODE.LONG_BREAK]: '长休息',
  };

  if (currentMode === MODE.POMODORO) {
    pomodoroCount++;
    const taskName = taskInput.value.trim();
    const taskInfo = taskName ? ` (${taskName})` : '';
    sendNotification('🍅 番茄完成！', `已完成 ${pomodoroCount} 个番茄${taskInfo}`);
  } else {
    sendNotification('⏰ 休息结束！', '该开始下一个番茄了！');
  }

  // 自动切换到下一个模式
  const nextMode = getNextMode();

  if (currentMode === MODE.POMODORO) {
    // 专注结束 → 休息
    currentMode = nextMode;
  } else {
    // 休息结束 → 专注
    currentMode = MODE.POMODORO;
    if (nextMode === MODE.LONG_BREAK) {
      sessionPomodoroCount = 0; // 长休后重置会话计数
    }
  }

  totalTime = getModeTimes() * 60;
  timeLeft = totalTime;
  updatePhaseLabel();
  updateDisplay();
  updateStats();

  // 标记为已结束状态（需要手动开始）
  setState(STATE.IDLE);
}

// ===== 事件绑定 =====

// 开始/暂停
startBtn.addEventListener('click', () => {
  if (state === STATE.IDLE) {
    startTimer();
  } else if (state === STATE.RUNNING) {
    pauseTimer();
  } else if (state === STATE.PAUSED) {
    startTimer();
  }
});

// 重置
resetBtn.addEventListener('click', resetTimer);

// 模式切换
modeBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    switchMode(mode);
  });
});

// 任务输入 - 回车自动开始
taskInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && state === STATE.IDLE) {
    startTimer();
  }
});

// 设置面板
settingsToggle.addEventListener('click', () => {
  settingsPanel.classList.toggle('hidden');
});

// 保存设置
document.getElementById('saveSettingsBtn').addEventListener('click', () => {
  const newPomodoro = parseInt(document.getElementById('pomodoroTime').value) || 25;
  const newShortBreak = parseInt(document.getElementById('shortBreakTime').value) || 5;
  const newLongBreak = parseInt(document.getElementById('longBreakTime').value) || 15;
  const newInterval = parseInt(document.getElementById('longBreakInterval').value) || 4;

  settings.pomodoro = Math.max(1, Math.min(120, newPomodoro));
  settings.shortBreak = Math.max(1, Math.min(60, newShortBreak));
  settings.longBreak = Math.max(1, Math.min(120, newLongBreak));
  settings.longBreakInterval = Math.max(1, Math.min(10, newInterval));

  // 保存到 localStorage
  try {
    localStorage.setItem('pomodoro-settings', JSON.stringify(settings));
  } catch (e) {}

  // 如果当前处于空闲状态，立即应用新时间
  if (state === STATE.IDLE) {
    totalTime = getModeTimes() * 60;
    timeLeft = totalTime;
    updateDisplay();
  }

  settingsPanel.classList.add('hidden');
});

// 窗口控制
minBtn.addEventListener('click', () => window.electronAPI?.minimize());
closeBtn.addEventListener('click', () => window.electronAPI?.close());

// 置顶
pinBtn.addEventListener('click', () => {
  window.electronAPI?.toggleAlwaysOnTop();
});

window.electronAPI?.onAlwaysOnTopChanged((value) => {
  pinBtn.classList.toggle('active', value);
});

// 键盘快捷键
document.addEventListener('keydown', (e) => {
  // 空格 - 开始/暂停
  if (e.target.tagName !== 'INPUT' && e.key === ' ') {
    e.preventDefault();
    startBtn.click();
  }
  // R - 重置
  if (e.target.tagName !== 'INPUT' && (e.key === 'r' || e.key === 'R')) {
    resetBtn.click();
  }
});

// ===== 初始化 =====
async function init() {
  // 加载设置
  try {
    const saved = localStorage.getItem('pomodoro-settings');
    if (saved) {
      const parsed = JSON.parse(saved);
      settings = { ...defaultSettings, ...parsed };
    }
  } catch (e) {}

  // 加载到UI
  document.getElementById('pomodoroTime').value = settings.pomodoro;
  document.getElementById('shortBreakTime').value = settings.shortBreak;
  document.getElementById('longBreakTime').value = settings.longBreak;
  document.getElementById('longBreakInterval').value = settings.longBreakInterval;

  // 检查置顶状态
  if (window.electronAPI) {
    const isPinned = await window.electronAPI.getAlwaysOnTop();
    pinBtn.classList.toggle('active', isPinned);
  }

  // 初始化
  currentMode = MODE.POMODORO;
  totalTime = settings.pomodoro * 60;
  timeLeft = totalTime;
  updateDisplay();
  updatePhaseLabel();
  updateStats();
  setState(STATE.IDLE);
}

init();
