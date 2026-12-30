'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { appleMemoryBudget } = require('./platform');

function execFilePromise(file, args, options = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 8000, ...options }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        code: err ? err.code : 0,
      });
    });
  });
}

function getDiskSpaceGB(targetPath) {
  try {
    let checkPath = targetPath || (process.platform === 'win32' ? (process.env.SystemDrive || 'C:') + '\\' : os.homedir());
    if (!fs.existsSync(checkPath)) {
      while (checkPath && !fs.existsSync(checkPath)) {
        const parent = path.dirname(checkPath);
        if (parent === checkPath) break;
        checkPath = parent;
      }
    }
    if (typeof fs.statfsSync === 'function') {
      const s = fs.statfsSync(checkPath);
      const freeGB = Number(((BigInt(s.bavail) * BigInt(s.bsize)) / (1024n * 1024n * 1024n)));
      const totalGB = Number(((BigInt(s.blocks) * BigInt(s.bsize)) / (1024n * 1024n * 1024n)));
      return { freeGB, totalGB, path: checkPath };
    }
  } catch {
    // fallback null
  }
  return null;
}

let prevCpuSnapshot = null;

function readCpuTotals() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    const t = c.times || {};
    idle += Number(t.idle) || 0;
    total += (Number(t.user) || 0) + (Number(t.nice) || 0) + (Number(t.sys) || 0) + (Number(t.idle) || 0) + (Number(t.irq) || 0);
  }
  return { idle, total, cores: cpus.length || 1 };
}

function sampleCpuUsagePct() {
  const cur = readCpuTotals();
  if (!prevCpuSnapshot) {
    prevCpuSnapshot = cur;
    const busy = Math.max(0, cur.total - cur.idle);
    return cur.total > 0 ? Math.min(100, Math.max(0, Math.round((busy / cur.total) * 100))) : 0;
  }
  const dTotal = cur.total - prevCpuSnapshot.total;
  const dIdle = cur.idle - prevCpuSnapshot.idle;
  prevCpuSnapshot = cur;
  if (dTotal <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round(((dTotal - dIdle) / dTotal) * 100)));
}

async function detectNvidiaGpu() {
  if (process.platform === 'darwin') return null;
  const res = await execFilePromise('nvidia-smi', [
    '--query-gpu=name,memory.used,memory.free,memory.total,utilization.gpu,temperature.gpu,driver_version',
    '--format=csv,noheader,nounits',
  ]);
  if (!res.ok || !res.stdout.trim()) return null;
  const line = res.stdout.trim().split('\n')[0];
  const parts = line.split(',').map((s) => s.trim());
  if (parts.length < 5) return null;
  const hasTemp = parts.length >= 7;
  const tempVal = hasTemp ? Number(parts[5]) : NaN;
  return {
    vendor: 'nvidia',
    name: parts[0],
    usedMiB: Number(parts[1]) || 0,
    freeMiB: Number(parts[2]) || 0,
    totalMiB: Number(parts[3]) || 0,
    utilPct: Number(parts[4]) || 0,
    tempC: Number.isFinite(tempVal) ? tempVal : null,
    driver: hasTemp ? (parts[6] || '') : (parts[5] || ''),
    exact: true,
  };
}

async function detectFallbackGpu() {
  if (process.platform !== 'win32') return null;
  const ps =
    'Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ' +
    'Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress';
  const res = await execFilePromise('powershell.exe', ['-NoProfile', '-Command', ps]);
  if (!res.ok || !res.stdout.trim()) return null;
  try {
    const raw = JSON.parse(res.stdout.trim());
    const list = (Array.isArray(raw) ? raw : [raw]).filter((g) => g && g.Name && !/basic|remote/i.test(g.Name));
    if (!list.length) return null;
    // Prefer discrete GPU over integrated graphics
    const scored = list.sort((a, b) => {
      const rank = (name) => (/nvidia|rtx|gtx|radeon (rx|pro)|arc|instinct/i.test(name) ? 0 : 1);
      return rank(a.Name) - rank(b.Name);
    });
    const best = scored[0];
    const name = String(best.Name);
    let vendor = 'other';
    if (/nvidia|geforce|rtx|gtx|quadro/i.test(name)) vendor = 'nvidia';
    else if (/amd|radeon/i.test(name)) vendor = 'amd';
    else if (/intel|arc|iris|uhd/i.test(name)) vendor = 'intel';

    // Note: AdapterRAM is capped at 4 GB (uint32) in WMI on Windows for big GPUs!
    const ramBytes = Number(best.AdapterRAM) || 0;
    const totalMiB = ramBytes > 0 ? Math.round(ramBytes / (1024 * 1024)) : 0;
    return {
      vendor,
      name,
      usedMiB: 0,
      freeMiB: totalMiB,
      totalMiB,
      utilPct: 0,
      driver: String(best.DriverVersion || ''),
      exact: totalMiB > 0 && totalMiB < 3900,
    };
  } catch {
    return null;
  }
}

