'use strict';

(() => {
  const api = window.iaLocale;
  const clockEl = document.getElementById('w-clock');
  const cpuFill = document.getElementById('w-cpu-fill');
  const cpuTxt = document.getElementById('w-cpu-txt');
  const vramFill = document.getElementById('w-vram-fill');
  const vramTxt = document.getElementById('w-vram-txt');

  function tickClock() {
    const now = new Date();
    clockEl.textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }

  async function refreshTheme() {
    try {
      const cfg = await api.getConfig();
      const theme = cfg && cfg.ui && cfg.ui.theme === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', theme);
    } catch { /* ignore */ }
  }

  async function refreshMetrics() {
    try {
      const m = await api.getSystemMetrics();
      if (!m) return;
      const cpu = Math.min(100, Math.max(0, Number(m.cpuPct) || 0));
      cpuFill.style.width = `${cpu}%`;
      cpuTxt.textContent = `${cpu}%`;
      cpuFill.style.background = cpu >= 90 ? '#fb7185' : cpu >= 72 ? '#fbbf24' : '#38bdf8';

      if (m.gpu && m.gpu.totalMiB > 0) {
        const vram = Math.min(100, Math.max(0, Number(m.gpu.vramPct) || 0));
        vramFill.style.width = `${vram}%`;
        vramTxt.textContent = `${vram}%`;
        vramFill.style.background = vram >= 92 ? '#fb7185' : vram >= 78 ? '#fbbf24' : '#a78bfa';
      } else {
        vramFill.style.width = '0%';
        vramTxt.textContent = 'CPU';
      }
    } catch { /* ignore */ }
  }

  document.getElementById('w-mic').addEventListener('click', () => api.toggleDictation());
  document.getElementById('w-open').addEventListener('click', () => api.focusMainWindow());
  document.getElementById('w-close').addEventListener('click', () => api.closeMiniWidget());

  tickClock();
  refreshTheme();
  refreshMetrics();
  setInterval(tickClock, 1000);
  setInterval(refreshMetrics, 3000);
  setInterval(refreshTheme, 8000);
})();
