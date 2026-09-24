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
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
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
    const out = gl.createBuffer();
    gl.bindBuffer(target, out);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return out;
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
      const index = positions.length / 3;
      positions.push(...a, ...b);
      colors.push(...color, ...color);
      indices.push(index, index + 1);
    }
    return mesh({ positions, colors, indices }, true);
  }
  function ringSegments(radius, plane, color, dashed = false) {
    const segments = [], count = 72;
    for (let i = 0; i < count; i++) {
      if (dashed && i % 3 === 2) continue;
      const point = t => {
        const a = radius * Math.cos(t), b = radius * Math.sin(t);
        return plane === 'xy' ? [a, b, 0] : plane === 'xz' ? [a, 0, b] : [0, a, b];
      };
      segments.push([point(i * 2 * Math.PI / count), point((i + 1) * 2 * Math.PI / count), color]);
    }
    return segments;
  }
  const scale = 0.32;
  const sphere = lineSegments(['xy', 'xz', 'yz'].flatMap(plane =>
    ringSegments(Math.PI * scale, plane, [0.31, 0.46, 0.43], true)));
  const grid = mesh(buildGrid(1.7, 8, [0.24, 0.32, 0.3]), true);
  const plane = mesh(buildAirplane(1, true));
  const axes = lineSegments([
    [[0, 0, 0], [1.35, 0, 0], [0.86, 0.4, 0.36]],
    [[0, 0, 0], [0, 1.35, 0], [0.48, 0.82, 0.55]],
    [[0, 0, 0], [0, 0, 1.35], [0.5, 0.68, 0.94]],
  ]);
  const colorSets = {
    axis: [0.52, 0.88, 0.69],
    vector: [0.5, 0.85, 0.86],
    rotated: [0.96, 0.65, 0.35],
    start: [0.55, 0.6, 0.58],
  };
  const arrows = {};
  for (const [name, color] of Object.entries(colorSets)) {
    arrows[name] = {
      shaft: mesh(buildCylinder(0.014, 1, 12, color)),
      tip: mesh(buildCone(0.085, 0.22, 16, color)),
    };
  }

  const preset = document.getElementById('axis-preset');
  const axisFields = ['x', 'y', 'z'].map(name => document.getElementById(`axis-${name}`));
  const angleInput = document.getElementById('angle');
  const progressInput = document.getElementById('progress');
  const playButton = document.getElementById('play');
  const vectorTag = document.getElementById('vector-tag');
  let axis = normalize([1, 0.7, -0.8]);
  let progress = 1, playing = false, lastFrame = 0;
  let yaw = 0.36, pitch = 0.33, distance = 10.9;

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
    hint.textContent = '输入的三个分量会归一化为单位向量。';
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
  axisFields.forEach(field => field.addEventListener('input', () => {
    readAxis(); pause(); setProgress(1);
  }));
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

  let dragging = false, pointerX = 0, pointerY = 0;
  canvas.addEventListener('pointerdown', event => {
    dragging = true; pointerX = event.clientX; pointerY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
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
    event.preventDefault();
    distance = Math.max(8, Math.min(20, distance * Math.exp(event.deltaY * 0.001)));
  }, { passive: false });

  function translate(x, y, z) { return mat4.translate(mat4.create(), x, y, z); }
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
    if (length < 1e-6) return;
    const model = mat4.multiply(mat4.create(), origin, basisZ(direction));
    const headLength = Math.min(0.22, length * 0.55);
    const shaft = mat4.multiply(mat4.create(), model,
      mat4.scale(mat4.create(), 1, 1, length - headLength));
    draw(arrows[name].shaft, shaft, true);
    const head = mat4.multiply(mat4.create(), model, translate(0, 0, length - headLength));
    mat4.multiply(head, head, mat4.scale(mat4.create(), headLength / 0.22,
      headLength / 0.22, headLength / 0.22));
    draw(arrows[name].tip, head, true);
  }
  function rotatedVector(u, theta) {
    const v = [1, 0, 0], uxv = cross(u, v), uv = dot(u, v);
    return v.map((value, i) => value * Math.cos(theta) + uxv[i] * Math.sin(theta) +
      u[i] * uv * (1 - Math.cos(theta)));
  }
  const fmt = value => (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
  const tuple = values => `(${values.map(fmt).join(', ')})`;
  function updateReadouts(theta, vPrime) {
    const degrees = Number(angleInput.value) * progress;
    const r = axis.map(value => theta * value);
    document.getElementById('target-angle').textContent = `${angleInput.value}°`;
    document.getElementById('progress-label').textContent = `当前 ${degrees.toFixed(1)}°`;
    document.getElementById('progress-percent').textContent = `${Math.round(progress * 100)}%`;
    document.getElementById('axis-value').textContent = tuple(axis);
    document.getElementById('theta-value').textContent = `${degrees.toFixed(1)}° = ${fmt(theta)} rad`;
    document.getElementById('vector-value').textContent = tuple(r);
    document.getElementById('length-value').textContent = `${fmt(theta)} rad`;
    document.getElementById('rotated-value').textContent = tuple(vPrime);
    const note = document.getElementById('period-note');
    if (theta < 1e-6) note.textContent = 'θ = 0：恒等旋转。r = 0，此时转轴方向不唯一。';
    else if (Math.abs(theta - 2 * Math.PI) < 1e-6) {
      note.textContent = 'θ = 2π：r = 2πu 不为零，却与 r = 0 表示同一个恒等旋转。';
    } else if (theta > Math.PI + 1e-6) {
      note.textContent = `已越过半径 π 的主值球：等价的球内旋转矢量为 ${tuple(axis.map(value => (theta - 2 * Math.PI) * value))} rad。`;
    } else if (Math.abs(theta - Math.PI) <= 1e-6) {
      note.textContent = 'θ = π：位于主值球边界，πu 和 −πu 表示相同旋转。';
    } else note.textContent = '‖r‖ < π：当前旋转矢量位于主值球内。';
  }
  function projectTag(element, point, projection, view) {
    const vx = view[0] * point[0] + view[4] * point[1] + view[8] * point[2] + view[12];
    const vy = view[1] * point[0] + view[5] * point[1] + view[9] * point[2] + view[13];
    const vz = view[2] * point[0] + view[6] * point[1] + view[10] * point[2] + view[14];
    const w = -vz;
    element.style.display = w > 0 ? '' : 'none';
    if (w <= 0) return;
    element.style.left = `${Math.max(42, Math.min(canvas.clientWidth - 42,
      (1 + projection[0] * vx / w) * canvas.clientWidth / 2))}px`;
    element.style.top = `${Math.max(72, Math.min(canvas.clientHeight - 34,
      (1 - projection[5] * vy / w) * canvas.clientHeight / 2))}px`;
  }
  const add = (origin, direction, length = 1) =>
    origin.map((value, index) => value + direction[index] * length);
  function render(now) {
    if (playing) {
      setProgress(progress + Math.min(0.05, (now - lastFrame) / 7000));
      lastFrame = now;
      if (progress >= 1) pause();
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width; canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0.09, 0.12, 0.115, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const aspect = width / Math.max(height, 1);
    const cameraDistance = Math.max(distance, 9.8 / aspect);
    const eye = [Math.sin(yaw) * Math.cos(pitch) * cameraDistance,
      Math.sin(pitch) * cameraDistance, Math.cos(yaw) * Math.cos(pitch) * cameraDistance];
    const projection = mat4.perspective(mat4.create(), Math.PI / 4, aspect, 0.1, 100);
    const view = mat4.lookAt(mat4.create(), eye, [0, 0, 0], [0, 1, 0]);
    gl.uniformMatrix4fv(uniforms[0], false, projection);
    gl.uniformMatrix4fv(uniforms[1], false, view);
    const left = translate(-2.25, 0, 0), right = translate(2.25, 0, 0);
    const theta = Number(angleInput.value) * progress * Math.PI / 180;
    const vPrime = rotatedVector(axis, theta);
    draw(grid, translate(-2.25, -1.18, 0), true);
    draw(axes, left, true);
    draw(axes, right, true);
    draw(sphere, right, true);
    draw(plane, mat4.multiply(mat4.create(), left, mat4.axisAngle(mat4.create(), axis, theta)));
    drawArrow(left, axis, 1.7, 'axis');
    drawArrow(left, [1, 0, 0], 1.5, 'start');
    drawArrow(left, vPrime, 1.55, 'rotated');
    drawArrow(right, axis, theta * scale, 'vector');
    const leftOrigin = [-2.25, 0, 0], rightOrigin = [2.25, 0, 0];
    projectTag(document.getElementById('left-axis-x-tag'), add(leftOrigin, [1, 0, 0], 1.58), projection, view);
    projectTag(document.getElementById('left-axis-y-tag'), add(leftOrigin, [0, 1, 0], 1.48), projection, view);
    projectTag(document.getElementById('left-axis-z-tag'), add(leftOrigin, [0, 0, 1], 1.48), projection, view);
    projectTag(document.getElementById('right-axis-x-tag'), add(rightOrigin, [1, 0, 0], 1.48), projection, view);
    projectTag(document.getElementById('right-axis-y-tag'), add(rightOrigin, [0, 1, 0], 1.48), projection, view);
    projectTag(document.getElementById('right-axis-z-tag'), add(rightOrigin, [0, 0, 1], 1.48), projection, view);
    projectTag(document.getElementById('axis-u-tag'), add(leftOrigin, axis, 1.9), projection, view);
    projectTag(document.getElementById('rotated-vector-tag'), add(leftOrigin, vPrime, 1.75), projection, view);
    vectorTag.textContent = `r = θu · ${fmt(theta)} rad`;
    projectTag(vectorTag, add(rightOrigin, axis, Math.max(theta * scale, 0.18) + 0.18), projection, view);
    updateReadouts(theta, vPrime);
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
})();
