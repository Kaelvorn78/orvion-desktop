'use strict';

// Local-only, bounded, and non-destructive organizer. The caller must pass a folder
// chosen by the user with a native dialog, retain the private preview, and obtain
// explicit confirmation before applying it. No path or command is supplied by the LLM.
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { createHash } = require('node:crypto');

const MAX_FILES = 60;
const MAX_ENTRIES = 1000;
const MAX_BYTES = 512 * 1024 * 1024;
const CATEGORIES = new Map([
  ...['.pdf','.doc','.docx','.odt','.txt','.md','.rtf'].map(ext => [ext,'Documents']),
  ...['.xls','.xlsx','.ods','.csv'].map(ext => [ext,'Tableurs']),
  ...['.ppt','.pptx','.odp'].map(ext => [ext,'Presentations']),
  ...['.jpg','.jpeg','.png','.gif','.webp','.heic','.tiff','.bmp'].map(ext => [ext,'Images']),
  ...['.mp3','.wav','.flac','.m4a','.ogg','.aac'].map(ext => [ext,'Audio']),
  ...['.mp4','.mov','.mkv','.avi','.webm','.m4v'].map(ext => [ext,'Videos']),
  ...['.zip','.7z','.tar','.gz'].map(ext => [ext,'Archives']),
]);

function categoryFor(name) {
  if (typeof name !== 'string' || name.startsWith('.') || name !== path.basename(name) ||
      /[\\/\\\u0000-\u001f]/.test(name) || name.length > 255) return null;
  return CATEGORIES.get(path.extname(name).toLowerCase()) || null;
}

function identity(stat) {
  return { dev:stat.dev, ino:stat.ino, size:stat.size, mtimeMs:stat.mtimeMs, ctimeMs:stat.ctimeMs };
}
function sameIdentity(a,b) {
  return Boolean(a && b && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs);
}
function sameDirectory(a,b) { return Boolean(a && b && a.dev === b.dev && a.ino === b.ino); }

async function previewOrganization(selectedFolder) {
  if (typeof selectedFolder !== 'string' || !path.isAbsolute(selectedFolder)) throw new Error('Dossier local invalide.');
  const root = await fsp.realpath(selectedFolder);
  if (process.platform === 'win32' && /^\\\\/.test(root)) throw new Error('Les dossiers réseau ne sont pas pris en charge.');
  const rootStat = await fsp.stat(root);
  if (!rootStat.isDirectory()) throw new Error('Le chemin n’est pas un dossier.');
  // Never create a copy set at a volume root.
  if (root === path.parse(root).root) throw new Error('Choisissez un sous-dossier, pas la racine du disque.');
  const entries = [];
  let inspected = 0, skipped = 0, totalBytes = 0, capped = false;
  const dir = await fsp.opendir(root);
  for await (const ent of dir) {
    inspected++;
    if (inspected > MAX_ENTRIES || entries.length >= MAX_FILES) { capped = true; break; }
    const category = categoryFor(ent.name);
    if (!category || !ent.isFile() || ent.isSymbolicLink()) { skipped++; continue; }
    try {
      const current = await fsp.lstat(path.join(root,ent.name));
      if (!current.isFile() || current.isSymbolicLink() || current.size > MAX_BYTES ||
          totalBytes + current.size > MAX_BYTES) { skipped++; capped = capped || totalBytes + current.size > MAX_BYTES; continue; }
      totalBytes += current.size;
      entries.push({name:ent.name, category, ...identity(current)});
    } catch { skipped++; }
  }
  entries.sort((a,b) => a.category.localeCompare(b.category,'fr') || a.name.localeCompare(b.name,'fr'));
  return {root,rootId:identity(rootStat),entries,inspected:Math.min(inspected,MAX_ENTRIES),skipped,totalBytes,capped};
}

function publicPreview(plan) {
  return {
    folder:plan.root, files:plan.entries.map(({name,category,size})=>({name,category,size})),
    totalBytes:plan.totalBytes, skipped:plan.skipped, capped:plan.capped,
  };
}

