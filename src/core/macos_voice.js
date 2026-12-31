'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

async function findMacFrenchVoice() {
  if (process.platform !== 'darwin') return null;
  try {
    const { stdout } = await exec('/usr/bin/say', ['-v', '?'], { timeout: 10000 });
    const voices = stdout.split(/\r?\n/).filter(line=>line.includes(' fr_FR '))
      .map(line=>line.split(' fr_FR ')[0].trim());
    return ['Jacques','Thomas'].find(v=>voices.includes(v)) || voices[0] || null;
  } catch { return null; }
}

async function synthesizeMacVoice(text, lengthScale = 1) {
  const voice = await findMacFrenchVoice();
  if (!voice) throw new Error('Aucune voix française macOS installée.');
  const clean = String(text || '').trim();
  if (!clean || clean.length > 2000) throw new Error('Texte vide ou trop long.');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'orvion-tts-'));
  try {
    const src = path.join(temp, 'text.txt'), dst = path.join(temp, 'voice.wav');
    await fs.writeFile(src, clean, { mode: 0o600 });
    const rate = String(Math.round(180 / Math.max(0.5, Math.min(2, Number(lengthScale) || 1))));
    await exec('/usr/bin/say',['-v',voice,'-r',rate,'-o',dst,'--file-format=WAVE','--data-format=LEI16@22050','-f',src],{timeout:45000});
    const wav=await fs.readFile(dst);
    if(wav.length<44||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE')throw new Error('Fichier WAV macOS invalide.');
    return wav;
  } finally { await fs.rm(temp,{recursive:true,force:true}); }
}
module.exports={findMacFrenchVoice,synthesizeMacVoice};
