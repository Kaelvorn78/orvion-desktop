'use strict';

(function initOrvionCharts() {
  const MAX_POINTS = 60;

  function clampPct(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.min(100, Math.max(0, n));
  }

  function thresholdColor(pct, baseColor, isLight) {
    if (pct >= 90) return isLight ? '#e11d48' : '#fb7185';
    if (pct >= 72) return isLight ? '#d97706' : '#fbbf24';
    return baseColor;
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  class ResourceChartsManager {
    constructor(canvasIds = {}) {
      this.canvasIds = {
        cpu: canvasIds.cpu || 'chart-cpu',
        ram: canvasIds.ram || 'chart-ram',
        gpu: canvasIds.gpu || 'chart-gpu',
        disk: canvasIds.disk || 'chart-disk',
      };
      this.style = 'area'; // 'area' | 'bars' | 'gauges'
      this.history = {
        cpu: [],
        ram: [],
        vram: [],
        gpuUtil: [],
        disk: [],
        tokPerSec: [],
      };
      this.meta = {
        cpuCores: 0,
        ramLabel: '—',
        vramLabel: '—',
        gpuTempC: null,
        gpuName: 'GPU',
        hasGpu: false,
        diskLabel: '—',
        tokPerSec: null,
      };
      this._ro = null;
      this._setupResizeObserver();
    }

    _setupResizeObserver() {
      if (typeof ResizeObserver !== 'function') return;
      this._ro = new ResizeObserver(() => {
        this.renderAll();
      });
      Object.values(this.canvasIds).forEach((id) => {
        const el = document.getElementById(id);
        if (el) this._ro.observe(el);
      });
    }

    observeCanvases() {
      if (!this._ro) return;
      Object.values(this.canvasIds).forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          try { this._ro.observe(el); } catch { /* ignore */ }
        }
      });
    }

    setStyle(style) {
      this.style = ['area', 'bars', 'gauges'].includes(style) ? style : 'area';
      this.renderAll();
    }

    clear() {
      this.history.cpu = [];
      this.history.ram = [];
      this.history.vram = [];
      this.history.gpuUtil = [];
      this.history.disk = [];
      this.history.tokPerSec = [];
      this.renderAll();
    }

    pushSample(m) {
      if (!m) return;
      const push = (arr, val) => {
        arr.push(clampPct(val));
        if (arr.length > MAX_POINTS) arr.shift();
      };

      push(this.history.cpu, m.cpuPct);
      push(this.history.ram, m.ramPct);
      this.meta.cpuCores = m.logicalCores || this.meta.cpuCores;
      if (typeof m.usedRamGB === 'number' && typeof m.totalRamGB === 'number') {
        this.meta.ramLabel = `${m.usedRamGB.toFixed(1)} / ${m.totalRamGB.toFixed(1)} Go`;
      }

      if (m.gpu && m.gpu.totalMiB > 0) {
        this.meta.hasGpu = true;
        this.meta.gpuName = m.gpu.name || 'GPU';
        this.meta.gpuTempC = typeof m.gpu.tempC === 'number' ? m.gpu.tempC : null;
        const usedGb = (m.gpu.usedMiB / 1024).toFixed(1);
        const totalGb = (m.gpu.totalMiB / 1024).toFixed(1);
        this.meta.vramLabel = `${usedGb} / ${totalGb} Go`;
        push(this.history.vram, m.gpu.vramPct);
        push(this.history.gpuUtil, m.gpu.utilPct);
      } else {
        this.meta.hasGpu = false;
        this.meta.vramLabel = 'CPU seul';
        push(this.history.vram, 0);
        push(this.history.gpuUtil, 0);
      }

      if (m.disk && m.disk.totalGB > 0) {
        this.meta.diskLabel = `${m.disk.freeGB} / ${m.disk.totalGB} Go libres`;
        push(this.history.disk, m.disk.usedPct);
      }

      if (typeof m.lastTokPerSec === 'number' && Number.isFinite(m.lastTokPerSec)) {
        this.meta.tokPerSec = m.lastTokPerSec;
        this.history.tokPerSec.push(Math.max(0, m.lastTokPerSec));
        if (this.history.tokPerSec.length > MAX_POINTS) this.history.tokPerSec.shift();
      }

      this.renderAll();
    }

    _theme() {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      return {
        isLight,
        grid: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.12)',
        text: isLight ? '#0f172a' : '#eef2f8',
        muted: isLight ? '#475569' : '#94a3b8',
        track: isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(255, 255, 255, 0.08)',
        cpu: isLight ? '#0284c7' : '#38bdf8',
        ram: isLight ? '#059669' : '#34d399',
        vram: isLight ? '#0284c7' : '#38bdf8',
        gpuUtil: isLight ? '#7c3aed' : '#a78bfa',
        disk: isLight ? '#d97706' : '#fbbf24',
      };
    }

    _prepareCanvas(id) {
      const canvas = document.getElementById(id);
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return null;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      return { ctx, w, h };
    }

    _drawGrid(ctx, padL, padT, plotW, plotH, theme) {
      ctx.save();
      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = 1;
      ctx.fillStyle = theme.muted;
      ctx.font = '10px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const pct of [0, 50, 100]) {
        const y = Math.round(padT + plotH * (1 - pct / 100)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillText(`${pct}`, padL - 5, y);
      }
      ctx.restore();
    }

    _drawAreaSeries(ctx, series, padL, padT, plotW, plotH, color, fillAlpha) {
      if (!series.length) return;
      const step = MAX_POINTS > 1 ? plotW / (MAX_POINTS - 1) : plotW;
      const offsetX = padL + (MAX_POINTS - series.length) * step;

      ctx.save();
      ctx.beginPath();
      series.forEach((v, i) => {
        const x = offsetX + i * step;
        const y = padT + plotH * (1 - clampPct(v) / 100);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      if (fillAlpha > 0) {
        const lastX = offsetX + (series.length - 1) * step;
        ctx.lineTo(lastX, padT + plotH);
        ctx.lineTo(offsetX, padT + plotH);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, hexToRgba(color, fillAlpha));
        grad.addColorStop(1, hexToRgba(color, 0.01));
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Live point dot
      const lastIdx = series.length - 1;
      const lx = offsetX + lastIdx * step;
      const ly = padT + plotH * (1 - clampPct(series[lastIdx]) / 100);
      ctx.beginPath();
      ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    }

    _drawArea(id, primary, color, secondary = null, secondaryColor = null, emptyMsg = '') {
      const prep = this._prepareCanvas(id);
      if (!prep) return;
      const { ctx, w, h } = prep;
      const theme = this._theme();
      const padL = 28;
      const padR = 8;
      const padT = 10;
      const padB = 10;
      const plotW = Math.max(20, w - padL - padR);
      const plotH = Math.max(20, h - padT - padB);

      this._drawGrid(ctx, padL, padT, plotW, plotH, theme);
      if (!primary.length) {
        ctx.fillStyle = theme.muted;
        ctx.font = '11.5px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(emptyMsg || 'En attente de données…', padL + plotW / 2, padT + plotH / 2);
        return;
      }
      if (secondary && secondary.length) {
        this._drawAreaSeries(ctx, secondary, padL, padT, plotW, plotH, secondaryColor, 0.14);
      }
      this._drawAreaSeries(ctx, primary, padL, padT, plotW, plotH, color, 0.24);
    }

    _drawBars(id, primary, baseColor, secondary = null, secondaryColor = null) {
      const prep = this._prepareCanvas(id);
      if (!prep) return;
      const { ctx, w, h } = prep;
      const theme = this._theme();
      const padL = 28;
      const padR = 8;
      const padT = 10;
      const padB = 10;
      const plotW = Math.max(20, w - padL - padR);
      const plotH = Math.max(20, h - padT - padB);

      this._drawGrid(ctx, padL, padT, plotW, plotH, theme);
      const maxBars = Math.min(24, MAX_POINTS);
      const slice = primary.slice(-maxBars);
      const slice2 = secondary ? secondary.slice(-maxBars) : null;
      if (!slice.length) return;

      const slotW = plotW / maxBars;
      const offset = maxBars - slice.length;
      const barW = Math.max(2, slotW - (slice2 ? 3 : 2.5));

      ctx.save();
      slice.forEach((v, i) => {
        const x = padL + (offset + i) * slotW + 1;
        const pct = clampPct(v);
        if (slice2 && i < slice2.length) {
          const half = Math.max(1.5, barW / 2 - 0.5);
          const bh1 = Math.max(2, (pct / 100) * plotH);
          ctx.fillStyle = thresholdColor(pct, baseColor, theme.isLight);
          ctx.fillRect(x, padT + plotH - bh1, half, bh1);

          const p2 = clampPct(slice2[i]);
          const bh2 = Math.max(2, (p2 / 100) * plotH);
          ctx.fillStyle = secondaryColor;
          ctx.fillRect(x + half + 1, padT + plotH - bh2, half, bh2);
        } else {
          const bh = Math.max(2, (pct / 100) * plotH);
          ctx.fillStyle = thresholdColor(pct, baseColor, theme.isLight);
          ctx.fillRect(x, padT + plotH - bh, barW, bh);
        }
      });
      ctx.restore();
    }

    _drawGauge(id, pct, baseColor, label, sublabel, secondPct = null, secondColor = null) {
      const prep = this._prepareCanvas(id);
      if (!prep) return;
      const { ctx, w, h } = prep;
      const theme = this._theme();
      const cx = w / 2;
      const cy = h / 2 + 2;
      const r = Math.max(22, Math.min(w, h) * 0.41);
      const start = Math.PI * 0.78;
      const sweep = Math.PI * 1.44;
      const p = clampPct(pct);
      const stroke = Math.max(7, Math.round(r * 0.19));

      ctx.save();
      ctx.lineCap = 'round';

      // Outer track
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, start + sweep);
      ctx.strokeStyle = theme.track;
      ctx.lineWidth = stroke;
      ctx.stroke();

      // Active arc
      if (p > 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, start, start + sweep * (p / 100));
        ctx.strokeStyle = thresholdColor(p, baseColor, theme.isLight);
        ctx.lineWidth = stroke;
        ctx.stroke();
      }

      // Optional inner ring (e.g. GPU compute load)
      if (secondPct !== null) {
        const r2 = r - stroke - 4;
        if (r2 > 14) {
          const sp = clampPct(secondPct);
          ctx.beginPath();
          ctx.arc(cx, cy, r2, start, start + sweep);
          ctx.strokeStyle = theme.track;
          ctx.lineWidth = 4;
          ctx.stroke();
          if (sp > 0) {
            ctx.beginPath();
            ctx.arc(cx, cy, r2, start, start + sweep * (sp / 100));
            ctx.strokeStyle = secondColor || theme.gpuUtil;
            ctx.lineWidth = 4;
            ctx.stroke();
          }
        }
      }

      // Center value
      ctx.fillStyle = theme.text;
      ctx.font = `700 ${Math.max(15, Math.round(r * 0.44))}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || `${Math.round(p)}%`, cx, cy - 3);

      // Sublabel
      if (sublabel) {
        ctx.fillStyle = theme.muted;
        ctx.font = '10.5px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(sublabel, cx, cy + r * 0.56);
      }
      ctx.restore();
    }

    renderAll() {
      const theme = this._theme();
      const last = (arr) => (arr.length ? arr[arr.length - 1] : 0);

      const cpuVal = last(this.history.cpu);
      const ramVal = last(this.history.ram);
      const vramVal = last(this.history.vram);
      const gpuUtilVal = last(this.history.gpuUtil);
      const diskVal = last(this.history.disk);

      const setTxt = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
      };
      setTxt('chart-cpu-val', this.history.cpu.length ? `${cpuVal}% · ${this.meta.cpuCores || '?'} thr.` : '—');
      setTxt('chart-ram-val', this.history.ram.length ? `${ramVal}% · ${this.meta.ramLabel}` : '—');
      setTxt(
        'chart-gpu-val',
        this.meta.hasGpu
          ? `VRAM ${vramVal}% · GPU ${gpuUtilVal}%${this.meta.gpuTempC !== null ? ` · ${this.meta.gpuTempC}°C` : ''}`
          : 'CPU seul'
      );
      setTxt(
        'chart-disk-val',
        this.history.disk.length
          ? `${diskVal}%${this.meta.tokPerSec !== null ? ` · ${this.meta.tokPerSec.toFixed(1)} tok/s` : ''}`
          : '—'
      );

      if (this.style === 'bars') {
        this._drawBars(this.canvasIds.cpu, this.history.cpu, theme.cpu);
        this._drawBars(this.canvasIds.ram, this.history.ram, theme.ram);
        this._drawBars(this.canvasIds.gpu, this.history.vram, theme.vram, this.history.gpuUtil, theme.gpuUtil);
        this._drawBars(this.canvasIds.disk, this.history.disk, theme.disk);
      } else if (this.style === 'gauges') {
        this._drawGauge(this.canvasIds.cpu, cpuVal, theme.cpu, `${cpuVal}%`, `${this.meta.cpuCores || '?'} threads`);
        this._drawGauge(this.canvasIds.ram, ramVal, theme.ram, `${ramVal}%`, this.meta.ramLabel);
        this._drawGauge(
          this.canvasIds.gpu,
          vramVal,
          theme.vram,
          this.meta.hasGpu ? `${vramVal}%` : '—',
          this.meta.hasGpu ? `GPU ${gpuUtilVal}%${this.meta.gpuTempC !== null ? ` · ${this.meta.gpuTempC}°C` : ''}` : 'CPU seul',
          this.meta.hasGpu ? gpuUtilVal : null,
          theme.gpuUtil
        );
        this._drawGauge(this.canvasIds.disk, diskVal, theme.disk, `${diskVal}%`, this.meta.diskLabel);
      } else {
        this._drawArea(this.canvasIds.cpu, this.history.cpu, theme.cpu);
        this._drawArea(this.canvasIds.ram, this.history.ram, theme.ram);
        this._drawArea(
          this.canvasIds.gpu,
          this.history.vram,
          theme.vram,
          this.meta.hasGpu ? this.history.gpuUtil : null,
          theme.gpuUtil,
          this.meta.hasGpu ? '' : 'Aucun GPU NVIDIA détecté'
        );
        this._drawArea(this.canvasIds.disk, this.history.disk, theme.disk);
      }
    }
  }

  window.OrvionCharts = { ResourceChartsManager };
})();
