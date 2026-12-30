'use strict';

const DEFAULT_ALERT_SETTINGS = Object.freeze({
  enabled: true,
  vramPct: 95,
  ramPct: 92,
  gpuTempC: 82,
  cpuPct: 95,
  cooldownSec: 180,
});

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function normalizeAlertSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: src.enabled !== false,
    vramPct: clampNum(src.vramPct, 50, 100, DEFAULT_ALERT_SETTINGS.vramPct),
    ramPct: clampNum(src.ramPct, 50, 100, DEFAULT_ALERT_SETTINGS.ramPct),
    gpuTempC: clampNum(src.gpuTempC, 55, 105, DEFAULT_ALERT_SETTINGS.gpuTempC),
    cpuPct: clampNum(src.cpuPct, 50, 100, DEFAULT_ALERT_SETTINGS.cpuPct),
    cooldownSec: clampNum(src.cooldownSec, 30, 3600, DEFAULT_ALERT_SETTINGS.cooldownSec),
  };
}

function evaluateResourceAlerts(metrics, rawSettings = {}, lastFiredMap = {}, nowMs = Date.now()) {
  const cfg = normalizeAlertSettings(rawSettings);
  if (!cfg.enabled || !metrics || typeof metrics !== 'object') {
    return { active: [], newlyFired: [] };
  }

  const candidates = [];

  if (metrics.gpu && metrics.gpu.totalMiB > 0 && typeof metrics.gpu.vramPct === 'number') {
    if (metrics.gpu.vramPct >= cfg.vramPct) {
      candidates.push({
        id: 'alert-vram',
        metric: 'vram',
        severity: metrics.gpu.vramPct >= 98 ? 'critical' : 'warn',
        value: metrics.gpu.vramPct,
        threshold: cfg.vramPct,
        title: 'Orvion — VRAM saturée',
        message: `VRAM GPU à ${metrics.gpu.vramPct}% (seuil ${cfg.vramPct}%). Passez en Mode Jeu ou réduisez le contexte.`,
        suggestedAction: 'game_mode',
        actionLabel: 'Mode Jeu (Libérer VRAM)',
      });
    }
  }

  if (typeof metrics.ramPct === 'number' && metrics.ramPct >= cfg.ramPct) {
    candidates.push({
      id: 'alert-ram',
      metric: 'ram',
      severity: metrics.ramPct >= 96 ? 'critical' : 'warn',
      value: metrics.ramPct,
      threshold: cfg.ramPct,
      title: 'Orvion — Mémoire RAM élevée',
      message: `RAM à ${metrics.ramPct}% (seuil ${cfg.ramPct}%). Envisagez un modèle plus léger ou le Mode Jeu.`,
      suggestedAction: 'open_models',
      actionLabel: 'Modèles & Matériel',
    });
  }

  if (metrics.gpu && typeof metrics.gpu.tempC === 'number' && metrics.gpu.tempC >= cfg.gpuTempC) {
    candidates.push({
      id: 'alert-gpu-temp',
      metric: 'gpuTemp',
      severity: metrics.gpu.tempC >= cfg.gpuTempC + 6 ? 'critical' : 'warn',
      value: metrics.gpu.tempC,
      threshold: cfg.gpuTempC,
      title: 'Orvion — Température GPU élevée',
      message: `GPU à ${metrics.gpu.tempC}°C (seuil ${cfg.gpuTempC}°C). Mettez le LLM en pause ou libérez la VRAM.`,
      suggestedAction: 'game_mode',
      actionLabel: 'Mode Jeu (Refroidir)',
    });
  }

  if (typeof metrics.cpuPct === 'number' && metrics.cpuPct >= cfg.cpuPct) {
    candidates.push({
      id: 'alert-cpu',
      metric: 'cpu',
      severity: 'warn',
      value: metrics.cpuPct,
      threshold: cfg.cpuPct,
      title: 'Orvion — Charge CPU élevée',
      message: `Processeur à ${metrics.cpuPct}% (seuil ${cfg.cpuPct}%).`,
      suggestedAction: 'none',
      actionLabel: '',
    });
  }

  const cooldownMs = cfg.cooldownSec * 1000;
  const newlyFired = [];
  for (const a of candidates) {
    const prev = Number(lastFiredMap[a.metric]) || 0;
    if (!prev || nowMs - prev >= cooldownMs) {
      lastFiredMap[a.metric] = nowMs;
      newlyFired.push(a);
    }
  }

  return { active: candidates, newlyFired };
}

module.exports = {
  DEFAULT_ALERT_SETTINGS,
  normalizeAlertSettings,
  evaluateResourceAlerts,
};
