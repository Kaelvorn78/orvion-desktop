'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Telechargeur resumable + verification SHA-256 pour les packs officiels SC117 Qwen4-35B-A3B Strata.
 */

const HF_BASE = 'https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-Strata/resolve/main';

const STRATA_PACK_FILES = {
  Compact: [
    { rel: 'tokenizer/SHA256SUMS.txt', sha256: '12a1425006a3077374115afe5785ad43701e15eb0dab49aa14941b25d481313c' },
    { rel: 'tokenizer/chat_template.jinja', sha256: '33d8fe1cbc49b3320af4afe54b00b9cb14dbf26745e2284fa601bbf46eb958e0' },
    { rel: 'tokenizer/generation_config.json', sha256: 'fd7aeda4b1c5c23c80381ab32a06bde66a1da9a0266a3ae75eff7395c83a09fc' },
    { rel: 'tokenizer/tiktoken.model', sha256: '0962a705e31bbe4a227efd28017240ad97378a5aeb16ea0fa0b818048dda7315' },
    { rel: 'tokenizer/tokenizer.json', sha256: 'acfb8b5f1aefe5b6705cb33f4bd82e0525efcd6c26658f26a15397696983262e' },
    { rel: 'tokenizer/tokenizer_config.json', sha256: '316eca8075beddb07a7b31357de252d0a208b9e550d44ec723459e46c8dafda9' },
    { rel: 'Qwen4-35B-A3B-Vision.strata', sha256: '950cf1924f70cc7022d77a8608e2530441c877c4668095571392ded39f2005b0' },
    { rel: 'Qwen4-35B-A3B-MTP-ptq-e45bb9529f2e.strata', local: 'Qwen4-35B-A3B-MTP.strata', sha256: '33251c4b0d37c7f1daae070c85d27636310a097a7353f5595f6e9114a4632248' },
    { rel: 'Qwen4-35B-A3B-Compact-abliterated.strata', sha256: '38360e9a979b538e88f13b9225b635a2db817d5f8a2db7a6fbdb3d6922cb4e3b' },
    { rel: 'Qwen4-35B-A3B-PLE-Q4.gguf', sha256: '2d98fe1c307fa80497dfc5e10ac47afddee0154a210f420431fe51831cda2c60' },
  ],
  'Balanced-v3': [
    { rel: 'tokenizer/SHA256SUMS.txt', sha256: '12a1425006a3077374115afe5785ad43701e15eb0dab49aa14941b25d481313c' },
    { rel: 'tokenizer/chat_template.jinja', sha256: '33d8fe1cbc49b3320af4afe54b00b9cb14dbf26745e2284fa601bbf46eb958e0' },
    { rel: 'tokenizer/generation_config.json', sha256: 'fd7aeda4b1c5c23c80381ab32a06bde66a1da9a0266a3ae75eff7395c83a09fc' },
    { rel: 'tokenizer/tiktoken.model', sha256: '0962a705e31bbe4a227efd28017240ad97378a5aeb16ea0fa0b818048dda7315' },
    { rel: 'tokenizer/tokenizer.json', sha256: 'acfb8b5f1aefe5b6705cb33f4bd82e0525efcd6c26658f26a15397696983262e' },
    { rel: 'tokenizer/tokenizer_config.json', sha256: '316eca8075beddb07a7b31357de252d0a208b9e550d44ec723459e46c8dafda9' },
    { rel: 'Qwen4-35B-A3B-Vision.strata', sha256: '950cf1924f70cc7022d77a8608e2530441c877c4668095571392ded39f2005b0' },
    { rel: 'Qwen4-35B-A3B-MTP-ptq-e45bb9529f2e.strata', local: 'Qwen4-35B-A3B-MTP.strata', sha256: '33251c4b0d37c7f1daae070c85d27636310a097a7353f5595f6e9114a4632248' },
    { rel: 'Qwen4-35B-A3B-Balanced-v3-abliterated.strata', sha256: '27e89dc85eecaed7af4b258710960f1129bf51e5d70068f092a57bd9a8fbe614' },
    { rel: 'Qwen4-35B-A3B-PLE-Q4.gguf', sha256: '2d98fe1c307fa80497dfc5e10ac47afddee0154a210f420431fe51831cda2c60' },
  ],
};

function computeSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    rs.on('error', reject);
  });
}

async function downloadStrataPack(packName, targetRootDir, signal, onProgress) {
  const files = STRATA_PACK_FILES[packName];
  if (!files) throw new Error(`Pack inconnu : ${packName}`);
  const destDir = path.join(targetRootDir, `qwen4-35b-a3b-${packName.toLowerCase()}-abliterated`);
  fs.mkdirSync(destDir, { recursive: true });

  for (let i = 0; i < files.length; i++) {
    if (signal && signal.aborted) throw Object.assign(new Error('Annulé'), { name: 'AbortError' });
    const entry = files[i];
    const relLocal = entry.local || entry.rel;
    const outPath = path.join(destDir, relLocal);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });

    if (fs.existsSync(outPath)) {
      onProgress({ phase: 'verify', file: relLocal, index: i + 1, total: files.length, pct: 0 });
      const existingHash = await computeSha256(outPath);
      if (existingHash === entry.sha256) {
        onProgress({ phase: 'ok', file: relLocal, index: i + 1, total: files.length, pct: 100 });
        continue;
      }
    }

    const partPath = `${outPath}.part`;
    let existingBytes = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
    const headers = existingBytes > 0 ? { Range: `bytes=${existingBytes}-` } : {};
    const url = `${HF_BASE}/${entry.rel}`;

    const res = await fetch(url, { headers, signal });
    if (res.status === 416) {
      // already complete in .part
    } else if (!res.ok) {
      throw new Error(`HTTP ${res.status} pour ${entry.rel}`);
    } else {
      const totalHeader = res.headers.get('content-range');
      let totalBytes = 0;
      if (totalHeader && totalHeader.includes('/')) {
        totalBytes = Number(totalHeader.split('/')[1]) || 0;
      } else {
        totalBytes = existingBytes + (Number(res.headers.get('content-length')) || 0);
      }
      if (res.status === 200) existingBytes = 0;

      const ws = fs.createWriteStream(partPath, { flags: existingBytes > 0 ? 'a' : 'w' });
      const reader = res.body.getReader();
      let downloaded = existingBytes;
      let lastReport = 0;

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          ws.write(value);
          downloaded += value.byteLength;
          const now = Date.now();
          if (now - lastReport > 250) {
            lastReport = now;
            const pct = totalBytes > 0 ? Math.min(100, Math.round((downloaded / totalBytes) * 100)) : 0;
            onProgress({ phase: 'download', file: relLocal, index: i + 1, total: files.length, pct });
          }
        }
      } finally {
        ws.end();
        await new Promise((r) => ws.on('finish', r));
      }
    }

    onProgress({ phase: 'verify', file: relLocal, index: i + 1, total: files.length, pct: 100 });
    const gotHash = await computeSha256(partPath);
    if (gotHash !== entry.sha256) {
      fs.unlinkSync(partPath);
      throw new Error(`Somme SHA-256 invalide pour ${relLocal} (téléchargement corrompu).`);
    }
    fs.renameSync(partPath, outPath);
    onProgress({ phase: 'ok', file: relLocal, index: i + 1, total: files.length, pct: 100 });
  }

  return { ok: true, destDir };
}

module.exports = {
  STRATA_PACK_FILES,
  computeSha256,
  downloadStrataPack,
};
