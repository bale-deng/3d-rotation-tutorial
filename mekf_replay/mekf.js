// Faithful JavaScript port of ECR-MCU MEKF (component/ahrs/mekf/mekf_fliter.c & component/ahrs/ahrs.c)
(function (root) {
  const FLAGS = Object.freeze({
    GYRO_CLIPPED: 1,
    ACCEL_CLIPPED: 2,
    STATIONARY: 4,
  });

  const STATUS = Object.freeze({
    PREDICTED: 1,
    ACCEL_USED: 2,
    ZERO_RATE_USED: 4,
    ACCEL_REJECTED: 8,
    INVALID_SAMPLE: 16,
    HEADING_USED: 32,
  });

  const MEKF_TILT_ACCEL_DELTA_MAX = 0.35;

  function dot3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function finite3(v) {
    return Boolean(v && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]));
  }

  function skew(v, s) {
    s[0] = 0;     s[1] = -v[2]; s[2] = v[1];
    s[3] = v[2];  s[4] = 0;     s[5] = -v[0];
    s[6] = -v[1]; s[7] = v[0];  s[8] = 0;
  }

  function normalizeQ(q) {
    let n = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
    if (!Number.isFinite(n) || n < 1e-12) return false;
    n = 1.0 / Math.sqrt(n);
    for (let i = 0; i < 4; i++) q[i] *= n;
    return true;
  }

  /* q <- q * Exp(v) */
  function inject(q, v) {
    const a2 = dot3(v, v);
    let c, s;
    if (a2 < 1e-6) {
      c = 1.0 - a2 / 8.0;
      s = 0.5 - a2 / 48.0;
    } else {
      const a = Math.sqrt(a2);
      c = Math.cos(0.5 * a);
      s = Math.sin(0.5 * a) / a;
    }
    const w = q[0], x = q[1], y = q[2], z = q[3];
    q[0] = w * c - s * (x * v[0] + y * v[1] + z * v[2]);
    q[1] = x * c + s * (w * v[0] + y * v[2] - z * v[1]);
    q[2] = y * c + s * (w * v[1] + z * v[0] - x * v[2]);
    q[3] = z * c + s * (w * v[2] + x * v[1] - y * v[0]);
    normalizeQ(q);
  }

  /* 机体系到固定参考坐标系的旋转矩阵（按行存储 3x3） */
  function rotationMatrix(q, r) {
    const w = q[0], x = q[1], y = q[2], z = q[3];
    r[0] = 1 - 2 * (y * y + z * z); r[1] = 2 * (x * y - w * z);     r[2] = 2 * (x * z + w * y);
    r[3] = 2 * (x * y + w * z);     r[4] = 1 - 2 * (x * x + z * z); r[5] = 2 * (y * z - w * x);
    r[6] = 2 * (x * z - w * y);     r[7] = 2 * (y * z + w * x);     r[8] = 1 - 2 * (x * x + y * y);
  }

  /* 将固定参考坐标系姿态误差转换到机体系后右乘四元数 */
  function injectGlobal(q, v) {
    const r = new Float64Array(9);
    const local = [0, 0, 0];
    rotationMatrix(q, r);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) local[i] += r[3 * j + i] * v[j];
    }
    inject(q, local);
  }

  /* SO(3) 右雅可比 */
  function rightJacobian(v, jr) {
    const a2 = dot3(v, v);
    const s = new Float64Array(9);
    skew(v, s);
    let c2, c3;
    if (a2 < 1e-4) {
      c2 = 0.5 - a2 / 24.0 + (a2 * a2) / 720.0;
      c3 = 1.0 / 6.0 - a2 / 120.0 + (a2 * a2) / 5040.0;
    } else {
      const a = Math.sqrt(a2);
      const c1 = Math.sin(a) / a;
      c2 = (1.0 - Math.cos(a)) / a2;
      c3 = (1.0 - c1) / a2;
    }
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const identity = i === j ? 1.0 : 0.0;
        const s2 = v[i] * v[j] - identity * a2;
        jr[3 * i + j] = identity - c2 * s[3 * i + j] + c3 * s2;
      }
    }
  }

  /* 姿态观测 Joseph 协方差变换: [A, 0; 0, I] 块形式 */
  function attitudeObservationCovariance(a, P, dst) {
    const ap = new Float64Array(36);
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += a[3 * i + k] * P[6 * k + j];
        if (i >= 3) sum += P[6 * i + j];
        ap[6 * i + j] = sum;
      }
    }
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += ap[6 * i + k] * a[3 * j + k];
        if (j >= 3) sum += ap[6 * i + j];
        dst[6 * i + j] = sum;
      }
    }
  }

  /* 按 Phi = [I B; 0 I] 传播协方差 */
  function propagateCovariance(b, p, dst) {
    const ap = new Float64Array(36);
    for (let i = 18; i < 36; i++) ap[i] = p[i];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 6; j++) {
        let sum = p[6 * i + j];
        for (let k = 0; k < 3; k++) sum += b[3 * i + k] * p[6 * (k + 3) + j];
        ap[6 * i + j] = sum;
      }
    }
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        let sum = ap[6 * i + j];
        for (let k = 0; k < 3; k++) sum += ap[6 * i + k + 3] * b[3 * j + k];
        dst[6 * i + j] = sum;
        dst[6 * i + j + 3] = ap[6 * i + j + 3];
      }
    }
  }

  /* 块变换协方差: offset=0 为姿态重置, offset=3 为 ZARU 零偏 */
  function blockCovariance(block, offset, p, dst) {
    const ap = new Float64Array(36);
    const unchanged = 3 - offset;
    for (let i = 0; i < 18; i++) ap[6 * unchanged + i] = p[6 * unchanged + i];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 6; j++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += block[3 * i + k] * p[6 * (offset + k) + j];
        ap[6 * (offset + i) + j] = sum;
      }
    }
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += ap[6 * i + offset + k] * block[3 * j + k];
        dst[6 * i + offset + j] = sum;
        dst[6 * i + unchanged + j] = ap[6 * i + unchanged + j];
      }
    }
  }

  function conditionCovariance(p) {
    for (let i = 0; i < 36; i++) if (!Number.isFinite(p[i])) return false;
    for (let i = 0; i < 6; i++) {
      if (p[7 * i] < -1e-8) return false;
      if (p[7 * i] < 1e-12) p[7 * i] = 1e-12;
      for (let j = i + 1; j < 6; j++) {
        const mean = 0.5 * (p[6 * i + j] + p[6 * j + i]);
        p[6 * i + j] = p[6 * j + i] = mean;
      }
    }
    return true;
  }

  function defaultConfig() {
    return {
      gyro_noise: 0.003,
      bias_walk: 0.0001,
      accel_noise: 0.035,
      initial_angle_std: 0.35,
      initial_bias_std: 0.003,
      gravity: 9.81,
      accel_reject: 1.5,
      accel_adapt: 0.3,
      accel_nis_limit: 9.21,
      max_dt: 0.02,
      max_gyro: 35.0,
      bias_limit: 0.15,
      stationary_gyro: 0.05,
      stationary_accel: 0.2,
      stationary_time: 0.5,
      tilt_recovery_time: 0.03,
      zero_rate_noise: 0.015,
    };
  }

  function validConfig(c) {
    const check = (val, lo, hi) => Number.isFinite(val) && val >= lo && val <= hi;
    return check(c.gyro_noise, 1e-6, 1.0) &&
      check(c.bias_walk, 0.0, 0.1) &&
      check(c.accel_noise, 1e-4, 1.0) &&
      check(c.initial_angle_std, 1e-3, 1.0) &&
      check(c.initial_bias_std, 1e-5, 1.0) &&
      check(c.gravity, 1.0, 20.0) &&
      check(c.accel_reject, 0.01, 10.0) &&
      check(c.accel_adapt, 0.01, 10.0) &&
      check(c.accel_nis_limit, 1.0, 100.0) &&
      check(c.max_dt, 0.0001, 0.02) &&
      check(c.max_gyro, 0.1, 100.0) &&
      check(c.bias_limit, 0.001, 1.0) &&
      check(c.stationary_gyro, 0.001, 0.5) &&
      check(c.stationary_accel, 0.01, 2.0) &&
      check(c.stationary_time, 0.1, 30.0) &&
      check(c.tilt_recovery_time, 0.01, 30.0) &&
      check(c.zero_rate_noise, 1e-4, 0.5);
  }

  function initialQuaternionFromAccel(accel) {
    const norm = Math.hypot(accel[0], accel[1], accel[2]);
    if (!(norm >= 7.0 && norm <= 12.6)) return null;
    const roll = Math.atan2(accel[1], accel[2]);
    const pitch = Math.atan2(-accel[0], Math.hypot(accel[1], accel[2]));
    const cr = Math.cos(roll * 0.5), sr = Math.sin(roll * 0.5);
    const cp = Math.cos(pitch * 0.5), sp = Math.sin(pitch * 0.5);
    return [cr * cp, sr * cp, cr * sp, -sr * sp];
  }

  function init(q = null, bias = null, config = null) {
    const c = Object.assign(defaultConfig(), config || {});
    if (c.tilt_recovery_time === 0.0) c.tilt_recovery_time = c.stationary_time;
    const initialQ = q ? [q[0], q[1], q[2], q[3]] : [1, 0, 0, 0];
    const initialBias = bias ? [bias[0], bias[1], bias[2]] : [0, 0, 0];
    if (!validConfig(c) || !normalizeQ(initialQ) || !finite3(initialBias)) return null;
    for (let i = 0; i < 3; i++) if (Math.abs(initialBias[i]) > c.bias_limit) return null;

    const P = new Float64Array(36);
    for (let i = 0; i < 3; i++) {
      P[7 * i] = c.initial_angle_std * c.initial_angle_std;
      P[7 * (i + 3)] = c.initial_bias_std * c.initial_bias_std;
    }

    return {
      q: initialQ,
      bias: initialBias,
      P,
      config: c,
      accel_nis: -1,
      accel_norm: 0,
      last_r_adapt: c.accel_noise * c.accel_noise,
      stationary_elapsed: 0,
      zero_rate_elapsed: 0,
      zero_rate_integral: [0, 0, 0],
      tilt_recovery_elapsed: 0,
      tilt_recovery_accel: [0, 0, 0],
      predict_count: 0,
      accel_accept_count: 0,
      accel_reject_count: 0,
      zero_rate_count: 0,
      invalid_count: 0,
      numeric_fault_count: 0,
      heading_nis: -1,
      heading_accept_count: 0,
      heading_reject_count: 0,
      initialized: true,
      status: 0,
    };
  }

  function predict(f, gyro, dt) {
    const v = [
      (gyro[0] - f.bias[0]) * dt,
      (gyro[1] - f.bias[1]) * dt,
      (gyro[2] - f.bias[2]) * dt,
    ];
    const nextQ = [f.q[0], f.q[1], f.q[2], f.q[3]];
    inject(nextQ, v);
    const r = new Float64Array(9);
    const jr = new Float64Array(9);
    const bend = new Float64Array(9);
    const p = new Float64Array(36);
    rotationMatrix(nextQ, r);
    rightJacobian(v, jr);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum -= dt * r[3 * i + k] * jr[3 * k + j];
        bend[3 * i + j] = sum;
      }
    }
    propagateCovariance(bend, f.P, p);
    const qg = f.config.gyro_noise * f.config.gyro_noise;
    const qb = f.config.bias_walk * f.config.bias_walk;
    for (let i = 0; i < 3; i++) {
      p[7 * i] += qg * dt;
      p[7 * (i + 3)] += qb * dt;
      v[i] *= 0.5;
    }
    const b = new Float64Array(9);
    for (let node = 0; node < 2; node++) {
      const t = node === 0 ? 0.5 * dt : dt;
      const weight = qb * dt * (node === 0 ? 4.0 / 6.0 : 1.0 / 6.0);
      if (node === 0) {
        rightJacobian(v, jr);
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 3; j++) {
            let sum = 0;
            for (let k = 0; k < 3; k++) sum -= t * r[3 * i + k] * jr[3 * k + j];
            b[3 * i + j] = sum;
          }
        }
      } else {
        b.set(bend);
      }
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          let bbt = 0;
          for (let k = 0; k < 3; k++) bbt += b[3 * i + k] * b[3 * j + k];
          p[6 * i + j] += weight * bbt;
          p[6 * i + j + 3] += weight * b[3 * i + j];
          p[6 * (j + 3) + i] += weight * b[3 * i + j];
        }
      }
    }
    if (!conditionCovariance(p)) return false;
    f.q = nextQ;
    f.P = p;
    f.predict_count++;
    return true;
  }

  function solveCholesky(l, invDiag, b, x, n) {
    const y = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      let s = b[i];
      for (let j = 0; j < i; j++) s -= l[3 * i + j] * y[j];
      y[i] = s * invDiag[i];
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = y[i];
      for (let j = i + 1; j < n; j++) s -= l[3 * j + i] * x[j];
      x[i] = s * invDiag[i];
    }
  }

  function correct(f, h, residual, variance, n, nisLimit, setNis, unobservableAxis, biasOnly) {
    const pht = new Float64Array(18);
    const l = new Float64Array(9);
    const invDiag = new Float64Array(3);
    const gain = new Float64Array(18);
    const dx = new Float64Array(6);

    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < n; j++) {
        if (biasOnly) pht[3 * i + j] = f.P[6 * i + j + 3];
        else {
          let sum = 0;
          for (let k = 0; k < 3; k++) sum += f.P[6 * i + k] * h[6 * j + k];
          pht[3 * i + j] = sum;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let value = i === j ? variance : 0;
        if (biasOnly) value += pht[3 * (i + 3) + j];
        else for (let k = 0; k < 3; k++) value += h[6 * i + k] * pht[3 * k + j];
        for (let k = 0; k < j; k++) value -= l[3 * i + k] * l[3 * j + k];
        if (i === j) {
          if (!Number.isFinite(value) || value <= 1e-15) {
            f.numeric_fault_count++;
            return false;
          }
          l[3 * i + j] = Math.sqrt(value);
          invDiag[i] = 1.0 / l[3 * i + j];
        } else {
          l[3 * i + j] = value * invDiag[j];
        }
      }
    }

    const whitened = [0, 0, 0];
    solveCholesky(l, invDiag, residual, whitened, n);
    let mahalanobis = 0;
    for (let i = 0; i < n; i++) mahalanobis += residual[i] * whitened[i];
    if (setNis) f[setNis] = mahalanobis;
    if (!Number.isFinite(mahalanobis) || mahalanobis > nisLimit) return false;

    const phtRow = [0, 0, 0];
    const gainRow = [0, 0, 0];
    for (let i = 0; i < 6; i++) {
      phtRow[0] = pht[3 * i];
      phtRow[1] = pht[3 * i + 1];
      phtRow[2] = pht[3 * i + 2];
      solveCholesky(l, invDiag, phtRow, gainRow, n);
      gain[3 * i] = gainRow[0];
      gain[3 * i + 1] = gainRow[1];
      gain[3 * i + 2] = gainRow[2];
    }

    if (unobservableAxis) {
      const rmat = new Float64Array(9);
      const bodyAxis = [0, 0, 0];
      rotationMatrix(f.q, rmat);
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) bodyAxis[i] += rmat[3 * j + i] * unobservableAxis[j];
      }
      for (let block = 0; block < 2; block++) {
        for (let j = 0; j < n; j++) {
          const axis = block ? bodyAxis : unobservableAxis;
          let along = 0;
          for (let i = 0; i < 3; i++) along += axis[i] * gain[3 * (i + 3 * block) + j];
          for (let i = 0; i < 3; i++) gain[3 * (i + 3 * block) + j] -= axis[i] * along;
        }
      }
    }

    if (biasOnly) {
      for (let i = 0; i < 9; i++) gain[i] = 0;
    }

    for (let i = 0; i < 6; i++) {
      let sum = 0;
      for (let j = 0; j < n; j++) sum += gain[3 * i + j] * residual[j];
      dx[i] = sum;
      if (!Number.isFinite(dx[i])) return false;
    }

    if (dot3(dx, dx) > 0.25) return false;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(f.bias[i] + dx[i + 3]) > f.config.bias_limit) return false;
    }

    const a = new Float64Array(18);
    const p = new Float64Array(36);
    const resetP = new Float64Array(36);
    const jr = new Float64Array(9);

    if (biasOnly) {
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) a[3 * i + j] = (i === j ? 1.0 : 0.0) - gain[3 * (i + 3) + j];
      }
      blockCovariance(a, 3, f.P, p);
    } else {
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 3; j++) {
          a[3 * i + j] = i === j ? 1.0 : 0.0;
          for (let k = 0; k < n; k++) a[3 * i + j] -= gain[3 * i + k] * h[6 * k + j];
        }
      }
      attitudeObservationCovariance(a, f.P, p);
    }

    const first = biasOnly ? 3 : 0;
    for (let i = first; i < 6; i++) {
      for (let j = first; j < 6; j++) {
        for (let k = 0; k < n; k++) p[6 * i + j] += variance * gain[3 * i + k] * gain[3 * j + k];
      }
    }

    if (biasOnly) {
      if (!conditionCovariance(p)) {
        f.numeric_fault_count++;
        return false;
      }
      for (let i = 0; i < 3; i++) f.bias[i] += dx[i + 3];
      f.P = p;
      return true;
    }

    rightJacobian(dx, jr);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) a[3 * i + j] = jr[3 * j + i];
    }
    blockCovariance(a, 0, p, resetP);
    if (!conditionCovariance(resetP)) {
      f.numeric_fault_count++;
      return false;
    }
    injectGlobal(f.q, dx);
    for (let i = 0; i < 3; i++) f.bias[i] += dx[i + 3];
    f.P = resetP;
    return true;
  }

  function correctAccel(f, acc) {
    const q = f.q;
    const g = [
      2 * (q[1] * q[3] - q[0] * q[2]),
      2 * (q[2] * q[3] + q[0] * q[1]),
      1 - 2 * (q[1] * q[1] + q[2] * q[2]),
    ];
    const z = [acc[0] / f.accel_norm, acc[1] / f.accel_norm, acc[2] / f.accel_norm];
    if (dot3(z, g) <= 0) return false;

    const tangent = new Float64Array(6);
    if (Math.abs(g[2]) < 0.9) {
      tangent[0] = -g[1]; tangent[1] = g[0]; tangent[2] = 0;
    } else {
      tangent[0] = 0; tangent[1] = -g[2]; tangent[2] = g[1];
    }
    const norm = Math.hypot(tangent[0], tangent[1], tangent[2]);
    tangent[0] /= norm; tangent[1] /= norm; tangent[2] /= norm;
    tangent[3] = g[1] * tangent[2] - g[2] * tangent[1];
    tangent[4] = g[2] * tangent[0] - g[0] * tangent[2];
    tangent[5] = g[0] * tangent[1] - g[1] * tangent[0];

    const h = new Float64Array(18);
    const residual = [0, 0, 0];
    const rmat = new Float64Array(9);
    rotationMatrix(q, rmat);

    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 3; j++) {
        residual[i] += tangent[3 * i + j] * (z[j] - g[j]);
        for (let k = 0; k < 3; k++) {
          if (j === 0) h[6 * i + j] += tangent[3 * i + k] * rmat[3 + k];
          if (j === 1) h[6 * i + j] -= tangent[3 * i + k] * rmat[k];
        }
      }
    }

    const e = (f.accel_norm - f.config.gravity) / f.config.accel_adapt;
    const r = f.config.accel_noise * f.config.accel_noise * (1 + e * e);
    f.last_r_adapt = r;
    const referenceUp = [0, 0, 1];
    return correct(f, h, residual, r, 2, f.config.accel_nis_limit, 'accel_nis', referenceUp, false);
  }

  function recoverAccelTilt(f, acc) {
    const norm = f.accel_norm;
    if (!Number.isFinite(norm) || norm <= 1e-6) return false;
    const z = [acc[0] / norm, acc[1] / norm, acc[2] / norm];
    const r = new Float64Array(9);
    rotationMatrix(f.q, r);
    const measuredRef = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      measuredRef[i] = r[3 * i] * z[0] + r[3 * i + 1] * z[1] + r[3 * i + 2] * z[2];
    }
    const axis = [measuredRef[1], -measuredRef[0], 0.0];
    const sine = Math.hypot(axis[0], axis[1], axis[2]);
    const cosine = Math.max(-1.0, Math.min(1.0, measuredRef[2]));
    if (!Number.isFinite(sine) || (sine <= 1e-6 && cosine < 0.0)) return false;
    if (sine > 1e-6) {
      const angle = Math.atan2(sine, cosine);
      axis[0] *= angle / sine;
      axis[1] *= angle / sine;
      axis[2] *= angle / sine;
      injectGlobal(f.q, axis);
    }
    const up = [0, 0, 1];
    const angleVar = f.config.initial_angle_std * f.config.initial_angle_std;
    const pzz = f.P[14];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        f.P[6 * i + j] = pzz * up[i] * up[j] + angleVar * ((i === j ? 1.0 : 0.0) - up[i] * up[j]);
      }
    }
    for (let i = 0; i < 3; i++) {
      for (let j = 3; j < 6; j++) f.P[6 * i + j] = f.P[6 * j + i] = 0.0;
    }
    return true;
  }

  function accelDirectionOutlier(f, acc) {
    const q = f.q;
    const g = [
      2.0 * (q[1] * q[3] - q[0] * q[2]),
      2.0 * (q[2] * q[3] + q[0] * q[1]),
      1.0 - 2.0 * (q[1] * q[1] + q[2] * q[2]),
    ];
    return dot3(acc, g) <= 0.0;
  }

  function updateTiltRecovery(f, acc, dt) {
    const delta = [
      acc[0] - f.tilt_recovery_accel[0],
      acc[1] - f.tilt_recovery_accel[1],
      acc[2] - f.tilt_recovery_accel[2],
    ];
    if (f.tilt_recovery_elapsed === 0.0 ||
        dot3(delta, delta) > MEKF_TILT_ACCEL_DELTA_MAX * MEKF_TILT_ACCEL_DELTA_MAX) {
      f.tilt_recovery_accel = [acc[0], acc[1], acc[2]];
      f.tilt_recovery_elapsed = 0.0;
    }
    f.tilt_recovery_elapsed += dt;
    if (f.tilt_recovery_elapsed + 1e-7 >= f.config.tilt_recovery_time && recoverAccelTilt(f, acc)) {
      f.status = (f.status & ~STATUS.ACCEL_REJECTED) | STATUS.ACCEL_USED;
      f.accel_accept_count++;
      f.accel_nis = -1.0;
      f.tilt_recovery_elapsed = 0.0;
    }
  }

  function breakContinuity(f) {
    if (!f) return;
    f.status = STATUS.INVALID_SAMPLE;
    f.stationary_elapsed = 0;
    f.zero_rate_elapsed = 0;
    f.tilt_recovery_elapsed = 0;
    f.zero_rate_integral = [0, 0, 0];
  }

  function update(f, gyro, acc, dt, flags = 0) {
    if (!f || !f.initialized) return STATUS.INVALID_SAMPLE;
    f.status = 0;
    f.accel_nis = -1;
    f.accel_norm = 0;
    f.last_r_adapt = f.config.accel_noise * f.config.accel_noise;

    if (!finite3(gyro) || !Number.isFinite(dt) || dt <= 0 || dt > f.config.max_dt ||
        (flags & FLAGS.GYRO_CLIPPED) || Math.abs(gyro[0]) > f.config.max_gyro ||
        Math.abs(gyro[1]) > f.config.max_gyro || Math.abs(gyro[2]) > f.config.max_gyro) {
      f.invalid_count++;
      breakContinuity(f);
      f.status = STATUS.INVALID_SAMPLE;
      return f.status;
    }

    if (!predict(f, gyro, dt)) {
      f.numeric_fault_count++;
      breakContinuity(f);
      f.status = STATUS.INVALID_SAMPLE;
      return f.status;
    }
    f.status = STATUS.PREDICTED;

    if (finite3(acc)) f.accel_norm = Math.hypot(acc[0], acc[1], acc[2]);
    const error = Math.abs(f.accel_norm - f.config.gravity);
    const validAcc = Number.isFinite(f.accel_norm) && f.accel_norm > 1e-6 &&
      error <= f.config.accel_reject && !(flags & FLAGS.ACCEL_CLIPPED);
    const accelUsed = Boolean(validAcc && correctAccel(f, acc));
    if (accelUsed) {
      f.status |= STATUS.ACCEL_USED;
      f.accel_accept_count++;
    } else {
      f.status |= STATUS.ACCEL_REJECTED;
      f.accel_reject_count++;
    }

    if ((flags & FLAGS.STATIONARY) && validAcc && error < f.config.stationary_accel &&
        dot3(gyro, gyro) < f.config.stationary_gyro * f.config.stationary_gyro) {
      f.stationary_elapsed = Math.min(f.stationary_elapsed + dt, f.config.stationary_time);
      f.zero_rate_elapsed += dt;
      for (let i = 0; i < 3; i++) f.zero_rate_integral[i] += gyro[i] * dt;
      if (!accelUsed && (f.accel_nis > f.config.accel_nis_limit || accelDirectionOutlier(f, acc))) {
        updateTiltRecovery(f, acc, dt);
      } else {
        f.tilt_recovery_elapsed = 0.0;
      }

      if (f.stationary_elapsed >= f.config.stationary_time && f.zero_rate_elapsed >= 0.01) {
        const h = new Float64Array([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
        const residual = [
          f.zero_rate_integral[0] / f.zero_rate_elapsed - f.bias[0],
          f.zero_rate_integral[1] / f.zero_rate_elapsed - f.bias[1],
          f.zero_rate_integral[2] / f.zero_rate_elapsed - f.bias[2],
        ];
        const r = f.config.zero_rate_noise * f.config.zero_rate_noise;
        if (correct(f, h, residual, r, 3, 11.345, null, null, true)) {
          f.status |= STATUS.ZERO_RATE_USED;
          f.zero_rate_count++;
        }
        f.zero_rate_elapsed = 0;
        f.zero_rate_integral = [0, 0, 0];
      }
    } else {
      f.stationary_elapsed = 0;
      f.zero_rate_elapsed = 0;
      f.tilt_recovery_elapsed = 0;
      f.zero_rate_integral = [0, 0, 0];
    }

    return f.status;
  }

  function getEuler(f) {
    const q = f.q;
    const sine = Math.max(-1.0, Math.min(1.0, 2 * (q[0] * q[2] - q[1] * q[3])));
    const roll = Math.atan2(2 * (q[0] * q[1] + q[2] * q[3]), 1 - 2 * (q[1] * q[1] + q[2] * q[2]));
    const pitch = Math.asin(sine);
    const yaw = Math.atan2(2 * (q[0] * q[3] + q[1] * q[2]), 1 - 2 * (q[2] * q[2] + q[3] * q[3]));
    return [roll, pitch, yaw];
  }

  function runCsvText(csvText, flags = FLAGS.STATIONARY, config = null) {
    const lines = csvText.trim().split(/\r?\n/);
    if (lines.length < 2) throw new Error('CSV 数据为空');

    const frames = [];
    let state = null;
    let t0Us = 0;
    let prevTUs = 0;

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const parts = line.split(',');
      if (parts.length < 10) continue;

      const tUs = Number(parts[0]);
      const gyro = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
      const acc = [Number(parts[4]), Number(parts[5]), Number(parts[6])];
      const csvEuler = [Number(parts[7]), Number(parts[8]), Number(parts[9])];

      if (!state) {
        const q0 = initialQuaternionFromAccel(acc);
        if (!q0) continue;
        state = init(q0, null, config);
        if (!state) continue;
        t0Us = tUs;
        prevTUs = tUs;
        const euler = getEuler(state);
        frames.push({
          t: 0,
          dt: 0,
          q: [state.q[0], state.q[1], state.q[2], state.q[3]],
          euler,
          csvEuler,
          gyro,
          acc,
          accNorm: Math.hypot(acc[0], acc[1], acc[2]),
          bias: [state.bias[0], state.bias[1], state.bias[2]],
          P: Float32Array.from(state.P),
          nis: -1,
          rAdapt: state.last_r_adapt,
          status: 0,
          predictCount: 0,
          accelAcceptCount: 0,
          accelRejectCount: 0,
          zeroRateCount: 0,
        });
        continue;
      }

      const dt = (tUs - prevTUs) * 1e-6;
      prevTUs = tUs;
      update(state, gyro, acc, dt, flags);
      const euler = getEuler(state);
      frames.push({
        t: (tUs - t0Us) * 1e-6,
        dt,
        q: [state.q[0], state.q[1], state.q[2], state.q[3]],
        euler,
        csvEuler,
        gyro,
        acc,
        accNorm: state.accel_norm,
        bias: [state.bias[0], state.bias[1], state.bias[2]],
        P: Float32Array.from(state.P),
        nis: state.accel_nis,
        rAdapt: state.last_r_adapt,
        status: state.status,
        predictCount: state.predict_count,
        accelAcceptCount: state.accel_accept_count,
        accelRejectCount: state.accel_reject_count,
        zeroRateCount: state.zero_rate_count,
      });
    }

    const pFlat = new Float32Array(frames.length * 36);
    for (let i = 0; i < frames.length; i++) {
      pFlat.set(frames[i].P, i * 36);
      delete frames[i].P;
    }

    return {
      frames,
      pFlat,
      duration: frames.length ? frames[frames.length - 1].t : 0,
      config: state ? state.config : defaultConfig(),
      finalState: state,
    };
  }

  const api = {
    FLAGS,
    STATUS,
    defaultConfig,
    initialQuaternionFromAccel,
    init,
    update,
    breakContinuity,
    getEuler,
    rotationMatrix,
    runCsvText,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ECR_MEKF = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
