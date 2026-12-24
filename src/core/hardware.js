'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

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
    let checkPath = targetPath || (process.env.SystemDrive ? process.env.SystemDrive + '\\' : 'C:\\');
    if (!fs.existsSync(checkPath)) {
      checkPath = path.parse(checkPath).root || 'C:\\';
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

async function detectNvidiaGpu() {
  const res = await execFilePromise('nvidia-smi', [
    '--query-gpu=name,memory.used,memory.free,memory.total,utilization.gpu,driver_version',
    '--format=csv,noheader,nounits',
  ]);
  if (!res.ok || !res.stdout.trim()) return null;
  const line = res.stdout.trim().split('\n')[0];
  const parts = line.split(',').map((s) => s.trim());
  if (parts.length < 5) return null;
  return {
    vendor: 'nvidia',
    name: parts[0],
    usedMiB: Number(parts[1]) || 0,
    freeMiB: Number(parts[2]) || 0,
    totalMiB: Number(parts[3]) || 0,
    utilPct: Number(parts[4]) || 0,
    driver: parts[5] || '',
    exact: true,
  };
}

async function detectFallbackGpu() {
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
  const model = cpus[0] ? cpus[0].model.replace(/\s+/g, ' ').trim() : 'Processeur inconnu';
  const logicalCores = cpus.length || 1;
  return {
    cpuModel: model,
    logicalCores,
    totalRamGB,
    freeRamGB,
    arch: os.arch(),
    platform: os.platform(),
  };
}

function classifyHardwareTier(hw) {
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
  hw.tier = classifyHardwareTier(hw);
  return hw;
}

module.exports = {
  detectHardware,
  detectNvidiaGpu,
  getDiskSpaceGB,
  classifyHardwareTier,
};
