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
      float diffuse = 0.56 + 0.44 * max(dot(n, normalize(vec3(0.35, 0.8, 0.6))), 0.0);
      vColor = aColor * mix(diffuse, 1.0, uUnlit);
      gl_Position = uProjection * uView * uModel * vec4(aPosition, 1.0);
    }`;
  const fragmentSource = `precision mediump float; varying vec3 vColor;
    void main() { gl_FragColor = vec4(vColor, 1.0); }`;
  function shader(type, source) {
    const result = gl.createShader(type);
    gl.shaderSource(result, source);
    gl.compileShader(result);
    if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(result));
    return result;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const attr = ['Position', 'Normal', 'Color'].map(name => gl.getAttribLocation(program, `a${name}`));
  const uniforms = ['Projection', 'View', 'Model', 'Unlit'].map(name => gl.getUniformLocation(program, `u${name}`));

  function buffer(data, target) {
    const result = gl.createBuffer();
    gl.bindBuffer(target, result);
    gl.bufferData(target, data, gl.STATIC_DRAW);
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
    for (const [a, b, color] of segments) {
      const n = positions.length / 3;
      positions.push(...a, ...b); colors.push(...color, ...color); indices.push(n, n + 1);
    }
    return mesh({ positions, colors, indices }, true);
  }

  const colors = {
    x: [0.92, 0.46, 0.43], y: [0.43, 0.82, 0.57], z: [0.46, 0.64, 0.92],
    axis: [0.57, 0.88, 0.76], vector: [0.96, 0.67, 0.35], ghost: [0.38, 0.45, 0.43],
    orderA: [0.96, 0.63, 0.28], orderB: [0.42, 0.79, 0.82],
  };
  const airplane = mesh(buildAirplane(0.76, true));
  const orangePlane = mesh(buildAirplane(0.72, false));
  const cyanPlane = (() => {
    const g = buildAirplane(0.72, false);
    for (let i = 0; i < g.colors.length; i += 3) g.colors.splice(i, 3, ...colors.orderB);
    return mesh(g);
  })();
  const grid = mesh(buildGrid(1.75, 8, [0.23, 0.3, 0.29]), true);
  const ghostAxes = lineSegments([
    [[0, 0, 0], [1.45, 0, 0], colors.ghost], [[0, 0, 0], [0, 1.45, 0], colors.ghost],
    [[0, 0, 0], [0, 0, 1.45], colors.ghost],
  ]);
  const arrowMeshes = {};
  for (const [name, color] of Object.entries(colors)) {
    arrowMeshes[name] = {
      shaft: mesh(buildCylinder(0.018, 1, 12, color)),
      tip: mesh(buildCone(0.09, 0.23, 16, color)),
    };
  }

  const preset = document.getElementById('axis-preset');
  const axisFields = ['x', 'y', 'z'].map(name => document.getElementById(`axis-${name}`));
  const angleInput = document.getElementById('angle');
  const progressInput = document.getElementById('progress');
  const alphaInput = document.getElementById('alpha');
  const betaInput = document.getElementById('beta');
  const playButton = document.getElementById('play');
  let axis = normalize([1, 0.7, -0.8]);
  let progress = 1, playing = false, lastFrame = 0;
  let yaw = 0.43, pitch = 0.35, distance = 11.5;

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
    hint.textContent = '输入的三个分量会归一化为单位向量 u。';
    hint.style.color = '';
  }
  function setProgress(value) {
    progress = Math.max(0, Math.min(1, value));
    progressInput.value = String(Math.round(progress * 1000));
  }
  function pause() { playing = false; playButton.textContent = '播放动画'; }
  preset.addEventListener('change', () => {
    const choices = { oblique: [1, 0.7, -0.8], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
    if (choices[preset.value]) axisFields.forEach((field, i) => { field.value = choices[preset.value][i]; });
    axisFields.forEach(field => { field.disabled = preset.value !== 'custom'; });
    readAxis(); pause(); setProgress(1);
  });
  axisFields.forEach(field => field.addEventListener('input', () => { readAxis(); pause(); setProgress(1); }));
  angleInput.addEventListener('input', () => { pause(); setProgress(1); });
  progressInput.addEventListener('input', () => { pause(); setProgress(Number(progressInput.value) / 1000); });
  playButton.addEventListener('click', () => {
    if (playing) { pause(); return; }
    if (progress >= 1) setProgress(0);
    playing = true; lastFrame = performance.now(); playButton.textContent = '暂停动画';
  });
  document.getElementById('reset').addEventListener('click', () => { pause(); setProgress(0); });
  alphaInput.addEventListener('input', updateOrderReadout);
  betaInput.addEventListener('input', updateOrderReadout);
  preset.dispatchEvent(new Event('change'));

  let dragging = false, pointerX = 0, pointerY = 0;
  canvas.addEventListener('pointerdown', event => {
    dragging = true; pointerX = event.clientX; pointerY = event.clientY; canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!dragging) return;
    yaw += (event.clientX - pointerX) * 0.006;
    pitch = Math.max(-1.3, Math.min(1.3, pitch + (event.clientY - pointerY) * 0.006));
    pointerX = event.clientX; pointerY = event.clientY;
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', event => {
    event.preventDefault(); distance = Math.max(8.5, Math.min(20, distance * Math.exp(event.deltaY * 0.001)));
  }, { passive: false });

  function translation(x, y, z) { return mat4.translate(mat4.create(), x, y, z); }
  function draw(object, model, unlit = false) {
    for (let i = 0; i < 3; i++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, object.buffers[i]);
      gl.enableVertexAttribArray(attr[i]);
      gl.vertexAttribPointer(attr[i], 3, gl.FLOAT, false, 0, 0);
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
  function drawArrow(origin, direction, length, name) {
    if (length < 1e-7) return;
    const model = mat4.multiply(mat4.create(), origin, basisZ(direction));
    const headLength = Math.min(0.23, length * 0.45);
    draw(arrowMeshes[name].shaft, mat4.multiply(mat4.create(), model,
      mat4.scale(mat4.create(), 1, 1, length - headLength)), true);
    const head = mat4.multiply(mat4.create(), model, translation(0, 0, length - headLength));
    mat4.multiply(head, head, mat4.scale(mat4.create(), headLength / 0.23, headLength / 0.23, headLength / 0.23));
    draw(arrowMeshes[name].tip, head, true);
  }
  function transformDirection(matrix, vector) {
    return [matrix[0] * vector[0] + matrix[4] * vector[1] + matrix[8] * vector[2],
      matrix[1] * vector[0] + matrix[5] * vector[1] + matrix[9] * vector[2],
      matrix[2] * vector[0] + matrix[6] * vector[1] + matrix[10] * vector[2]];
  }
  function rotationX(angle) { return mat4.rotateX(mat4.create(), angle); }
  function rotationY(angle) { return mat4.rotateY(mat4.create(), angle); }
  function multiply(a, b) { return mat4.multiply(mat4.create(), a, b); }
  const fmt = value => (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
  const vecText = vector => `(${vector.map(fmt).join(', ')})`;
  function determinant3(m) {
    return m[0] * (m[5] * m[10] - m[9] * m[6]) -
      m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
  }
  function currentMatrix() {
    return mat4.axisAngle(mat4.create(), axis, Number(angleInput.value) * Math.PI / 180 * progress);
  }
  function matrixDifference(a, b) {
    let total = 0;
    for (const index of [0, 1, 2, 4, 5, 6, 8, 9, 10]) total += (a[index] - b[index]) ** 2;
    return Math.sqrt(total);
  }
  function updateReadouts(matrix) {
    const theta = Number(angleInput.value) * progress;
    document.getElementById('angle-value').textContent = `${Number(angleInput.value) > 0 ? '+' : ''}${angleInput.value}°`;
    document.getElementById('progress-value').textContent = `${Math.round(progress * 100)}% · θ = ${theta.toFixed(1)}°`;
    const values = [matrix[0], matrix[4], matrix[8], matrix[1], matrix[5], matrix[9], matrix[2], matrix[6], matrix[10]];
    document.getElementById('matrix').innerHTML = values.map(value => `<span>${fmt(value)}</span>`).join('');
    const columns = [[matrix[0], matrix[1], matrix[2]], [matrix[4], matrix[5], matrix[6]], [matrix[8], matrix[9], matrix[10]]];
    ['x', 'y', 'z'].forEach((name, index) => {
      document.getElementById(`column-${name}-value`).textContent =
        `r${index + 1} = ${vecText(columns[index])}`;
    });
    document.getElementById('checks').innerHTML =
      `列向量长度　<b>${columns.map(c => fmt(Math.hypot(...c))).join('　')}</b><br>` +
      `两两点积　　<b>${fmt(dot(columns[0], columns[1]))}　${fmt(dot(columns[0], columns[2]))}　${fmt(dot(columns[1], columns[2]))}</b><br>` +
      `行列式　　　<b>det(R) = ${fmt(determinant3(matrix))}</b>`;
    const [x, y, z] = axis;
    const radians = theta * Math.PI / 180;
    document.getElementById('rotation-vector-value').textContent =
      `当前 u = ${vecText(axis)}，r = θu = ${vecText(axis.map(value => value * radians))} rad`;
    document.getElementById('skew').textContent =
      `[u]× = [  0     ${fmt(-z)}  ${fmt(y)}\n` +
      `         ${fmt(z)}   0     ${fmt(-x)}\n` +
      `         ${fmt(-y)}  ${fmt(x)}   0    ]`;
  }
  function orderMatrices() {
    const alpha = Number(alphaInput.value) * Math.PI / 180;
    const beta = Number(betaInput.value) * Math.PI / 180;
    return { yx: multiply(rotationY(beta), rotationX(alpha)), xy: multiply(rotationX(alpha), rotationY(beta)) };
  }
  function updateOrderReadout() {
    const { yx, xy } = orderMatrices();
    document.getElementById('alpha-value').textContent = `${Number(alphaInput.value) > 0 ? '+' : ''}${alphaInput.value}°`;
    document.getElementById('beta-value').textContent = `${Number(betaInput.value) > 0 ? '+' : ''}${betaInput.value}°`;
    const nose = [0, 0, 1];
    document.getElementById('order-box').innerHTML =
      `<b>先 X 后 Y：RyRx v = ${vecText(transformDirection(yx, nose))}</b><br>` +
      `<b class="cyan">先 Y 后 X：RxRy v = ${vecText(transformDirection(xy, nose))}</b>` +
      `<div class="difference">矩阵差 ‖RyRx − RxRy‖F = ${fmt(matrixDifference(yx, xy))}` +
      (matrixDifference(yx, xy) < 0.0005 ? '，此参数下两者恰好相同。' : '，所以一般 RyRx ≠ RxRy。') +
      `<br>两个乘积仍属于 SO(3)：det = ${fmt(determinant3(yx))}，${fmt(determinant3(xy))}</div>`;
  }
  function projectTag(element, point, projection, view, offsetX = 0, offsetY = 0) {
    const x = projection[0] * (view[0] * point[0] + view[4] * point[1] + view[8] * point[2] + view[12]);
    const y = projection[5] * (view[1] * point[0] + view[5] * point[1] + view[9] * point[2] + view[13]);
    const viewZ = view[2] * point[0] + view[6] * point[1] + view[10] * point[2] + view[14];
    const w = -viewZ;
    element.style.display = w > 0 ? '' : 'none';
    if (w <= 0) return;
    element.style.left = `${Math.max(45, Math.min(canvas.clientWidth - 45,
      (1 + x / w) * canvas.clientWidth / 2 + offsetX))}px`;
    element.style.top = `${Math.max(72, Math.min(canvas.clientHeight - 35,
      (1 - y / w) * canvas.clientHeight / 2 + offsetY))}px`;
  }

  function render(now) {
    if (playing) {
      setProgress(progress + Math.min(0.05, (now - lastFrame) / 4200));
      if (progress >= 1) { playing = false; playButton.textContent = '重新播放'; }
      lastFrame = now;
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0.09, 0.115, 0.116, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const aspect = width / Math.max(1, height);
    const cameraDistance = Math.max(distance, 10.1 / aspect);
    const eye = [Math.sin(yaw) * Math.cos(pitch) * cameraDistance,
      -Math.cos(yaw) * Math.cos(pitch) * cameraDistance, Math.sin(pitch) * cameraDistance];
    const projection = mat4.perspective(mat4.create(), Math.PI / 4, aspect, 0.1, 100);
    const view = mat4.lookAt(mat4.create(), eye, [0, 0, 0], [0, 0, 1]);
    gl.uniformMatrix4fv(uniforms[0], false, projection);
    gl.uniformMatrix4fv(uniforms[1], false, view);

    const left = translation(-2.35, 0, 0), right = translation(2.35, 0, 0);
    draw(grid, mat4.multiply(mat4.create(), translation(-2.35, 0, -1.2), mat4.rotateX(mat4.create(), Math.PI / 2)), true);
    draw(grid, mat4.multiply(mat4.create(), translation(2.35, 0, -1.2), mat4.rotateX(mat4.create(), Math.PI / 2)), true);
    draw(ghostAxes, left, true); draw(ghostAxes, right, true);

    const matrix = currentMatrix();
    draw(airplane, mat4.multiply(mat4.create(), left, matrix));
    const columns = [[matrix[0], matrix[1], matrix[2]], [matrix[4], matrix[5], matrix[6]], [matrix[8], matrix[9], matrix[10]]];
    ['x', 'y', 'z'].forEach((name, i) => drawArrow(left, columns[i], 1.5, name));
    drawArrow(left, axis, 1.72, 'axis');
    const vector = normalize([0.8, -0.45, 0.65]);
    const rotated = transformDirection(matrix, vector);
    drawArrow(left, vector, 1.22, 'ghost');
    drawArrow(left, rotated, 1.27, 'vector');

    const { yx, xy } = orderMatrices();
    draw(orangePlane, mat4.multiply(mat4.create(), right, yx));
    draw(cyanPlane, mat4.multiply(mat4.create(), right, xy));
    const noseA = transformDirection(yx, [0, 0, 1]);
    const noseB = transformDirection(xy, [0, 0, 1]);
    drawArrow(right, noseA, 1.55, 'orderA');
    drawArrow(right, noseB, 1.55, 'orderB');

    const add = (a, b) => a.map((value, i) => value + b[i]);
    const scaled = (vector, length) => vector.map(value => value * length);
    const leftOrigin = [-2.35, 0, 0];
    projectTag(document.getElementById('world-x-tag'), add(leftOrigin, [1.6, 0, 0]), projection, view, 8, -8);
    projectTag(document.getElementById('world-y-tag'), add(leftOrigin, [0, 1.6, 0]), projection, view, 10, -22);
    projectTag(document.getElementById('world-z-tag'), add(leftOrigin, [0, 0, 1.6]), projection, view, -4, -18);
    projectTag(document.getElementById('basis-x-tag'), add(leftOrigin, scaled(columns[0], 1.75)), projection, view, 25, 20);
    projectTag(document.getElementById('basis-y-tag'), add(leftOrigin, scaled(columns[1], 1.75)), projection, view, 54, -28);
    projectTag(document.getElementById('basis-z-tag'), add(leftOrigin, scaled(columns[2], 1.75)), projection, view, -60, -34);
    projectTag(document.getElementById('rotation-axis-tag'), add(leftOrigin, scaled(axis, 1.95)), projection, view, 58, 26);
    projectTag(document.getElementById('input-vector-tag'), add(leftOrigin, scaled(vector, 1.42)), projection, view, -45, 22);
    projectTag(document.getElementById('vector-tag'), add(leftOrigin, scaled(rotated, 1.55)), projection, view, -24, 30);
    projectTag(document.getElementById('order-a-tag'), add([2.35, 0, 0], noseA.map(v => v * 1.83)), projection, view);
    projectTag(document.getElementById('order-b-tag'), add([2.35, 0, 0], noseB.map(v => v * 1.83)), projection, view);
    updateReadouts(matrix);
    requestAnimationFrame(render);
  }
  updateOrderReadout();
  requestAnimationFrame(render);
})();
