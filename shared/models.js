// Single RoboMaster Reference Model: 轮腿英雄总装-26国赛版 (Wheel-Legged Hero)
// Canonical local frame: +Z forward, +Y up, X lateral (matches legacy buildAirplane).

window.RMModels = (() => {
  const listeners = new Set();
  const RM_BLUE = [0.0, 0.53, 0.93]; // Official RoboMaster #0087ee
  const scriptSrc = document.currentScript ? document.currentScript.src : window.location.href;
  const CAD_BIN_URL = new URL('../assets/wheel_leg_hero.bin?v=4', scriptSrc).href;
  let cadGeometry = null;

  function loadCadBinary() {
    fetch(CAD_BIN_URL)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then(buf => {
        const header = new Uint32Array(buf, 0, 2);
        const vertCount = header[0];
        const indexCount = header[1];
        let off = 8;
        const positions = new Float32Array(buf, off, vertCount * 3);
        off += vertCount * 3 * 4;
        const normals = new Float32Array(buf, off, vertCount * 3);
        off += vertCount * 3 * 4;
        const colorsU8 = new Uint8Array(buf, off, vertCount * 3);
        const pad = (4 - (vertCount * 3) % 4) % 4;
        off += vertCount * 3 + pad;
        const indices = new Uint32Array(buf, off, indexCount);

        const colors = new Float32Array(vertCount * 3);
        for (let i = 0; i < colors.length; i++) {
          colors[i] = colorsU8[i] / 255;
        }
        cadGeometry = {
          positions,
          normals,
          colors,
          indices,
          forceUint32: true,
        };
        for (const fn of listeners) {
          try { fn(getState()); } catch (err) { console.error(err); }
        }
      })
      .catch(err => {
        console.warn('CAD binary fallback active:', err);
      });
  }
  loadCadBinary();

  function makeBox(cx, cy, cz, sx, sy, sz, color) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const faces = [
      [[hx, -hy, -hz, hx, hy, -hz, hx, hy, hz, hx, -hy, hz], [1, 0, 0]],
      [[-hx, -hy, hz, -hx, hy, hz, -hx, hy, -hz, -hx, -hy, -hz], [-1, 0, 0]],
      [[-hx, hy, -hz, hx, hy, -hz, hx, hy, hz, -hx, hy, hz], [0, 1, 0]],
      [[-hx, -hy, hz, hx, -hy, hz, hx, -hy, -hz, -hx, -hy, -hz], [0, -1, 0]],
      [[-hx, -hy, hz, hx, -hy, hz, hx, hy, hz, -hx, hy, hz], [0, 0, 1]],
      [[hx, -hy, -hz, -hx, -hy, -hz, -hx, hy, -hz, hx, hy, -hz], [0, 0, -1]],
    ];
    const positions = [], normals = [], colors = [], indices = [];
    let vi = 0;
    for (const [quad, n] of faces) {
      for (let k = 0; k < 4; k++) {
        positions.push(quad[k * 3] + cx, quad[k * 3 + 1] + cy, quad[k * 3 + 2] + cz);
        normals.push(n[0], n[1], n[2]);
        colors.push(color[0], color[1], color[2]);
      }
      indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
      vi += 4;
    }
    return { positions, normals, colors, indices };
  }

  function makeCylinder(axis, cx, cy, cz, radius, length, segments, color) {
    const positions = [], normals = [], colors = [], indices = [];
    const half = length / 2;
    const toAxis = (u, v, w) => {
      if (axis === 'z') return [cx + u, cy + v, cz + w];
      if (axis === 'x') return [cx + w, cy + u, cz + v];
      return [cx + v, cy + w, cz + u];
    };
    const normAxis = (u, v, w) => {
      if (axis === 'z') return [u, v, w];
      if (axis === 'x') return [w, u, v];
      return [v, w, u];
    };

    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const cu = Math.cos(a), cv = Math.sin(a);
      positions.push(...toAxis(cu * radius, cv * radius, -half), ...toAxis(cu * radius, cv * radius, half));
      const n = normAxis(cu, cv, 0);
      normals.push(...n, ...n);
      colors.push(...color, ...color);
    }
    for (let i = 0; i < segments; i++) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      indices.push(a, b, c, b, d, c);
    }

    const c0 = positions.length / 3;
    positions.push(...toAxis(0, 0, -half));
    normals.push(...normAxis(0, 0, -1));
    colors.push(...color);
    const s0 = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      positions.push(...toAxis(Math.cos(a) * radius, Math.sin(a) * radius, -half));
      normals.push(...normAxis(0, 0, -1));
      colors.push(...color);
    }
    for (let i = 0; i < segments; i++) indices.push(c0, s0 + i + 1, s0 + i);

    const c1 = positions.length / 3;
    positions.push(...toAxis(0, 0, half));
    normals.push(...normAxis(0, 0, 1));
    colors.push(...color);
    const s1 = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      positions.push(...toAxis(Math.cos(a) * radius, Math.sin(a) * radius, half));
      normals.push(...normAxis(0, 0, 1));
      colors.push(...color);
    }
    for (let i = 0; i < segments; i++) indices.push(c1, s1 + i, s1 + i + 1);

    return { positions, normals, colors, indices };
  }

  function makeStrut(p1, p2, width, thickness, color) {
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dz = p2[2] - p1[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const part = makeBox(0, 0, 0, width, thickness, len, color);
    // Align local +Z to dir (dx, dy, dz)
    const zx = dx / len, zy = dy / len, zz = dz / len;
    const up = Math.abs(zx) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    // y = cross(z, up)
    let yx = zy * up[2] - zz * up[1];
    let yy = zz * up[0] - zx * up[2];
    let yz = zx * up[1] - zy * up[0];
    const yLen = Math.hypot(yx, yy, yz) || 1;
    yx /= yLen; yy /= yLen; yz /= yLen;
    // x = cross(y, z)
    const xx = yy * zz - yz * zy;
    const xy = yz * zx - yx * zz;
    const xz = yx * zy - yy * zx;
    const mx = (p1[0] + p2[0]) * 0.5;
    const my = (p1[1] + p2[1]) * 0.5;
    const mz = (p1[2] + p2[2]) * 0.5;

    for (let i = 0; i < part.positions.length; i += 3) {
      const lx = part.positions[i], ly = part.positions[i + 1], lz = part.positions[i + 2];
      part.positions[i] = xx * lx + yx * ly + zx * lz + mx;
      part.positions[i + 1] = xy * lx + yy * ly + zy * lz + my;
      part.positions[i + 2] = xz * lx + yz * ly + zz * lz + mz;
    }
    for (let i = 0; i < part.normals.length; i += 3) {
      const nx = part.normals[i], ny = part.normals[i + 1], nz = part.normals[i + 2];
      part.normals[i] = xx * nx + yx * ny + zx * nz;
      part.normals[i + 1] = xy * nx + yy * ny + zy * nz;
      part.normals[i + 2] = xz * nx + yz * ny + zz * nz;
    }
    return part;
  }

  function rotatePart(part, rx, ry, rz, tx = 0, ty = 0, tz = 0) {
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);
    const apply = (x, y, z, translate) => {
      const y1 = y * cx - z * sx, z1 = y * sx + z * cx, x1 = x;
      const x2 = x1 * cy + z1 * sy, z2 = -x1 * sy + z1 * cy, y2 = y1;
      const x3 = x2 * cz - y2 * sz, y3 = x2 * sz + y2 * cz, z3 = z2;
      return translate ? [x3 + tx, y3 + ty, z3 + tz] : [x3, y3, z3];
    };
    for (let i = 0; i < part.positions.length; i += 3) {
      const p = apply(part.positions[i], part.positions[i + 1], part.positions[i + 2], true);
      part.positions[i] = p[0]; part.positions[i + 1] = p[1]; part.positions[i + 2] = p[2];
    }
    for (let i = 0; i < part.normals.length; i += 3) {
      const n = apply(part.normals[i], part.normals[i + 1], part.normals[i + 2], false);
      part.normals[i] = n[0]; part.normals[i + 1] = n[1]; part.normals[i + 2] = n[2];
    }
    return part;
  }

  function mergeParts(parts) {
    const positions = [], normals = [], colors = [], indices = [];
    let offset = 0;
    for (const part of parts) {
      for (let i = 0; i < part.positions.length; i++) positions.push(part.positions[i]);
      for (let i = 0; i < part.normals.length; i++) normals.push(part.normals[i]);
      for (let i = 0; i < part.colors.length; i++) colors.push(part.colors[i]);
      for (let i = 0; i < part.indices.length; i++) indices.push(part.indices[i] + offset);
      offset += part.positions.length / 3;
    }
    return { positions, normals, colors, indices };
  }

  function addHeroWheel(parts, x, y, z, sideSign) {
    const tire = [0.09, 0.10, 0.12];
    const rim = [0.68, 0.73, 0.79];
    const hub = [0.22, 0.25, 0.30];
    const bronze = [0.76, 0.54, 0.24];
    const spoke = [0.42, 0.47, 0.53];

    // 120mm Hero rubber tire & machined aluminum hub
    parts.push(makeCylinder('x', x, y, z, 0.25, 0.115, 24, tire));
    parts.push(makeCylinder('x', x, y, z, 0.175, 0.122, 20, rim));
    parts.push(makeCylinder('x', x, y, z, 0.10, 0.138, 16, hub));
    parts.push(makeCylinder('x', x + sideSign * 0.045, y, z, 0.068, 0.06, 16, bronze));

    // 6 machined wheel spoke ribs + outer tread lugs for clear spin perception
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const sy = Math.cos(a) * 0.125;
      const sz = Math.sin(a) * 0.125;
      const rib = makeBox(0, 0, 0, 0.128, 0.028, 0.08, spoke);
      rotatePart(rib, a, 0, 0, x, y + sy, z + sz);
      parts.push(rib);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const ty = Math.cos(a) * 0.252;
      const tz = Math.sin(a) * 0.252;
      const lug = makeBox(0, 0, 0, 0.11, 0.016, 0.032, [0.16, 0.18, 0.21]);
      rotatePart(lug, a, 0, 0, x, y + ty, z + tz);
      parts.push(lug);
    }
  }

  function addWheelLegSide(parts, sideSign) {
    const carbon = [0.14, 0.16, 0.19];
    const alu = [0.64, 0.69, 0.75];
    const motorDark = [0.18, 0.21, 0.26];
    const bronze = [0.78, 0.56, 0.24];

    const hipX = sideSign * 0.31;
    const legX = sideSign * 0.41;
    const wheelX = sideSign * 0.51;
    const hipY = -0.04;
    const frontHipZ = 0.16;
    const rearHipZ = -0.16;

    // Twin DM8009P hip joint motors per side
    for (const hz of [frontHipZ, rearHipZ]) {
      parts.push(makeCylinder('x', hipX, hipY, hz, 0.088, 0.09, 18, motorDark));
      parts.push(makeCylinder('x', hipX + sideSign * 0.04, hipY, hz, 0.072, 0.04, 18, alu));
      parts.push(makeCylinder('x', hipX + sideSign * 0.05, hipY, hz, 0.052, 0.03, 16, bronze));
    }

    // 5-bar wheel-leg linkage: hip -> knee -> wheel axle
    const fHip = [legX, hipY, frontHipZ];
    const rHip = [legX, hipY, rearHipZ];
    const fKnee = [legX + sideSign * 0.02, -0.19, 0.26];
    const rKnee = [legX + sideSign * 0.02, -0.19, -0.26];
    const axle = [legX + sideSign * 0.04, -0.34, 0.0];

    parts.push(makeStrut(fHip, fKnee, 0.032, 0.058, carbon));
    parts.push(makeStrut(rHip, rKnee, 0.032, 0.058, carbon));
    parts.push(makeStrut(fKnee, axle, 0.034, 0.054, alu));
    parts.push(makeStrut(rKnee, axle, 0.034, 0.054, alu));

    // Knee pivot bearings & wheel axle shaft
    parts.push(makeCylinder('x', fKnee[0], fKnee[1], fKnee[2], 0.038, 0.05, 14, alu));
    parts.push(makeCylinder('x', rKnee[0], rKnee[1], rKnee[2], 0.038, 0.05, 14, alu));
    parts.push(makeCylinder('x', (legX + wheelX) * 0.5, axle[1], 0, 0.042, 0.14, 16, alu));

    addHeroWheel(parts, wheelX, axle[1], 0, sideSign);
  }

  function addAM12Armor(parts, cz, yawAngle) {
    const armorDark = [0.11, 0.13, 0.16];
    const bracket = [0.46, 0.51, 0.57];
    const local = [
      makeBox(0, 0, 0, 0.42, 0.14, 0.032, armorDark),
      makeBox(0, -0.01, -0.028, 0.26, 0.08, 0.04, bracket),
      // RoboMaster Electric Blue AM12 light bars
      makeBox(-0.17, 0, 0.02, 0.032, 0.115, 0.014, RM_BLUE),
      makeBox(0.17, 0, 0.02, 0.032, 0.115, 0.014, RM_BLUE),
      makeBox(0, 0, 0.019, 0.10, 0.075, 0.01, [0.90, 0.93, 0.97]),
    ];
    const assembled = mergeParts(local);
    rotatePart(assembled, -0.22, yawAngle, 0, 0, -0.09, cz);
    parts.push(assembled);
  }

  function buildWheelLegHero() {
    const parts = [];
    const carbon = [0.13, 0.15, 0.18];
    const frameMid = [0.22, 0.25, 0.30];
    const alu = [0.64, 0.69, 0.75];
    const gunmetal = [0.34, 0.38, 0.44];
    const bronze = [0.80, 0.58, 0.24];
    const pcbGreen = [0.09, 0.48, 0.31];
    const goldChip = [0.92, 0.74, 0.22];

    // 1. Central carbon-fiber + machined aluminum chassis hull
    parts.push(makeBox(0, -0.04, 0, 0.48, 0.13, 0.62, carbon));
    parts.push(makeBox(0, 0.04, 0, 0.42, 0.035, 0.56, frameMid));
    // Aluminum side frame rails
    parts.push(makeBox(-0.255, -0.04, 0, 0.035, 0.09, 0.66, alu));
    parts.push(makeBox(0.255, -0.04, 0, 0.035, 0.09, 0.66, alu));
    // Front & rear bumper crossbars
    parts.push(makeBox(0, -0.05, 0.32, 0.52, 0.05, 0.045, alu));
    parts.push(makeBox(0, -0.05, -0.32, 0.52, 0.05, 0.045, alu));

    // Rear TB48 battery + capacitor bay + UW01 UWB antenna masts
    parts.push(makeBox(0, -0.02, -0.24, 0.32, 0.14, 0.18, [0.17, 0.19, 0.23]));
    parts.push(makeBox(0, 0.055, -0.24, 0.20, 0.015, 0.03, RM_BLUE));
    parts.push(makeCylinder('y', -0.17, 0.14, -0.29, 0.012, 0.18, 10, alu));
    parts.push(makeCylinder('y', 0.17, 0.14, -0.29, 0.012, 0.18, 10, alu));

    // DM-MC02 IMU Controller Board on front deck (prominently showing IMU orientation)
    parts.push(makeBox(0, 0.068, 0.21, 0.16, 0.018, 0.18, pcbGreen));
    parts.push(makeBox(0, 0.082, 0.21, 0.05, 0.012, 0.05, [0.08, 0.09, 0.11]));
    parts.push(makeBox(0, 0.090, 0.21, 0.035, 0.004, 0.035, goldChip));
    // Forward silkscreen indicator chevron on MC02
    parts.push(makeBox(0, 0.080, 0.265, 0.016, 0.004, 0.045, [0.92, 0.95, 0.98]));

    // 2. Twin Wheel-Leg Assemblies (left & right)
    addWheelLegSide(parts, -1);
    addWheelLegSide(parts, 1);

    // 3. Front & Rear AM12 Hero Armor Plates
    addAM12Armor(parts, 0.365, 0);
    addAM12Armor(parts, -0.375, Math.PI);

    // 4. 42mm Hero Gimbal Turret (Yaw turntable, Pitch fork, 42mm barrel, friction wheel shrouds, hopper, camera)
    // Yaw turntable & slip ring
    parts.push(makeCylinder('y', 0, 0.09, -0.01, 0.155, 0.075, 22, alu));
    parts.push(makeCylinder('y', 0, 0.09, -0.01, 0.13, 0.09, 20, bronze));
    parts.push(makeBox(0, 0.145, -0.01, 0.36, 0.038, 0.18, carbon));

    // Twin Pitch carbon + aluminum fork arms
    parts.push(makeBox(-0.175, 0.27, -0.01, 0.04, 0.23, 0.14, carbon));
    parts.push(makeBox(0.175, 0.27, -0.01, 0.04, 0.23, 0.14, carbon));
    // Twin 4310P Pitch motors
    parts.push(makeCylinder('x', -0.205, 0.30, -0.01, 0.07, 0.045, 16, gunmetal));
    parts.push(makeCylinder('x', 0.205, 0.30, -0.01, 0.07, 0.045, 16, gunmetal));
    parts.push(makeCylinder('x', -0.215, 0.30, -0.01, 0.052, 0.048, 16, bronze));
    parts.push(makeCylinder('x', 0.215, 0.30, -0.01, 0.052, 0.048, 16, bronze));

    // Breech & curved 42mm friction-wheel launcher shroud
    parts.push(makeBox(0, 0.30, 0.05, 0.27, 0.14, 0.28, frameMid));
    parts.push(makeCylinder('y', -0.105, 0.30, 0.15, 0.082, 0.11, 18, alu));
    parts.push(makeCylinder('y', 0.105, 0.30, 0.15, 0.082, 0.11, 18, alu));
    parts.push(makeBox(-0.142, 0.30, 0.06, 0.012, 0.03, 0.20, RM_BLUE));
    parts.push(makeBox(0.142, 0.30, 0.06, 0.012, 0.03, 0.20, RM_BLUE));

    // 42mm thick Hero barrel pointing along +Z
    parts.push(makeCylinder('z', 0, 0.30, 0.43, 0.056, 0.56, 20, alu));
    parts.push(makeCylinder('z', 0, 0.30, 0.22, 0.072, 0.10, 18, gunmetal));
    parts.push(makeCylinder('z', 0, 0.30, 0.69, 0.068, 0.065, 20, gunmetal));
    parts.push(makeCylinder('z', 0, 0.30, 0.72, 0.044, 0.02, 16, [0.06, 0.07, 0.09]));

    // Rear 42mm ammo hopper & feed chute
    parts.push(makeBox(0, 0.34, -0.18, 0.24, 0.17, 0.24, carbon));
    parts.push(makeBox(0, 0.43, -0.18, 0.22, 0.02, 0.22, alu));

    // Hikrobot CS016UC industrial camera + 8mm lens above barrel
    parts.push(makeBox(0, 0.415, 0.15, 0.10, 0.08, 0.13, gunmetal));
    parts.push(makeCylinder('z', 0, 0.415, 0.24, 0.036, 0.06, 16, carbon));
    parts.push(makeCylinder('z', 0, 0.415, 0.272, 0.028, 0.012, 16, RM_BLUE));

    return mergeParts(parts);
  }

  function buildGeometry(options = {}) {
    const scale = options.scale ?? 1.0;
    const colorful = options.colorful !== false;
    const tintColor = options.tintColor || (colorful ? null : [0.95, 0.58, 0.14]);
    const xForward = Boolean(options.xForward);

    let geom;
    if (cadGeometry) {
      geom = {
        positions: new Float32Array(cadGeometry.positions),
        normals: new Float32Array(cadGeometry.normals),
        colors: new Float32Array(cadGeometry.colors),
        indices: new Uint32Array(cadGeometry.indices),
        forceUint32: true,
      };
    } else {
      geom = buildWheelLegHero();
    }

    if (scale !== 1.0) {
      for (let i = 0; i < geom.positions.length; i++) geom.positions[i] *= scale;
    }

    if (xForward) {
      for (const arr of [geom.positions, geom.normals]) {
        for (let i = 0; i < arr.length; i += 3) {
          const x = arr[i], y = arr[i + 1], z = arr[i + 2];
          arr[i] = z;
          arr[i + 1] = x;
          arr[i + 2] = y;
        }
      }
    }

    if (tintColor) {
      for (let i = 0; i < geom.colors.length; i += 3) {
        const luma = 0.299 * geom.colors[i] + 0.587 * geom.colors[i + 1] + 0.114 * geom.colors[i + 2];
        const shade = 0.52 + 0.58 * luma;
        geom.colors[i] = Math.min(1, tintColor[0] * shade);
        geom.colors[i + 1] = Math.min(1, tintColor[1] * shade);
        geom.colors[i + 2] = Math.min(1, tintColor[2] * shade);
      }
    }

    return geom;
  }

  function getState() {
    return { model: 'wheel_leg_hero_26' };
  }

  function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    getState,
    onChange,
    buildGeometry,
  };
})();
