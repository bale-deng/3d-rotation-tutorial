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
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec3 aColor;
    uniform mat4 uProjection, uView, uModel;
    uniform float uUnlit;
    varying vec3 vColor;
    void main() {
      vec3 normal = normalize(mat3(uModel) * aNormal);
      float light = 0.58 + 0.42 * max(dot(normal, normalize(vec3(0.35, 0.85, 0.55))), 0.0);
      vColor = aColor * mix(light, 1.0, uUnlit);
      gl_Position = uProjection * uView * uModel * vec4(aPosition, 1.0);
    }`;
  const fragmentSource = `
    precision mediump float;
    varying vec3 vColor;
    void main() { gl_FragColor = vec4(vColor, 1.0); }`;
  function shader(type, source) {
    const obj = gl.createShader(type);
    gl.shaderSource(obj, source);
    gl.compileShader(obj);
    if (!gl.getShaderParameter(obj, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(obj));
    return obj;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const loc = {
    position: gl.getAttribLocation(program, 'aPosition'),
    normal: gl.getAttribLocation(program, 'aNormal'),
    color: gl.getAttribLocation(program, 'aColor'),
    projection: gl.getUniformLocation(program, 'uProjection'),
    view: gl.getUniformLocation(program, 'uView'),
    model: gl.getUniformLocation(program, 'uModel'),
    unlit: gl.getUniformLocation(program, 'uUnlit'),
  };
  function buffer(data, target) {
    const obj = gl.createBuffer();
    gl.bindBuffer(target, obj);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return obj;
  }
  function mesh(geometry, lines = false) {
    const count = geometry.positions.length / 3;
    return {
      positions: buffer(new Float32Array(geometry.positions), gl.ARRAY_BUFFER),
      normals: buffer(new Float32Array(geometry.normals || Array(count * 3).fill(0)), gl.ARRAY_BUFFER),
      colors: buffer(new Float32Array(geometry.colors), gl.ARRAY_BUFFER),
      indices: buffer(new Uint16Array(geometry.indices), gl.ELEMENT_ARRAY_BUFFER),
      count: geometry.indices.length,
      mode: lines ? gl.LINES : gl.TRIANGLES,
    };
  }
  function lineMesh(segments) {
    const positions = [], colors = [], indices = [];
    for (const [start, end, color] of segments) {
      const n = positions.length / 3;
      positions.push(...start, ...end);
      colors.push(...color, ...color);
      indices.push(n, n + 1);
    }
    return mesh({ positions, colors, indices }, true);
  }
  function aircraftGeometry(colorful) {
    const geometry = buildAirplane(1, colorful);
    // Original mesh: nose +Z, wings X, up Y. Body convention: nose +X, wings Y, up Z.
    for (const values of [geometry.positions, geometry.normals]) {
      for (let i = 0; i < values.length; i += 3) {
        const [x, y, z] = values.slice(i, i + 3);
        values[i] = z; values[i + 1] = x; values[i + 2] = y;
      }
    }
    return geometry;
  }
  const orange = mesh(aircraftGeometry(false));
  const blue = mesh(aircraftGeometry(true));
  const grid = mesh(buildGrid(1.7, 8, [0.23, 0.3, 0.29]), true);
  const axes = lineMesh([
    [[0, 0, 0], [1.3, 0, 0], [0.92, 0.38, 0.34]],
    [[0, 0, 0], [0, 1.3, 0], [0.45, 0.83, 0.55]],
    [[0, 0, 0], [0, 0, 1.3], [0.44, 0.68, 0.96]],
  ]);
  const axisLine = lineMesh([[[-1.65, 0, 0], [1.35, 0, 0], [0.54, 0.9, 0.72]]]);
  const tip = mesh(buildCone(0.095, 0.25, 16, [0.54, 0.9, 0.72]));
  const stepAxisLine = lineMesh([[[-1.65, 0, 0], [1.35, 0, 0], [1, 0.67, 0.31]]]);
  const stepTip = mesh(buildCone(0.095, 0.25, 16, [1, 0.67, 0.31]));
  const axisLabel = document.getElementById('result-box');
  const order = document.getElementById('rotation-order');
  const arcLeft = document.getElementById('arc-left');
  const arcRight = document.getElementById('arc-right');
  const progressInput = document.getElementById('progress');
  const status = document.getElementById('progress-status');
  const playButton = document.getElementById('btn-play');
  const angles = [70, -40, 55];
  const selectedAxes = ['Z', 'Y', 'X'];
  const deg = Math.PI / 180;
  let progress = 0, playing = false, lastFrame = 0;
  let yaw = 0.36, pitch = 0.34, distance = 10.8;
  let equivalent = { axis: [1, 0, 0], angle: 0 };
  let stepArcs = [], combinedArc = null;

  const blocks = document.getElementById('rot-blocks');
  angles.forEach((angle, i) => {
    const block = document.createElement('div');
    block.className = 'rot-block';
    block.innerHTML = `<div class="row"><label class="label" for="angle-${i}">第 ${i + 1} 次</label>
      <select id="axis-${i}" aria-label="第 ${i + 1} 次旋转轴">
        <option>X 轴</option><option>Y 轴</option><option>Z 轴</option>
      </select></div><input id="angle-${i}" type="range" min="-180" max="180" step="1" value="${angle}" aria-label="第 ${i + 1} 次旋转角度">
      <div class="angle-readout" id="value-${i}"></div>`;
    blocks.appendChild(block);
    const select = block.querySelector('select');
    const slider = block.querySelector('input');
    select.selectedIndex = 'XYZ'.indexOf(selectedAxes[i]);
    select.addEventListener('change', () => { selectedAxes[i] = 'XYZ'[select.selectedIndex]; changed(); });
    slider.addEventListener('input', () => { angles[i] = Number(slider.value); changed(); });
  });

  function rotation(axis, radians) {
    const out = mat4.create();
    mat4[`rotate${axis}`](out, radians);
    return out;
  }
  function composed(fraction) {
    const result = mat4.identity(mat4.create());
    for (let i = 0; i < 3; i++) {
      const portion = Math.max(0, Math.min(1, fraction * 3 - i));
      mat4.multiply(result, result, rotation(selectedAxes[i], angles[i] * deg * portion));
    }
    return result;
  }
  function setProgress(value) {
    progress = Math.max(0, Math.min(1, value));
    progressInput.value = String(Math.round(progress * 1000));
    const stage = progress >= 1 ? '两侧终点姿态相同' : progress === 0 ? '初始姿态' :
      `第 ${Math.min(3, Math.floor(progress * 3) + 1)} 次旋转中`;
    status.textContent = `${Math.round(progress * 100)}% · ${stage}`;
    document.getElementById('left-caption').textContent = stage;
    document.getElementById('right-caption').textContent = progress >= 1 ? '终点姿态相同' :
      progress === 0 ? '初始姿态' : '绕固定轴旋转中';
    const active = Math.min(2, Math.floor(progress * 3));
    [...order.querySelectorAll('.order-step')].forEach((element, i) => {
      element.classList.toggle('active', i === active);
    });
  }
  function release(object) {
    if (!object) return;
    for (const key of ['positions', 'normals', 'colors', 'indices']) gl.deleteBuffer(object[key]);
  }
  function arcMesh(angle, color) {
    if (Math.abs(angle) < 1e-7) return null;
    const radius = 1.1, segments = Math.max(12, Math.ceil(Math.abs(angle) * 24));
    const lines = [];
    const point = t => [radius * Math.cos(t), radius * Math.sin(t), 0];
    for (let i = 0; i < segments; i++) {
      lines.push([point(angle * i / segments), point(angle * (i + 1) / segments), color]);
    }
    const end = point(angle), direction = Math.sign(angle);
    const tangent = [-Math.sin(angle) * direction, Math.cos(angle) * direction];
    const radial = [Math.cos(angle), Math.sin(angle)];
    for (const side of [-1, 1]) {
      lines.push([end, [end[0] - 0.24 * tangent[0] + side * 0.105 * radial[0],
        end[1] - 0.24 * tangent[1] + side * 0.105 * radial[1], 0], color]);
    }
    return lineMesh(lines);
  }
  function changed() {
    playing = false;
    playButton.textContent = '播放演示';
    const final = composed(1);
    equivalent = matToAxisAngle(final);
    const { axis, angle } = equivalent;
    const axisText = angle < 1e-5 ? '任意轴（合成旋转为零）' :
      `(${axis.map(n => (Math.abs(n) < 0.0005 ? 0 : n).toFixed(3)).join(', ')})`;
    axisLabel.innerHTML = `旋转轴 <b>${axisText}</b><br>旋转角 <b>${(angle / deg).toFixed(1)}°</b>`;
    document.getElementById('matrix-order').textContent =
      `R = ${selectedAxes.map((name, i) => `R${name.toLowerCase()}(${angles[i]}°)`).join(' · ')}`;
    angles.forEach((value, i) => {
      document.getElementById(`value-${i}`).textContent =
        `${selectedAxes[i]} 轴 · ${value > 0 ? '+' : ''}${value}° ${value > 0 ? '↺' : value < 0 ? '↻' : ''}`;
    });
    order.replaceChildren();
    angles.forEach((value, i) => {
      if (i) {
        const arrow = document.createElement('span');
        arrow.className = 'order-arrow'; arrow.textContent = '→';
        order.appendChild(arrow);
      }
      const step = document.createElement('span');
      step.className = 'order-step';
      step.textContent = `${i + 1}. ${selectedAxes[i]} ${value > 0 ? '+' : ''}${value}°`;
      order.appendChild(step);
    });
    stepArcs.forEach(release);
    release(combinedArc);
    stepArcs = angles.map(value => arcMesh(value * deg, [1, 0.67, 0.31]));
    combinedArc = arcMesh(angle, [0.54, 0.9, 0.72]);
    setProgress(0);
  }
  progressInput.addEventListener('input', () => {
    playing = false;
    playButton.textContent = '播放演示';
    setProgress(Number(progressInput.value) / 1000);
  });
  playButton.addEventListener('click', () => {
    if (playing) {
      playing = false;
      playButton.textContent = '继续播放';
    } else {
      if (progress >= 1) setProgress(0);
      playing = true;
      lastFrame = performance.now();
      playButton.textContent = '暂停';
    }
  });
  document.getElementById('btn-reset').addEventListener('click', () => {
    playing = false;
    playButton.textContent = '播放演示';
    setProgress(0);
  });

  let dragging = false, pointerX = 0, pointerY = 0;
  canvas.addEventListener('pointerdown', event => {
    dragging = true; pointerX = event.clientX; pointerY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!dragging) return;
    yaw += (event.clientX - pointerX) * 0.006;
    pitch = Math.max(-1.35, Math.min(1.35, pitch + (event.clientY - pointerY) * 0.006));
    pointerX = event.clientX; pointerY = event.clientY;
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    distance = Math.max(7.5, Math.min(19, distance * Math.exp(event.deltaY * 0.001)));
  }, { passive: false });
  canvas.style.touchAction = 'none';

  function translation(x, y, z) {
    const m = mat4.create();
    return mat4.translate(m, x, y, z);
  }
  function transformDirection(matrix, vector) {
    return [
      matrix[0] * vector[0] + matrix[4] * vector[1] + matrix[8] * vector[2],
      matrix[1] * vector[0] + matrix[5] * vector[1] + matrix[9] * vector[2],
      matrix[2] * vector[0] + matrix[6] * vector[1] + matrix[10] * vector[2],
    ];
  }
  function draw(object, model, unlit = false) {
    for (const [name, location] of [['positions', loc.position], ['normals', loc.normal], ['colors', loc.color]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, object[name]);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, object.indices);
    gl.uniformMatrix4fv(loc.model, false, model);
    gl.uniform1f(loc.unlit, unlit ? 1 : 0);
    gl.drawElements(object.mode, object.count, gl.UNSIGNED_SHORT, 0);
  }
  function orientedAxis(axis) {
    // Local +X points along the fixed rotation axis; other columns complete an orthonormal basis.
    const x = normalize(axis);
    const reference = Math.abs(x[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
    const z = normalize(cross(x, reference));
    const y = cross(z, x);
    return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0,
      z[0], z[1], z[2], 0, 0, 0, 0, 1]);
  }
  function arcOrientation(axis) {
    const z = normalize(axis);
    const reference = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    const x = normalize(cross(reference, z));
    const y = cross(z, x);
    return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0,
      z[0], z[1], z[2], 0, 0, 0, 0, 1]);
  }
  function drawAxis(origin, axis, shaft, cone) {
    const basis = orientedAxis(axis);
    draw(shaft, mat4.multiply(mat4.create(), origin, basis), true);
    const tipTransform = mat4.multiply(mat4.create(), basis, translation(1.35, 0, 0));
    mat4.multiply(tipTransform, tipTransform, mat4.rotateY(mat4.create(), Math.PI / 2));
    draw(cone, mat4.multiply(mat4.create(), origin, tipTransform), true);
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
    element.style.top = `${Math.max(70, Math.min(canvas.clientHeight - 35,
      (1 - projection[5] * vy / w) * canvas.clientHeight / 2))}px`;
  }
  function positionArcTag(element, origin, basis, angle, projection, view) {
    const midAngle = angle / 2;
    const point = [1.48 * Math.cos(midAngle), 1.48 * Math.sin(midAngle), 0];
    const model = mat4.multiply(mat4.create(), origin, basis);
    const mvp = mat4.multiply(mat4.create(), projection, mat4.multiply(mat4.create(), view, model));
    const x = mvp[0] * point[0] + mvp[4] * point[1] + mvp[12];
    const y = mvp[1] * point[0] + mvp[5] * point[1] + mvp[13];
    const w = mvp[3] * point[0] + mvp[7] * point[1] + mvp[15];
    element.style.display = w > 0 ? '' : 'none';
    if (w <= 0) return;
    element.style.left = `${Math.max(40, Math.min(canvas.clientWidth - 40, (x / w + 1) * canvas.clientWidth / 2))}px`;
    element.style.top = `${Math.max(70, Math.min(canvas.clientHeight - 35, (1 - y / w) * canvas.clientHeight / 2))}px`;
  }
  function render(now) {
    if (playing) {
      setProgress(progress + Math.min(0.05, (now - lastFrame) / 9000));
      if (progress >= 1) { playing = false; playButton.textContent = '重新播放'; }
      lastFrame = now;
    }
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * pixelRatio);
    const h = Math.round(canvas.clientHeight * pixelRatio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.09, 0.115, 0.116, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const aspect = w / Math.max(1, h);
    const cameraDistance = Math.max(distance, 9.8 / aspect);
    const eye = [Math.sin(yaw) * Math.cos(pitch) * cameraDistance,
      -Math.cos(yaw) * Math.cos(pitch) * cameraDistance, Math.sin(pitch) * cameraDistance];
    const projection = mat4.perspective(mat4.create(), Math.PI / 4, aspect, 0.1, 100);
    const view = mat4.lookAt(mat4.create(), eye, [0, 0, 0], [0, 0, 1]);
    gl.uniformMatrix4fv(loc.projection, false, projection);
    gl.uniformMatrix4fv(loc.view, false, view);
    const left = translation(-2.25, 0, 0), right = translation(2.25, 0, 0);
    const groundTurn = mat4.rotateX(mat4.create(), Math.PI / 2);
    draw(grid, mat4.multiply(mat4.create(), translation(-2.25, 0, -1.15), groundTurn), true);
    draw(grid, mat4.multiply(mat4.create(), translation(2.25, 0, -1.15), groundTurn), true);
    draw(axes, left, true);
    draw(axes, right, true);
    const add = (origin, direction, length = 1) =>
      origin.map((value, index) => value + direction[index] * length);
    const leftOrigin = [-2.25, 0, 0], rightOrigin = [2.25, 0, 0];
    for (const [side, origin] of [['left', leftOrigin], ['right', rightOrigin]]) {
      projectTag(document.getElementById(`${side}-axis-x-tag`), add(origin, [1, 0, 0], 1.48), projection, view);
      projectTag(document.getElementById(`${side}-axis-y-tag`), add(origin, [0, 1, 0], 1.48), projection, view);
      projectTag(document.getElementById(`${side}-axis-z-tag`), add(origin, [0, 0, 1], 1.48), projection, view);
    }
    const leftModel = mat4.multiply(mat4.create(), left, composed(progress));
    const oneTurn = mat4.axisAngle(mat4.create(), equivalent.axis, equivalent.angle * progress);
    const rightModel = mat4.multiply(mat4.create(), right, oneTurn);
    draw(orange, leftModel);
    draw(blue, rightModel);
    const activeStep = Math.min(2, Math.floor(progress * 3));
    const stepAngle = angles[activeStep] * deg;
    const bodyAxis = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[selectedAxes[activeStep]];
    const stepVector = transformDirection(composed(activeStep / 3), bodyAxis);
    if (stepArcs[activeStep]) {
      drawAxis(left, stepVector, stepAxisLine, stepTip);
      const orientation = arcOrientation(stepVector);
      draw(stepArcs[activeStep], mat4.multiply(mat4.create(), left, orientation), true);
      positionArcTag(arcLeft, left, orientation, stepAngle, projection, view);
      const bodyAxisTag = document.getElementById('body-axis-tag');
      const bodyAxisName = selectedAxes[activeStep];
      const compactLabel = canvas.clientWidth < 600;
      bodyAxisTag.textContent = activeStep === 0
        ? (compactLabel ? `${bodyAxisName}'=${bodyAxisName}_w · 当前转轴`
          : `${bodyAxisName}' = ${bodyAxisName}_w · 第 1 次机体系转轴（初始重合）`)
        : (compactLabel ? `${bodyAxisName}' · 当前转轴`
          : `${bodyAxisName}' · 第 ${activeStep + 1} 次机体系转轴`);
      projectTag(bodyAxisTag, add(leftOrigin, stepVector, 1.62), projection, view);
      if (activeStep === 0) {
        document.getElementById(`left-axis-${bodyAxisName.toLowerCase()}-tag`).style.display = 'none';
      }
    } else {
      arcLeft.style.display = 'none';
      document.getElementById('body-axis-tag').style.display = 'none';
    }
    arcLeft.textContent = `${stepAngle >= 0 ? '↺' : '↻'} ${angles[activeStep] > 0 ? '+' : ''}${angles[activeStep]}°`;
    if (equivalent.angle > 1e-5) {
      drawAxis(right, equivalent.axis, axisLine, tip);
      const orientation = arcOrientation(equivalent.axis);
      draw(combinedArc, mat4.multiply(mat4.create(), right, orientation), true);
      positionArcTag(arcRight, right, orientation, equivalent.angle, projection, view);
      arcRight.textContent = `↺ ${(equivalent.angle / deg).toFixed(1)}°`;
      const equivalentAxisTag = document.getElementById('equivalent-axis-tag');
      equivalentAxisTag.textContent = canvas.clientWidth < 600 ? 'u_eq · 等效轴' : 'u_eq · 等效固定轴';
      projectTag(equivalentAxisTag, add(rightOrigin, equivalent.axis, 1.62), projection, view);
    } else {
      arcRight.style.display = 'none';
      document.getElementById('equivalent-axis-tag').style.display = 'none';
    }
    requestAnimationFrame(render);
  }
  changed();
  requestAnimationFrame(render);
})();
