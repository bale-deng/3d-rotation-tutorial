(() => {
  const canvas = document.getElementById('glcanvas');
  const glWrap = document.getElementById('gl-wrap');
  const chartsCanvas = document.getElementById('charts-canvas');
  const ctx = chartsCanvas.getContext('2d');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl || !window.ECR_MEKF) return;

  const MEKF = window.ECR_MEKF;
  const RAD2DEG = 180 / Math.PI;
  const studio = RMWebGL.createStudioProgram(gl);
  const mesh = (geometry, lines = false) => RMWebGL.createMesh(gl, geometry, lines);

  function lineSegments(segments) {
    const positions = [], colors = [], indices = [];
    for (const [from, to, color] of segments) {
      const offset = positions.length / 3;
      positions.push(...from, ...to);
      colors.push(...color, ...color);
      indices.push(offset, offset + 1);
    }
    return mesh({ positions, colors, indices }, true);
  }

  const colors = {
    x: [0.93, 0.45, 0.42],
    y: [0.43, 0.83, 0.57],
    z: [0.45, 0.64, 0.93],
    acc: [0.98, 0.69, 0.32],
    grav: [0.42, 0.86, 0.88],
  };

  let heroModel = null;
  function rebuildModel() {
    RMWebGL.disposeMesh(gl, heroModel);
    heroModel = mesh(RMModels.buildGeometry({ scale: 0.92, colorful: true, xForward: true }));
  }
  rebuildModel();
  RMModels.onChange(rebuildModel);

  const grid = mesh(RMWebGL.buildStudioGrid(1.75, 8), true);
  const worldAxes = lineSegments([
    [[0, 0, 0], [1.4, 0, 0], [0.48, 0.28, 0.28]],
    [[0, 0, 0], [0, 1.4, 0], [0.28, 0.48, 0.36]],
    [[0, 0, 0], [0, 0, 1.4], [0.28, 0.40, 0.56]],
  ]);
  const arrowMeshes = {};
  for (const [name, color] of Object.entries(colors)) {
    arrowMeshes[name] = {
      shaft: mesh(buildCylinder(0.017, 1, 12, color)),
      tip: mesh(buildCone(0.085, 0.22, 16, color)),
    };
  }

  // Build 6x6 covariance table cells once
  const covGrid = document.getElementById('cov-grid');
  const covInspect = document.getElementById('cov-inspect');
  const covLabels = ['θx', 'θy', 'θz', 'bx', 'by', 'bz'];
  const covFullNames = [
    '滚转姿态误差 δθx', '俯仰姿态误差 δθy', '偏航姿态误差 δθz',
    'X轴陀螺零偏 δbx', 'Y轴陀螺零偏 δby', 'Z轴陀螺零偏 δbz',
  ];
  const covCells = [];
  let selectedCov = null;

  covGrid.appendChild(Object.assign(document.createElement('div'), { className: 'cov-hdr', textContent: 'P' }));
  for (let c = 0; c < 6; c++) {
    const cls = c === 2 ? 'cov-hdr blk-r' : 'cov-hdr';
    covGrid.appendChild(Object.assign(document.createElement('div'), { className: cls, textContent: covLabels[c] }));
  }
  for (let r = 0; r < 6; r++) {
    const hdrCls = r === 2 ? 'cov-hdr blk-b' : 'cov-hdr';
    covGrid.appendChild(Object.assign(document.createElement('div'), { className: hdrCls, textContent: covLabels[r] }));
    for (let c = 0; c < 6; c++) {
      const cell = document.createElement('div');
      let cls = 'cov-cell';
      if (r === c) cls += ' diag';
      if (c === 2) cls += ' blk-r';
      if (r === 2) cls += ' blk-b';
      cell.className = cls;
      cell.textContent = '0';
      cell.addEventListener('pointerenter', () => { selectedCov = { r, c }; updateCovInspect(); });
      cell.addEventListener('click', () => { selectedCov = { r, c }; updateCovInspect(); });
      covGrid.appendChild(cell);
      covCells.push(cell);
    }
  }

  let currentCsvText = null;
  let replay = null;
  let frameIndex = 0;
  let playing = false;
  let speed = 1.0;
  let playClock = 0;
  let lastNow = performance.now();
  let yawView = 0.55, targetYawView = 0.55;
  let pitchView = 0.38, targetPitchView = 0.38;
  let cameraDistance = 4.25, targetCameraDistance = 4.25;

  if (window.RMViewport) {
    RMViewport.registerCamera({
      setPreset(name) {
        if (name === 'top') { targetYawView = 0; targetPitchView = 1.28; targetCameraDistance = 4.5; }
        else if (name === 'front') { targetYawView = Math.PI / 2; targetPitchView = 0.08; targetCameraDistance = 4.2; }
        else { targetYawView = 0.55; targetPitchView = 0.38; targetCameraDistance = 4.25; }
      },
      reset() { targetYawView = 0.55; targetPitchView = 0.38; targetCameraDistance = 4.25; },
    });
  }

  const dsButtons = Array.from(document.querySelectorAll('.ds-btn[data-csv]'));
  const presetButtons = Array.from(document.querySelectorAll('.ds-btn[data-preset]'));
  const cfgGyro = document.getElementById('cfg-gyro');
  const cfgAccel = document.getElementById('cfg-accel');
  const cfgAdapt = document.getElementById('cfg-adapt');
  const cfgNis = document.getElementById('cfg-nis');
  const speedButtons = Array.from(document.querySelectorAll('.ctrl.speed'));
  const frameSlider = document.getElementById('frame-slider');
  const playBtn = document.getElementById('btn-play');
  const resetBtn = document.getElementById('btn-reset');

  const TUNING_PRESETS = {
    default: { gyro: 0.003, accel: 0.035, adapt: 0.30, nis: 9.21 },
    gyro: { gyro: 0.001, accel: 0.120, adapt: 0.15, nis: 5.99 },
    accel: { gyro: 0.015, accel: 0.010, adapt: 1.00, nis: 20.0 },
  };

  function readTuningConfig() {
    const gyroNoise = Number(cfgGyro.value);
    const accelNoise = Number(cfgAccel.value);
    const accelAdapt = Number(cfgAdapt.value);
    const nisLimit = Number(cfgNis.value);
    document.getElementById('val-cfg-gyro').textContent = gyroNoise.toFixed(4);
    document.getElementById('val-cfg-accel').textContent = accelNoise.toFixed(3);
    document.getElementById('val-cfg-adapt').textContent = accelAdapt.toFixed(2);
    document.getElementById('val-cfg-nis').textContent = nisLimit.toFixed(2);
    return {
      gyro_noise: gyroNoise,
      accel_noise: accelNoise,
      accel_adapt: accelAdapt,
      accel_nis_limit: nisLimit,
    };
  }

  function recomputeReplay(preserveFrame = true) {
    if (!currentCsvText) return;
    const prevIdx = preserveFrame ? frameIndex : 0;
    replay = MEKF.runCsvText(currentCsvText, MEKF.FLAGS.STATIONARY, readTuningConfig());
    frameSlider.max = String(Math.max(0, replay.frames.length - 1));
    seekToFrame(Math.min(prevIdx, Math.max(0, replay.frames.length - 1)));
  }

  function setPlaying(next) {
    playing = next;
    playBtn.textContent = playing ? '暂停回放' : (replay && frameIndex >= replay.frames.length - 1 ? '重新播放' : '播放回放');
    lastNow = performance.now();
  }

  function seekToFrame(idx) {
    if (!replay || !replay.frames.length) return;
    frameIndex = Math.max(0, Math.min(replay.frames.length - 1, idx));
    playClock = replay.frames[frameIndex].t;
    frameSlider.value = String(frameIndex);
    updateTelemetry();
    drawCharts();
  }

  async function loadDataset(url) {
    playing = false;
    playBtn.textContent = '加载中...';
    const resp = await fetch(url);
    currentCsvText = await resp.text();
    recomputeReplay(false);
    setPlaying(true);
  }

  presetButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const p = TUNING_PRESETS[btn.dataset.preset];
      if (!p) return;
      presetButtons.forEach(b => b.classList.toggle('active', b === btn));
      cfgGyro.value = String(p.gyro);
      cfgAccel.value = String(p.accel);
      cfgAdapt.value = String(p.adapt);
      cfgNis.value = String(p.nis);
      recomputeReplay(true);
    });
  });

  [cfgGyro, cfgAccel, cfgAdapt, cfgNis].forEach(el => {
    el.addEventListener('input', () => {
      presetButtons.forEach(b => b.classList.remove('active'));
      recomputeReplay(true);
    });
  });

  dsButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      dsButtons.forEach(b => b.classList.toggle('active', b === btn));
      loadDataset(btn.dataset.csv);
    });
  });
  speedButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      speed = Number(btn.dataset.speed);
      speedButtons.forEach(b => b.classList.toggle('active', b === btn));
    });
  });
  playBtn.addEventListener('click', () => {
    if (!replay) return;
    if (!playing && frameIndex >= replay.frames.length - 1) seekToFrame(0);
    setPlaying(!playing);
  });
  resetBtn.addEventListener('click', () => { setPlaying(false); seekToFrame(0); });
  frameSlider.addEventListener('input', () => { setPlaying(false); seekToFrame(Number(frameSlider.value)); });

  // Pointer scrubbing on charts
  let scrubbing = false;
  function scrubFromEvent(e) {
    if (!replay || !replay.frames.length) return;
    const rect = chartsCanvas.getBoundingClientRect();
    const padL = 44, padR = 12;
    const usable = Math.max(1, rect.width - padL - padR);
    const u = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / usable));
    const targetT = u * replay.duration;
    let lo = 0, hi = replay.frames.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (replay.frames[mid].t < targetT) lo = mid + 1;
      else hi = mid;
    }
    setPlaying(false);
    seekToFrame(lo);
  }
  chartsCanvas.addEventListener('pointerdown', e => {
    scrubbing = true;
    chartsCanvas.setPointerCapture(e.pointerId);
    scrubFromEvent(e);
  });
  chartsCanvas.addEventListener('pointermove', e => { if (scrubbing) scrubFromEvent(e); });
  chartsCanvas.addEventListener('pointerup', () => { scrubbing = false; });
  chartsCanvas.addEventListener('pointercancel', () => { scrubbing = false; });

  // 3D Orbit controls
  let dragging = false, px = 0, py = 0;
  canvas.addEventListener('pointerdown', e => {
    dragging = true; px = e.clientX; py = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    targetYawView += (e.clientX - px) * 0.006;
    targetPitchView = Math.max(-1.3, Math.min(1.3, targetPitchView + (e.clientY - py) * 0.006));
    px = e.clientX; py = e.clientY;
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    targetCameraDistance = Math.max(2.6, Math.min(10, targetCameraDistance * Math.exp(e.deltaY * 0.001)));
  }, { passive: false });

  function quatToMat4(q) {
    const w = q[0], x = q[1], y = q[2], z = q[3];
    return new Float32Array([
      1 - 2 * (y * y + z * z), 2 * (x * y + w * z),     2 * (x * z - w * y),     0,
      2 * (x * y - w * z),     1 - 2 * (x * x + z * z), 2 * (y * z + w * x),     0,
      2 * (x * z + w * y),     2 * (y * z - w * x),     1 - 2 * (x * x + y * y), 0,
      0,                       0,                       0,                       1,
    ]);
  }
  function rotateVecByQuat(q, v) {
    const r = new Float64Array(9);
    MEKF.rotationMatrix(q, r);
    return [
      r[0] * v[0] + r[1] * v[1] + r[2] * v[2],
      r[3] * v[0] + r[4] * v[1] + r[5] * v[2],
      r[6] * v[0] + r[7] * v[1] + r[8] * v[2],
    ];
  }
  function basisZ(vec) {
    const z = normalize(vec);
    const ref = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const x = normalize(cross(ref, z)), y = cross(z, x);
    return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, 0, 0, 0, 1]);
  }
  function drawArrow(vec, length, name) {
    if (length < 1e-6) return;
    const model = basisZ(vec);
    const headLen = Math.min(0.22, length * 0.45);
    RMWebGL.drawMesh(gl, studio, arrowMeshes[name].shaft,
      mat4.multiply(mat4.create(), model, mat4.scale(mat4.create(), 1, 1, length - headLen)), true);
    const head = mat4.multiply(mat4.create(), model, mat4.translate(mat4.create(), 0, 0, length - headLen));
    mat4.multiply(head, head, mat4.scale(mat4.create(), headLen / 0.22, headLen / 0.22, headLen / 0.22));
    RMWebGL.drawMesh(gl, studio, arrowMeshes[name].tip, head, true);
  }
  function projectTag(el, point, proj, view) {
    const vx = view[0] * point[0] + view[4] * point[1] + view[8] * point[2] + view[12];
    const vy = view[1] * point[0] + view[5] * point[1] + view[9] * point[2] + view[13];
    const vz = view[2] * point[0] + view[6] * point[1] + view[10] * point[2] + view[14];
    const w = -vz;
    el.style.display = w > 0 ? '' : 'none';
    if (w <= 0) return;
    const cw = glWrap.clientWidth, ch = glWrap.clientHeight;
    el.style.left = `${Math.max(46, Math.min(cw - 46, (1 + proj[0] * vx / w) * cw / 2))}px`;
    el.style.top = `${Math.max(54, Math.min(ch - 24, (1 - proj[5] * vy / w) * ch / 2))}px`;
  }

  function formatCovCell(val) {
    const abs = Math.abs(val);
    if (abs < 1e-12) return '0';
    if (abs >= 0.01 && abs < 10) return val.toFixed(2);
    const exp = Math.floor(Math.log10(abs));
    const mant = Math.round(val / (10 ** exp));
    if (Math.abs(mant) >= 10) return `${mant > 0 ? 1 : -1}e${exp + 1}`;
    return `${mant}e${exp}`;
  }

  function heatColor(t, alpha) {
    const clamped = Math.max(0, Math.min(1, t));
    const hue = 138 - 134 * clamped;
    return `hsla(${hue.toFixed(0)}, 74%, 44%, ${alpha.toFixed(2)})`;
  }

  function updateCovInspect() {
    covCells.forEach((cell, idx) => {
      const r = Math.floor(idx / 6), c = idx % 6;
      cell.classList.toggle('active', Boolean(selectedCov && selectedCov.r === r && selectedCov.c === c));
    });
    if (!selectedCov || !replay || !replay.frames.length) return;
    const { r, c } = selectedCov;
    const P = replay.pFlat.subarray(frameIndex * 36, frameIndex * 36 + 36);
    const val = P[r * 6 + c];
    const unit = (r < 3 && c < 3) ? 'rad²' : (r >= 3 && c >= 3) ? '(rad/s)²' : 'rad·rad/s';
    if (r === c) {
      const std = Math.sqrt(Math.max(0, val));
      const extra = r < 3
        ? `标准差 ${(std * RAD2DEG).toFixed(3)}°${r === 2 ? '（重力无法观测偏航，方差保持高值）' : '（受重力观测约束显著收敛）'}`
        : `标准差 ${std.toExponential(2)} rad/s（静止触发 ZARU 时持续收敛）`;
      covInspect.innerHTML = `<b>P[${covLabels[r]}, ${covLabels[c]}] = ${val.toExponential(2)} ${unit}</b><br>${covFullNames[r]}方差，${extra}`;
      return;
    }
    const denom = Math.sqrt(Math.max(1e-24, P[r * 7] * P[c * 7]));
    const rho = Math.max(-1, Math.min(1, val / denom));
    let meaning = '两状态误差相关性较弱';
    if ((r < 3 && c >= 3) || (r >= 3 && c < 3)) {
      meaning = `姿态与零偏互协方差：修正倾角时会按相关性 ρ = ${rho.toFixed(2)} 顺带修正对应陀螺零偏`;
    } else if (r < 3 && c < 3) {
      meaning = `姿态轴间误差耦合（ρ = ${rho.toFixed(2)}），由三维斜轴转动过程产生`;
    } else {
      meaning = `零偏轴间互协方差（ρ = ${rho.toFixed(2)}）`;
    }
    covInspect.innerHTML = `<b>P[${covLabels[r]}, ${covLabels[c]}] = ${val.toExponential(2)} ${unit}</b><br>${meaning}`;
  }

  function updateTelemetry() {
    if (!replay || !replay.frames.length) return;
    const fr = replay.frames[frameIndex];
    const pOff = frameIndex * 36;
    const P = replay.pFlat.subarray(pOff, pOff + 36);

    document.getElementById('time-label').textContent = `t = ${fr.t.toFixed(3)} s / ${replay.duration.toFixed(3)} s`;
    document.getElementById('frame-label').textContent = `${frameIndex} / ${replay.frames.length - 1}`;
    document.getElementById('val-q').textContent = `(${fr.q.map(v => v.toFixed(3)).join(', ')})`;
    document.getElementById('val-euler').textContent = `${fr.euler.map(v => (v * RAD2DEG).toFixed(1) + '°').join(' / ')}`;
    document.getElementById('val-csv-euler').textContent = `${fr.csvEuler.map(v => v.toFixed(1) + '°').join(' / ')}`;
    document.getElementById('val-bias').textContent = `(${fr.bias.map(v => v.toFixed(5)).join(', ')})`;
    document.getElementById('val-acc').textContent = `${fr.accNorm.toFixed(3)} m/s² (dt=${(fr.dt * 1000).toFixed(2)}ms)`;
    document.getElementById('val-nis').textContent = `${fr.nis >= 0 ? fr.nis.toFixed(2) : '--'} / ${fr.rAdapt.toExponential(1)}`;
    document.getElementById('val-counts').textContent =
      `预${fr.predictCount} · 融${fr.accelAcceptCount} · 拒${fr.accelRejectCount} · Z${fr.zeroRateCount}`;

    const bAcc = document.getElementById('badge-accel');
    const bZaru = document.getElementById('badge-zaru');
    const bNis = document.getElementById('badge-nis');
    const accUsed = (fr.status & MEKF.STATUS.ACCEL_USED) !== 0;
    const accRej = (fr.status & MEKF.STATUS.ACCEL_REJECTED) !== 0;
    const zaruUsed = (fr.status & MEKF.STATUS.ZERO_RATE_USED) !== 0;

    bAcc.className = `badge ${accUsed ? 'ok' : accRej ? 'rej' : ''}`;
    bAcc.textContent = accUsed ? '重力观测: 已融合' : accRej ? '重力观测: 已拒绝' : '首帧初始化';
    bZaru.className = `badge ${zaruUsed ? 'zaru' : ''}`;
    bZaru.textContent = zaruUsed ? 'ZARU: 本拍更新零偏' : `ZARU 累计 ${fr.zeroRateCount} 次`;
    const nisLimit = replay.config ? replay.config.accel_nis_limit : 9.21;
    bNis.className = `badge ${fr.nis > nisLimit ? 'rej' : ''}`;
    bNis.textContent = `NIS: ${fr.nis >= 0 ? fr.nis.toFixed(2) : '--'} / ${nisLimit.toFixed(2)}`;

    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        const val = P[r * 6 + c];
        const cell = covCells[r * 6 + c];
        cell.textContent = formatCovCell(val);
        if (r === c) {
          const t = r < 3
            ? (Math.log10(Math.max(val, 1e-7)) + 6.0) / 5.1
            : (Math.log10(Math.max(val, 1e-8)) + 6.6) / 1.6;
          cell.style.background = heatColor(t, 0.42 + 0.36 * Math.max(0, Math.min(1, t)));
        } else {
          const denom = Math.sqrt(Math.max(1e-24, P[r * 7] * P[c * 7]));
          const rhoAbs = Math.min(1, Math.abs(val) / denom);
          cell.style.background = heatColor(rhoAbs, 0.14 + 0.44 * rhoAbs);
        }
      }
    }
    updateCovInspect();
  }

  function drawCharts() {
    if (!replay || !replay.frames.length) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = chartsCanvas.clientWidth, h = chartsCanvas.clientHeight;
    if (!w || !h) return;
    if (chartsCanvas.width !== Math.round(w * ratio) || chartsCanvas.height !== Math.round(h * ratio)) {
      chartsCanvas.width = Math.round(w * ratio);
      chartsCanvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const frames = replay.frames;
    const n = frames.length;
    const padL = 44, padR = 12;
    const plotW = Math.max(10, w - padL - padR);
    const gap = 8;
    const panelH = Math.max(36, (h - 28 - gap * 2) / 3);
    const dur = Math.max(0.01, replay.duration);
    const xAt = i => padL + (frames[i].t / dur) * plotW;

    const nisLimit = replay.config ? replay.config.accel_nis_limit : 9.21;
    const nisChartMax = Math.max(25, Math.ceil(nisLimit * 1.25));
    const panels = [
      { top: 10, title: 'MEKF 欧拉角 (°)  [红 roll / 绿 pitch / 蓝 yaw]', min: -115, max: 115 },
      { top: 10 + panelH + gap, title: '姿态标准差 σ_θ (°)  [红 σx / 绿 σy · 蓝 σz 不可观]', min: 0, max: 22 },
      { top: 10 + (panelH + gap) * 2, title: `重力 NIS（门限 ${nisLimit.toFixed(2)} 红虚线）与拒绝/ZARU 事件`, min: 0, max: nisChartMax },
    ];

    // Backgrounds & event strips
    for (const p of panels) {
      ctx.fillStyle = '#11141c';
      ctx.fillRect(padL, p.top, plotW, panelH);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.strokeRect(padL, p.top, plotW, panelH);
      ctx.fillStyle = '#9aa5b5';
      ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(p.title, padL + 6, p.top + 12);
    }

    // Event vertical highlights on panel 3 (subsample to pixel)
    const step = Math.max(1, Math.floor(n / 700));
    for (let i = 1; i < n; i++) {
      const st = frames[i].status;
      if (st & MEKF.STATUS.ACCEL_REJECTED) {
        ctx.fillStyle = 'rgba(242, 162, 68, 0.35)';
        ctx.fillRect(xAt(i), panels[2].top, 1.5, panelH);
      } else if (st & MEKF.STATUS.ZERO_RATE_USED) {
        ctx.fillStyle = 'rgba(0, 135, 238, 0.25)';
        ctx.fillRect(xAt(i), panels[2].top + panelH - 5, 1.5, 5);
      }
    }

    function drawSeries(panel, getValue, color, clampMin = panel.min, clampMax = panel.max) {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.3;
      let started = false;
      for (let i = 0; i < n; i += step) {
        const v = Math.max(clampMin, Math.min(clampMax, getValue(i)));
        if (!Number.isFinite(v)) continue;
        const x = xAt(i);
        const y = panel.top + panelH - ((v - clampMin) / (clampMax - clampMin)) * (panelH - 16);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Panel 1: Euler angles
    drawSeries(panels[0], i => frames[i].euler[0] * RAD2DEG, '#ef8580');
    drawSeries(panels[0], i => frames[i].euler[1] * RAD2DEG, '#72d394');
    drawSeries(panels[0], i => frames[i].euler[2] * RAD2DEG, '#78a4ed');

    // Panel 2: P std_dev in degrees
    drawSeries(panels[1], i => Math.sqrt(Math.max(0, replay.pFlat[i * 36])) * RAD2DEG, '#ef8580');
    drawSeries(panels[1], i => Math.sqrt(Math.max(0, replay.pFlat[i * 36 + 7])) * RAD2DEG, '#72d394');
    drawSeries(panels[1], i => Math.sqrt(Math.max(0, replay.pFlat[i * 36 + 14])) * RAD2DEG, '#78a4ed');

    // Panel 3: NIS threshold line & NIS curve
    const yLimit = panels[2].top + panelH - (nisLimit / panels[2].max) * (panelH - 16);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(239, 100, 100, 0.75)';
    ctx.beginPath();
    ctx.moveTo(padL, yLimit);
    ctx.lineTo(padL + plotW, yLimit);
    ctx.stroke();
    ctx.restore();
    drawSeries(panels[2], i => (frames[i].nis >= 0 ? frames[i].nis : 0), '#7ae2e6');

    // Y axis min/max labels
    ctx.fillStyle = '#7e8898';
    ctx.font = '10px ui-monospace, monospace';
    for (const p of panels) {
      ctx.fillText(String(p.max), 4, p.top + 10);
      ctx.fillText(String(p.min), 4, p.top + panelH - 2);
    }

    // Playhead cursor
    const cx = xAt(frameIndex);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, panels[0].top);
    ctx.lineTo(cx, panels[2].top + panelH);
    ctx.stroke();
  }

  function render(now) {
    const dtReal = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    if (playing && replay && replay.frames.length > 1) {
      playClock += dtReal * speed;
      if (playClock >= replay.duration) {
        seekToFrame(replay.frames.length - 1);
        setPlaying(false);
      } else {
        while (frameIndex + 1 < replay.frames.length && replay.frames[frameIndex + 1].t <= playClock) {
          frameIndex++;
        }
        frameSlider.value = String(frameIndex);
        updateTelemetry();
        drawCharts();
      }
    }

    yawView += (targetYawView - yawView) * 0.18;
    pitchView += (targetPitchView - pitchView) * 0.18;
    cameraDistance += (targetCameraDistance - cameraDistance) * 0.18;

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(glWrap.clientWidth * ratio), h = Math.round(glWrap.clientHeight * ratio);
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
    }

    if (w > 0 && h > 0) {
      gl.viewport(0, 0, w, h);
      gl.clearColor(...RMWebGL.STUDIO_BG);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);

      const aspect = w / Math.max(1, h);
      const dist = Math.max(cameraDistance, 3.6 / Math.max(0.6, aspect));
      const eye = [
        Math.sin(yawView) * Math.cos(pitchView) * dist,
        -Math.cos(yawView) * Math.cos(pitchView) * dist,
        Math.sin(pitchView) * dist + 0.12,
      ];
      const proj = mat4.perspective(mat4.create(), Math.PI / 4, aspect, 0.1, 60);
      const view = mat4.lookAt(mat4.create(), eye, [0, 0, 0], [0, 0, 1]);
      RMWebGL.setCamera(gl, studio, proj, view, eye);

      RMWebGL.drawMesh(gl, studio, grid,
        mat4.multiply(mat4.create(), mat4.translate(mat4.create(), 0, 0, -0.95), mat4.rotateX(mat4.create(), Math.PI / 2)), true);
      RMWebGL.drawMesh(gl, studio, worldAxes, mat4.create(), true);

      if (replay && replay.frames.length) {
        const fr = replay.frames[frameIndex];
        const modelMat = quatToMat4(fr.q);
        RMWebGL.drawMesh(gl, studio, heroModel, modelMat, false);

        const bx = rotateVecByQuat(fr.q, [1, 0, 0]);
        const by = rotateVecByQuat(fr.q, [0, 1, 0]);
        const bz = rotateVecByQuat(fr.q, [0, 0, 1]);
        drawArrow(bx, 1.35, 'x');
        drawArrow(by, 1.35, 'y');
        drawArrow(bz, 1.35, 'z');

        const accWorld = rotateVecByQuat(fr.q, fr.acc);
        const accWorldLen = Math.hypot(accWorld[0], accWorld[1], accWorld[2]) || 1;
        const accDir = [accWorld[0] / accWorldLen, accWorld[1] / accWorldLen, accWorld[2] / accWorldLen];
        drawArrow([0, 0, 1], 1.55, 'grav');
        drawArrow(accDir, Math.min(2.1, Math.max(0.6, 1.55 * (fr.accNorm / 9.81))), 'acc');

        projectTag(document.getElementById('body-x-tag'), bx.map(v => v * 1.48), proj, view);
        projectTag(document.getElementById('body-y-tag'), by.map(v => v * 1.48), proj, view);
        projectTag(document.getElementById('body-z-tag'), bz.map(v => v * 1.48), proj, view);
        projectTag(document.getElementById('grav-vec-tag'), [0, 0, 1.72], proj, view);
        const accScale = Math.min(2.1, Math.max(0.6, 1.55 * (fr.accNorm / 9.81))) + 0.16;
        projectTag(document.getElementById('acc-vec-tag'), accDir.map(v => v * accScale), proj, view);
      }
    }

    requestAnimationFrame(render);
  }

  window.addEventListener('resize', drawCharts);
  if (window.ResizeObserver) new ResizeObserver(drawCharts).observe(chartsCanvas);
  loadDataset('../bmi088_ins_20261213_011708.csv');
  requestAnimationFrame(render);
})();
