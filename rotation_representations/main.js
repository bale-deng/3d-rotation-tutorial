(() => {
  const canvas = document.getElementById('glcanvas');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) {
    canvas.replaceWith(Object.assign(document.createElement('p'), {
      textContent: '当前浏览器无法使用 WebGL，请检查图形加速设置。',
    }));
    return;
  }

  const vertexSource = `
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
  const fragmentSource = `precision mediump float; varying vec3 vColor;
    void main() { gl_FragColor = vec4(vColor, 1.0); }`;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const attributes = ['Position', 'Normal', 'Color'].map(name => gl.getAttribLocation(program, `a${name}`));
  const uniforms = ['Projection', 'View', 'Model', 'Unlit'].map(name => gl.getUniformLocation(program, `u${name}`));
  function makeBuffer(data, target) {
    const result = gl.createBuffer();
    gl.bindBuffer(target, result);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return result;
  }
  function mesh(geometry, lines = false) {
    return {
      buffers: [
        makeBuffer(new Float32Array(geometry.positions), gl.ARRAY_BUFFER),
        makeBuffer(new Float32Array(geometry.normals || Array(geometry.positions.length).fill(0)), gl.ARRAY_BUFFER),
        makeBuffer(new Float32Array(geometry.colors), gl.ARRAY_BUFFER),
      ],
      indices: makeBuffer(new Uint16Array(geometry.indices), gl.ELEMENT_ARRAY_BUFFER),
      count: geometry.indices.length,
      mode: lines ? gl.LINES : gl.TRIANGLES,
    };
  }
  function lineSegments(segments) {
    const positions = [], colors = [], indices = [];
    for (const [start, end, color] of segments) {
      const index = positions.length / 3;
      positions.push(...start, ...end);
      colors.push(...color, ...color);
      indices.push(index, index + 1);
    }
    return mesh({ positions, colors, indices }, true);
  }
  function ringSegments(radius, plane, color, dashed = false) {
    const segments = [], count = 80;
    for (let index = 0; index < count; index++) {
      if (dashed && index % 3 === 2) continue;
      const point = angle => {
        const a = radius * Math.cos(angle), b = radius * Math.sin(angle);
        return plane === 'xy' ? [a, b, 0] : plane === 'xz' ? [a, 0, b] : [0, a, b];
      };
      segments.push([point(index * Math.PI * 2 / count),
        point((index + 1) * Math.PI * 2 / count), color]);
    }
    return segments;
  }
  function airplaneWithXForward() {
    const geometry = buildAirplane(1, true);
    for (const values of [geometry.positions, geometry.normals]) {
      for (let index = 0; index < values.length; index += 3) {
        const oldX = values[index], oldY = values[index + 1], oldZ = values[index + 2];
        values[index] = oldZ;
        values[index + 1] = oldX;
        values[index + 2] = oldY;
      }
    }
    return geometry;
  }

  const airplane = mesh(airplaneWithXForward());
  const grid = mesh(buildGrid(2.25, 10, [0.22, 0.3, 0.28]), true);
  const gimbalRing = lineSegments(ringSegments(1.3, 'xy', [0.38, 0.56, 0.61]));
  const principalSphere = lineSegments(['xy', 'xz', 'yz'].flatMap(plane =>
    ringSegments(Math.PI * 0.38, plane, [0.3, 0.48, 0.44], true)));
  const quaternionCircle = lineSegments(ringSegments(1.28, 'xy', [0.48, 0.42, 0.32]));
  const quaternionAxes = lineSegments([
    [[-1.55, 0, 0], [1.55, 0, 0], [0.5, 0.58, 0.55]],
    [[0, -1.55, 0], [0, 1.55, 0], [0.42, 0.58, 0.54]],
  ]);
  const arrowColors = {
    yaw: [0.43, 0.64, 0.95], roll: [1, 0.66, 0.34],
    x: [0.91, 0.43, 0.4], y: [0.43, 0.8, 0.54], z: [0.43, 0.61, 0.9],
    rotvec: [0.52, 0.88, 0.69], boundary: [0.45, 0.5, 0.48],
    quaternion: [1, 0.66, 0.37], antipode: [0.45, 0.82, 0.88],
  };
  const arrows = {};
  for (const [name, color] of Object.entries(arrowColors)) {
    arrows[name] = {
      shaft: mesh(buildCylinder(0.014, 1, 12, color)),
      tip: mesh(buildCone(0.08, 0.2, 16, color)),
    };
  }

  const scenarioButtons = [...document.querySelectorAll('[data-mode]')];
  const axisControls = document.getElementById('axis-controls');
  const preset = document.getElementById('axis-preset');
  const axisFields = ['x', 'y', 'z'].map(name => document.getElementById(`axis-${name}`));
  const angleInput = document.getElementById('angle');
  const progressInput = document.getElementById('progress');
  const playButton = document.getElementById('play');
  let mode = 'lock';
  let axis = normalize([1, 0.7, -0.8]);
  let progress = 1;
  let playing = false;
  let lastFrame = 0;
  let cameraYaw = 0.58;
  let cameraPitch = 0.34;
  let cameraDistance = 5.6;

  const descriptions = {
    lock: '令 Z–Y′–X″ 欧拉角的 pitch 从 0° 走到 90°。左上角能看到世界 yaw 轴 Z_w 与机体 roll 轴 X″_b 逐渐重合；另外三个表示仍保持有效。',
    rotvec: '物体绕固定轴连续转到 220°。物理姿态连续，但主值旋转矢量到达半径 π 的球面后，会跳到对径方向再向球心缩短。',
    quaternion: '物体绕固定轴转满 360°。四元数从 +1 沿 S³ 大圆走到 −1；起点和终点四元数相反，却表示同一个物理姿态。',
    regular: '自由选择单位转轴 u 和目标角 θ。四个窗口同步显示当前姿态及三种表示的结构。',
  };

  function readAxis() {
    const raw = axisFields.map(field => Number(field.value));
    const length = Math.hypot(...raw);
    const hint = document.getElementById('axis-hint');
    if (!Number.isFinite(length) || length < 1e-9) {
      hint.textContent = '转轴不能是零向量；当前保持上一根有效转轴。';
      hint.style.color = '#ffc077';
      return;
    }
    axis = raw.map(value => value / length);
    hint.textContent = '输入向量会自动归一化为单位转轴 u。';
    hint.style.color = '';
  }
  function setProgress(value) {
    progress = Math.max(0, Math.min(1, value));
    progressInput.value = String(Math.round(progress * 1000));
  }
  function pause() {
    playing = false;
    playButton.textContent = '播放动画';
  }
  function selectMode(nextMode) {
    mode = nextMode;
    scenarioButtons.forEach(button => button.classList.toggle('active', button.dataset.mode === mode));
    axisControls.hidden = mode !== 'regular';
    document.getElementById('scenario-description').textContent = descriptions[mode];
    pause();
    setProgress(1);
  }
  scenarioButtons.forEach(button => button.addEventListener('click', () => selectMode(button.dataset.mode)));
  preset.addEventListener('change', () => {
    const choices = { oblique: [1, 0.7, -0.8], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
    if (choices[preset.value]) axisFields.forEach((field, index) => {
      field.value = choices[preset.value][index];
    });
    axisFields.forEach(field => { field.disabled = preset.value !== 'custom'; });
    readAxis(); pause(); setProgress(1);
  });
  axisFields.forEach(field => field.addEventListener('input', () => { readAxis(); pause(); setProgress(1); }));
  angleInput.addEventListener('input', () => { pause(); setProgress(1); });
  progressInput.addEventListener('input', () => { pause(); setProgress(Number(progressInput.value) / 1000); });
  playButton.addEventListener('click', () => {
    if (playing) { pause(); return; }
    if (progress >= 1) setProgress(0);
    playing = true;
    lastFrame = performance.now();
    playButton.textContent = '暂停动画';
  });
  document.getElementById('reset').addEventListener('click', () => { pause(); setProgress(0); });
  preset.dispatchEvent(new Event('change'));
  const requestedMode = new URLSearchParams(window.location.search).get('mode');
  selectMode(descriptions[requestedMode] ? requestedMode : 'lock');

  let dragging = false, pointerX = 0, pointerY = 0;
  canvas.addEventListener('pointerdown', event => {
    dragging = true; pointerX = event.clientX; pointerY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!dragging) return;
    cameraYaw += (event.clientX - pointerX) * 0.006;
    cameraPitch = Math.max(-1.25, Math.min(1.25, cameraPitch + (event.clientY - pointerY) * 0.006));
    pointerX = event.clientX; pointerY = event.clientY;
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    cameraDistance = Math.max(4.2, Math.min(9, cameraDistance * Math.exp(event.deltaY * 0.001)));
  }, { passive: false });

  function multiply3(a, b) {
    const result = Array(9).fill(0);
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        for (let index = 0; index < 3; index++) {
          result[row * 3 + column] += a[row * 3 + index] * b[index * 3 + column];
        }
      }
    }
    return result;
  }
  function rotationX(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return [1, 0, 0, 0, c, -s, 0, s, c];
  }
  function rotationY(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return [c, 0, s, 0, 1, 0, -s, 0, c];
  }
  function rotationZ(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return [c, -s, 0, s, c, 0, 0, 0, 1];
  }
  function zyx(yaw, pitch, roll) {
    return multiply3(multiply3(rotationZ(yaw), rotationY(pitch)), rotationX(roll));
  }
  function rotationMatrix(u, theta) {
    const [x, y, z] = u;
    const c = Math.cos(theta), s = Math.sin(theta), t = 1 - c;
    return [
      t * x * x + c, t * x * y - s * z, t * x * z + s * y,
      t * x * y + s * z, t * y * y + c, t * y * z - s * x,
      t * x * z - s * y, t * y * z + s * x, t * z * z + c,
    ];
  }
  function applyMatrix(matrix, vector) {
    return [
      matrix[0] * vector[0] + matrix[1] * vector[1] + matrix[2] * vector[2],
      matrix[3] * vector[0] + matrix[4] * vector[1] + matrix[5] * vector[2],
      matrix[6] * vector[0] + matrix[7] * vector[1] + matrix[8] * vector[2],
    ];
  }
  function matrix3ToMat4(matrix) {
    return new Float32Array([
      matrix[0], matrix[3], matrix[6], 0,
      matrix[1], matrix[4], matrix[7], 0,
      matrix[2], matrix[5], matrix[8], 0,
      0, 0, 0, 1,
    ]);
  }
  function quaternion(u, theta) {
    const half = theta / 2, sine = Math.sin(half);
    return [Math.cos(half), u[0] * sine, u[1] * sine, u[2] * sine];
  }
  function matrixToQuaternion(matrix) {
    const trace = matrix[0] + matrix[4] + matrix[8];
    let w, x, y, z;
    if (trace > 0) {
      const s = 2 * Math.sqrt(trace + 1);
      w = 0.25 * s; x = (matrix[7] - matrix[5]) / s;
      y = (matrix[2] - matrix[6]) / s; z = (matrix[3] - matrix[1]) / s;
    } else if (matrix[0] > matrix[4] && matrix[0] > matrix[8]) {
      const s = 2 * Math.sqrt(1 + matrix[0] - matrix[4] - matrix[8]);
      w = (matrix[7] - matrix[5]) / s; x = 0.25 * s;
      y = (matrix[1] + matrix[3]) / s; z = (matrix[2] + matrix[6]) / s;
    } else if (matrix[4] > matrix[8]) {
      const s = 2 * Math.sqrt(1 + matrix[4] - matrix[0] - matrix[8]);
      w = (matrix[2] - matrix[6]) / s; x = (matrix[1] + matrix[3]) / s;
      y = 0.25 * s; z = (matrix[5] + matrix[7]) / s;
    } else {
      const s = 2 * Math.sqrt(1 + matrix[8] - matrix[0] - matrix[4]);
      w = (matrix[3] - matrix[1]) / s; x = (matrix[2] + matrix[6]) / s;
      y = (matrix[5] + matrix[7]) / s; z = 0.25 * s;
    }
    const length = Math.hypot(w, x, y, z);
    w /= length; x /= length; y /= length; z /= length;
    return w < 0 ? [-w, -x, -y, -z] : [w, x, y, z];
  }
  function applyQuaternion(q, vector) {
    const qv = [q[1], q[2], q[3]];
    const first = cross(qv, vector), second = cross(qv, first);
    return vector.map((value, index) => value + 2 * q[0] * first[index] + 2 * second[index]);
  }
  function applyRodrigues(u, theta, vector) {
    const uxv = cross(u, vector), uv = dot(u, vector);
    return vector.map((value, index) => value * Math.cos(theta) + uxv[index] * Math.sin(theta)
      + u[index] * uv * (1 - Math.cos(theta)));
  }
  function principalFromQuaternion(input) {
    let q = [...input];
    if (q[0] < 0) q = q.map(value => -value);
    const vectorLength = Math.hypot(q[1], q[2], q[3]);
    if (vectorLength < 1e-8) return { axis: [1, 0, 0], angle: 0 };
    return {
      axis: [q[1] / vectorLength, q[2] / vectorLength, q[3] / vectorLength],
      angle: 2 * Math.atan2(vectorLength, q[0]),
    };
  }
  function deriveEuler(matrix) {
    const pitch = Math.asin(Math.max(-1, Math.min(1, -matrix[6])));
    if (Math.abs(Math.cos(pitch)) < 1e-7) return { yaw: Math.atan2(-matrix[1], matrix[4]), pitch, roll: 0 };
    return { yaw: Math.atan2(matrix[3], matrix[0]), pitch, roll: Math.atan2(matrix[7], matrix[8]) };
  }
  function currentState() {
    const degrees = Math.PI / 180;
    if (mode === 'lock') {
      const yaw = 35 * degrees, pitch = 90 * degrees * progress, roll = -25 * degrees;
      const matrix = zyx(yaw, pitch, roll), q = matrixToQuaternion(matrix);
      return { matrix, q, principal: principalFromQuaternion(q), yaw, pitch, roll,
        rawAxis: null, rawAngle: null };
    }
    const targetDegrees = mode === 'rotvec' ? 220 : mode === 'quaternion' ? 360 : Number(angleInput.value);
    const rawAngle = targetDegrees * degrees * progress;
    const matrix = rotationMatrix(axis, rawAngle), q = quaternion(axis, rawAngle);
    return { matrix, q, principal: principalFromQuaternion(q), ...deriveEuler(matrix),
      rawAxis: axis, rawAngle };
  }

  const fmt = value => (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
  const tuple = values => `(${values.map(fmt).join(', ')})`;
  const toDegrees = radians => radians * 180 / Math.PI;
  const normDifference = (a, b) => Math.hypot(...a.map((value, index) => value - b[index]));
  function updateReadouts(state) {
    const { matrix, q, principal, yaw, pitch } = state;
    const columns = [[matrix[0], matrix[3], matrix[6]], [matrix[1], matrix[4], matrix[7]],
      [matrix[2], matrix[5], matrix[8]]];
    const determinant = dot(columns[0], cross(columns[1], columns[2]));
    const orthogonalityError = Math.max(
      Math.abs(dot(columns[0], columns[1])), Math.abs(dot(columns[0], columns[2])),
      Math.abs(dot(columns[1], columns[2])), ...columns.map(column => Math.abs(Math.hypot(...column) - 1)));
    const rollAxis = applyMatrix(multiply3(rotationZ(yaw), rotationY(pitch)), [1, 0, 0]);
    const alignment = Math.abs(dot([0, 0, 1], rollAxis));
    const jacobian = Math.cos(pitch);
    const principalVector = principal.axis.map(value => value * principal.angle);

    document.getElementById('progress-value').textContent = `${Math.round(progress * 100)}%`;
    document.getElementById('angle-value').textContent = `${angleInput.value}°`;
    document.getElementById('pose-status').textContent =
      `pitch=${toDegrees(pitch).toFixed(1)}° · |Z_w·X″_b|=${alignment.toFixed(3)} · cosθ=${fmt(jacobian)}`;
    document.getElementById('matrix-status').textContent =
      `det R=${determinant.toFixed(3)} · 正交误差=${orthogonalityError.toExponential(1)}`;
    document.getElementById('rotvec-status').textContent =
      `‖r‖=${toDegrees(principal.angle).toFixed(1)}° · r=${tuple(principalVector)}`;
    document.getElementById('quaternion-status').textContent =
      `q=${tuple(q)} · ‖q‖=${Math.hypot(...q).toFixed(3)}`;

    const matrixElement = document.getElementById('matrix');
    matrixElement.replaceChildren(...matrix.map(value =>
      Object.assign(document.createElement('span'), { textContent: fmt(value) })));
    document.getElementById('matrix-property').textContent =
      `det(R) = ${determinant.toFixed(6)} · ‖RᵀR − I‖max = ${orthogonalityError.toExponential(2)}`;
    document.getElementById('rotvec-value').textContent = `r = ${tuple(principalVector)} rad`;
    document.getElementById('rotvec-property').textContent =
      `主值角 ‖r‖ = ${toDegrees(principal.angle).toFixed(1)}° · 主值轴 u = ${tuple(principal.axis)}`;
    document.getElementById('quaternion-value').textContent =
      `q = ${tuple(q)}   −q = ${tuple(q.map(value => -value))}`;
    document.getElementById('quaternion-property').textContent =
      `‖q‖ = ${Math.hypot(...q).toFixed(6)} · w = ${fmt(q[0])}`;

    const rotvecWarning = document.getElementById('rotvec-warning');
    const quaternionNote = document.getElementById('quaternion-note');
    const phenomenon = document.getElementById('phenomenon-status');
    if (mode === 'lock') {
      rotvecWarning.textContent = '万向锁是欧拉角坐标的奇异性；当前旋转矢量仍是有限值。';
      quaternionNote.textContent = '单位四元数在 pitch = 90° 处仍连续、归一，不会丢失自由度。';
      phenomenon.innerHTML = `<b>万向锁观察：</b>det J = cos(pitch) = ${fmt(jacobian)}。` +
        '当它变成 0 时，yaw 轴和 roll 轴重合；R、r、q 的数值仍然有效。';
    } else if (mode === 'rotvec') {
      const crossed = state.rawAngle > Math.PI;
      rotvecWarning.textContent = crossed
        ? `物理角 ${toDegrees(state.rawAngle).toFixed(1)}° 已越过 π；主值改用反向轴与 ${toDegrees(principal.angle).toFixed(1)}°。`
        : '绿色向量向半径 π 的球面增长；到达边界时 πu 与 −πu 表示同一姿态。';
      quaternionNote.textContent = '同一过程中四元数轨迹连续穿过 w = 0，不需要在 180° 跳变。';
      phenomenon.innerHTML = '<b>旋转矢量观察：</b>物体运动连续，但主值 r 在 180° 处从球面一点切换到对径点。有限差分会把这次分支切换误认为巨大的导数。';
    } else if (mode === 'quaternion') {
      rotvecWarning.textContent = '主值旋转矢量在 180° 处分支；右下四元数大圆轨迹则继续连续前进。';
      quaternionNote.textContent = '转满 360° 时 q 从 +1 走到 −1。q 与 −q 不同，但产生同一个旋转矩阵。';
      phenomenon.innerHTML = '<b>四元数观察：</b>物理姿态转一整圈回到原点，四元数只走到对径点 −q；需要转 720° 才会回到原四元数。';
    } else {
      rotvecWarning.textContent = principal.angle > Math.PI - 0.02
        ? '接近主值球边界：πu 与 −πu 表示同一姿态。'
        : '当前位于主值球内部；半径是角度，方向是旋转轴。';
      quaternionNote.textContent = 'q 与 −q 始终产生相同旋转；连续序列通常选择与上一帧点积为正的符号。';
      phenomenon.innerHTML = '<b>常规观察：</b>调整同一旋转后，对照矩阵的三根基轴、旋转矢量在 π 球内的位置，以及四元数大圆上的 q/−q。';
    }

    const input = [1, 0.35, -0.2];
    const byMatrix = applyMatrix(matrix, input);
    const byRodrigues = applyRodrigues(principal.axis, principal.angle, input);
    const byQuaternion = applyQuaternion(q, input);
    document.getElementById('vector-results').textContent =
      `Rv = ${tuple(byMatrix)}\nRodrigues(v) = ${tuple(byRodrigues)}\nqvq* = ${tuple(byQuaternion)}`;
    document.getElementById('vector-results').style.whiteSpace = 'pre-line';
    document.getElementById('error-matrix-vector').textContent = normDifference(byMatrix, byRodrigues).toExponential(3);
    document.getElementById('error-matrix-quaternion').textContent = normDifference(byMatrix, byQuaternion).toExponential(3);
    return { columns, rollAxis };
  }

  function translate(x, y, z) { return mat4.translate(mat4.create(), x, y, z); }
  function draw(object, model, unlit = false) {
    for (let index = 0; index < 3; index++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, object.buffers[index]);
      gl.enableVertexAttribArray(attributes[index]);
      gl.vertexAttribPointer(attributes[index], 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, object.indices);
    gl.uniformMatrix4fv(uniforms[2], false, model);
    gl.uniform1f(uniforms[3], unlit ? 1 : 0);
    gl.drawElements(object.mode, object.count, gl.UNSIGNED_SHORT, 0);
  }
  function basisZ(direction) {
    const z = normalize(direction);
    const reference = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const x = normalize(cross(reference, z)), y = cross(z, x);
    return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0,
      z[0], z[1], z[2], 0, 0, 0, 0, 1]);
  }
  function drawArrow(direction, length, name) {
    if (length < 1e-6) return;
    const model = basisZ(direction);
    const headLength = Math.min(0.2, length * 0.55);
    const shaft = mat4.multiply(mat4.create(), model, mat4.scale(mat4.create(), 1, 1, length - headLength));
    draw(arrows[name].shaft, shaft, true);
    const head = mat4.multiply(mat4.create(), model, translate(0, 0, length - headLength));
    mat4.multiply(head, head, mat4.scale(mat4.create(), headLength / 0.2, headLength / 0.2, headLength / 0.2));
    draw(arrows[name].tip, head, true);
  }
  function useCamera(rect, eye, target = [0, 0, 0], up = [0, 1, 0]) {
    gl.viewport(rect.x, rect.y, rect.width, rect.height);
    const projection = mat4.perspective(mat4.create(), Math.PI / 4,
      rect.width / Math.max(rect.height, 1), 0.1, 100);
    const view = mat4.lookAt(mat4.create(), eye, target, up);
    gl.uniformMatrix4fv(uniforms[0], false, projection);
    gl.uniformMatrix4fv(uniforms[1], false, view);
  }

  function render(now) {
    if (playing) {
      setProgress(progress + Math.min(0.04, (now - lastFrame) / 6500));
      lastFrame = now;
      if (progress >= 1) pause();
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0.09, 0.12, 0.115, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    const state = currentState();
    const values = updateReadouts(state);
    const model = matrix3ToMat4(state.matrix);
    const halfWidth = Math.floor(width / 2), halfHeight = Math.floor(height / 2);
    const rects = {
      pose: { x: 0, y: halfHeight, width: halfWidth, height: height - halfHeight },
      matrix: { x: halfWidth, y: halfHeight, width: width - halfWidth, height: height - halfHeight },
      rotvec: { x: 0, y: 0, width: halfWidth, height: halfHeight },
      quaternion: { x: halfWidth, y: 0, width: width - halfWidth, height: halfHeight },
    };
    const eye = [Math.sin(cameraYaw) * Math.cos(cameraPitch) * cameraDistance,
      Math.sin(cameraPitch) * cameraDistance, Math.cos(cameraYaw) * Math.cos(cameraPitch) * cameraDistance];

    useCamera(rects.pose, eye);
    draw(grid, translate(0, -1.15, 0), true);
    draw(airplane, model);
    draw(gimbalRing, basisZ([0, 0, 1]), true);
    draw(gimbalRing, basisZ(values.rollAxis), true);
    drawArrow([0, 0, 1], 1.55, 'yaw');
    drawArrow(values.rollAxis, 1.55, 'roll');

    useCamera(rects.matrix, eye);
    draw(grid, translate(0, -1.15, 0), true);
    draw(airplane, model);
    drawArrow(values.columns[0], 1.55, 'x');
    drawArrow(values.columns[1], 1.55, 'y');
    drawArrow(values.columns[2], 1.55, 'z');

    useCamera(rects.rotvec, [3.6, 2.7, 5.2]);
    draw(principalSphere, mat4.identity(mat4.create()), true);
    drawArrow(state.principal.axis, state.principal.angle * 0.38, 'rotvec');
    if (mode === 'rotvec' && state.rawAngle > Math.PI) {
      drawArrow(state.rawAxis, Math.PI * 0.38, 'boundary');
    }

    useCamera(rects.quaternion, [0, 0, 5], [0, 0, 0], [0, 1, 0]);
    draw(quaternionCircle, mat4.identity(mat4.create()), true);
    draw(quaternionAxes, mat4.identity(mat4.create()), true);
    const vectorLength = Math.hypot(state.q[1], state.q[2], state.q[3]);
    const qPoint = [state.q[0], vectorLength, 0];
    drawArrow(qPoint, 1.28, 'quaternion');
    drawArrow(qPoint.map(value => -value), 1.28, 'antipode');
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
})();
