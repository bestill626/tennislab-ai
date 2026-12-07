/**
 * Pure-JS 3x3 Homography & Singles Tennis Court Geometry
 * Zero external dependencies. Works in browser (window.TennisHomography) and Node.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TennisHomography = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const COURT = {
    WIDTH: 8.23,        // Singles court width in meters
    LENGTH: 23.77,      // Baseline-to-baseline length in meters
    NET_Y: 11.885,      // Half-length (net position)
    SERVICE_DIST: 6.40, // Distance from net to service line
    FAR_SERVICE_Y: 11.885 - 6.40,   // 5.485m
    NEAR_SERVICE_Y: 11.885 + 6.40,  // 18.285m
    CENTER_X: 8.23 / 2              // 4.115m
  };

  // Standard singles court corners in meters:
  // [0] 左遠角 (Far-Left), [1] 右遠角 (Far-Right),
  // [2] 右近角 (Near-Right), [3] 左近角 (Near-Left)
  const COURT_CORNERS = [
    { x: 0, y: 0 },
    { x: COURT.WIDTH, y: 0 },
    { x: COURT.WIDTH, y: COURT.LENGTH },
    { x: 0, y: COURT.LENGTH }
  ];

  /**
   * Solve Ax = b for an n x n linear system using Gaussian elimination with partial pivoting.
   * @param {number[][]} A - n x n matrix (copied internally)
   * @param {number[]} b - length n vector
   * @returns {number[] | null} solution vector x, or null if singular
   */
  function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);

    for (let col = 0; col < n; col++) {
      // Partial pivoting
      let pivotRow = col;
      let maxAbs = Math.abs(M[col][col]);
      for (let row = col + 1; row < n; row++) {
        const v = Math.abs(M[row][col]);
        if (v > maxAbs) {
          maxAbs = v;
          pivotRow = row;
        }
      }
      if (maxAbs < 1e-12) {
        return null; // Singular or near-singular configuration
      }
      if (pivotRow !== col) {
        const tmp = M[col];
        M[col] = M[pivotRow];
        M[pivotRow] = tmp;
      }

      const pivotVal = M[col][col];
      for (let j = col; j <= n; j++) {
        M[col][j] /= pivotVal;
      }

      for (let row = 0; row < n; row++) {
        if (row === col) continue;
        const factor = M[row][col];
        if (factor === 0) continue;
        for (let j = col; j <= n; j++) {
          M[row][j] -= factor * M[col][j];
        }
      }
    }

    return M.map(row => row[n]);
  }

  /**
   * Compute 3x3 Homography matrix H mapping srcPts[i] -> dstPts[i].
   * @param {{x:number, y:number}[]} srcPts - 4 source points
   * @param {{x:number, y:number}[]} dstPts - 4 destination points
   * @returns {number[] | null} 9-element row-major 3x3 matrix, or null if degenerate
   */
  function computeHomography(srcPts, dstPts) {
    if (!srcPts || !dstPts || srcPts.length !== 4 || dstPts.length !== 4) {
      return null;
    }

    const A = [];
    const b = [];

    for (let i = 0; i < 4; i++) {
      const { x, y } = srcPts[i];
      const { x: X, y: Y } = dstPts[i];
      A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]);
      b.push(X);
      A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]);
      b.push(Y);
    }

    const h = solveLinearSystem(A, b);
    if (!h) return null;
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  }

  /**
   * Apply a 3x3 homography H to point (x, y).
   * @param {number[]} H - 9-element row-major 3x3 matrix
   * @param {number} x
   * @param {number} y
   * @returns {{x:number, y:number} | null}
   */
  function applyHomography(H, x, y) {
    if (!H || H.length !== 9) return null;
    const w = H[6] * x + H[7] * y + H[8];
    if (Math.abs(w) < 1e-12) return null;
    return {
      x: (H[0] * x + H[1] * y + H[2]) / w,
      y: (H[3] * x + H[4] * y + H[5]) / w
    };
  }

  /**
   * Invert a 3x3 matrix (row-major 9-element array).
   * @param {number[]} m
   * @returns {number[] | null}
   */
  function invert3x3(m) {
    if (!m || m.length !== 9) return null;
    const [a, b, c, d, e, f, g, h, i] = m;
    const c00 = e * i - f * h;
    const c01 = -(d * i - f * g);
    const c02 = d * h - e * g;
    const c10 = -(b * i - c * h);
    const c11 = a * i - c * g;
    const c12 = -(a * h - b * g);
    const c20 = b * f - c * e;
    const c21 = -(a * f - c * d);
    const c22 = a * e - b * d;

    const det = a * c00 + b * c01 + c * c02;
    if (Math.abs(det) < 1e-12) return null;

    const invDet = 1 / det;
    return [
      c00 * invDet, c10 * invDet, c20 * invDet,
      c01 * invDet, c11 * invDet, c21 * invDet,
      c02 * invDet, c12 * invDet, c22 * invDet
    ];
  }

  /**
   * Compute shot distance, average speed (km/h), and IN/OUT call from 2 video taps.
   * @param {number[]} H - Homography from video pixels -> court meters
   * @param {{x:number, y:number}} contactPx - Contact point in video coordinates
   * @param {{x:number, y:number}} bouncePx - Bounce point in video coordinates
   * @param {number} t1 - Contact timestamp in seconds
   * @param {number} t2 - Bounce timestamp in seconds
   */
  function analyzeShot(H, contactPx, bouncePx, t1, t2) {
    if (!H) {
      return { error: '尚未完成球場校準。' };
    }
    const dt = t2 - t1;
    if (!(dt > 0)) {
      return { error: '落地時間 (t2) 必須大於擊球時間 (t1)。' };
    }

    const p1 = applyHomography(H, contactPx.x, contactPx.y);
    const p2 = applyHomography(H, bouncePx.x, bouncePx.y);
    if (!p1 || !p2) {
      return { error: '透視轉換失敗，請重新校準球場四角。' };
    }

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const distanceMeters = Math.hypot(dx, dy);
    const speedKmh = (distanceMeters / dt) * 3.6;
    const isIn = (
      p2.x >= 0 && p2.x <= COURT.WIDTH &&
      p2.y >= 0 && p2.y <= COURT.LENGTH
    );

    return {
      contactCourt: { x: p1.x, y: p1.y },
      bounceCourt: { x: p2.x, y: p2.y },
      distanceMeters,
      deltaTime: dt,
      speedKmh,
      isIn,
      call: isIn ? 'IN' : 'OUT'
    };
  }

  /**
   * Standard singles court wireframe line segments in court meters.
   * Useful for projecting back onto the video via H_inv.
   */
  function getCourtWireframeLines() {
    return [
      // Outer boundary (Singles sidelines + Baselines)
      { from: { x: 0, y: 0 }, to: { x: COURT.WIDTH, y: 0 }, type: 'boundary' },
      { from: { x: COURT.WIDTH, y: 0 }, to: { x: COURT.WIDTH, y: COURT.LENGTH }, type: 'boundary' },
      { from: { x: COURT.WIDTH, y: COURT.LENGTH }, to: { x: 0, y: COURT.LENGTH }, type: 'boundary' },
      { from: { x: 0, y: COURT.LENGTH }, to: { x: 0, y: 0 }, type: 'boundary' },
      // Net line
      { from: { x: 0, y: COURT.NET_Y }, to: { x: COURT.WIDTH, y: COURT.NET_Y }, type: 'net' },
      // Far & Near service lines
      { from: { x: 0, y: COURT.FAR_SERVICE_Y }, to: { x: COURT.WIDTH, y: COURT.FAR_SERVICE_Y }, type: 'service' },
      { from: { x: 0, y: COURT.NEAR_SERVICE_Y }, to: { x: COURT.WIDTH, y: COURT.NEAR_SERVICE_Y }, type: 'service' },
      // Center service line
      { from: { x: COURT.CENTER_X, y: COURT.FAR_SERVICE_Y }, to: { x: COURT.CENTER_X, y: COURT.NEAR_SERVICE_Y }, type: 'service' }
    ];
  }

  return {
    COURT,
    COURT_CORNERS,
    solveLinearSystem,
    computeHomography,
    applyHomography,
    invert3x3,
    analyzeShot,
    getCourtWireframeLines
  };
}));
