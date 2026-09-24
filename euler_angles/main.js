(() => {
  const canvas = document.getElementById('glcanvas');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) {
    canvas.replaceWith(Object.assign(document.createElement('p'), {
      textContent: '当前浏览器无法使用 WebGL，请检查图形加速设置。',
    }));
    return;
  }

  const vs = `
    attribute vec3 aPosition, aNormal, aColor;
    uniform mat4 uProjection, uView, uModel;
    uniform float uUnlit;
    varying vec3 vColor;
    void main() {
      vec3 n = normalize(mat3(uModel) * aNormal);
      float diffuse = 0.55 + 0.45 * max(dot(n, normalize(vec3(0.35, 0.8, 0.6))), 0.0);
      vColor = aColor * mix(diffuse, 1.0, uUnlit);
      gl_Position = uProjection * uView * uModel * vec4(aPosition, 1.0);
    }`;
  const fs = `precision mediump float; varying vec3 vColor;
    void main() { gl_FragColor = vec4(vColor, 1.0); }`;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const attr = ['Position', 'Normal', 'Color'].map(name => gl.getAttribLocation(program, `a${name}`));
  const uniforms = ['Projection', 'View', 'Model', 'Unlit'].map(name => gl.getUniformLocation(program, `u${name}`));

  function buffer(data, target) {
    const result = gl.createBuffer();
    gl.bindBuffer(target, result); gl.bufferData(target, data, gl.STATIC_DRAW);
    return result;
  }
  function mesh(geometry, lines = false) {
    return {
      buffers: [
        buffer(new Float32Array(geometry.positions), gl.ARRAY_BUFFER),
        buffer(new Float32Array(geometry.normals || Array(geometry.positions.length).fill(0)), gl.ARRAY_BUFFER),
        buffer(new Float32Array(geometry.colors), gl.ARRAY_BUFFER),
      ],
      indices: buffer(new Uint16Array(geometry.indices), gl.ELEMENT_ARRAY_BUFFER),
      count: geometry.indices.length,
      mode: lines ? gl.LINES : gl.TRIANGLES,
    };
  }
  function lineSegments(segments) {
    const positions = [], colors = [], indices = [];
    for (const [from, to, color] of segments) {
      const offset = positions.length / 3;
      positions.push(...from, ...to); colors.push(...color, ...color); indices.push(offset, offset + 1);
    }
    return mesh({ positions, colors, indices }, true);
  }
  function recolor(geometry, color) {
    for (let index = 0; index < geometry.colors.length; index += 3) {
      geometry.colors[index] = color[0]; geometry.colors[index + 1] = color[1]; geometry.colors[index + 2] = color[2];
    }
    return geometry;
  }
  function aircraft(colorful, color = null) {
    const geometry = buildAirplane(0.78, colorful);
    if (color) recolor(geometry, color);
    for (const values of [geometry.positions, geometry.normals]) {
      for (let index = 0; index < values.length; index += 3) {
        const x = values[index], y = values[index + 1], z = values[index + 2];
        values[index] = z; values[index + 1] = x; values[index + 2] = y;
      }
    }
    return mesh(geometry);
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
    x: [0.93, 0.45, 0.42], y: [0.43, 0.83, 0.57], z: [0.45, 0.64, 0.93],
    current: [1.0, 0.67, 0.3], yaw: [0.95, 0.67, 0.31], roll: [0.4, 0.84, 0.84],
    world: [0.35, 0.43, 0.41], poseA: [0.95, 0.58, 0.12], poseB: [0.34, 0.75, 0.79],
  };
  const plane = aircraft(true);
  const planeA = aircraft(false, colors.poseA);
  const planeB = aircraft(false, colors.poseB);
  const grid = mesh(buildGrid(1.75, 8, [0.23, 0.3, 0.29]), true);
  const worldAxes = lineSegments([
    [[0, 0, 0], [1.45, 0, 0], [0.52, 0.3, 0.29]],
    [[0, 0, 0], [0, 1.45, 0], [0.3, 0.52, 0.38]],
    [[0, 0, 0], [0, 0, 1.45], [0.31, 0.42, 0.6]],
  ]);
  const yawRing = ringGeometry(1.18, colors.yaw);
  const rollRing = ringGeometry(1.11, colors.roll);
  const arrowMeshes = {};
  for (const [name, color] of Object.entries(colors)) {
    arrowMeshes[name] = {
      shaft: mesh(buildCylinder(0.018, 1, 12, color)),
      tip: mesh(buildCone(0.09, 0.23, 16, color)),
    };
  }

  const yawInput = document.getElementById('yaw');
  const pitchInput = document.getElementById('pitch');
  const rollInput = document.getElementById('roll');
  const progressInput = document.getElementById('progress');
  const playButton = document.getElementById('play');
  const degrees = Math.PI / 180;
  let progress = 1, playing = false, lastFrame = 0;
  let yawView = 0.43, pitchView = 0.34, cameraDistance = 11.4;

  const rotationX = angle => mat4.rotateX(mat4.create(), angle);
  const rotationY = angle => mat4.rotateY(mat4.create(), angle);
  const rotationZ = angle => mat4.rotateZ(mat4.create(), angle);
  const multiply = (left, right) => mat4.multiply(mat4.create(), left, right);
  const zyx = (yaw, pitch, roll) => multiply(multiply(rotationZ(yaw), rotationY(pitch)), rotationX(roll));
  function direction(matrix, vector) {
    return [
      matrix[0] * vector[0] + matrix[4] * vector[1] + matrix[8] * vector[2],
      matrix[1] * vector[0] + matrix[5] * vector[1] + matrix[9] * vector[2],
      matrix[2] * vector[0] + matrix[6] * vector[1] + matrix[10] * vector[2],
    ];
  }
  const translation = (x, y, z) => mat4.translate(mat4.create(), x, y, z);
  const scaled = (vector, length) => vector.map(value => value * length);
  const add = (left, right) => left.map((value, index) => value + right[index]);
  const fmt = value => (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
  const tuple = vector => `(${vector.map(fmt).join(', ')})`;

  function stagedMatrix(fraction, yaw, pitch, roll) {
    if (fraction <= 1 / 3) return rotationZ(yaw * fraction * 3);
    if (fraction <= 2 / 3) return multiply(rotationZ(yaw), rotationY(pitch * (fraction * 3 - 1)));
    return multiply(multiply(rotationZ(yaw), rotationY(pitch)), rotationX(roll * (fraction * 3 - 2)));
  }
  function currentStageAxis(fraction, yaw, pitch) {
    if (fraction <= 1 / 3) return { name: 'Z_w · yaw', vector: [0, 0, 1], stage: 0 };
    if (fraction <= 2 / 3) return { name: "Y′_b · pitch", vector: direction(rotationZ(yaw), [0, 1, 0]), stage: 1 };
    return { name: "X″_b · roll", vector: direction(multiply(rotationZ(yaw), rotationY(pitch)), [1, 0, 0]), stage: 2 };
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
  function pause() { playing = false; playButton.textContent = '播放三步旋转'; }
  function setAngles(yaw, pitch, roll) {
    yawInput.value = String(yaw); pitchInput.value = String(pitch); rollInput.value = String(roll);
    pause(); setProgress(1);
  }
  for (const input of [yawInput, pitchInput, rollInput]) {
    input.addEventListener('input', () => { pause(); setProgress(1); });
  }
  progressInput.addEventListener('input', () => { pause(); setProgress(Number(progressInput.value) / 1000); });
  playButton.addEventListener('click', () => {
    if (playing) { pause(); return; }
    if (progress >= 1) setProgress(0);
    playing = true; lastFrame = performance.now(); playButton.textContent = '暂停动画';
  });
  document.getElementById('reset').addEventListener('click', () => { pause(); setProgress(0); });
  document.getElementById('normal').addEventListener('click', () => setAngles(35, 35, -25));
  document.getElementById('lock-positive').addEventListener('click', () => setAngles(35, 90, -25));
  document.getElementById('lock-negative').addEventListener('click', () => setAngles(35, -90, -25));

  let dragging = false, pointerX = 0, pointerY = 0;
  canvas.addEventListener('pointerdown', event => {
    dragging = true; pointerX = event.clientX; pointerY = event.clientY; canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!dragging) return;
    yawView += (event.clientX - pointerX) * 0.006;
    pitchView = Math.max(-1.3, Math.min(1.3, pitchView + (event.clientY - pointerY) * 0.006));
    pointerX = event.clientX; pointerY = event.clientY;
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', event => {
    event.preventDefault(); cameraDistance = Math.max(8.5, Math.min(20, cameraDistance * Math.exp(event.deltaY * 0.001)));
  }, { passive: false });

  function draw(object, model, unlit = false) {
    for (let index = 0; index < 3; index++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, object.buffers[index]);
      gl.enableVertexAttribArray(attr[index]);
      gl.vertexAttribPointer(attr[index], 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, object.indices);
    gl.uniformMatrix4fv(uniforms[2], false, model);
    gl.uniform1f(uniforms[3], unlit ? 1 : 0);
    gl.drawElements(object.mode, object.count, gl.UNSIGNED_SHORT, 0);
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
  function ringModel(origin, axis) { return multiply(origin, basisZ(axis)); }
  function projectTag(element, point, projection, view, offsetX = 0, offsetY = 0) {
    const vx = view[0] * point[0] + view[4] * point[1] + view[8] * point[2] + view[12];
    const vy = view[1] * point[0] + view[5] * point[1] + view[9] * point[2] + view[13];
    const vz = view[2] * point[0] + view[6] * point[1] + view[10] * point[2] + view[14];
    const w = -vz;
    element.style.display = w > 0 ? '' : 'none';
    if (w <= 0) return;
    element.style.left = `${Math.max(40, Math.min(canvas.clientWidth - 40,
      (1 + projection[0] * vx / w) * canvas.clientWidth / 2 + offsetX))}px`;
    element.style.top = `${Math.max(70, Math.min(canvas.clientHeight - 35,
      (1 - projection[5] * vy / w) * canvas.clientHeight / 2 + offsetY))}px`;
  }
  function updatePanel(yaw, pitch, roll, finalMatrix, rollAxis, comparisonMatrix) {
    document.getElementById('yaw-value').textContent = signedAngle(yawInput);
    document.getElementById('pitch-value').textContent = signedAngle(pitchInput);
    document.getElementById('roll-value').textContent = signedAngle(rollInput);
    document.getElementById('progress-value').textContent = `${Math.round(progress * 100)}%`;
    const stage = currentStageAxis(progress, yaw, pitch).stage;
    const labels = ['yaw 绕 Z', "pitch 绕 Y′", "roll 绕 X″"];
    document.getElementById('progress-label').textContent = progress >= 1 ? '完整姿态' : labels[stage];
    ['yaw', 'pitch', 'roll'].forEach((name, index) => {
      document.getElementById(`stage-${name}`).classList.toggle('active', progress < 1 && stage === index);
    });
    const cosine = Math.cos(pitch), alignment = Math.abs(dot([0, 0, 1], rollAxis));
    const locked = Math.abs(cosine) < 0.02;
    const status = document.getElementById('lock-status');
    status.classList.toggle('locked', locked);
    status.innerHTML = locked
      ? `<b>万向锁：</b>pitch = ${signedAngle(pitchInput)}，yaw 轴与 roll 轴已经共线。姿态 A 和姿态 B 使用不同 yaw/roll，却得到同一个旋转矩阵。`
      : `<b>当前未锁定：</b>两根轴尚未共线；越接近 ±90°，欧拉角速率映射越病态。点击“锁定 ±90°”可直接观察重合。`;
    document.getElementById('roll-axis-value').textContent = tuple(rollAxis);
    document.getElementById('axis-alignment').textContent = `|Z_w · X″_b| = ${fmt(alignment)}`;
    document.getElementById('jacobian-det').textContent = `cos θ = ${fmt(cosine)}`;
    document.getElementById('matrix-difference').textContent = `‖R_A − R_B‖F = ${fmt(matrixDifference(finalMatrix, comparisonMatrix))}`;
    const values = [finalMatrix[0], finalMatrix[4], finalMatrix[8], finalMatrix[1], finalMatrix[5], finalMatrix[9], finalMatrix[2], finalMatrix[6], finalMatrix[10]];
    document.getElementById('matrix').innerHTML = values.map(value => `<span>${fmt(value)}</span>`).join('');
  }

  function render(now) {
    if (playing) {
      setProgress(progress + Math.min(0.05, (now - lastFrame) / 6500));
      if (progress >= 1) { pause(); playButton.textContent = '重新播放'; }
      lastFrame = now;
    }
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * pixelRatio), height = Math.round(canvas.clientHeight * pixelRatio);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0, 0, width, height); gl.clearColor(0.09, 0.115, 0.116, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const aspect = width / Math.max(1, height);
    const distance = Math.max(cameraDistance, 10.2 / aspect);
    const eye = [Math.sin(yawView) * Math.cos(pitchView) * distance,
      -Math.cos(yawView) * Math.cos(pitchView) * distance, Math.sin(pitchView) * distance];
    const projection = mat4.perspective(mat4.create(), Math.PI / 4, aspect, 0.1, 100);
    const view = mat4.lookAt(mat4.create(), eye, [0, 0, 0], [0, 0, 1]);
    gl.uniformMatrix4fv(uniforms[0], false, projection); gl.uniformMatrix4fv(uniforms[1], false, view);

    const yaw = Number(yawInput.value) * degrees;
    const pitch = Number(pitchInput.value) * degrees;
    const roll = Number(rollInput.value) * degrees;
    const leftOrigin = [-2.3, 0, 0], rightOrigin = [2.3, 0, 0];
    const left = translation(...leftOrigin), right = translation(...rightOrigin);
    const groundTurn = rotationX(Math.PI / 2);
    draw(grid, multiply(translation(-2.3, 0, -1.2), groundTurn), true);
    draw(grid, multiply(translation(2.3, 0, -1.2), groundTurn), true);
    draw(worldAxes, left, true); draw(worldAxes, right, true);

    const staged = stagedMatrix(progress, yaw, pitch, roll);
    draw(plane, multiply(left, staged));
    const bodyAxes = [direction(staged, [1, 0, 0]), direction(staged, [0, 1, 0]), direction(staged, [0, 0, 1])];
    ['x', 'y', 'z'].forEach((name, index) => drawArrow(left, bodyAxes[index], 1.43, name));
    const activeAxis = currentStageAxis(progress, yaw, pitch);
    drawArrow(left, activeAxis.vector, 1.78, 'current');

    const finalMatrix = zyx(yaw, pitch, roll);
    const comparisonDelta = 35 * degrees;
    const rollDeltaSign = pitch < 0 ? -1 : 1;
    const comparisonMatrix = zyx(yaw + comparisonDelta, pitch, roll + comparisonDelta * rollDeltaSign);
    draw(planeA, multiply(right, finalMatrix));
    const comparisonModel = multiply(multiply(right, comparisonMatrix),
      mat4.scale(mat4.create(), 0.82, 0.82, 0.82));
    draw(planeB, comparisonModel);
    const rollAxis = direction(multiply(rotationZ(yaw), rotationY(pitch)), [1, 0, 0]);
    drawArrow(right, [0, 0, 1], 1.9, 'yaw');
    drawArrow(right, rollAxis, 1.9, 'roll');
    draw(yawRing, ringModel(right, [0, 0, 1]), true);
    draw(rollRing, ringModel(right, rollAxis), true);

    projectTag(document.getElementById('body-x-tag'), add(leftOrigin, scaled(bodyAxes[0], 1.65)), projection, view, 18, 16);
    projectTag(document.getElementById('body-y-tag'), add(leftOrigin, scaled(bodyAxes[1], 1.65)), projection, view, 20, -18);
    projectTag(document.getElementById('body-z-tag'), add(leftOrigin, scaled(bodyAxes[2], 1.65)), projection, view, -20, -20);
    const currentTag = document.getElementById('current-axis-tag');
    currentTag.textContent = `${activeAxis.name} · 当前转轴`;
    projectTag(currentTag, add(leftOrigin, scaled(activeAxis.vector, 1.96)), projection, view, 0, 18);
    projectTag(document.getElementById('yaw-axis-tag'), add(rightOrigin, [0, 0, 2.08]), projection, view, -44, -8);
    projectTag(document.getElementById('roll-axis-tag'), add(rightOrigin, scaled(rollAxis, 2.08)), projection, view, 46, 10);
    const noseA = direction(finalMatrix, [1, 0, 0]), noseB = direction(comparisonMatrix, [1, 0, 0]);
    projectTag(document.getElementById('pose-a-tag'), add(rightOrigin, scaled(noseA, 1.25)), projection, view, -32, 28);
    projectTag(document.getElementById('pose-b-tag'), add(rightOrigin, scaled(noseB, 1.25)), projection, view, 34, -28);
    updatePanel(yaw, pitch, roll, finalMatrix, rollAxis, comparisonMatrix);
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
})();
