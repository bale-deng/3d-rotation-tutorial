// 几何体构造：盒子 / 圆柱 / 圆锥，以及网格合并工具

function buildBox(cx, cy, cz, sx, sy, sz, color) {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  // 每个面 4 个顶点，共 6 个面 24 个顶点，带独立法线
  const facePositions = [
    // +X
    [hx, -hy, -hz, hx, hy, -hz, hx, hy, hz, hx, -hy, hz], [1, 0, 0],
    // -X
    [-hx, -hy, hz, -hx, hy, hz, -hx, hy, -hz, -hx, -hy, -hz], [-1, 0, 0],
    // +Y
    [-hx, hy, -hz, hx, hy, -hz, hx, hy, hz, -hx, hy, hz], [0, 1, 0],
    // -Y
    [-hx, -hy, hz, hx, -hy, hz, hx, -hy, -hz, -hx, -hy, -hz], [0, -1, 0],
    // +Z
    [-hx, -hy, hz, hx, -hy, hz, hx, hy, hz, -hx, hy, hz], [0, 0, 1],
    // -Z
    [hx, -hy, -hz, -hx, -hy, -hz, -hx, hy, -hz, hx, hy, -hz], [0, 0, -1],
  ];

  const positions = [], normals = [], colors = [], indices = [];
  let vi = 0;
  for (let f = 0; f < 6; f++) {
    const quad = facePositions[f * 2];
    const n = facePositions[f * 2 + 1];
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

// 沿 +Z 方向的圆柱，从 z=0 到 z=height
function buildCylinder(radius, height, segments, color) {
  const positions = [], normals = [], colors = [], indices = [];
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const nx = Math.cos(theta), ny = Math.sin(theta);
    positions.push(nx * radius, ny * radius, 0);
    normals.push(nx, ny, 0);
    colors.push(color[0], color[1], color[2]);
    positions.push(nx * radius, ny * radius, height);
    normals.push(nx, ny, 0);
    colors.push(color[0], color[1], color[2]);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
    indices.push(a, b, c, b, d, c);
  }
  return { positions, normals, colors, indices };
}

// 沿 +Z 方向的圆锥（箭头），底面在 z=0，尖端在 z=height
function buildCone(radius, height, segments, color) {
  const positions = [], normals = [], colors = [], indices = [];
  const apex = [0, 0, height];
  const slant = Math.hypot(radius, height);
  const nz = radius / slant, nxy = height / slant;
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cx = Math.cos(theta), cy = Math.sin(theta);
    positions.push(cx * radius, cy * radius, 0);
    normals.push(cx * nxy, cy * nxy, nz);
    colors.push(color[0], color[1], color[2]);
  }
  const apexStart = positions.length / 3;
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cx = Math.cos(theta), cy = Math.sin(theta);
    positions.push(apex[0], apex[1], apex[2]);
    normals.push(cx * nxy, cy * nxy, nz);
    colors.push(color[0], color[1], color[2]);
  }
  for (let i = 0; i < segments; i++) {
    indices.push(i, i + 1, apexStart + i);
  }
  // 底面圆盖
  const baseCenterIdx = positions.length / 3;
  positions.push(0, 0, 0);
  normals.push(0, 0, -1);
  colors.push(color[0], color[1], color[2]);
  const baseStart = positions.length / 3;
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    positions.push(Math.cos(theta) * radius, Math.sin(theta) * radius, 0);
    normals.push(0, 0, -1);
    colors.push(color[0], color[1], color[2]);
  }
  for (let i = 0; i < segments; i++) {
    indices.push(baseCenterIdx, baseStart + i + 1, baseStart + i);
  }
  return { positions, normals, colors, indices };
}

function mergeGeometries(parts) {
  const positions = [], normals = [], colors = [], indices = [];
  let offset = 0;
  for (const part of parts) {
    positions.push(...part.positions);
    normals.push(...part.normals);
    colors.push(...part.colors);
    for (const idx of part.indices) indices.push(idx + offset);
    offset += part.positions.length / 3;
  }
  return { positions, normals, colors, indices };
}

// 小飞机造型：机身沿本地 +Z 指向机头，便于直观看出朝向变化
function buildAirplane(scale, colorful) {
  const palette = colorful
    ? {
        body: [0.27, 0.51, 0.71],
        wing: [0.75, 0.28, 0.28],
        fin: [0.22, 0.6, 0.42],
        nose: [0.95, 0.82, 0.18],
      }
    : {
        body: [0.95, 0.58, 0.12],
        wing: [0.95, 0.58, 0.12],
        fin: [0.95, 0.58, 0.12],
        nose: [1.0, 0.75, 0.25],
      };

  const parts = [
    buildBox(0, 0, 0.1, 0.3, 0.3, 1.6, palette.body),
    buildBox(0, 0, -0.2, 1.6, 0.08, 0.5, palette.wing),
    buildBox(0, 0.25, -0.7, 0.06, 0.5, 0.3, palette.fin),
    buildBox(0, 0, 0.95, 0.12, 0.12, 0.3, palette.nose),
  ];

  const merged = mergeGeometries(parts);
  for (let i = 0; i < merged.positions.length; i++) {
    merged.positions[i] *= scale;
  }
  return merged;
}

// 简单的 XZ 平面网格线，用作空间参照
function buildGrid(size, divisions, color) {
  const positions = [], colors = [], indices = [];
  const step = (size * 2) / divisions;
  let vi = 0;
  for (let i = 0; i <= divisions; i++) {
    const p = -size + i * step;
    positions.push(-size, 0, p, size, 0, p);
    colors.push(color[0], color[1], color[2], color[0], color[1], color[2]);
    indices.push(vi, vi + 1); vi += 2;
    positions.push(p, 0, -size, p, 0, size);
    colors.push(color[0], color[1], color[2], color[0], color[1], color[2]);
    indices.push(vi, vi + 1); vi += 2;
  }
  return { positions, colors, indices };
}
