// 4x4 矩阵/向量数学工具（列主序，与 WebGL 一致）
// M[col*4+row] 表示第 row 行、第 col 列的元素

const mat4 = {
  create() {
    return new Float32Array(16);
  },

  identity(out) {
    out.set([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
    return out;
  },

  // out = a * b
  multiply(out, a, b) {
    const r = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          sum += a[k * 4 + row] * b[col * 4 + k];
        }
        r[col * 4 + row] = sum;
      }
    }
    out.set(r);
    return out;
  },

  perspective(out, fovy, aspect, near, far) {
    const f = 1.0 / Math.tan(fovy / 2);
    out.set([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) / (near - far), -1,
      0, 0, (2 * far * near) / (near - far), 0,
    ]);
    return out;
  },

  lookAt(out, eye, center, up) {
    const z = normalize(sub(eye, center));
    const x = normalize(cross(up, z));
    const y = cross(z, x);
    out.set([
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
    ]);
    return out;
  },

  translate(out, tx, ty, tz) {
    mat4.identity(out);
    out[12] = tx; out[13] = ty; out[14] = tz;
    return out;
  },

  scale(out, sx, sy, sz) {
    mat4.identity(out);
    out[0] = sx; out[5] = sy; out[10] = sz;
    return out;
  },

  rotateX(out, rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    out.set([
      1, 0, 0, 0,
      0, c, s, 0,
      0, -s, c, 0,
      0, 0, 0, 1,
    ]);
    return out;
  },

  rotateY(out, rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    out.set([
      c, 0, -s, 0,
      0, 1, 0, 0,
      s, 0, c, 0,
      0, 0, 0, 1,
    ]);
    return out;
  },

  rotateZ(out, rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    out.set([
      c, s, 0, 0,
      -s, c, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
    return out;
  },

  // 绕任意单位轴 axis 旋转 rad 弧度（Rodrigues 公式）
  axisAngle(out, axis, rad) {
    let [x, y, z] = axis;
    const len = Math.hypot(x, y, z);
    if (len < 1e-8) {
      return mat4.identity(out);
    }
    x /= len; y /= len; z /= len;
    const c = Math.cos(rad), s = Math.sin(rad), t = 1 - c;
    out.set([
      t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
      t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
      t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
      0, 0, 0, 1,
    ]);
    return out;
  },
};

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function normalize(a) {
  const len = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
}

// 从旋转矩阵（列主序 16 元素数组）稳健提取 轴角（四元数中间表示，避免 0°/180° 附近的数值问题）
function matToAxisAngle(M) {
  const m00 = M[0], m10 = M[1], m20 = M[2];
  const m01 = M[4], m11 = M[5], m21 = M[6];
  const m02 = M[8], m12 = M[9], m22 = M[10];

  const trace = m00 + m11 + m22;
  let qw, qx, qy, qz;

  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s;
    qx = (m21 - m12) * s;
    qy = (m02 - m20) * s;
    qz = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }

  // q and -q describe the same rotation; choose the hemisphere with angle <= 180°.
  const length = Math.hypot(qw, qx, qy, qz);
  qw /= length; qx /= length; qy /= length; qz /= length;
  if (qw < 0) { qw = -qw; qx = -qx; qy = -qy; qz = -qz; }
  const vectorLength = Math.hypot(qx, qy, qz);
  const angle = vectorLength < 1e-7 ? 0 : 2 * Math.atan2(vectorLength, qw);
  const axis = vectorLength < 1e-7 ? [1, 0, 0] :
    [qx / vectorLength, qy / vectorLength, qz / vectorLength];
  return { axis, angle };
}
