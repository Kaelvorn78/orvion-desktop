'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { secureStorageAvailable } = require('./guardian');

/**
 * Coffre-fort chiffre Windows DPAPI (via Electron safeStorage),
 * sauvegardes automatiques horodatees + rollback, et restriction ACL NTFS.
 */

function backupFile(userDataDir, filePath, maxKeep = 10) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const backupDir = path.join(userDataDir, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const base = path.basename(filePath).replace(/[^A-Za-z0-9._-]/g, '_');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(backupDir, `${base}.${stamp}.bak`);
    fs.copyFileSync(filePath, dest);

    // Prune older snapshots for this same base file
    const mine = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith(`${base}.`) && f.endsWith('.bak'))
      .sort()
      .reverse();
    for (const old of mine.slice(maxKeep)) {
      fs.unlinkSync(path.join(backupDir, old));
    }
    return dest;
  } catch {
    return null;
  }
}

function listBackups(userDataDir) {
  try {
    const backupDir = path.join(userDataDir, 'backups');
    if (!fs.existsSync(backupDir)) return [];
    return fs
      .readdirSync(backupDir)
      .filter((f) => f.endsWith('.bak'))
      .map((f) => {
        const full = path.join(backupDir, f);
        const st = fs.statSync(full);
        return { name: f, size: st.size, mtime: st.mtime.toISOString(), path: full };
      })
      .sort((a, b) => b.mtime.localeCompare(a.mtime));
  } catch {
    return [];
  }
}

function restoreBackup(userDataDir, backupName, targetPath) {
  try {
    const safeName = path.basename(String(backupName || ''));
    const full = path.join(userDataDir, 'backups', safeName);
    if (!fs.existsSync(full) || !targetPath) return { ok: false, error: 'Sauvegarde introuvable.' };
    backupFile(userDataDir, targetPath);
    fs.copyFileSync(full, targetPath);
    return { ok: true, restored: safeName };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function vaultFile(userDataDir) {
  return path.join(userDataDir, 'vault.json');
}

function saveVaultSecret(userDataDir, safeStorage, key, value) {
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(key)||['__proto__','constructor','prototype'].includes(key))return {ok:false,error:'Nom de secret invalide.'};
  if (!secureStorageAvailable(safeStorage)) {
    return { ok: false, error: 'Chiffrement système indisponible ; aucun repli en clair.' };
  }
  const file = vaultFile(userDataDir);
  let store = {};
  try {
    if (fs.existsSync(file)) store = JSON.parse(fs.readFileSync(file, 'utf8'));
    if(!store||typeof store!=='object'||Array.isArray(store))throw new Error('Coffre invalide.');
  } catch {
    return {ok:false,error:'Coffre illisible ; aucune donnée remplacée.'};
  }
  if (!value) {
    delete store[key];
  } else {
    store[key] = safeStorage.encryptString(String(value)).toString('base64');
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(store,null,2),{flag:'wx',mode:0o600});fs.renameSync(tmp,file);}finally{try{fs.unlinkSync(tmp);}catch{}}
  return { ok: true, keys: Object.keys(store) };
}

function readVaultSecret(userDataDir, safeStorage, key) {
  if (!secureStorageAvailable(safeStorage)) return '';
  try {
    const file = vaultFile(userDataDir);
    if (!fs.existsSync(file)) return '';
    const store = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!store[key]) return '';
    return safeStorage.decryptString(Buffer.from(store[key], 'base64'));
  } catch {
    return '';
  }
}

function getVaultKeys(userDataDir) {
  try {
    const file = vaultFile(userDataDir);
    if (!fs.existsSync(file)) return [];
    return Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return [];
  }
}

function tightenFileAcl(filePath) {
  return new Promise((resolve) => {
    if (!filePath || !fs.existsSync(filePath)) {
      return resolve({ ok: false, error: 'Fichier introuvable.' });
    }
    if (process.platform === 'darwin') {
      try {
        const stat = fs.lstatSync(filePath);
        if (!stat.isFile() || stat.isSymbolicLink()) return resolve({ ok: false, error: 'Fichier régulier requis.' });
        fs.chmodSync(filePath, 0o600);
        return resolve({ ok: true, message: 'Droits de lecture/écriture limités au propriétaire.' });
      } catch (err) { return resolve({ ok: false, error: err.message }); }
    }
    const user = process.env.USERNAME || '';
    if (!user) return resolve({ ok: false, error: 'Utilisateur Windows inconnu.' });
    // Remove inherited ACEs and grant read+write only to the current user
    execFile(
      'icacls',
      [filePath, '/inheritance:r', '/grant:r', `${user}:(R,W)`],
      { windowsHide: true, timeout: 8000 },
      (err, stdout, stderr) => {
        if (err) return resolve({ ok: false, error: String(stderr || stdout || err.message).trim() });
        resolve({ ok: true, message: `Droits restreints au seul compte ${user}.` });
      }
    );
  });
}

function hashPin(pin, salt = null) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pin), s, 32).toString('hex');
  return `${s}:${h}`;
}

function verifyPin(pin, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  const got = crypto.scryptSync(String(pin), salt, 32);
  const exp = Buffer.from(expectedHex, 'hex');
  if (got.length !== exp.length) return false;
  return crypto.timingSafeEqual(got, exp);
}

module.exports = {
  backupFile,
  listBackups,
  restoreBackup,
  saveVaultSecret,
  readVaultSecret,
  getVaultKeys,
  tightenFileAcl,
  hashPin,
  verifyPin,
};
