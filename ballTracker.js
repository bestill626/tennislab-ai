/**
 * Pure-JS Automatic Tennis Ball & Bounce Tracker
 * Uses frame-differencing + optic-yellow color clustering + parabolic bounce detection.
 * Zero external dependencies. Works in browser (window.TennisBallTracker) and JS engines.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TennisBallTracker = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Detect candidate tennis ball blobs from current and previous RGBA pixel buffers.
   * @param {Uint8ClampedArray} curr - Current frame RGBA data
   * @param {Uint8ClampedArray} prev - Previous frame RGBA data
   * @param {number} width - Frame width in pixels
   * @param {number} height - Frame height in pixels
   * @param {object} [opts] - { sensitivity: 'normal' | 'high' }
   * @returns {Array<{x:number, y:number, score:number, area:number}>} Normalized [0..1] candidates
   */
  function detectBallCandidates(curr, prev, width, height, opts) {
    const highSens = opts && opts.sensitivity === 'high';
    const diffThresh = highSens ? 30 : 42;
    const cellSize = 4;
    const gw = Math.ceil(width / cellSize);
    const gh = Math.ceil(height / cellSize);

    // Coarse grid accumulators for fast connected-component clustering
    const cellCount = new Uint16Array(gw * gh);
    const cellScore = new Float32Array(gw * gh);
    const cellSumX = new Float32Array(gw * gh);
    const cellSumY = new Float32Array(gw * gh);

    // Step by 2 pixels for mobile speed while preserving small ball visibility
    for (let y = 0; y < height; y += 2) {
      const gy = (y / cellSize) | 0;
      const rowOff = y * width * 4;
      for (let x = 0; x < width; x += 2) {
        const idx = rowOff + x * 4;
        const r = curr[idx];
        const g = curr[idx + 1];
        const b = curr[idx + 2];

        const dr = Math.abs(r - prev[idx]);
        const dg = Math.abs(g - prev[idx + 1]);
        const db = Math.abs(b - prev[idx + 2]);
        const motion = (dr + dg + db) / 3;

        if (motion < diffThresh) continue;

        // Optic-yellow / lime tennis ball color signature:
        // High green, medium-high red, noticeably lower blue
        const isOpticYellow = (
          g >= (highSens ? 105 : 125) &&
          r >= (highSens ? 95 : 110) &&
          b < g * (highSens ? 0.86 : 0.78) &&
          (g - b) >= (highSens ? 22 : 34) &&
          (r - b) >= (highSens ? 14 : 22)
        );

        // Motion-blurred bright ball fallback in high sensitivity mode
        const isBrightFast = highSens && motion > 68 && (r + g + b) > 490 && g >= b;

        if (!isOpticYellow && !isBrightFast) continue;

        const gx = (x / cellSize) | 0;
        const gIdx = gy * gw + gx;
        cellCount[gIdx]++;
        // Favor pure optic-yellow + strong motion
        const colorPurity = Math.max(0, (g - b) + (r - b) * 0.6);
        cellScore[gIdx] += motion + colorPurity;
        cellSumX[gIdx] += x;
        cellSumY[gIdx] += y;
      }
    }

    // Flood-fill (BFS) connected grid cells to form blobs
    const visited = new Uint8Array(gw * gh);
    const candidates = [];
    const queue = [];

    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const start = gy * gw + gx;
        if (!cellCount[start] || visited[start]) continue;

        visited[start] = 1;
        queue.length = 0;
        queue.push(start);

        let head = 0;
        let totalPx = 0;
        let totalScore = 0;
        let sumX = 0;
        let sumY = 0;
        let minGx = gx, maxGx = gx, minGy = gy, maxGy = gy;
        let cellArea = 0;

        while (head < queue.length) {
          const cur = queue[head++];
          const cx = cur % gw;
          const cy = (cur / gw) | 0;

          cellArea++;
          totalPx += cellCount[cur];
          totalScore += cellScore[cur];
          sumX += cellSumX[cur];
          sumY += cellSumY[cur];
          if (cx < minGx) minGx = cx;
          if (cx > maxGx) maxGx = cx;
          if (cy < minGy) minGy = cy;
          if (cy > maxGy) maxGy = cy;

          // 8-neighbor connectivity
          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= gh) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              if (nx < 0 || nx >= gw) continue;
              const nIdx = ny * gw + nx;
              if (cellCount[nIdx] && !visited[nIdx]) {
                visited[nIdx] = 1;
                queue.push(nIdx);
              }
            }
          }
        }

        // Filter out huge blobs (e.g., player's shirt/racket) and overly elongated streaks
        const bw = maxGx - minGx + 1;
        const bh = maxGy - minGy + 1;
        const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));

        if (cellArea > 36 || totalPx < 2 || aspect > 4.2) continue;

        const cxNorm = (sumX / totalPx) / width;
        const cyNorm = (sumY / totalPx) / height;
        // Prefer compact small-to-medium ball blobs
        const sizeBonus = cellArea <= 10 ? 1.3 : 1.0;

        candidates.push({
          x: cxNorm,
          y: cyNorm,
          area: cellArea,
          score: (totalScore / Math.max(1, cellArea)) * sizeBonus
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates.slice(0, 6);
  }

  /**
   * Link per-frame ball candidates into continuous flight tracks.
   * @param {Array<{t:number, candidates:Array<{x:number,y:number,score:number}>}>} frames
   * @returns {Array<Array<{x:number, y:number, t:number}>>}
   */
  function buildTracks(frames) {
    const activeTracks = [];
    const finishedTracks = [];
    const maxGapSec = 0.22;
    const maxJumpNorm = 0.22; // Max normalized distance per frame step

    for (const frame of frames) {
      const { t, candidates } = frame;
      const usedCandidates = new Set();

      // Match existing active tracks to nearest plausible candidate
      for (const track of activeTracks) {
        const last = track[track.length - 1];
        const dt = t - last.t;
        if (dt > maxGapSec) continue;

        // Predict next position linearly if >= 2 points
        let predX = last.x;
        let predY = last.y;
        if (track.length >= 2) {
          const prev = track[track.length - 2];
          const prevDt = Math.max(0.005, last.t - prev.t);
          predX = last.x + ((last.x - prev.x) / prevDt) * dt;
          predY = last.y + ((last.y - prev.y) / prevDt) * dt;
        }

        let bestIdx = -1;
        let bestDist = maxJumpNorm * Math.max(1, dt / 0.04);

        for (let i = 0; i < candidates.length; i++) {
          if (usedCandidates.has(i)) continue;
          const c = candidates[i];
          const dPred = Math.hypot(c.x - predX, c.y - predY);
          const dLast = Math.hypot(c.x - last.x, c.y - last.y);
          const d = Math.min(dPred, dLast);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }

        if (bestIdx !== -1) {
          usedCandidates.add(bestIdx);
          const chosen = candidates[bestIdx];
          track.push({ x: chosen.x, y: chosen.y, t });
        }
      }

      // Retire stale tracks
      for (let i = activeTracks.length - 1; i >= 0; i--) {
        const last = activeTracks[i][activeTracks[i].length - 1];
        if (t - last.t > maxGapSec) {
          finishedTracks.push(activeTracks[i]);
          activeTracks.splice(i, 1);
        }
      }

      // Spawn new tracks from unmatched top candidates
      for (let i = 0; i < candidates.length; i++) {
        if (usedCandidates.has(i)) continue;
        const c = candidates[i];
        activeTracks.push([{ x: c.x, y: c.y, t }]);
      }
    }

    for (const tr of activeTracks) {
      finishedTracks.push(tr);
    }

    return finishedTracks.filter(tr => tr.length >= 5);
  }

  /**
   * Detect shots (contact -> bounce pairs) from tracked trajectories and map via Homography.
   * @param {Array<Array<{x:number, y:number, t:number}>>} tracks
   * @param {number[]} H - 3x3 Homography matrix (normalized image coords -> court meters)
   * @param {object} TH - TennisHomography module
   * @returns {Array<object>} Detected shots with speedKmh, distanceMeters, isIn, contactCourt, bounceCourt, t1, t2, trail
   */
  function extractShotsFromTracks(tracks, H, TH) {
    if (!H || !TH) return [];
    const shots = [];

    for (const rawTrack of tracks) {
      if (rawTrack.length < 6) continue;

      // Light 3-point smoothing to reduce single-frame jitter
      const track = rawTrack.map((pt, i) => {
        if (i === 0 || i === rawTrack.length - 1) return pt;
        return {
          x: (rawTrack[i - 1].x + 2 * pt.x + rawTrack[i + 1].x) / 4,
          y: (rawTrack[i - 1].y + 2 * pt.y + rawTrack[i + 1].y) / 4,
          t: pt.t
        };
      });

      // Find bounce indices: local maxima in image Y (ball drops down -> hits ground -> bounces up)
      const bounceIndices = [];
      for (let i = 2; i < track.length - 2; i++) {
        const vyBefore1 = track[i].y - track[i - 1].y;
        const vyBefore2 = track[i - 1].y - track[i - 2].y;
        const vyAfter1 = track[i + 1].y - track[i].y;
        const vyAfter2 = track[i + 2].y - track[i + 1].y;

        const falling = vyBefore1 > 0.001 && (vyBefore1 + vyBefore2) > 0.003;
        const rising = vyAfter1 < -0.001 && (vyAfter1 + vyAfter2) < -0.003;

        if (falling && rising) {
          // Avoid duplicate bounces too close in time
          if (bounceIndices.length === 0 || (track[i].t - track[bounceIndices[bounceIndices.length - 1]].t) > 0.35) {
            bounceIndices.push(i);
          }
        }
      }

      // If no clear V-bounce was seen (e.g., ball exited or faded right at landing),
      // use the end of a sufficiently long monotonic arc as a fallback landing point.
      if (bounceIndices.length === 0) {
        const duration = track[track.length - 1].t - track[0].t;
        if (duration >= 0.30 && duration <= 2.2) {
          bounceIndices.push(track.length - 1);
        }
      }

      let segmentStart = 0;
      for (const bIdx of bounceIndices) {
        const contactPt = track[segmentStart];
        const bouncePt = track[bIdx];
        const dt = bouncePt.t - contactPt.t;

        if (dt >= 0.20 && dt <= 2.5) {
          const res = TH.analyzeShot(H, contactPt, bouncePt, contactPt.t, bouncePt.t);
          if (
            !res.error &&
            res.distanceMeters >= 3.0 &&
            res.distanceMeters <= 32.0 &&
            res.speedKmh >= 25 &&
            res.speedKmh <= 255
          ) {
            shots.push({
              ...res,
              t1: contactPt.t,
              t2: bouncePt.t,
              trail: track.slice(segmentStart, bIdx + 1)
            });
          }
        }
        segmentStart = bIdx;
      }
    }

    // Sort chronologically & deduplicate overlapping detections
    shots.sort((a, b) => a.t1 - b.t1);
    const deduped = [];
    for (const s of shots) {
      const prev = deduped[deduped.length - 1];
      if (prev && Math.abs(s.t2 - prev.t2) < 0.35) {
        // Keep the longer/clearer trajectory
        if (s.trail.length > prev.trail.length) {
          deduped[deduped.length - 1] = s;
        }
      } else {
        deduped.push(s);
      }
    }

    return deduped;
  }

  return {
    detectBallCandidates,
    buildTracks,
    extractShotsFromTracks
  };
}));
