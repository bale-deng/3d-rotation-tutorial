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
  function wireSphere(radius, color) {
    const segments = [], count = 48;
    const point = (latitude, longitude) => [
      radius * Math.cos(latitude) * Math.cos(longitude),
      radius * Math.cos(latitude) * Math.sin(longitude),
      radius * Math.sin(latitude),
    ];
    for (const latitude of [-60, -30, 0, 30, 60].map(value => value * Math.PI / 180)) {
      for (let i = 0; i < count; i++) {
        segments.push([point(latitude, i * 2 * Math.PI / count),
          point(latitude, (i + 1) * 2 * Math.PI / count), color]);
      }
    }
    for (let meridian = 0; meridian < 12; meridian++) {
      const longitude = meridian * Math.PI / 6;
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 + i * Math.PI / count;
        const b = -Math.PI / 2 + (i + 1) * Math.PI / count;
        segments.push([point(a, longitude), point(b, longitude), color]);
      }
    }
    return lineSegments(segments);
  }
  function recolor(geometry, color) {
    for (let i = 0; i < geometry.colors.length; i += 3) {
      geometry.colors[i] = color[0]; geometry.colors[i + 1] = color[1]; geometry.colors[i + 2] = color[2];
    }
    return geometry;
  }

  const colors = {
    positive: [0.96, 0.64, 0.3], negative: [0.41, 0.79, 0.82], axis: [0.53, 0.87, 0.69],
    vector: [0.96, 0.67, 0.35], ghost: [0.5, 0.56, 0.54],
    parallel: [0.71, 0.55, 0.88], perpendicular: [0.94, 0.81, 0.32], rotatedPerpendicular: [0.41, 0.84, 0.82],
    bodyY: [0.45, 0.84, 0.58], bodyZ: [0.46, 0.65, 0.93],
  };
  function aircraftGeometry(color) {
    const geometry = recolor(buildAirplane(0.82, false), color);
    // 原网格机头沿 +Z；转换为航空常用机体系：+X 向前、+Y 沿机翼、+Z 向上。
    for (const values of [geometry.positions, geometry.normals]) {
      for (let i = 0; i < values.length; i += 3) {
        const [x, y, z] = values.slice(i, i + 3);
        values[i] = z; values[i + 1] = x; values[i + 2] = y;
      }
    }
    return geometry;
  }
  const positivePlane = mesh(aircraftGeometry(colors.positive));
  const grid = mesh(buildGrid(1.75, 8, [0.23, 0.3, 0.29]), true);
  const riemannSphere = wireSphere(1.35, [0.29, 0.42, 0.4]);
  const worldAxes = lineSegments([
    [[0, 0, 0], [1.35, 0, 0], [0.86, 0.4, 0.36]],
    [[0, 0, 0], [0, 1.35, 0], [0.48, 0.82, 0.55]],
    [[0, 0, 0], [0, 0, 1.35], [0.5, 0.68, 0.94]],
  ]);
  const arrowMeshes = {};
  for (const [name, color] of Object.entries(colors)) {
    arrowMeshes[name] = {
      shaft: mesh(buildCylinder(0.017, 1, 12, color)),
      tip: mesh(buildCone(0.09, 0.23, 16, color)),
    };
  }

  function quatFromAxisAngle(axis, angle) {
    const half = angle / 2, sine = Math.sin(half);
    return [Math.cos(half), axis[0] * sine, axis[1] * sine, axis[2] * sine];
  }
  function quatMultiply(a, b) {
    const [aw, ax, ay, az] = a, [bw, bx, by, bz] = b;
    return [aw * bw - ax * bx - ay * by - az * bz,
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw];
  }
  function quatConjugate(q) { return [q[0], -q[1], -q[2], -q[3]]; }
  function quatRotate(q, vector) {
    const result = quatMultiply(quatMultiply(q, [0, ...vector]), quatConjugate(q));
    return result.slice(1);
  }
  function quatMatrix(q) {
    const [w, x, y, z] = q;
    return new Float32Array([
      1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), 0,
      2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), 0,
      2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y), 0,
      0, 0, 0, 1,
    ]);
  }

  const preset = document.getElementById('axis-preset');
  const axisFields = ['x', 'y', 'z'].map(name => document.getElementById(`axis-${name}`));
  const angleInput = document.getElementById('angle');
  const progressInput = document.getElementById('progress');
  const playButton = document.getElementById('play');
  let axis = normalize([1, 0.7, -0.8]);
  let progress = 1, playing = false, lastFrame = 0;
  let yaw = 0.4, pitch = 0.35, distance = 11.4;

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
  const fmt = value => (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
  const tuple = values => `(${values.map(fmt).join(', ')})`;
  function riemannCoordinate(direction) {
    const denominator = 1 - direction[2];
    if (Math.abs(denominator) < 0.0005) return '∞';
    const real = direction[0] / denominator;
    const imaginary = direction[1] / denominator;
    const sign = imaginary < 0 ? '−' : '+';
    return `${fmt(real)} ${sign} ${fmt(Math.abs(imaginary))}i`;
  }
  function updateEncodingVisual(theta, q) {
    const physicalCenter = [95, 91], quaternionCenter = [335, 91], radius = 55;
    const halfAngle = theta / 2;
    const physicalPoint = [physicalCenter[0] + radius * Math.cos(theta),
      physicalCenter[1] - radius * Math.sin(theta)];
    const quaternionPoint = [quaternionCenter[0] + radius * Math.cos(halfAngle),
      quaternionCenter[1] - radius * Math.sin(halfAngle)];
    const setLineEnd = (id, point) => {
      const line = document.getElementById(id);
      line.setAttribute('x2', point[0].toFixed(2)); line.setAttribute('y2', point[1].toFixed(2));
    };
    const setPoint = (id, point) => {
      const circle = document.getElementById(id);
      circle.setAttribute('cx', point[0].toFixed(2)); circle.setAttribute('cy', point[1].toFixed(2));
    };
    setLineEnd('physical-hand', physicalPoint); setPoint('physical-point', physicalPoint);
    setLineEnd('q-hand', quaternionPoint); setPoint('q-point', quaternionPoint);
    const guideW = document.getElementById('q-guide-w');
    guideW.setAttribute('x2', quaternionPoint[0].toFixed(2));
    const guideS = document.getElementById('q-guide-s');
    guideS.setAttribute('x1', quaternionPoint[0].toFixed(2));
    guideS.setAttribute('x2', quaternionPoint[0].toFixed(2));
    guideS.setAttribute('y2', quaternionPoint[1].toFixed(2));
    const degrees = theta * 180 / Math.PI;
    document.getElementById('physical-airplane').setAttribute('transform',
      `rotate(${-degrees.toFixed(2)} 95 91)`);
    document.getElementById('physical-dial-value').textContent = `θ = ${degrees.toFixed(1)}°`;
    document.getElementById('q-dial-value').textContent =
      `(w, sin h) = (${fmt(q[0])}, ${fmt(Math.sin(halfAngle))})`;
    let caption = `物体转 ${degrees.toFixed(1)}° 时，四元数点只沿单位圆走 ${(degrees / 2).toFixed(1)}°。`;
    if (Math.abs(degrees - 360) < 0.2) {
      caption += ' 现在左侧机头已回到起点，但右侧 q 位于圆的对面：q = −1。';
    } else if (Math.abs(degrees - 720) < 0.2) {
      caption += ' 现在物体转了两圈，q 也终于走完一圈回到 +1。';
    }
    document.getElementById('encoding-caption').textContent = caption;
  }
  function updateReadouts(q, rotated, theta, physicalVector) {
    const minus = q.map(value => -value);
    document.getElementById('angle-value').textContent = `${angleInput.value}°`;
    document.getElementById('progress-value').textContent = `${Math.round(progress * 100)}%`;
    document.getElementById('axis-value').textContent = tuple(axis);
    document.getElementById('theta-value').textContent = `${(theta * 180 / Math.PI).toFixed(1)}° = ${fmt(theta)} rad`;
    document.getElementById('q-value').textContent = tuple(q);
    document.getElementById('scalar-value').textContent = `${fmt(q[0])}　（半角余弦）`;
    document.getElementById('imaginary-length-value').textContent = fmt(Math.hypot(q[1], q[2], q[3]));
    document.getElementById('minus-q-value').textContent = tuple(minus);
    document.getElementById('norm-value').textContent = fmt(Math.hypot(...q));
    document.getElementById('inverse-value').textContent = tuple(quatConjugate(q));
    document.getElementById('rotated-value').textContent = tuple(rotated);
    const halfAngle = theta / 2;
    const sineHalf = Math.sin(halfAngle);
    document.getElementById('encode-motion').textContent =
      `u = ${tuple(axis)}，θ = ${(theta * 180 / Math.PI).toFixed(1)}°`;
    document.getElementById('encode-half-angle').textContent =
      `h = ${(halfAngle * 180 / Math.PI).toFixed(1)}°，cos h = ${fmt(Math.cos(halfAngle))}，sin h = ${fmt(sineHalf)}`;
    document.getElementById('encode-quaternion').textContent =
      `q = [cos h, u sin h] = ${tuple(q)}`;
    document.getElementById('encode-result').textContent =
      `p = ${tuple(physicalVector)}　→　p′ = ${tuple(rotated)}`;
    updateEncodingVisual(theta, q);
    const projectionLength = dot(axis, physicalVector);
    const parallel = axis.map(value => value * projectionLength);
    const perpendicular = physicalVector.map((value, index) => value - parallel[index]);
    const tangent = cross(axis, physicalVector);
    const rotatedPerpendicular = rotated.map((value, index) => value - parallel[index]);
    document.getElementById('parallel-value').textContent = tuple(parallel);
    document.getElementById('perpendicular-value').textContent = tuple(perpendicular);
    document.getElementById('cross-value').textContent = tuple(tangent);
    document.getElementById('decomposed-value').textContent =
      `${tuple(parallel)} + ${tuple(rotatedPerpendicular)} = ${tuple(rotated)}`;
    const pure = [0, ...physicalVector];
    const leftProduct = quatMultiply(q, pure);
    const sandwich = quatMultiply(leftProduct, quatConjugate(q));
    document.getElementById('pure-value').textContent = `[0, p] = ${tuple(pure)}`;
    document.getElementById('left-product-value').textContent = `q[0,p] = ${tuple(leftProduct)}`;
    document.getElementById('sandwich-value').textContent = `${tuple(sandwich)} = [0, p′]`;
    const physicalTurns = theta / (2 * Math.PI);
    let explanation = `<b>q 与 −q 产生同一个姿态：</b>q[0,p]q⁻¹ = (−q)[0,p](−q)⁻¹。`;
    if (Math.abs(physicalTurns - 1) < 0.002) {
      explanation += ' 当前物体已转满 360° 回到原姿态，但 q = (−1,0,0,0)，还没有回到四元数起点。';
    } else if (Math.abs(physicalTurns - 2) < 0.002) {
      explanation += ' 当前转满 720°，物体和四元数 q 都回到了各自起点。';
    } else {
      explanation += ' 在右侧复球面上，q 会同时移动机头、机翼和上方向；−q 产生完全相同的三个终点。';
    }
    document.getElementById('same-rotation').innerHTML = explanation;
  }
  function projectTag(element, point, projection, view, offsetX = 0, offsetY = 0) {
    const vx = view[0] * point[0] + view[4] * point[1] + view[8] * point[2] + view[12];
    const vy = view[1] * point[0] + view[5] * point[1] + view[9] * point[2] + view[13];
    const vz = view[2] * point[0] + view[6] * point[1] + view[10] * point[2] + view[14];
    const w = -vz;
    element.style.display = w > 0 ? '' : 'none';
    if (w <= 0) return;
    element.style.left = `${Math.max(38, Math.min(canvas.clientWidth - 38,
      (1 + projection[0] * vx / w) * canvas.clientWidth / 2 + offsetX))}px`;
    element.style.top = `${Math.max(72, Math.min(canvas.clientHeight - 35,
      (1 - projection[5] * vy / w) * canvas.clientHeight / 2 + offsetY))}px`;
  }

  function render(now) {
    if (playing) {
      setProgress(progress + Math.min(0.05, (now - lastFrame) / 5600));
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

    const left = translation(-2.3, 0, 0), right = translation(2.3, 0, 0);
    const groundTurn = mat4.rotateX(mat4.create(), Math.PI / 2);
    draw(grid, mat4.multiply(mat4.create(), translation(-2.3, 0, -1.2), groundTurn), true);
    draw(worldAxes, left, true);

    const theta = Number(angleInput.value) * Math.PI / 180 * progress;
    const q = quatFromAxisAngle(axis, theta);
    const qMatrix = quatMatrix(q);
    draw(positivePlane, mat4.multiply(mat4.create(), left, qMatrix));
    draw(riemannSphere, right, true);
    drawArrow(left, axis, 1.65, 'axis');
    const physicalVector = [1, 0, 0];
    const rotated = quatRotate(q, physicalVector);
    const rotatedWing = quatRotate(q, [0, 1, 0]);
    const rotatedUp = quatRotate(q, [0, 0, 1]);
    drawArrow(left, physicalVector, 1.1, 'ghost');
    drawArrow(left, rotated, 1.22, 'vector');
    drawArrow(right, rotated, 1.35, 'positive');
    drawArrow(right, rotatedWing, 1.35, 'bodyY');
    drawArrow(right, rotatedUp, 1.35, 'bodyZ');
    const projectionLength = dot(axis, physicalVector);
    const parallel = axis.map(value => value * projectionLength);
    const perpendicular = physicalVector.map((value, index) => value - parallel[index]);
    const rotatedPerpendicular = rotated.map((value, index) => value - parallel[index]);
    drawArrow(left, parallel, Math.hypot(...parallel), 'parallel');
    const componentOrigin = mat4.multiply(mat4.create(), left, translation(...parallel));
    drawArrow(componentOrigin, perpendicular, Math.hypot(...perpendicular), 'perpendicular');
    drawArrow(componentOrigin, rotatedPerpendicular, Math.hypot(...rotatedPerpendicular), 'rotatedPerpendicular');
    projectTag(document.getElementById('q-tag'), [
      -2.3 + axis[0] * 1.9, axis[1] * 1.9, axis[2] * 1.9], projection, view,
      canvas.clientWidth < 600 ? 8 : 42, canvas.clientWidth < 600 ? -42 : 22);
    projectTag(document.getElementById('axis-x-tag'), [-0.78, 0, 0], projection, view, 30, -24);
    projectTag(document.getElementById('axis-y-tag'), [-2.3, 1.52, 0], projection, view, 28, -12);
    projectTag(document.getElementById('axis-z-tag'), [-2.3, 0, 1.52], projection, view, -4, -18);
    projectTag(document.getElementById('input-vector-tag'), [-1.13, -0.32, -0.18], projection, view, -12, -34);
    projectTag(document.getElementById('output-vector-tag'), [
      -2.3 + rotated[0] * 1.48, rotated[1] * 1.48, rotated[2] * 1.48], projection, view,
      -16, canvas.clientWidth < 600 ? -48 : 30);
    const midpoint = (start, direction, fraction) =>
      start.map((value, index) => value + direction[index] * fraction);
    const leftOrigin = [-2.3, 0, 0];
    const componentStart = midpoint(leftOrigin, parallel, 1);
    projectTag(document.getElementById('parallel-tag'),
      midpoint(leftOrigin, parallel, 0.48), projection, view, -28, -16);
    projectTag(document.getElementById('perpendicular-tag'),
      midpoint(componentStart, perpendicular, 0.52), projection, view, 18, 10);
    projectTag(document.getElementById('rotated-perpendicular-tag'),
      midpoint(componentStart, rotatedPerpendicular, 0.52), projection, view, -8, 24);
    const sphereEndpoint = vector => [2.3 + vector[0] * 1.55, vector[1] * 1.55, vector[2] * 1.55];
    document.getElementById('sphere-x-tag').textContent = `机头 ζ = ${riemannCoordinate(rotated)}`;
    document.getElementById('sphere-w-tag').textContent = `w = ${fmt(q[0])} · 控制球面转角`;
    projectTag(document.getElementById('sphere-x-tag'), sphereEndpoint(rotated), projection, view);
    projectTag(document.getElementById('sphere-y-tag'), sphereEndpoint(rotatedWing), projection, view);
    projectTag(document.getElementById('sphere-z-tag'), sphereEndpoint(rotatedUp), projection, view);
    projectTag(document.getElementById('sphere-w-tag'), [2.3, 0, -1.7], projection, view);
    updateReadouts(q, rotated, theta, physicalVector);
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
})();
