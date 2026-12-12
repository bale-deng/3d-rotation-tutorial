(() => {
  const canvas = document.getElementById('glcanvas');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) {
    canvas.replaceWith(Object.assign(document.createElement('p'), {
      textContent: '当前浏览器无法使用 WebGL，请检查图形加速设置。',
    }));
    return;
  }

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
  function ringGeometry(radius, color) {
    const segments = [], count = 84;
    for (let index = 0; index < count; index++) {
      const point = angle => [radius * Math.cos(angle), radius * Math.sin(angle), 0];
      segments.push([point(index * Math.PI * 2 / count), point((index + 1) * Math.PI * 2 / count), color]);
    }
    return lineSegments(segments);
  }

  const colors = {
    x: [0.93, 0.45, 0.42],
    y: [0.43, 0.83, 0.57],
    z: [0.45, 0.64, 0.93],
    intrinsic: [0.95, 0.67, 0.31],
    extrinsic: [0.4, 0.84, 0.84],
  };

  let modelLeft = null, modelRight = null;
  function rebuildModels() {
    RMWebGL.disposeMesh(gl, modelLeft);
    RMWebGL.disposeMesh(gl, modelRight);
    modelLeft = mesh(RMModels.buildGeometry({ scale: 0.84, colorful: true, xForward: true }));
    modelRight = mesh(RMModels.buildGeometry({ scale: 0.84, colorful: true, xForward: true }));
  }
  rebuildModels();
  RMModels.onChange(rebuildModels);

  const grid = mesh(RMWebGL.buildStudioGrid(1.75, 8), true);
  const worldAxes = lineSegments([
    [[0, 0, 0], [1.45, 0, 0], [0.52, 0.3, 0.29]],
    [[0, 0, 0], [0, 1.45, 0], [0.3, 0.52, 0.38]],
    [[0, 0, 0], [0, 0, 1.45], [0.31, 0.42, 0.6]],
  ]);
  const intrinsicRing = ringGeometry(1.22, colors.intrinsic);
  const extrinsicRing = ringGeometry(1.22, colors.extrinsic);
  const arrowMeshes = {};
  for (const [name, color] of Object.entries(colors)) {
    arrowMeshes[name] = {
      shaft: mesh(buildCylinder(0.018, 1, 12, color)),
      tip: mesh(buildCone(0.09, 0.23, 16, color)),
    };
  }

  const alphaInput = document.getElementById('alpha');
  const betaInput = document.getElementById('beta');
  const gammaInput = document.getElementById('gamma');
  const progressInput = document.getElementById('progress');
  const playButton = document.getElementById('play');
  const modeButtons = [document.getElementById('mode-same'), document.getElementById('mode-equiv')];
  const degrees = Math.PI / 180;

  let mode = 'same-order';
  let progress = 1, playing = false, lastFrame = 0;
  let yawView = 0.45, targetYawView = 0.45;
  let pitchView = 0.36, targetPitchView = 0.36;
  let cameraDistance = 8.6, targetCameraDistance = 8.6;

  if (window.RMViewport) {
    RMViewport.registerCamera({
      setPreset(name) {
        if (name === 'top') { targetYawView = 0; targetPitchView = 1.28; targetCameraDistance = 8.8; }
        else if (name === 'front') { targetYawView = Math.PI / 2; targetPitchView = 0.08; targetCameraDistance = 8.4; }
        else { targetYawView = 0.45; targetPitchView = 0.36; targetCameraDistance = 8.6; }
      },
      reset() { targetYawView = 0.45; targetPitchView = 0.36; targetCameraDistance = 8.6; },
    });
  }

  const rotationX = angle => mat4.rotateX(mat4.create(), angle);
  const rotationY = angle => mat4.rotateY(mat4.create(), angle);
  const rotationZ = angle => mat4.rotateZ(mat4.create(), angle);
  const multiply = (left, right) => mat4.multiply(mat4.create(), left, right);
  const translation = (x, y, z) => mat4.translate(mat4.create(), x, y, z);
  const scaled = (vector, length) => vector.map(value => value * length);
  const add = (left, right) => left.map((value, index) => value + right[index]);
  const fmt = value => (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
  const tuple = vector => `(${vector.map(fmt).join(', ')})`;

  function direction(matrix, vector) {
    return [
      matrix[0] * vector[0] + matrix[4] * vector[1] + matrix[8] * vector[2],
      matrix[1] * vector[0] + matrix[5] * vector[1] + matrix[9] * vector[2],
      matrix[2] * vector[0] + matrix[6] * vector[1] + matrix[10] * vector[2],
    ];
  }
  function matrixDifference(left, right) {
    let sum = 0;
    for (const index of [0, 1, 2, 4, 5, 6, 8, 9, 10]) sum += (left[index] - right[index]) ** 2;
    return Math.sqrt(sum);
  }
  function signedAngle(input) {
    const value = Number(input.value);
    return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}°`;
  }
  function setProgress(value) {
    progress = Math.max(0, Math.min(1, value));
    progressInput.value = String(Math.round(progress * 1000));
  }
  function pause() {
    playing = false;
    playButton.textContent = '播放三步对照';
  }

  modeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.mode;
      modeButtons.forEach(item => item.classList.toggle('active', item === btn));
      setProgress(0);
      playing = true;
      lastFrame = performance.now();
      playButton.textContent = '暂停动画';
    });
  });

  for (const input of [alphaInput, betaInput, gammaInput]) {
    input.addEventListener('input', () => { pause(); setProgress(1); });
  }
  progressInput.addEventListener('input', () => { pause(); setProgress(Number(progressInput.value) / 1000); });
  playButton.addEventListener('click', () => {
    if (playing) { pause(); return; }
    if (progress >= 1) setProgress(0);
    playing = true;
    lastFrame = performance.now();
    playButton.textContent = '暂停动画';
  });
  document.getElementById('reset').addEventListener('click', () => { pause(); setProgress(0); });
  document.getElementById('reset-angles').addEventListener('click', () => {
    alphaInput.value = '45';
    betaInput.value = '40';
    gammaInput.value = '35';
    pause();
    setProgress(1);
  });

  let dragging = false, pointerX = 0, pointerY = 0;
  canvas.addEventListener('pointerdown', event => {
    dragging = true; pointerX = event.clientX; pointerY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!dragging) return;
    targetYawView += (event.clientX - pointerX) * 0.006;
    targetPitchView = Math.max(-1.3, Math.min(1.3, targetPitchView + (event.clientY - pointerY) * 0.006));
    pointerX = event.clientX; pointerY = event.clientY;
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    targetCameraDistance = Math.max(5.5, Math.min(18, targetCameraDistance * Math.exp(event.deltaY * 0.001)));
  }, { passive: false });

  function draw(object, model, unlit = false) {
    RMWebGL.drawMesh(gl, studio, object, model, unlit);
  }
  function basisZ(vector) {
    const z = normalize(vector);
    const reference = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const x = normalize(cross(reference, z)), y = cross(z, x);
    return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0,
      z[0], z[1], z[2], 0, 0, 0, 0, 1]);
  }
  function drawArrow(origin, vector, length, name) {
    if (length < 1e-7) return;
    const model = multiply(origin, basisZ(vector));
    const headLength = Math.min(0.23, length * 0.45);
    draw(arrowMeshes[name].shaft, multiply(model, mat4.scale(mat4.create(), 1, 1, length - headLength)), true);
    let head = multiply(model, translation(0, 0, length - headLength));
    head = multiply(head, mat4.scale(mat4.create(), headLength / 0.23, headLength / 0.23, headLength / 0.23));
    draw(arrowMeshes[name].tip, head, true);
  }
  function projectTag(element, point, projection, view, offsetX = 0, offsetY = 0) {
    const vx = view[0] * point[0] + view[4] * point[1] + view[8] * point[2] + view[12];
    const vy = view[1] * point[0] + view[5] * point[1] + view[9] * point[2] + view[13];
    const vz = view[2] * point[0] + view[6] * point[1] + view[10] * point[2] + view[14];
    const w = -vz;
    element.style.display = w > 0 ? '' : 'none';
    if (w <= 0) return;
    element.style.left = `${Math.max(40, Math.min(canvas.clientWidth - 40,
      (1 + projection[0] * vx / w) * canvas.clientWidth / 2 + offsetX))}px`;
    element.style.top = `${Math.max(100, Math.min(canvas.clientHeight - 40,
      (1 - projection[5] * vy / w) * canvas.clientHeight / 2 + offsetY))}px`;
  }

  function intrinsicState(fraction, alpha, beta, gamma) {
    if (fraction <= 1 / 3) {
      const t = fraction * 3;
      return {
        stage: 0,
        matrix: rotationZ(alpha * t),
        axis: [0, 0, 1],
        label: 'Z（初始轴）· 随动转轴',
        formula: 'Rz(α·t)',
      };
    }
    if (fraction <= 2 / 3) {
      const t = fraction * 3 - 1;
      const r1 = rotationZ(alpha);
      return {
        stage: 1,
        matrix: multiply(r1, rotationY(beta * t)),
        axis: direction(r1, [0, 1, 0]),
        label: 'Y′_b · 已随动偏转',
        formula: 'Rz(α) · Ry(β·t)',
      };
    }
    const t = fraction * 3 - 2;
    const r12 = multiply(rotationZ(alpha), rotationY(beta));
    return {
      stage: 2,
      matrix: multiply(r12, rotationX(gamma * t)),
      axis: direction(r12, [1, 0, 0]),
      label: 'X″_b · 已随动偏转',
      formula: 'Rz(α) · Ry(β) · Rx(γ·t)',
    };
  }

  function extrinsicState(fraction, alpha, beta, gamma, currentMode) {
    if (currentMode === 'same-order') {
      if (fraction <= 1 / 3) {
        const t = fraction * 3;
        return {
          stage: 0,
          matrix: rotationZ(alpha * t),
          axis: [0, 0, 1],
          label: 'Z_w · 世界固定轴',
          formula: 'Rz(α·t)',
        };
      }
      if (fraction <= 2 / 3) {
        const t = fraction * 3 - 1;
        return {
          stage: 1,
          matrix: multiply(rotationY(beta * t), rotationZ(alpha)),
          axis: [0, 1, 0],
          label: 'Y_w · 世界固定轴',
          formula: 'Ry(β·t) · Rz(α)',
        };
      }
      const t = fraction * 3 - 2;
      return {
        stage: 2,
        matrix: multiply(rotationX(gamma * t), multiply(rotationY(beta), rotationZ(alpha))),
        axis: [1, 0, 0],
        label: 'X_w · 世界固定轴',
        formula: 'Rx(γ·t) · Ry(β) · Rz(α)',
      };
    }
    if (fraction <= 1 / 3) {
      const t = fraction * 3;
      return {
        stage: 0,
        matrix: rotationX(gamma * t),
        axis: [1, 0, 0],
        label: 'X_w · 世界固定轴',
        formula: 'Rx(γ·t)',
      };
    }
    if (fraction <= 2 / 3) {
      const t = fraction * 3 - 1;
      return {
        stage: 1,
        matrix: multiply(rotationY(beta * t), rotationX(gamma)),
        axis: [0, 1, 0],
        label: 'Y_w · 世界固定轴',
        formula: 'Ry(β·t) · Rx(γ)',
      };
    }
    const t = fraction * 3 - 2;
    return {
      stage: 2,
      matrix: multiply(rotationZ(alpha * t), multiply(rotationY(beta), rotationX(gamma))),
      axis: [0, 0, 1],
      label: 'Z_w · 世界固定轴',
      formula: 'Rz(α·t) · Ry(β) · Rx(γ)',
    };
  }

  function updatePanel(leftState, rightState, finalLeft, finalRight) {
    document.getElementById('alpha-value').textContent = signedAngle(alphaInput);
    document.getElementById('beta-value').textContent = signedAngle(betaInput);
    document.getElementById('gamma-value').textContent = signedAngle(gammaInput);
    document.getElementById('progress-value').textContent = `${Math.round(progress * 100)}%`;

    const stageTexts = mode === 'same-order'
      ? ['① Z / Z_w', '② Y′ / Y_w', '③ X″ / X_w']
      : ['① Z / X_w', '② Y′ / Y_w', '③ X″ / Z_w'];
    stageTexts.forEach((text, index) => {
      const el = document.getElementById(`stage-${index}`);
      el.textContent = text;
      el.classList.toggle('active', progress < 1 && leftState.stage === index);
    });

    const stepNames = mode === 'same-order'
      ? ['第 1 步：都绕 Z', '第 2 步：左绕随动 Y′ · 右绕固定 Y_w', '第 3 步：左绕随动 X″ · 右绕固定 X_w']
      : ['第 1 步：左绕 Z · 右绕固定 X_w', '第 2 步：左绕随动 Y′ · 右绕固定 Y_w', '第 3 步：左绕随动 X″ · 右绕固定 Z_w'];
    document.getElementById('progress-label').textContent = progress >= 1 ? '完整姿态' : stepNames[leftState.stage];

    const diff = matrixDifference(finalLeft, finalRight);
    const status = document.getElementById('mode-status');
    const isEquiv = mode === 'reverse-equiv';
    status.className = `status ${isEquiv ? 'equiv' : 'diff'}`;
    status.innerHTML = isEquiv
      ? '<b>逆序等价成立：</b>左按 Z→Y′→X″ 内旋、右按 X→Y→Z 外旋，中间走过的姿态完全不同，但 100% 停下时两个矩阵完全相等（差值为 0.000）。'
      : `<b>同序不同终点：</b>两侧都按 Z→Y→X 转了相同角度，但从第 2 步起转轴不再重合（左绕随动 Y′，右绕固定 Y_w），最终停在两个不同的朝向。`;

    document.getElementById('left-axis-value').textContent = tuple(leftState.axis);
    document.getElementById('left-formula').textContent = leftState.formula;
    document.getElementById('right-axis-value').textContent = tuple(rightState.axis);
    document.getElementById('right-formula').textContent = rightState.formula;
    document.getElementById('matrix-diff').textContent = `‖R_内 − R_外‖F = ${fmt(diff)}`;
  }

  function render(now) {
    if (playing) {
      setProgress(progress + Math.min(0.05, (now - lastFrame) / 6500));
      if (progress >= 1) {
        pause();
        playButton.textContent = '重新播放';
      }
      lastFrame = now;
    }

    yawView += (targetYawView - yawView) * 0.18;
    pitchView += (targetPitchView - pitchView) * 0.18;
    cameraDistance += (targetCameraDistance - cameraDistance) * 0.18;

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * pixelRatio);
    const height = Math.round(canvas.clientHeight * pixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(...RMWebGL.STUDIO_BG);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    const aspect = width / Math.max(1, height);
    const distance = Math.max(cameraDistance, 7.6 / aspect);
    const eye = [
      Math.sin(yawView) * Math.cos(pitchView) * distance,
      -Math.cos(yawView) * Math.cos(pitchView) * distance,
      Math.sin(pitchView) * distance,
    ];
    const projection = mat4.perspective(mat4.create(), Math.PI / 4, aspect, 0.1, 100);
    const view = mat4.lookAt(mat4.create(), eye, [0, 0, 0], [0, 0, 1]);
    RMWebGL.setCamera(gl, studio, projection, view, eye);

    const alpha = Number(alphaInput.value) * degrees;
    const beta = Number(betaInput.value) * degrees;
    const gamma = Number(gammaInput.value) * degrees;

    const leftOrigin = [-2.05, 0, 0];
    const rightOrigin = [2.05, 0, 0];
    const left = translation(...leftOrigin);
    const right = translation(...rightOrigin);
    const groundTurn = rotationX(Math.PI / 2);

    draw(grid, multiply(translation(-2.05, 0, -1.2), groundTurn), true);
    draw(grid, multiply(translation(2.05, 0, -1.2), groundTurn), true);
    draw(worldAxes, left, true);
    draw(worldAxes, right, true);

    const leftState = intrinsicState(progress, alpha, beta, gamma);
    const rightState = extrinsicState(progress, alpha, beta, gamma, mode);
    const finalLeft = intrinsicState(1, alpha, beta, gamma).matrix;
    const finalRight = extrinsicState(1, alpha, beta, gamma, mode).matrix;

    // 左侧：内旋模型 + 随动机体三轴 + 橙色随动激活轴与圆环
    draw(modelLeft, multiply(left, leftState.matrix));
    const leftAxes = [
      direction(leftState.matrix, [1, 0, 0]),
      direction(leftState.matrix, [0, 1, 0]),
      direction(leftState.matrix, [0, 0, 1]),
    ];
    ['x', 'y', 'z'].forEach((name, idx) => drawArrow(left, leftAxes[idx], 1.42, name));
    drawArrow(left, leftState.axis, 1.85, 'intrinsic');
    draw(intrinsicRing, multiply(left, basisZ(leftState.axis)), true);

    // 右侧：外旋模型 + 随动机体三轴 + 青色世界固定激活轴与圆环
    draw(modelRight, multiply(right, rightState.matrix));
    const rightAxes = [
      direction(rightState.matrix, [1, 0, 0]),
      direction(rightState.matrix, [0, 1, 0]),
      direction(rightState.matrix, [0, 0, 1]),
    ];
    ['x', 'y', 'z'].forEach((name, idx) => drawArrow(right, rightAxes[idx], 1.42, name));
    drawArrow(right, rightState.axis, 1.85, 'extrinsic');
    draw(extrinsicRing, multiply(right, basisZ(rightState.axis)), true);

    projectTag(document.getElementById('left-x-tag'), add(leftOrigin, scaled(leftAxes[0], 1.62)), projection, view, 14, 14);
    projectTag(document.getElementById('left-y-tag'), add(leftOrigin, scaled(leftAxes[1], 1.62)), projection, view, 16, -16);
    projectTag(document.getElementById('left-z-tag'), add(leftOrigin, scaled(leftAxes[2], 1.62)), projection, view, -16, -16);
    const leftActiveTag = document.getElementById('left-active-tag');
    leftActiveTag.textContent = leftState.label;
    projectTag(leftActiveTag, add(leftOrigin, scaled(leftState.axis, 2.02)), projection, view, 0, -18);

    projectTag(document.getElementById('right-x-tag'), add(rightOrigin, [1.58, 0, 0]), projection, view, 14, 14);
    projectTag(document.getElementById('right-y-tag'), add(rightOrigin, [0, 1.58, 0]), projection, view, 16, -16);
    projectTag(document.getElementById('right-z-tag'), add(rightOrigin, [0, 0, 1.58]), projection, view, -16, -16);
    const rightActiveTag = document.getElementById('right-active-tag');
    rightActiveTag.textContent = rightState.label;
    projectTag(rightActiveTag, add(rightOrigin, scaled(rightState.axis, 2.02)), projection, view, 0, -18);

    updatePanel(leftState, rightState, finalLeft, finalRight);
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
})();
