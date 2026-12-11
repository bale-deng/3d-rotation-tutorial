// Shared WebGL studio rendering kit: 3-point Blinn-Phong + Fresnel rim shader,
// uint32 index support for imported CAD meshes, and studio floor grid.

window.RMWebGL = (() => {
  const STUDIO_BG = [0.031, 0.035, 0.047, 1.0];

  const VERTEX_SOURCE = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec3 aColor;
    uniform mat4 uProjection;
    uniform mat4 uView;
    uniform mat4 uModel;
    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying vec3 vColor;
    void main() {
      vec4 worldPos = uModel * vec4(aPosition, 1.0);
      vWorldPos = worldPos.xyz;
      mat3 normalMat = mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz);
      vNormal = normalMat * aNormal;
      vColor = aColor;
      gl_Position = uProjection * uView * worldPos;
    }
  `;

  const FRAGMENT_SOURCE = `
    precision mediump float;
    uniform float uUnlit;
    uniform vec3 uEyePos;
    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying vec3 vColor;
    void main() {
      if (uUnlit > 0.5) {
        gl_FragColor = vec4(vColor, 1.0);
        return;
      }
      float nLen = length(vNormal);
      vec3 n = nLen > 0.0001 ? vNormal / nLen : vec3(0.0, 1.0, 0.0);
      vec3 viewVec = uEyePos - vWorldPos;
      float vLen = length(viewVec);
      vec3 v = vLen > 0.0001 ? viewVec / vLen : vec3(0.0, 0.0, 1.0);

      // Neutral product studio hemisphere ambient
      float upFactor = clamp(0.5 + 0.36 * n.y + 0.36 * n.z, 0.0, 1.0);
      vec3 hemi = mix(vec3(0.16, 0.17, 0.19), vec3(0.36, 0.39, 0.43), upFactor);

      vec3 keyDir = normalize(vec3(0.52, 0.72, 0.68));
      float keyDiff = max(dot(n, keyDir), 0.0);
      vec3 halfVec = normalize(keyDir + v);
      float spec = pow(max(dot(n, halfVec), 0.0), 40.0);

      vec3 fillDir = normalize(vec3(-0.75, -0.30, 0.45));
      float fillDiff = max(dot(n, fillDir), 0.0);

      float rim = pow(1.0 - max(dot(n, v), 0.0), 2.8);

      // Subtle emissive boost on RoboMaster Electric Blue (#0087ee) armor strips & indicators
      float cMax = max(vColor.r, max(vColor.g, vColor.b));
      float cMin = min(vColor.r, min(vColor.g, vColor.b));
      float satGlow = smoothstep(0.50, 0.85, cMax - cMin) * smoothstep(0.65, 0.92, cMax);

      vec3 lit = vColor * (hemi + vec3(0.84, 0.85, 0.87) * keyDiff + vec3(0.24, 0.28, 0.34) * fillDiff);
      lit += vec3(0.34, 0.36, 0.39) * spec;
      lit += vec3(0.55, 0.76, 1.0) * rim * 0.26;
      lit += vColor * satGlow * 0.42;

      gl_FragColor = vec4(min(lit, vec3(1.0)), 1.0);
    }
  `;

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function createStudioProgram(gl) {
    gl.__rmUint32 = Boolean(gl.getExtension('OES_element_index_uint'));
    const program = gl.createProgram();
    gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, VERTEX_SOURCE));
    gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    gl.useProgram(program);
    return {
      program,
      attr: {
        position: gl.getAttribLocation(program, 'aPosition'),
        normal: gl.getAttribLocation(program, 'aNormal'),
        color: gl.getAttribLocation(program, 'aColor'),
      },
      uniforms: {
        projection: gl.getUniformLocation(program, 'uProjection'),
        view: gl.getUniformLocation(program, 'uView'),
        model: gl.getUniformLocation(program, 'uModel'),
        unlit: gl.getUniformLocation(program, 'uUnlit'),
        eyePos: gl.getUniformLocation(program, 'uEyePos'),
      },
    };
  }

  function makeBuffer(gl, data, target) {
    const buf = gl.createBuffer();
    gl.bindBuffer(target, buf);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return buf;
  }

  function createMesh(gl, geometry, lines = false) {
    const vertexCount = geometry.positions.length / 3;
    const normals = geometry.normals || new Float32Array(geometry.positions.length);
    const useUint32 = (vertexCount > 65535 || geometry.forceUint32) && gl.__rmUint32;
    const indexArray = useUint32 ? new Uint32Array(geometry.indices) : new Uint16Array(geometry.indices);
    return {
      buffers: [
        makeBuffer(gl, geometry.positions instanceof Float32Array ? geometry.positions : new Float32Array(geometry.positions), gl.ARRAY_BUFFER),
        makeBuffer(gl, normals instanceof Float32Array ? normals : new Float32Array(normals), gl.ARRAY_BUFFER),
        makeBuffer(gl, geometry.colors instanceof Float32Array ? geometry.colors : new Float32Array(geometry.colors), gl.ARRAY_BUFFER),
      ],
      indices: makeBuffer(gl, indexArray, gl.ELEMENT_ARRAY_BUFFER),
      count: geometry.indices.length,
      mode: lines ? gl.LINES : gl.TRIANGLES,
      indexType: useUint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
    };
  }

  function disposeMesh(gl, meshObj) {
    if (!meshObj) return;
    if (meshObj.buffers) {
      for (const b of meshObj.buffers) gl.deleteBuffer(b);
    }
    if (meshObj.indices) gl.deleteBuffer(meshObj.indices);
  }

  function setCamera(gl, studio, projection, view, eyePos) {
    gl.useProgram(studio.program);
    gl.uniformMatrix4fv(studio.uniforms.projection, false, projection);
    gl.uniformMatrix4fv(studio.uniforms.view, false, view);
    gl.uniform3f(studio.uniforms.eyePos, eyePos[0], eyePos[1], eyePos[2]);
  }

  function drawMesh(gl, studio, meshObj, modelMatrix, unlit = false) {
    const locs = [studio.attr.position, studio.attr.normal, studio.attr.color];
    for (let i = 0; i < 3; i++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, meshObj.buffers[i]);
      gl.enableVertexAttribArray(locs[i]);
      gl.vertexAttribPointer(locs[i], 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshObj.indices);
    gl.uniformMatrix4fv(studio.uniforms.model, false, modelMatrix);
    gl.uniform1f(studio.uniforms.unlit, unlit ? 1.0 : 0.0);
    gl.drawElements(meshObj.mode, meshObj.count, meshObj.indexType, 0);
  }

  function buildStudioGrid(size = 1.8, divisions = 8) {
    const positions = [];
    const colors = [];
    const indices = [];
    const step = (size * 2) / divisions;
    const minor = [0.11, 0.13, 0.16];
    const major = [0.19, 0.23, 0.29];
    const ringCol = [0.12, 0.32, 0.52];
    const tickCol = [0.18, 0.46, 0.74];
    let vi = 0;

    const pushSeg = (ax, ay, az, bx, by, bz, c) => {
      positions.push(ax, ay, az, bx, by, bz);
      colors.push(c[0], c[1], c[2], c[0], c[1], c[2]);
      indices.push(vi, vi + 1);
      vi += 2;
    };

    for (let i = 0; i <= divisions; i++) {
      const p = -size + i * step;
      const isCenter = Math.abs(p) < 1e-5;
      const col = isCenter ? major : minor;
      pushSeg(-size, 0, p, size, 0, p, col);
      pushSeg(p, 0, -size, p, 0, size, col);
    }

    const r = size * 0.78;
    const ringSegs = 72;
    for (let i = 0; i < ringSegs; i++) {
      const a0 = (i / ringSegs) * Math.PI * 2;
      const a1 = ((i + 1) / ringSegs) * Math.PI * 2;
      pushSeg(r * Math.cos(a0), 0, r * Math.sin(a0), r * Math.cos(a1), 0, r * Math.sin(a1), ringCol);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rIn = r * 0.92;
      const rOut = r * 1.06;
      pushSeg(rIn * Math.cos(a), 0, rIn * Math.sin(a), rOut * Math.cos(a), 0, rOut * Math.sin(a), tickCol);
    }

    return { positions, colors, indices };
  }

  return {
    STUDIO_BG,
    createStudioProgram,
    createMesh,
    disposeMesh,
    setCamera,
    drawMesh,
    buildStudioGrid,
  };
})();