async function detectCpuAndRam() {
  const cpus = os.cpus() || [];
  const totalRamGB = Number((os.totalmem() / (1024 ** 3)).toFixed(1));
  const freeRamGB = Number((os.freemem() / (1024 ** 3)).toFixed(1));
  const usedRamGB = Number(Math.max(0, totalRamGB - freeRamGB).toFixed(1));
  const ramPct = totalRamGB > 0 ? Math.min(100, Math.max(0, Math.round((usedRamGB / totalRamGB) * 100))) : 0;
  const model = cpus[0] ? cpus[0].model.replace(/\s+/g, ' ').trim() : 'Processeur inconnu';
  const logicalCores = cpus.length || 1;
  return {
    cpuModel: model,
    logicalCores,
    cpuPct: sampleCpuUsagePct(),
    totalRamGB,
    freeRamGB,
    usedRamGB,
    ramPct,
    arch: os.arch(),
    platform: os.platform(),
  };
}

async function collectLiveMetrics(modelsDir = null, cachedDisk = null) {
  const [base, nvidia] = await Promise.all([detectCpuAndRam(), detectNvidiaGpu()]);
  const disk = cachedDisk || getDiskSpaceGB(modelsDir);
  const usedDiskPct = disk && disk.totalGB > 0
    ? Math.min(100, Math.max(0, Math.round(((disk.totalGB - disk.freeGB) / disk.totalGB) * 100)))
    : 0;
  const gpu = nvidia
    ? {
        name: nvidia.name,
        vendor: nvidia.vendor,
        usedMiB: nvidia.usedMiB,
        totalMiB: nvidia.totalMiB,
        vramPct: nvidia.totalMiB > 0 ? Math.min(100, Math.max(0, Math.round((nvidia.usedMiB / nvidia.totalMiB) * 100))) : 0,
        utilPct: nvidia.utilPct,
        tempC: nvidia.tempC,
        exact: nvidia.exact,
      }
    : null;
  return {
    ts: Date.now(),
    unifiedMemory: base.platform === 'darwin' && base.arch === 'arm64',
    cpuPct: base.cpuPct,
    logicalCores: base.logicalCores,
    ramPct: base.ramPct,
    usedRamGB: base.usedRamGB,
    freeRamGB: base.freeRamGB,
    totalRamGB: base.totalRamGB,
    gpu,
    disk: disk ? { freeGB: disk.freeGB, totalGB: disk.totalGB, usedPct: usedDiskPct } : null,
  };
}

function classifyHardwareTier(hw) {
  if (hw.platform === 'darwin' && hw.arch === 'arm64') {
    return { id: 'apple-silicon', label: 'Apple Silicon — mémoire unifiée', vramGB: 0, unifiedBudgetGB: appleMemoryBudget(hw.totalRamGB) };
  }
  const vramGB = hw.gpu ? hw.gpu.totalMiB / 1024 : 0;
  const ramGB = hw.totalRamGB || 0;
  const hasDiscrete = hw.gpu && ['nvidia', 'amd', 'intel'].includes(hw.gpu.vendor) && vramGB >= 4;

  if (hasDiscrete && vramGB >= 22) {
    return { id: 'ultra', label: 'Station IA (24 Go+ VRAM)', vramGB: Number(vramGB.toFixed(1)) };
  }
  if (hasDiscrete && vramGB >= 14) {
    return { id: 'high', label: 'Puissant (14–16 Go VRAM)', vramGB: Number(vramGB.toFixed(1)) };
  }
  if (hasDiscrete && vramGB >= 10) {
    return { id: 'mid-high', label: 'Avancé (10–12 Go VRAM)', vramGB: Number(vramGB.toFixed(1)) };
  }
  if (hasDiscrete && vramGB >= 7) {
    return { id: 'mid', label: 'Standard (8 Go VRAM)', vramGB: Number(vramGB.toFixed(1)) };
  }
  if (hasDiscrete && vramGB >= 4) {
    return { id: 'entry', label: 'Léger (4–6 Go VRAM)', vramGB: Number(vramGB.toFixed(1)) };
  }
  if (ramGB >= 24) {
    return { id: 'cpu-ram', label: 'CPU + beaucoup de RAM (24 Go+)', vramGB: 0 };
  }
  return { id: 'cpu-light', label: 'CPU / Machine légère', vramGB: 0 };
}

async function detectHardware(modelsDir = null) {
  const [base, nvidia] = await Promise.all([detectCpuAndRam(), detectNvidiaGpu()]);
  const gpu = nvidia || (await detectFallbackGpu());
  const disk = getDiskSpaceGB(modelsDir);
  const hw = { ...base, gpu, disk };
  if (base.platform === 'darwin' && base.arch === 'arm64') {
    hw.unifiedMemory = true;
    hw.metal = true;
  }
  hw.tier = classifyHardwareTier(hw);
  return hw;
}

module.exports = {
  detectHardware,
  detectNvidiaGpu,
  getDiskSpaceGB,
  classifyHardwareTier,
  sampleCpuUsagePct,
  collectLiveMetrics,
};
