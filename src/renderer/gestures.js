/* SPDX-License-Identifier: GPL-3.0-only */
/**
 * Détecteur local de présence humaine et gestes directionnels haute fiabilité
 * (pur JS, canvas 96x72 en RAM, 0 Mo VRAM) :
 * - Seuil lumineux adaptatif (EMA du bruit de fond)
 * - Centroïde pondéré par intensité de mouvement
 * - Vérification de monotonicité de trajectoire (>= 70 %) contre les faux positifs
 */
'use strict';

(function attachGestureEngine(global) {
  const W = 96;
  const H = 72;

  function isMonotonicAxis(history, axis, expectedSign, minRatio = 0.7) {
    if (!history || history.length < 3) return false;
    let total = 0;
    let aligned = 0;
    for (let i = 1; i < history.length; i += 1) {
      const delta = history[i][axis] - history[i - 1][axis];
      if (Math.abs(delta) < 0.5) continue;
      total += 1;
      if (Math.sign(delta) === Math.sign(expectedSign)) aligned += 1;
    }
    return total > 0 && (aligned / total) >= minRatio;
  }

  class GestureEngine {
    constructor(options = {}) {
      this.onGesture = options.onGesture || (() => {});
      this.onPresence = options.onPresence || (() => {});
      this.gesturesEnabled = Boolean(options.gesturesEnabled);
      this.cooldownMs = options.cooldownMs || 1400;
      this.canvas = document.createElement('canvas');
      this.canvas.width = W;
      this.canvas.height = H;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.prevGray = null;
      this.baselineDiff = 0.028;
      this.timer = null;
      this.video = null;
      this.centroidHistory = [];
      this.topHoldStart = 0;
      this.lastGestureAt = 0;
      this.lastPresenceAt = 0;
      this.presenceActive = false;
    }

    setGesturesEnabled(enabled) {
      this.gesturesEnabled = Boolean(enabled);
      this.centroidHistory = [];
      this.topHoldStart = 0;
    }

    start(videoEl, intervalMs = 80) {
      this.stop();
      this.video = videoEl;
      this.prevGray = null;
      this.baselineDiff = 0.028;
      this.timer = setInterval(() => this._tick(), intervalMs);
    }

    stop() {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this.video = null;
      this.prevGray = null;
      this.centroidHistory = [];
      this.topHoldStart = 0;
    }

    _tick() {
      const vid = this.video;
      if (!vid || vid.readyState < 2 || !vid.videoWidth) return;
      // Miroir horizontal (aligné avec la vue selfie naturelle de l'utilisateur)
      this.ctx.save();
      this.ctx.scale(-1, 1);
      this.ctx.drawImage(vid, -W, 0, W, H);
      this.ctx.restore();
      const data = this.ctx.getImageData(0, 0, W, H).data;
      const gray = new Float32Array(W * H);
      for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
        gray[i] = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
      }
      if (!this.prevGray) {
        this.prevGray = gray;
        return;
      }

      // Seuil lumineux adaptatif basé sur la moyenne mobile du bruit ambiant
      const thresh = Math.max(0.085, Math.min(0.18, this.baselineDiff * 3.2));

      let activeCount = 0;
      let weightSum = 0;
      let sumWX = 0;
      let sumWY = 0;
      let topCount = 0;
      let diffSum = 0;
      for (let y = 0; y < H; y += 1) {
        for (let x = 0; x < W; x += 1) {
          const idx = y * W + x;
          const d = Math.abs(gray[idx] - this.prevGray[idx]);
          diffSum += d;
          if (d > thresh) {
            const w = d - thresh;
            activeCount += 1;
            weightSum += w;
            sumWX += x * w;
            sumWY += y * w;
            if (y < H * 0.34) topCount += 1;
          }
        }
      }
      this.prevGray = gray;

      const motionRatio = diffSum / gray.length;
      if (motionRatio < 0.08) {
        this.baselineDiff = this.baselineDiff * 0.94 + motionRatio * 0.06;
      }

      const now = Date.now();

      // Présence soutenue (anti-rebond léger)
      if (motionRatio >= Math.max(0.02, this.baselineDiff * 1.35) || activeCount >= 180) {
        this.lastPresenceAt = now;
        if (!this.presenceActive) {
          this.presenceActive = true;
          this.onPresence(true, motionRatio);
        }
      } else if (this.presenceActive && now - this.lastPresenceAt > 4500) {
        this.presenceActive = false;
        this.onPresence(false, motionRatio);
      }

      if (!this.gesturesEnabled) return;
      if (now - this.lastGestureAt < this.cooldownMs) return;

      // Maintien de la main / mouvement dans la zone supérieure (~0.85 s) -> Play/Pause
      if (topCount > 135) {
        if (!this.topHoldStart) this.topHoldStart = now;
        else if (now - this.topHoldStart >= 850) {
          this.lastGestureAt = now;
          this.topHoldStart = 0;
          this.centroidHistory = [];
          this.onGesture({ gesture: 'hand_hold', action: 'media_play_pause', label: 'Paume haute → Lecture / Pause' });
          return;
        }
      } else if (topCount < 45) {
        this.topHoldStart = 0;
      }

      // Balayages directionnels (centroïde pondéré + vérification de monotonicité >= 70 %)
      if (activeCount >= 200 && activeCount < 3200 && weightSum > 0) {
        const cx = sumWX / weightSum;
        const cy = sumWY / weightSum;
        this.centroidHistory.push({ x: cx, y: cy, t: now });
      }
      this.centroidHistory = this.centroidHistory.filter((pt) => now - pt.t <= 480);

      if (this.centroidHistory.length >= 4) {
        const first = this.centroidHistory[0];
        const last = this.centroidHistory[this.centroidHistory.length - 1];
        const dx = last.x - first.x;
        const dy = last.y - first.y;
        const dt = Math.max(1, last.t - first.t);
        if (dt >= 130) {
          if (Math.abs(dx) >= 24 && Math.abs(dx) > Math.abs(dy) * 1.45 && isMonotonicAxis(this.centroidHistory, 'x', dx, 0.7)) {
            this.lastGestureAt = now;
            this.centroidHistory = [];
            if (dx > 0) {
              this.onGesture({ gesture: 'swipe_right', action: 'media_next', label: 'Glisser droite → Piste suivante' });
            } else {
              this.onGesture({ gesture: 'swipe_left', action: 'media_prev', label: 'Glisser gauche → Piste précédente' });
            }
          } else if (Math.abs(dy) >= 20 && Math.abs(dy) > Math.abs(dx) * 1.45 && isMonotonicAxis(this.centroidHistory, 'y', dy, 0.7)) {
            this.lastGestureAt = now;
            this.centroidHistory = [];
            if (dy < 0) {
              this.onGesture({ gesture: 'swipe_up', action: 'volume_up', label: 'Glisser haut → Volume +' });
            } else {
              this.onGesture({ gesture: 'swipe_down', action: 'volume_down', label: 'Glisser bas → Volume −' });
            }
          }
        }
      }
    }
  }

  global.OrvionGestureEngine = GestureEngine;
})(window);