async function applyOrganization(plan,{signal}={}) {
  if(signal?.aborted)return {ok:false,interrupted:true,error:"Classement interrompu."};
  // The actual plan is kept server-side. Revalidate it anyway and refuse any changed input.
  if (!plan || !Array.isArray(plan.entries) || !plan.entries.length || plan.entries.length > MAX_FILES ||
      plan.entries.some(e => !categoryFor(e.name) || categoryFor(e.name) !== e.category || !Number.isSafeInteger(e.size) || e.size < 0) ||
      plan.entries.reduce((n,e)=>n+e.size,0) > MAX_BYTES) throw new Error('Aperçu de classement invalide.');
  if (await fsp.realpath(plan.root) !== plan.root || !sameDirectory(plan.rootId,await fsp.stat(plan.root))) {
    throw new Error('Le dossier a changé depuis l’aperçu. Recommencez.');
  }
  if (typeof fsp.statfs === 'function') {
    // When the platform can report disk capacity, keep headroom beyond the approved copies.
    let stats;
    try { stats = await fsp.statfs(plan.root); } catch { /* not available */ }
    if (stats && Number(stats.bavail) * Number(stats.bsize) < plan.totalBytes + 128*1024*1024) {
      throw new Error('Espace libre insuffisant pour les copies et la marge de sécurité.');
    }
  }
  if(signal?.aborted)return {ok:false,interrupted:true,error:"Classement interrompu."};
  const output = await fsp.mkdtemp(path.join(plan.root,'Orvion-Classement-'));
  const copied = [], failures = [];
  const made = new Set();
  for (const entry of plan.entries) {
    if(signal?.aborted)break;
    const source = path.join(plan.root,entry.name);
    const targetDir = path.join(output,entry.category);
    const target = path.join(targetDir,entry.name);
    let readHandle, writeHandle, created = false, succeeded = false;
    try {
      // No symlinks, no directory recursion, no files replaced since the preview.
      const current = await fsp.lstat(source);
      if (!current.isFile() || current.isSymbolicLink() || !sameIdentity(entry,current)) throw new Error('Fichier modifié depuis l’aperçu.');
      const flags = fs.constants.O_RDONLY | (process.platform !== 'win32' ? (fs.constants.O_NOFOLLOW || 0) : 0);
      readHandle = await fsp.open(source,flags);
      if (!sameIdentity(entry,await readHandle.stat())) throw new Error('Fichier remplacé.');
      if (!made.has(entry.category)) {
        await fsp.mkdir(targetDir);
        made.add(entry.category);
      }
      if (await fsp.realpath(targetDir) !== targetDir) throw new Error('Destination modifiée.');
      // Exclusive target: no overwrite even if another process creates a same-named file.
      writeHandle = await fsp.open(target,'wx+',0o600);
      created = true;
      const buffer=Buffer.allocUnsafe(1024*1024);
      const sourceHash=createHash('sha256');
      let offset=0;
      while(offset<entry.size){
        if(signal?.aborted)throw new Error("Classement interrompu.");
        const {bytesRead}=await readHandle.read(buffer,0,Math.min(buffer.length,entry.size-offset),offset);
        if (!bytesRead) throw new Error('Source modifiée pendant la copie.');
        sourceHash.update(buffer.subarray(0,bytesRead));
        let written=0;
        while(written<bytesRead){
          const {bytesWritten}=await writeHandle.write(buffer,written,bytesRead-written,offset+written);
          if(!bytesWritten) throw new Error('Écriture incomplète.');
          written+=bytesWritten;
        }
        offset+=bytesRead;
      }
      await writeHandle.sync();
      if ((await writeHandle.stat()).size !== entry.size || !sameIdentity(entry,await readHandle.stat())) {
        throw new Error('Source modifiée pendant la copie.');
      }
      const targetHash=createHash('sha256');
      offset=0;
      while(offset<entry.size){
        if(signal?.aborted)throw new Error("Classement interrompu.");
        const {bytesRead}=await writeHandle.read(buffer,0,Math.min(buffer.length,entry.size-offset),offset);
        if(!bytesRead) throw new Error('Vérification de la copie incomplète.');
        targetHash.update(buffer.subarray(0,bytesRead));
        offset+=bytesRead;
      }
      if(sourceHash.digest('hex')!==targetHash.digest('hex')) throw new Error('Échec de la vérification SHA-256.');
      copied.push(entry.name);
      succeeded = true;
    } catch (error) {
      failures.push({name:entry.name,message:error.message});
    } finally {
      if (readHandle) await readHandle.close().catch(()=>{});
      if (writeHandle) await writeHandle.close().catch(()=>{});
      // Remove only an incomplete destination generated by this very operation.
      if (created && !succeeded) await fsp.unlink(target).catch(()=>{});
    }
  }
  return {ok:copied.length>0,output,copied,failures};
}

module.exports={previewOrganization,publicPreview,applyOrganization,categoryFor,MAX_FILES,MAX_BYTES};
