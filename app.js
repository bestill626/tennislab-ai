(function () {
  'use strict';

  const TH = window.TennisHomography;
  const BT = window.TennisBallTracker;

  // =========================================================================
  // Storage Keys & App State
  // =========================================================================
  const STORAGE_KEYS = {
    API_KEY: 'tennisLab_apiKey',
    PREFS: 'tennisLab_prefs',
    HISTORY: 'tennisLab_history'
  };

  const CORNER_LABELS = ['左遠角', '右遠角', '右近角', '左近角'];
  const DEFAULT_CORNERS = [
    { x: 0.26, y: 0.24 }, // 0: Far-Left (0, 0)
    { x: 0.74, y: 0.24 }, // 1: Far-Right (8.23, 0)
    { x: 0.88, y: 0.86 }, // 2: Near-Right (8.23, 23.77)
    { x: 0.12, y: 0.86 }  // 3: Near-Left (0, 23.77)
  ];

  // MediaPipe Pose bone connections (subset for clean athletic skeleton)
  const POSE_CONNECTIONS = [
    [11, 12], // Shoulders
    [11, 13], [13, 15], // Left arm
    [12, 14], [14, 16], // Right arm
    [11, 23], [12, 24], [23, 24], // Torso
    [23, 25], [25, 27], // Left leg
    [24, 26], [26, 28]  // Right leg
  ];

  const state = {
    activeTab: 'analyze',
    videoLoaded: false,
    videoObjectUrl: null,
    videoFileName: '',
    fps: 30,
    hand: 'right',
    playbackRate: 1.0,
    stroke: '正手 (Forehand)',

    // Pose state
    showSkeleton: true,
    poseInstance: null,
    poseReady: false,
    poseBusy: false,
    poseInitAttempted: false,
    lastLandmarks: null,
    angleStats: {
      elbow: { last: null, min: Infinity, max: -Infinity },
      knee: { last: null, min: Infinity, max: -Infinity },
      shoulder: { last: null, min: Infinity, max: -Infinity }
    },

    // AI Coach state
    aiBusy: false,

    // Tracker & Homography state
    corners: DEFAULT_CORNERS.map(p => ({ ...p })),
    calibrationLocked: false,
    homography: null,
    homographyInv: null,
    draggingCornerIndex: -1,
    activePointerId: null,
    trackSensitivity: 'normal',
    isScanning: false,
    cancelScanRequested: false,
    liveTrailPoints: [],  // [{ x, y }] shown on video during auto-scan
    currentShots: [],     // [{ id, contactCourt, bounceCourt, distanceMeters, deltaTime, speedKmh, isIn, call, t1, t2 }]

    // History state
    historyFilter: 'all',
    history: []
  };

  // =========================================================================
  // DOM References
  // =========================================================================
  const dom = {
    headerSubtitle: document.getElementById('header-subtitle'),
    btnHeaderUpload: document.getElementById('btn-header-upload'),
    btnEmptyUpload: document.getElementById('btn-empty-upload'),
    videoFileInput: document.getElementById('video-file-input'),

    sharedVideoStage: document.getElementById('shared-video-stage'),
    videoViewport: document.getElementById('video-viewport'),
    videoEmptyState: document.getElementById('video-empty-state'),
    video: document.getElementById('tennis-video'),
    poseCanvas: document.getElementById('pose-canvas'),
    courtCanvas: document.getElementById('court-canvas'),
    dragLoupe: document.getElementById('drag-loupe'),
    dragLoupeLabel: document.getElementById('drag-loupe-label'),

    scrubber: document.getElementById('video-scrubber'),
    timeCurrent: document.getElementById('time-current'),
    timeDuration: document.getElementById('time-duration'),
    btnPlayPause: document.getElementById('btn-play-pause'),
    iconPlay: document.getElementById('icon-play'),
    iconPause: document.getElementById('icon-pause'),
    btnStepBack: document.getElementById('btn-step-back'),
    btnStepFwd: document.getElementById('btn-step-fwd'),
    btnFpsToggle: document.getElementById('btn-fps-toggle'),
    speedSelector: document.getElementById('speed-selector'),

    // Tab 1
    strokeSelector: document.getElementById('stroke-selector'),
    selectedStrokeBadge: document.getElementById('selected-stroke-badge'),
    togglePoseSkeleton: document.getElementById('toggle-pose-skeleton'),
    poseStatusText: document.getElementById('pose-status-text'),
    metricElbow: document.getElementById('metric-elbow'),
    metricKnee: document.getElementById('metric-knee'),
    metricShoulder: document.getElementById('metric-shoulder'),
    aiKeyBadge: document.getElementById('ai-key-badge'),
    btnAiAnalyze: document.getElementById('btn-ai-analyze'),
    aiProgress: document.getElementById('ai-progress'),
    aiProgressText: document.getElementById('ai-progress-text'),
    aiErrorBox: document.getElementById('ai-error-box'),
    aiErrorText: document.getElementById('ai-error-text'),
    btnGotoSettings: document.getElementById('btn-goto-settings'),
    aiResultContainer: document.getElementById('ai-result-container'),
    aiFramesStrip: document.getElementById('ai-frames-strip'),
    aiReportBody: document.getElementById('ai-report-body'),

    // Tab 2
    calibStatusPill: document.getElementById('calib-status-pill'),
    btnLockCalibration: document.getElementById('btn-lock-calibration'),
    btnResetCorners: document.getElementById('btn-reset-corners'),
    trackingStatusBadge: document.getElementById('tracking-status-badge'),
    trackSensitivitySelector: document.getElementById('track-sensitivity-selector'),
    btnAutoTrack: document.getElementById('btn-auto-track'),
    btnUndoShot: document.getElementById('btn-undo-shot'),
    scanProgressWrap: document.getElementById('scan-progress-wrap'),
    scanProgressText: document.getElementById('scan-progress-text'),
    scanProgressPct: document.getElementById('scan-progress-pct'),
    scanProgressFill: document.getElementById('scan-progress-fill'),
    sessionCountBadge: document.getElementById('session-count-badge'),
    statTotalShots: document.getElementById('stat-total-shots'),
    statInRate: document.getElementById('stat-in-rate'),
    statAvgSpeed: document.getElementById('stat-avg-speed'),
    statMaxSpeed: document.getElementById('stat-max-speed'),
    court2dSvg: document.getElementById('court-2d-svg'),
    currentShotList: document.getElementById('current-shot-list'),
    btnSaveSession: document.getElementById('btn-save-session'),
    btnClearSession: document.getElementById('btn-clear-session'),

    // Tab 3
    historyFilter: document.getElementById('history-filter'),
    historyList: document.getElementById('history-list'),
    btnClearAllHistory: document.getElementById('btn-clear-all-history'),

    // Tab 4
    settingsKeyStatus: document.getElementById('settings-key-status'),
    inputApiKey: document.getElementById('input-api-key'),
    btnToggleKeyVis: document.getElementById('btn-toggle-key-vis'),
    iconEyeOpen: document.getElementById('icon-eye-open'),
    iconEyeClosed: document.getElementById('icon-eye-closed'),
    btnSaveApiKey: document.getElementById('btn-save-api-key'),
    btnClearApiKey: document.getElementById('btn-clear-api-key'),
    prefFpsSelector: document.getElementById('pref-fps-selector'),
    prefHandSelector: document.getElementById('pref-hand-selector'),

    // Nav & Toast
    navItems: document.querySelectorAll('.nav-item'),
    tabPanels: document.querySelectorAll('.tab-panel'),
    toast: document.getElementById('toast')
  };

  // =========================================================================
  // Utilities
  // =========================================================================
  let toastTimer = null;
  function showToast(msg, duration = 2400) {
    dom.toast.textContent = msg;
    dom.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.add('hidden');
    }, duration);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00.00';
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const whole = Math.floor(rem);
    const cs = Math.floor((rem - whole) * 100);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatAiMarkdown(text) {
    const safe = escapeHtml(text || '');
    return safe
      .replace(/^###\s*(.+)$/gm, '<h3>$1</h3>')
      .replace(/^##\s*(.+)$/gm, '<h3>$1</h3>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  }

  function formatDate(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleString('zh-HK', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return iso;
    }
  }

  function getSavedApiKey() {
    try {
      return (localStorage.getItem(STORAGE_KEYS.API_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function loadStorage() {
    try {
      const prefs = JSON.parse(localStorage.getItem(STORAGE_KEYS.PREFS) || '{}');
      if (prefs.fps === 30 || prefs.fps === 60) state.fps = prefs.fps;
      if (prefs.hand === 'left' || prefs.hand === 'right') state.hand = prefs.hand;
    } catch {
      // ignore storage parse error
    }

    try {
      const hist = JSON.parse(localStorage.getItem(STORAGE_KEYS.HISTORY) || '[]');
      if (Array.isArray(hist)) state.history = hist;
    } catch {
      state.history = [];
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify({
        fps: state.fps,
        hand: state.hand
      }));
    } catch {
      // ignore
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(state.history));
    } catch {
      showToast('儲存空間不足，未能寫入歷史紀錄');
    }
  }

  // =========================================================================
  // Navigation & Tab Switching
  // =========================================================================
  const TAB_SUBTITLES = {
    analyze: '動作分析與 AI 教練',
    tracker: '4 點校準與落點球速',
    history: '本地分析紀錄',
    settings: 'API Key 與偏好設定'
  };

  function switchTab(tabName) {
    state.activeTab = tabName;
    dom.headerSubtitle.textContent = TAB_SUBTITLES[tabName] || '';

    dom.navItems.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.target === tabName);
    });
    dom.tabPanels.forEach(panel => {
      panel.classList.toggle('active', panel.dataset.tab === tabName);
    });

    const showVideo = tabName === 'analyze' || tabName === 'tracker';
    dom.sharedVideoStage.classList.toggle('hidden', !showVideo);
    dom.btnHeaderUpload.classList.toggle('hidden', !showVideo);

    // Toggle video overlays between Tab 1 (Pose) and Tab 2 (Court Calibration/Shot Marking)
    dom.poseCanvas.classList.toggle('hidden', tabName !== 'analyze');
    dom.courtCanvas.classList.toggle('hidden', tabName !== 'tracker');
    // Hide the blocking empty-state overlay on Tab 2 so calibration corners are immediately visible & draggable
    dom.videoEmptyState.classList.toggle('hidden', state.videoLoaded || tabName === 'tracker');

    if (showVideo) {
      requestAnimationFrame(() => {
        syncCanvasSizes();
        if (tabName === 'tracker') {
          drawCourtOverlay();
        } else if (tabName === 'analyze' && state.lastLandmarks && state.showSkeleton) {
          drawPoseSkeleton(state.lastLandmarks);
        }
      });
    }

    if (tabName === 'history') {
      renderHistory();
    }
  }

  // =========================================================================
  // Shared Video Player & Canvas Sizing
  // =========================================================================
  function getVideoContentRect() {
    const cw = dom.videoViewport.clientWidth;
    const ch = dom.videoViewport.clientHeight;
    const vw = dom.video.videoWidth || 16;
    const vh = dom.video.videoHeight || 9;
    const containerRatio = cw / Math.max(ch, 1);
    const videoRatio = vw / Math.max(vh, 1);

    let drawW = cw;
    let drawH = ch;
    let offsetX = 0;
    let offsetY = 0;

    if (videoRatio > containerRatio) {
      drawW = cw;
      drawH = cw / videoRatio;
      offsetY = (ch - drawH) / 2;
    } else {
      drawH = ch;
      drawW = ch * videoRatio;
      offsetX = (cw - drawW) / 2;
    }
    return { x: offsetX, y: offsetY, w: drawW, h: drawH, cw, ch };
  }

  function syncCanvasSizes() {
    const rect = dom.videoViewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    [dom.poseCanvas, dom.courtCanvas].forEach(canvas => {
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    });

    if (state.activeTab === 'tracker') {
      drawCourtOverlay();
    } else if (state.lastLandmarks && state.showSkeleton) {
      drawPoseSkeleton(state.lastLandmarks);
    }
  }

  function resetAngleStats() {
    state.angleStats = {
      elbow: { last: null, min: Infinity, max: -Infinity },
      knee: { last: null, min: Infinity, max: -Infinity },
      shoulder: { last: null, min: Infinity, max: -Infinity }
    };
    dom.metricElbow.textContent = '--°';
    dom.metricKnee.textContent = '--°';
    dom.metricShoulder.textContent = '--°';
  }

  function handleVideoFileSelected(file) {
    if (!file) return;
    if (!file.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm|ogg)$/i.test(file.name)) {
      showToast('請選擇支援嘅影片格式 (MP4 / MOV / WebM)');
      return;
    }

    if (state.videoObjectUrl) {
      URL.revokeObjectURL(state.videoObjectUrl);
    }

    state.videoObjectUrl = URL.createObjectURL(file);
    state.videoFileName = file.name;
    state.videoLoaded = false;
    state.lastLandmarks = null;
    resetAngleStats();

    dom.video.src = state.videoObjectUrl;
    dom.video.playbackRate = state.playbackRate;
    dom.video.load();
    dom.videoEmptyState.classList.add('hidden');
    dom.videoViewport.classList.add('has-video');
    showToast(`已載入：${file.name}`);
  }

  function updatePlayPauseUI() {
    const paused = dom.video.paused;
    dom.iconPlay.classList.toggle('hidden', !paused);
    dom.iconPause.classList.toggle('hidden', paused);
  }

  function stepFrame(direction) {
    if (!state.videoLoaded || !Number.isFinite(dom.video.duration)) {
      showToast('請先載入影片');
      return;
    }
    dom.video.pause();
    const frameStep = 1 / state.fps;
    const next = Math.max(0, Math.min(dom.video.duration, dom.video.currentTime + direction * frameStep));
    dom.video.currentTime = next;
  }

  function updateFpsUI() {
    dom.btnFpsToggle.textContent = `${state.fps}fps`;
    dom.prefFpsSelector.querySelectorAll('.seg-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.fps) === state.fps);
    });
  }

  function updateHandUI() {
    dom.prefHandSelector.querySelectorAll('.seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.hand === state.hand);
    });
  }

  // =========================================================================
  // Tab 1: MediaPipe Pose Overlay & Joint Angle Calculation
  // =========================================================================
  function calcAngleDeg(a, b, c) {
    if (!a || !b || !c) return null;
    const abx = a.x - b.x;
    const aby = a.y - b.y;
    const cbx = c.x - b.x;
    const cby = c.y - b.y;
    const dot = abx * cbx + aby * cby;
    const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
    if (mag < 1e-6) return null;
    const cos = Math.max(-1, Math.min(1, dot / mag));
    return Math.round((Math.acos(cos) * 180) / Math.PI);
  }

  function recordAngle(key, val) {
    if (val === null || !Number.isFinite(val)) return;
    const stat = state.angleStats[key];
    stat.last = val;
    if (val < stat.min) stat.min = val;
    if (val > stat.max) stat.max = val;
  }

  function updateJointMetrics(landmarks) {
    if (!landmarks || landmarks.length < 29) return;

    const useRight = state.hand === 'right';
    const rVis = ((landmarks[12]?.visibility || 0) + (landmarks[14]?.visibility || 0) + (landmarks[16]?.visibility || 0)) / 3;
    const lVis = ((landmarks[11]?.visibility || 0) + (landmarks[13]?.visibility || 0) + (landmarks[15]?.visibility || 0)) / 3;

    // Pick preferred hand unless visibility is very poor and opposite side is clearly visible
    const trackRight = useRight ? (rVis >= 0.3 || rVis >= lVis) : (lVis < 0.3 && rVis > lVis);

    const shoulder = trackRight ? landmarks[12] : landmarks[11];
    const elbow = trackRight ? landmarks[14] : landmarks[13];
    const wrist = trackRight ? landmarks[16] : landmarks[15];
    const hip = trackRight ? landmarks[24] : landmarks[23];
    const knee = trackRight ? landmarks[26] : landmarks[25];
    const ankle = trackRight ? landmarks[28] : landmarks[27];

    const elbowDeg = calcAngleDeg(shoulder, elbow, wrist);
    const kneeDeg = calcAngleDeg(hip, knee, ankle);

    const lSh = landmarks[11];
    const rSh = landmarks[12];
    let shoulderTilt = null;
    if (lSh && rSh) {
      const dx = rSh.x - lSh.x;
      const dy = rSh.y - lSh.y;
      shoulderTilt = Math.round(Math.abs((Math.atan2(dy, Math.abs(dx) + 1e-6) * 180) / Math.PI));
    }

    if (elbowDeg !== null) {
      recordAngle('elbow', elbowDeg);
      dom.metricElbow.textContent = `${elbowDeg}°`;
    }
    if (kneeDeg !== null) {
      recordAngle('knee', kneeDeg);
      dom.metricKnee.textContent = `${kneeDeg}°`;
    }
    if (shoulderTilt !== null) {
      recordAngle('shoulder', shoulderTilt);
      dom.metricShoulder.textContent = `${shoulderTilt}°`;
    }
  }

  function clearPoseCanvas() {
    const ctx = dom.poseCanvas.getContext('2d');
    ctx.clearRect(0, 0, dom.videoViewport.clientWidth, dom.videoViewport.clientHeight);
  }

  function drawPoseSkeleton(landmarks) {
    clearPoseCanvas();
    if (!state.showSkeleton || !landmarks || state.activeTab !== 'analyze') return;

    const ctx = dom.poseCanvas.getContext('2d');
    const vr = getVideoContentRect();

    // Draw bones
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(204, 255, 0, 0.9)';

    for (const [i, j] of POSE_CONNECTIONS) {
      const p1 = landmarks[i];
      const p2 = landmarks[j];
      if (!p1 || !p2) continue;
      if ((p1.visibility ?? 1) < 0.35 || (p2.visibility ?? 1) < 0.35) continue;

      ctx.beginPath();
      ctx.moveTo(vr.x + p1.x * vr.w, vr.y + p1.y * vr.h);
      ctx.lineTo(vr.x + p2.x * vr.w, vr.y + p2.y * vr.h);
      ctx.stroke();
    }

    // Draw key joints
    const keyIndices = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
    for (const idx of keyIndices) {
      const p = landmarks[idx];
      if (!p || (p.visibility ?? 1) < 0.35) continue;
      const x = vr.x + p.x * vr.w;
      const y = vr.y + p.y * vr.h;

      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#CCFF00';
      ctx.stroke();
    }
  }

  function initMediaPipePose() {
    if (state.poseInitAttempted) return;
    state.poseInitAttempted = true;

    if (typeof window.Pose !== 'function') {
      dom.poseStatusText.textContent = 'MediaPipe 尚未載入（離線或 CDN 受限）';
      return;
    }

    try {
      dom.poseStatusText.textContent = '正在載入 MediaPipe Pose 模型...';
      const pose = new window.Pose({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5.1675469404/${file}`
      });

      pose.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        enableSegmentation: false,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
      });

      pose.onResults((results) => {
        state.poseReady = true;
        dom.poseStatusText.textContent = results.poseLandmarks
          ? 'MediaPipe Pose 追蹤中'
          : '未偵測到球員身體';
        state.lastLandmarks = results.poseLandmarks || null;

        if (results.poseLandmarks) {
          updateJointMetrics(results.poseLandmarks);
          drawPoseSkeleton(results.poseLandmarks);
        } else {
          clearPoseCanvas();
        }
      });

      state.poseInstance = pose;
      dom.poseStatusText.textContent = 'MediaPipe Pose 已就緒';
    } catch (err) {
      dom.poseStatusText.textContent = 'Pose 初始化失敗，仍可使用 AI 動作分析';
    }
  }

  async function runPoseOnCurrentFrame() {
    if (!state.videoLoaded || !state.showSkeleton || state.activeTab !== 'analyze') return;
    if (dom.video.readyState < 2 || dom.video.videoWidth === 0) return;

    if (!state.poseInitAttempted) {
      initMediaPipePose();
    }
    if (!state.poseInstance || state.poseBusy) return;

    state.poseBusy = true;
    try {
      await state.poseInstance.send({ image: dom.video });
    } catch {
      // Ignore transient frame errors during rapid scrubbing
    } finally {
      state.poseBusy = false;
    }
  }

  let poseRafId = null;
  function startPoseLoop() {
    if (poseRafId) return;
    const tick = () => {
      if (dom.video.paused || dom.video.ended) {
        poseRafId = null;
        return;
      }
      if (state.activeTab === 'analyze' && state.showSkeleton) {
        runPoseOnCurrentFrame();
      }
      poseRafId = requestAnimationFrame(tick);
    };
    poseRafId = requestAnimationFrame(tick);
  }

  // =========================================================================
  // Tab 1: AI Coach (Gemini 2.5 Flash, Hong Kong Cantonese)
  // =========================================================================
  function seekVideoSafe(video, targetTime, timeoutMs = 5000) {
    return new Promise((resolve) => {
      const clamped = Math.max(0, Math.min(video.duration || 0, targetTime));
      if (Math.abs(video.currentTime - clamped) < 0.015 && video.readyState >= 2) {
        resolve();
        return;
      }

      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };

      const onSeeked = () => {
        // Give iOS Safari one paint frame to flush the decoded video texture
        requestAnimationFrame(() => done());
      };

      const timer = setTimeout(done, timeoutMs);
      video.addEventListener('seeked', onSeeked, { once: true });
      try {
        video.currentTime = clamped;
      } catch {
        done();
      }
    });
  }

  async function extractKeyFrames(count = 4) {
    const video = dom.video;
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error('無法讀取影片長度，請確認影片格式受瀏覽器支援。');
    }

    const originalTime = video.currentTime;
    video.pause();

    let timestamps = [];
    if (duration <= 12) {
      const ratios = [0.15, 0.4, 0.62, 0.85].slice(0, count);
      timestamps = ratios.map(r => r * duration);
    } else {
      const center = originalTime;
      const offsets = [-0.9, -0.3, 0.0, 0.5].slice(0, count);
      timestamps = offsets.map(o => Math.max(0.05, Math.min(duration - 0.05, center + o)));
    }

    const offscreen = document.createElement('canvas');
    const maxW = 640;
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 360;
    const scale = Math.min(1, maxW / vw);
    offscreen.width = Math.round(vw * scale);
    offscreen.height = Math.round(vh * scale);
    const ctx = offscreen.getContext('2d');

    const frames = [];
    for (let i = 0; i < timestamps.length; i++) {
      dom.aiProgressText.textContent = `正在擷取第 ${i + 1} / ${timestamps.length} 張關鍵影格...`;
      await seekVideoSafe(video, timestamps[i], 5000);
      ctx.drawImage(video, 0, 0, offscreen.width, offscreen.height);
      const dataUrl = offscreen.toDataURL('image/jpeg', 0.76);
      const base64 = dataUrl.split(',')[1];
      frames.push({
        timestamp: timestamps[i],
        dataUrl,
        base64
      });
    }

    await seekVideoSafe(video, originalTime, 3000);
    return frames;
  }

  function buildAngleSummaryText() {
    const fmt = (s) => {
      if (s.last === null) return '未偵測';
      if (s.min === s.max) return `${s.last}°`;
      return `目前 ${s.last}°（範圍 ${s.min}°–${s.max}°）`;
    };
    return [
      `慣用手：${state.hand === 'right' ? '右手' : '左手'}`,
      `手肘角度 (肩-肘-腕)：${fmt(state.angleStats.elbow)}`,
      `膝頭彎曲 (髖-膝-踝)：${fmt(state.angleStats.knee)}`,
      `膊頭傾斜 (左-右肩)：${fmt(state.angleStats.shoulder)}`
    ].join('\n');
  }

  function showAiError(msg, showSettingsBtn = false) {
    dom.aiErrorText.textContent = msg;
    dom.aiErrorBox.classList.remove('hidden');
    dom.btnGotoSettings.classList.toggle('hidden', !showSettingsBtn);
  }

  async function runAiCoachAnalysis() {
    if (state.aiBusy) return;
    dom.aiErrorBox.classList.add('hidden');

    if (!state.videoLoaded) {
      showAiError('請先載入一段網球影片，再進行 AI 動作分析。', false);
      return;
    }

    const apiKey = getSavedApiKey();
    if (!apiKey) {
      showAiError('尚未設定 Google AI Studio API Key。請先到「設定」頁輸入並儲存你的 API Key。', true);
      return;
    }

    state.aiBusy = true;
    dom.btnAiAnalyze.disabled = true;
    dom.aiProgress.classList.remove('hidden');

    try {
      const frames = await extractKeyFrames(4);
      dom.aiProgressText.textContent = '正在連線 Vertex AI (Gemini 3.5 Flash Lite) 網球教練分析...';

      const angleSummary = buildAngleSummaryText();
      const promptText = `你係一位經驗豐富嘅香港職業網球教練。請根據以上 4 張按時間順序擷取嘅網球影片關鍵影格，以及以下數據，用自然地道嘅香港廣東話（書面語夾雜自然香港網球術語，唔好太生硬）分析球員嘅動作。

擊球類型：${state.stroke}
骨架關節參考數據：
${angleSummary}

請嚴格按照以下 3 個標題結構回覆（使用 ### 標題）：
### 1. 動作亮點
（指出 2–3 個做得好嘅地方，例如引拍、重心、隨揮等）

### 2. 主要問題
（指出 2–3 個最影響發力、穩定性或容易受傷嘅關鍵問題）

### 3. 具體改善建議與練習
（提供 2–3 個實際落場可以即刻練到嘅 drill 或動作口訣）`;

      const parts = [{ text: promptText }];
      frames.forEach(f => {
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: f.base64
          }
        });
      });

      const endpoint = `https://aiplatform.googleapis.com/v1/projects/evident-trees-273616/locations/global/publishers/google/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: 1200
          }
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const apiMsg = data?.error?.message || `HTTP ${response.status}`;
        if (response.status === 400 || response.status === 401) {
          throw new Error(`API Key 無效或格式有誤（${apiMsg}）。請檢查設定頁嘅 API Key。`);
        }
        if (response.status === 403) {
          throw new Error(`存取被拒絕或受地區限制（${apiMsg}）。如身處香港，請嘗試開啟 VPN 後重試。`);
        }
        if (response.status === 429) {
          throw new Error('API 免費配額已達上限，請稍後再試。');
        }
        throw new Error(`Gemini API 錯誤：${apiMsg}`);
      }

      const text = data?.candidates?.[0]?.content?.parts
        ?.map(p => p.text || '')
        .join('\n')
        .trim();

      if (!text) {
        throw new Error('AI 未有回傳分析內容，請確保影片光線充足並重試。');
      }

      // Render thumbnails & structured report
      dom.aiFramesStrip.innerHTML = '';
      frames.forEach((f, idx) => {
        const img = document.createElement('img');
        img.src = f.dataUrl;
        img.alt = `關鍵影格 ${idx + 1}`;
        dom.aiFramesStrip.appendChild(img);
      });
      dom.aiReportBody.innerHTML = formatAiMarkdown(text);
      dom.aiResultContainer.classList.remove('hidden');

      // Persist to local history
      state.history.unshift({
        id: `ai_${Date.now()}`,
        type: 'ai',
        date: new Date().toISOString(),
        stroke: state.stroke,
        videoName: state.videoFileName || '本地影片',
        metricsSummary: `手肘 ${state.angleStats.elbow.last ?? '--'}° · 膝頭 ${state.angleStats.knee.last ?? '--'}° · 膊頭 ${state.angleStats.shoulder.last ?? '--'}°`,
        report: text
      });
      saveHistory();
      showToast('AI 教練分析完成，已自動儲存至紀錄');
    } catch (err) {
      const msg = err?.name === 'TypeError'
        ? '網絡連線失敗（可能受地區限制或離線）。請檢查網絡／VPN 設定後重試。'
        : (err?.message || '分析失敗，請重試。');
      showAiError(msg, false);
    } finally {
      state.aiBusy = false;
      dom.btnAiAnalyze.disabled = false;
      dom.aiProgress.classList.add('hidden');
    }
  }

  // =========================================================================
  // Tab 2: 4-Point Court Calibration & 2-Tap Shot Speed Tracker
  // =========================================================================
  function recomputeHomography() {
    state.homography = TH.computeHomography(state.corners, TH.COURT_CORNERS);
    state.homographyInv = state.homography ? TH.invert3x3(state.homography) : null;
  }

  function getNormalizedPointer(evt) {
    const rect = dom.courtCanvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (evt.clientX - rect.left) / Math.max(rect.width, 1)));
    const y = Math.max(0, Math.min(1, (evt.clientY - rect.top) / Math.max(rect.height, 1)));
    return { x, y, px: x * rect.width, py: y * rect.height, width: rect.width, height: rect.height };
  }

  function findNearestCorner(px, py, width, height) {
    const hitRadius = 32; // Large mobile touch hit target
    let bestIdx = -1;
    let bestDist = hitRadius;
    state.corners.forEach((c, idx) => {
      const d = Math.hypot(c.x * width - px, c.y * height - py);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }

  function drawCourtOverlay() {
    const canvas = dom.courtCanvas;
    const ctx = canvas.getContext('2d');
    const w = dom.videoViewport.clientWidth;
    const h = dom.videoViewport.clientHeight;
    ctx.clearRect(0, 0, w, h);

    if (!state.homographyInv) recomputeHomography();

    // 1. Draw semi-transparent singles court polygon & projected wireframe
    if (state.homographyInv) {
      // Shaded court surface
      ctx.beginPath();
      state.corners.forEach((c, idx) => {
        const cx = c.x * w;
        const cy = c.y * h;
        if (idx === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.closePath();
      ctx.fillStyle = state.calibrationLocked
        ? 'rgba(204, 255, 0, 0.06)'
        : 'rgba(204, 255, 0, 0.12)';
      ctx.fill();

      // Projected wireframe lines (sidelines, baselines, net, service lines)
      const lines = TH.getCourtWireframeLines();
      lines.forEach(seg => {
        const p1 = TH.applyHomography(state.homographyInv, seg.from.x, seg.from.y);
        const p2 = TH.applyHomography(state.homographyInv, seg.to.x, seg.to.y);
        if (!p1 || !p2) return;

        ctx.beginPath();
        ctx.moveTo(p1.x * w, p1.y * h);
        ctx.lineTo(p2.x * w, p2.y * h);

        if (seg.type === 'boundary') {
          ctx.strokeStyle = 'rgba(204, 255, 0, 0.85)';
          ctx.lineWidth = 2;
          ctx.setLineDash([]);
        } else if (seg.type === 'net') {
          ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
        } else {
          ctx.strokeStyle = 'rgba(204, 255, 0, 0.5)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([]);
        }
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }

    // 2. Draw 4 draggable corner handles when unlocked
    if (!state.calibrationLocked) {
      state.corners.forEach((c, idx) => {
        const cx = c.x * w;
        const cy = c.y * h;
        const active = idx === state.draggingCornerIndex;

        // Precision crosshair when active
        if (active) {
          ctx.strokeStyle = 'rgba(204, 255, 0, 0.9)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(cx - 22, cy);
          ctx.lineTo(cx + 22, cy);
          ctx.moveTo(cx, cy - 22);
          ctx.lineTo(cx, cy + 22);
          ctx.stroke();
        }

        // Handle circle
        ctx.beginPath();
        ctx.arc(cx, cy, active ? 13 : 11, 0, Math.PI * 2);
        ctx.fillStyle = active ? '#CCFF00' : 'rgba(15, 23, 42, 0.88)';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#CCFF00';
        ctx.stroke();

        // Corner label
        ctx.font = '700 11px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#F8FAFC';
        const labelOffsetY = idx < 2 ? -18 : 24;
        ctx.fillText(CORNER_LABELS[idx], cx, cy + labelOffsetY);
      });
    }

    // 3. Draw live detected ball trail during or right after auto-tracking
    if (state.liveTrailPoints.length > 0) {
      const pts = state.liveTrailPoints;
      if (pts.length >= 2) {
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const px = p.x * w;
          const py = p.y * h;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.strokeStyle = 'rgba(204, 255, 0, 0.85)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      const last = pts[pts.length - 1];
      ctx.beginPath();
      ctx.arc(last.x * w, last.y * h, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#CCFF00';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
    }
  }

  function updateCalibrationUI() {
    if (state.calibrationLocked) {
      dom.calibStatusPill.textContent = '已鎖定';
      dom.calibStatusPill.classList.remove('status-warn');
      dom.calibStatusPill.classList.add('status-ok');
      dom.btnLockCalibration.textContent = '解鎖重新校準';
      dom.btnLockCalibration.classList.remove('btn-primary');
      dom.btnLockCalibration.classList.add('btn-secondary');
    } else {
      dom.calibStatusPill.textContent = '校準中';
      dom.calibStatusPill.classList.add('status-warn');
      dom.calibStatusPill.classList.remove('status-ok');
      dom.btnLockCalibration.textContent = '鎖定校準';
      dom.btnLockCalibration.classList.add('btn-primary');
      dom.btnLockCalibration.classList.remove('btn-secondary');
    }

    updateAutoTrackUI();
    drawCourtOverlay();
  }

  function updateAutoTrackUI() {
    if (state.isScanning) {
      dom.trackingStatusBadge.textContent = '自動掃描中...';
      dom.btnAutoTrack.disabled = false;
      dom.btnAutoTrack.innerHTML = '<span>停止掃描</span>';
      dom.btnAutoTrack.classList.remove('btn-primary');
      dom.btnAutoTrack.classList.add('btn-danger-outline');
    } else {
      dom.btnAutoTrack.classList.remove('btn-danger-outline');
      dom.btnAutoTrack.classList.add('btn-primary');
      dom.btnAutoTrack.innerHTML = `
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
        <span>自動追蹤球速</span>
      `;
      if (!state.calibrationLocked) {
        dom.trackingStatusBadge.textContent = '請先鎖定校準';
        dom.btnAutoTrack.disabled = true;
      } else {
        dom.trackingStatusBadge.textContent = '就緒（免點擊影片）';
        dom.btnAutoTrack.disabled = false;
      }
    }

    const hasShots = state.currentShots.length > 0;
    dom.btnUndoShot.disabled = !hasShots || state.isScanning;
    dom.btnSaveSession.disabled = !hasShots || state.isScanning;
    dom.btnClearSession.disabled = !hasShots || state.isScanning;
  }

  async function runAutoBallTracking() {
    if (state.isScanning) {
      state.cancelScanRequested = true;
      return;
    }
    if (!state.calibrationLocked || !state.homography) {
      showToast('請先對齊並鎖定球場四角');
      return;
    }
    if (!state.videoLoaded || !Number.isFinite(dom.video.duration) || dom.video.duration <= 0) {
      showToast('請先載入一段網球影片');
      return;
    }
    if (!BT) {
      showToast('自動追蹤模組尚未載入，請重新整理頁面');
      return;
    }

    state.isScanning = true;
    state.cancelScanRequested = false;
    state.liveTrailPoints = [];
    updateAutoTrackUI();
    dom.scanProgressWrap.classList.remove('hidden');
    dom.scanProgressFill.style.width = '0%';
    dom.scanProgressPct.textContent = '0%';

    const video = dom.video;
    const originalTime = video.currentTime;
    video.pause();

    // Scan entire clip if <= 12s; otherwise scan an 8s window around current time
    const duration = video.duration;
    const startT = duration <= 12 ? 0 : Math.max(0, originalTime - 1.0);
    const endT = duration <= 12 ? duration : Math.min(duration, startT + 8.0);
    const scanFps = Math.min(state.fps, 30);
    const dt = 1 / scanFps;
    const totalSteps = Math.max(2, Math.floor((endT - startT) / dt));

    const offscreen = document.createElement('canvas');
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 360;
    const scanW = Math.min(480, vw);
    const scanH = Math.max(1, Math.round((vh / vw) * scanW));
    offscreen.width = scanW;
    offscreen.height = scanH;
    const octx = offscreen.getContext('2d', { willReadFrequently: true });

    const vr = getVideoContentRect();
    let prevData = null;
    const frameDetections = [];

    try {
      for (let i = 0; i <= totalSteps; i++) {
        if (state.cancelScanRequested) break;

        const t = Math.min(endT, startT + i * dt);
        await seekVideoSafe(video, t, 2500);
        octx.drawImage(video, 0, 0, scanW, scanH);
        const currData = octx.getImageData(0, 0, scanW, scanH).data;

        if (prevData) {
          const rawCands = BT.detectBallCandidates(currData, prevData, scanW, scanH, {
            sensitivity: state.trackSensitivity
          });

          // Map video-frame normalized coords -> viewport normalized coords (matching homography)
          const mappedCands = rawCands.map(c => ({
            x: (vr.x + c.x * vr.w) / Math.max(vr.cw, 1),
            y: (vr.y + c.y * vr.h) / Math.max(vr.ch, 1),
            score: c.score,
            area: c.area
          }));

          frameDetections.push({ t, candidates: mappedCands });

          if (mappedCands.length > 0) {
            state.liveTrailPoints.push({ x: mappedCands[0].x, y: mappedCands[0].y });
            if (state.liveTrailPoints.length > 24) state.liveTrailPoints.shift();
          }
          drawCourtOverlay();
        }

        prevData = new Uint8ClampedArray(currData);

        const pct = Math.min(100, Math.round((i / totalSteps) * 100));
        dom.scanProgressFill.style.width = `${pct}%`;
        dom.scanProgressPct.textContent = `${pct}%`;
        dom.scanProgressText.textContent = `正在自動掃描影片（${t.toFixed(2)}s / ${endT.toFixed(2)}s）...`;
      }

      const tracks = BT.buildTracks(frameDetections);
      const detected = BT.extractShotsFromTracks(tracks, state.homography, TH);

      if (detected.length === 0) {
        showToast('未偵測到清晰網球軌跡，建議切換「高靈敏度」或確認球夠光亮', 3600);
      } else {
        detected.forEach(s => {
          state.currentShots.push({
            id: state.currentShots.length + 1,
            ...s
          });
        });
        // Keep last detected shot trail visible briefly on video
        const lastShot = detected[detected.length - 1];
        state.liveTrailPoints = lastShot.trail || [];
        renderShotStatsAndCourt();
        showToast(`自動偵測完成！共找到 ${detected.length} 球`);
      }
    } catch (err) {
      showToast('自動掃描發生錯誤，請確認影片可正常播放');
    } finally {
      await seekVideoSafe(video, originalTime, 2000);
      state.isScanning = false;
      state.cancelScanRequested = false;
      dom.scanProgressWrap.classList.add('hidden');
      updateAutoTrackUI();
      drawCourtOverlay();
    }
  }

  function renderShotStatsAndCourt() {
    const shots = state.currentShots;
    const total = shots.length;
    dom.sessionCountBadge.textContent = `${total} 球`;
    dom.statTotalShots.textContent = String(total);

    if (total === 0) {
      dom.statInRate.textContent = '--%';
      dom.statAvgSpeed.innerHTML = '-- <small>km/h</small>';
      dom.statMaxSpeed.innerHTML = '-- <small>km/h</small>';
    } else {
      const inCount = shots.filter(s => s.isIn).length;
      const inRate = Math.round((inCount / total) * 100);
      const speeds = shots.map(s => s.speedKmh);
      const avgSpeed = speeds.reduce((a, b) => a + b, 0) / total;
      const maxSpeed = Math.max(...speeds);

      dom.statInRate.textContent = `${inRate}%`;
      dom.statAvgSpeed.innerHTML = `${avgSpeed.toFixed(1)} <small>km/h</small>`;
      dom.statMaxSpeed.innerHTML = `${maxSpeed.toFixed(1)} <small>km/h</small>`;
    }

    render2DCourtSvg();
    renderShotList();
  }

  function render2DCourtSvg() {
    // SVG viewBox: 0 0 260 440
    // Map court X in [-2.2, 10.43] (width 12.63m) and Y in [-3.0, 26.77] (length 29.77m)
    const padX = 2.2;
    const padY = 3.0;
    const totalW = TH.COURT.WIDTH + padX * 2;
    const totalH = TH.COURT.LENGTH + padY * 2;
    const svgW = 260;
    const svgH = 440;

    const scale = Math.min(svgW / totalW, svgH / totalH);
    const originX = (svgW - TH.COURT.WIDTH * scale) / 2;
    const originY = (svgH - TH.COURT.LENGTH * scale) / 2;

    const toSvgX = (xm) => originX + xm * scale;
    const toSvgY = (ym) => originY + ym * scale;

    const cLeft = toSvgX(0);
    const cRight = toSvgX(TH.COURT.WIDTH);
    const cTop = toSvgY(0);
    const cBottom = toSvgY(TH.COURT.LENGTH);
    const cNet = toSvgY(TH.COURT.NET_Y);
    const cFarSvc = toSvgY(TH.COURT.FAR_SERVICE_Y);
    const cNearSvc = toSvgY(TH.COURT.NEAR_SERVICE_Y);
    const cCenter = toSvgX(TH.COURT.CENTER_X);

    let svg = `
      <rect x="0" y="0" width="${svgW}" height="${svgH}" rx="12" fill="#0B1324" />
      <!-- Singles Court Surface -->
      <rect x="${cLeft}" y="${cTop}" width="${cRight - cLeft}" height="${cBottom - cTop}" fill="#172554" stroke="#F8FAFC" stroke-width="2" />
      <!-- Service Lines -->
      <line x1="${cLeft}" y1="${cFarSvc}" x2="${cRight}" y2="${cFarSvc}" stroke="rgba(248,250,252,0.7)" stroke-width="1.4" />
      <line x1="${cLeft}" y1="${cNearSvc}" x2="${cRight}" y2="${cNearSvc}" stroke="rgba(248,250,252,0.7)" stroke-width="1.4" />
      <!-- Center Service Line -->
      <line x1="${cCenter}" y1="${cFarSvc}" x2="${cCenter}" y2="${cNearSvc}" stroke="rgba(248,250,252,0.7)" stroke-width="1.4" />
      <!-- Center Marks -->
      <line x1="${cCenter}" y1="${cTop}" x2="${cCenter}" y2="${cTop + 6}" stroke="#F8FAFC" stroke-width="1.5" />
      <line x1="${cCenter}" y1="${cBottom}" x2="${cCenter}" y2="${cBottom - 6}" stroke="#F8FAFC" stroke-width="1.5" />
      <!-- Net Line -->
      <line x1="${cLeft - 10}" y1="${cNet}" x2="${cRight + 10}" y2="${cNet}" stroke="#94A3B8" stroke-width="2.5" stroke-dasharray="5 3" />
      <text x="${cCenter}" y="${cTop - 10}" text-anchor="middle" fill="#64748B" font-size="10" font-weight="700">遠端底線 (0m)</text>
      <text x="${cCenter}" y="${cBottom + 18}" text-anchor="middle" fill="#64748B" font-size="10" font-weight="700">近端底線 (23.77m)</text>
    `;

    state.currentShots.forEach((shot) => {
      const x1 = Math.max(8, Math.min(svgW - 8, toSvgX(shot.contactCourt.x)));
      const y1 = Math.max(8, Math.min(svgH - 8, toSvgY(shot.contactCourt.y)));
      const x2 = Math.max(8, Math.min(svgW - 8, toSvgX(shot.bounceCourt.x)));
      const y2 = Math.max(8, Math.min(svgH - 8, toSvgY(shot.bounceCourt.y)));
      const color = shot.isIn ? '#CCFF00' : '#FF4D4F';
      const labelY = y2 < 24 ? y2 + 16 : y2 - 10;

      svg += `
        <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-opacity="0.55" stroke-width="1.8" stroke-dasharray="4 3" />
        <circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="3.5" fill="#38BDF8" />
        <circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="6" fill="${color}" stroke="#0F172A" stroke-width="1.8" />
        <rect x="${(x2 - 25).toFixed(1)}" y="${(labelY - 10).toFixed(1)}" width="50" height="14" rx="4" fill="rgba(15,23,42,0.88)" />
        <text x="${x2.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" fill="${color}" font-size="9.5" font-weight="800">${Math.round(shot.speedKmh)} km/h</text>
      `;
    });

    dom.court2dSvg.innerHTML = svg;
  }

  function renderShotList() {
    if (state.currentShots.length === 0) {
      dom.currentShotList.innerHTML = '';
      return;
    }

    dom.currentShotList.innerHTML = state.currentShots
      .slice()
      .reverse()
      .map(shot => `
        <div class="shot-row">
          <div>
            <strong>#${shot.id}</strong>
            <span style="color:#94A3B8; margin-left:6px;">${shot.distanceMeters.toFixed(1)}m · ${shot.deltaTime.toFixed(2)}s</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <strong>${shot.speedKmh.toFixed(1)} km/h</strong>
            <span class="shot-tag ${shot.isIn ? 'in' : 'out'}">${shot.isIn ? '界內 IN' : '出界 OUT'}</span>
          </div>
        </div>
      `)
      .join('');
  }

  // =========================================================================
  // Tab 3: History Rendering
  // =========================================================================
  function renderHistory() {
    const items = state.history.filter(item => {
      if (state.historyFilter === 'all') return true;
      return item.type === state.historyFilter;
    });

    if (items.length === 0) {
      dom.historyList.innerHTML = `
        <div class="card history-empty">
          暫時未有分析紀錄。<br>喺「分析」或「落點球速」完成分析後會出現喺呢度。
        </div>
      `;
      return;
    }

    dom.historyList.innerHTML = items.map(item => {
      const isAi = item.type === 'ai';
      const title = isAi ? `AI 教練 · ${escapeHtml(item.stroke)}` : `落點球速 · ${item.totalShots} 球`;
      const summary = isAi
        ? escapeHtml(item.metricsSummary || '')
        : `界內率 ${item.inRate}% · 平均 ${item.avgSpeed.toFixed(1)} km/h · 最快 ${item.maxSpeed.toFixed(1)} km/h`;

      const detailsHtml = isAi
        ? formatAiMarkdown(item.report || '')
        : (item.shots || []).map(s =>
            `#${s.id}：${s.speedKmh.toFixed(1)} km/h｜${s.distanceMeters.toFixed(1)}m (${s.deltaTime.toFixed(2)}s)｜${s.isIn ? '界內 IN' : '出界 OUT'}`
          ).join('\n');

      return `
        <article class="history-card" data-id="${escapeHtml(item.id)}">
          <div class="history-top">
            <div>
              <h3 class="card-title">${title}</h3>
              <div class="history-meta">${formatDate(item.date)} · ${escapeHtml(item.videoName || '本地影片')}</div>
            </div>
            <span class="badge-accent">${isAi ? 'AI 教練' : '落點球速'}</span>
          </div>
          <p class="history-summary">${summary}</p>
          <div class="history-actions">
            <button type="button" class="link-btn btn-toggle-detail" data-id="${escapeHtml(item.id)}">展開詳情 ▾</button>
            <button type="button" class="link-btn danger-text btn-delete-history" data-id="${escapeHtml(item.id)}">刪除</button>
          </div>
          <div class="history-details hidden" id="detail-${escapeHtml(item.id)}">${detailsHtml}</div>
        </article>
      `;
    }).join('');
  }

  // =========================================================================
  // Tab 4: Settings & API Key Status
  // =========================================================================
  function syncApiKeyUI() {
    const key = getSavedApiKey();
    const hasKey = key.length > 0;

    dom.inputApiKey.value = key;
    dom.settingsKeyStatus.textContent = hasKey ? '已設定' : '未設定';
    dom.settingsKeyStatus.classList.toggle('status-ok', hasKey);
    dom.settingsKeyStatus.classList.toggle('status-warn', !hasKey);

    dom.aiKeyBadge.textContent = hasKey ? 'Key 已就緒' : '未設 Key';
    dom.aiKeyBadge.classList.toggle('status-ok', hasKey);
    dom.aiKeyBadge.classList.toggle('status-warn', !hasKey);
  }

  // =========================================================================
  // Event Listeners Wiring
  // =========================================================================
  function bindEvents() {
    // Bottom Navigation
    dom.navItems.forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.target));
    });

    // Video File Upload
    const triggerUpload = () => dom.videoFileInput.click();
    dom.btnHeaderUpload.addEventListener('click', triggerUpload);
    dom.btnEmptyUpload.addEventListener('click', triggerUpload);
    dom.videoFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) handleVideoFileSelected(file);
      e.target.value = '';
    });

    // Video Events
    dom.video.addEventListener('loadedmetadata', () => {
      state.videoLoaded = true;
      dom.scrubber.max = dom.video.duration || 100;
      dom.scrubber.value = 0;
      dom.timeDuration.textContent = formatTime(dom.video.duration);
      dom.timeCurrent.textContent = formatTime(0);
      dom.video.playbackRate = state.playbackRate;
      syncCanvasSizes();
      if (state.activeTab === 'analyze' && state.showSkeleton) {
        initMediaPipePose();
      }
    });

    dom.video.addEventListener('loadeddata', () => {
      syncCanvasSizes();
      if (state.activeTab === 'analyze' && state.showSkeleton) {
        runPoseOnCurrentFrame();
      }
    });

    dom.video.addEventListener('error', () => {
      showToast('此影片格式未能播放，建議轉為 MP4 (H.264) 後重試', 3500);
    });

    dom.video.addEventListener('timeupdate', () => {
      if (!Number.isFinite(dom.video.duration)) return;
      dom.scrubber.value = dom.video.currentTime;
      dom.timeCurrent.textContent = formatTime(dom.video.currentTime);
    });

    dom.video.addEventListener('play', () => {
      updatePlayPauseUI();
      startPoseLoop();
    });

    dom.video.addEventListener('pause', () => {
      updatePlayPauseUI();
    });

    dom.video.addEventListener('ended', () => {
      updatePlayPauseUI();
    });

    dom.video.addEventListener('seeked', () => {
      dom.timeCurrent.textContent = formatTime(dom.video.currentTime);
      if (state.activeTab === 'analyze' && state.showSkeleton && dom.video.paused) {
        runPoseOnCurrentFrame();
      }
    });

    // Scrubber & Transport Controls
    dom.scrubber.addEventListener('input', () => {
      if (!state.videoLoaded) return;
      dom.video.currentTime = Number(dom.scrubber.value);
    });

    dom.btnPlayPause.addEventListener('click', () => {
      if (!state.videoLoaded) {
        triggerUpload();
        return;
      }
      if (dom.video.paused) {
        dom.video.play().catch(() => {
          showToast('請再點一次播放鍵啟動影片');
        });
      } else {
        dom.video.pause();
      }
    });

    dom.btnStepBack.addEventListener('click', () => stepFrame(-1));
    dom.btnStepFwd.addEventListener('click', () => stepFrame(1));

    dom.btnFpsToggle.addEventListener('click', () => {
      state.fps = state.fps === 30 ? 60 : 30;
      savePrefs();
      updateFpsUI();
      showToast(`逐格步長已切換為 ${state.fps}fps`);
    });

    dom.speedSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.playbackRate = Number(btn.dataset.speed);
      dom.video.playbackRate = state.playbackRate;
      dom.speedSelector.querySelectorAll('.seg-btn').forEach(b => {
        b.classList.toggle('active', b === btn);
      });
    });

    // Tab 1: Stroke Selector & Pose Toggle & AI Coach
    dom.strokeSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip-btn');
      if (!btn) return;
      state.stroke = btn.dataset.stroke;
      dom.selectedStrokeBadge.textContent = state.stroke.split(' ')[0];
      dom.strokeSelector.querySelectorAll('.chip-btn').forEach(b => {
        b.classList.toggle('active', b === btn);
      });
    });

    dom.togglePoseSkeleton.addEventListener('change', () => {
      state.showSkeleton = dom.togglePoseSkeleton.checked;
      if (!state.showSkeleton) {
        clearPoseCanvas();
      } else if (state.videoLoaded) {
        runPoseOnCurrentFrame();
      }
    });

    dom.btnAiAnalyze.addEventListener('click', runAiCoachAnalysis);
    dom.btnGotoSettings.addEventListener('click', () => switchTab('settings'));

    // Tab 2: Court Calibration & Auto Ball Tracking (Pointer + Touch Scroll Prevention)
    dom.courtCanvas.addEventListener('touchstart', (e) => {
      if (!state.calibrationLocked) e.preventDefault();
    }, { passive: false });

    dom.courtCanvas.addEventListener('touchmove', (e) => {
      if (!state.calibrationLocked) e.preventDefault();
    }, { passive: false });

    dom.courtCanvas.addEventListener('pointerdown', (e) => {
      if (state.calibrationLocked) return; // No manual clicking needed once locked
      e.preventDefault();
      const pt = getNormalizedPointer(e);

      const idx = findNearestCorner(pt.px, pt.py, pt.width, pt.height);
      if (idx !== -1) {
        state.draggingCornerIndex = idx;
        state.activePointerId = e.pointerId;
        try { dom.courtCanvas.setPointerCapture(e.pointerId); } catch {}
        dom.dragLoupeLabel.textContent = CORNER_LABELS[idx];
        dom.dragLoupe.style.left = `${pt.px}px`;
        dom.dragLoupe.style.top = `${pt.py}px`;
        dom.dragLoupe.classList.remove('hidden');
        drawCourtOverlay();
      }
    });

    dom.courtCanvas.addEventListener('pointermove', (e) => {
      if (state.draggingCornerIndex === -1 || e.pointerId !== state.activePointerId) return;
      e.preventDefault();
      const pt = getNormalizedPointer(e);
      state.corners[state.draggingCornerIndex] = { x: pt.x, y: pt.y };
      recomputeHomography();

      dom.dragLoupe.style.left = `${pt.px}px`;
      dom.dragLoupe.style.top = `${pt.py}px`;
      drawCourtOverlay();
    });

    const endCornerDrag = (e) => {
      if (state.draggingCornerIndex === -1) return;
      if (e.pointerId !== undefined && e.pointerId !== state.activePointerId) return;
      state.draggingCornerIndex = -1;
      state.activePointerId = null;
      dom.dragLoupe.classList.add('hidden');
      drawCourtOverlay();
    };
    dom.courtCanvas.addEventListener('pointerup', endCornerDrag);
    dom.courtCanvas.addEventListener('pointercancel', endCornerDrag);

    dom.btnLockCalibration.addEventListener('click', () => {
      if (state.isScanning) return;
      if (!state.calibrationLocked) {
        recomputeHomography();
        if (!state.homography) {
          showToast('四個角點位置無效，請拉開成四邊形再鎖定');
          return;
        }
        state.calibrationLocked = true;
        showToast('球場校準已鎖定，請按「自動追蹤球速」');
      } else {
        state.calibrationLocked = false;
        state.liveTrailPoints = [];
        showToast('已解鎖球場校準，可重新拖拉四角');
      }
      updateCalibrationUI();
    });

    dom.btnResetCorners.addEventListener('click', () => {
      if (state.isScanning) return;
      state.corners = DEFAULT_CORNERS.map(p => ({ ...p }));
      state.calibrationLocked = false;
      state.liveTrailPoints = [];
      recomputeHomography();
      updateCalibrationUI();
      showToast('已重設四個校準角點');
    });

    dom.trackSensitivitySelector.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || state.isScanning) return;
      state.trackSensitivity = btn.dataset.sens;
      dom.trackSensitivitySelector.querySelectorAll('.seg-btn').forEach(b => {
        b.classList.toggle('active', b === btn);
      });
    });

    dom.btnAutoTrack.addEventListener('click', runAutoBallTracking);

    dom.btnUndoShot.addEventListener('click', () => {
      if (state.currentShots.length === 0) return;
      state.currentShots.pop();
      updateAutoTrackUI();
      renderShotStatsAndCourt();
      showToast('已撤銷上一球');
    });

    dom.btnSaveSession.addEventListener('click', () => {
      if (state.currentShots.length === 0) return;
      const total = state.currentShots.length;
      const inCount = state.currentShots.filter(s => s.isIn).length;
      const speeds = state.currentShots.map(s => s.speedKmh);
      const avgSpeed = speeds.reduce((a, b) => a + b, 0) / total;
      const maxSpeed = Math.max(...speeds);

      state.history.unshift({
        id: `shots_${Date.now()}`,
        type: 'shots',
        date: new Date().toISOString(),
        videoName: state.videoFileName || '本地影片',
        totalShots: total,
        inRate: Math.round((inCount / total) * 100),
        avgSpeed,
        maxSpeed,
        shots: state.currentShots.map(s => ({
          id: s.id,
          speedKmh: s.speedKmh,
          distanceMeters: s.distanceMeters,
          deltaTime: s.deltaTime,
          isIn: s.isIn
        }))
      });
      saveHistory();
      showToast('本節落點與球速紀錄已儲存');
    });

    dom.btnClearSession.addEventListener('click', () => {
      state.currentShots = [];
      state.liveTrailPoints = [];
      updateAutoTrackUI();
      drawCourtOverlay();
      renderShotStatsAndCourt();
      showToast('已清除本節球路');
    });

    // Tab 3: History
    dom.historyFilter.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.historyFilter = btn.dataset.filter;
      dom.historyFilter.querySelectorAll('.seg-btn').forEach(b => {
        b.classList.toggle('active', b === btn);
      });
      renderHistory();
    });

    dom.historyList.addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('.btn-toggle-detail');
      if (toggleBtn) {
        const id = toggleBtn.dataset.id;
        const box = document.getElementById(`detail-${id}`);
        if (box) {
          const isHidden = box.classList.toggle('hidden');
          toggleBtn.textContent = isHidden ? '展開詳情 ▾' : '收合詳情 ▴';
        }
        return;
      }

      const delBtn = e.target.closest('.btn-delete-history');
      if (delBtn) {
        const id = delBtn.dataset.id;
        state.history = state.history.filter(item => item.id !== id);
        saveHistory();
        renderHistory();
        showToast('已刪除紀錄');
      }
    });

    dom.btnClearAllHistory.addEventListener('click', () => {
      if (state.history.length === 0) return;
      state.history = [];
      saveHistory();
      renderHistory();
      showToast('已清除所有本地紀錄');
    });

    // Tab 4: Settings
    dom.btnToggleKeyVis.addEventListener('click', () => {
      const isHidden = dom.inputApiKey.type === 'password';
      dom.inputApiKey.type = isHidden ? 'text' : 'password';
      dom.iconEyeOpen.classList.toggle('hidden', isHidden);
      dom.iconEyeClosed.classList.toggle('hidden', !isHidden);
    });

    dom.btnSaveApiKey.addEventListener('click', () => {
      const val = dom.inputApiKey.value.trim();
      if (!val) {
        showToast('請輸入有效嘅 API Key');
        return;
      }
      try {
        localStorage.setItem(STORAGE_KEYS.API_KEY, val);
        syncApiKeyUI();
        showToast('API Key 已儲存至本機');
      } catch {
        showToast('無法儲存至 localStorage');
      }
    });

    dom.btnClearApiKey.addEventListener('click', () => {
      try {
        localStorage.removeItem(STORAGE_KEYS.API_KEY);
      } catch {}
      syncApiKeyUI();
      showToast('已清除 API Key');
    });

    dom.prefFpsSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.fps = Number(btn.dataset.fps);
      savePrefs();
      updateFpsUI();
    });

    dom.prefHandSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.hand = btn.dataset.hand;
      savePrefs();
      updateHandUI();
    });

    // Resize Handling
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => syncCanvasSizes());
      ro.observe(dom.videoViewport);
    }
    window.addEventListener('resize', syncCanvasSizes);
  }

  // =========================================================================
  // Initialization
  // =========================================================================
  function init() {
    loadStorage();
    recomputeHomography();
    bindEvents();
    syncApiKeyUI();
    updateFpsUI();
    updateHandUI();
    updateCalibrationUI();
    renderShotStatsAndCourt();
    renderHistory();
    syncCanvasSizes();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
