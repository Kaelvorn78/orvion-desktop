'use strict';

// Native Apple Silicon text inference. Deliberately separate from Ollama's
// store and from the Sense Python environment; no automatic downloads.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { macExecutable, venvPython, appleMemoryBudget } = require('./platform');
const { getDiskSpaceGB } = require('./hardware');

const { MLX_PROFILES, getMlxProfile, mlxFit } = require('./mlx_catalog');
const MLX_VERSION = '0.32.2';
const MLX_PORT = 11435;
const MLX_ENDPOINT = 'http://127.0.0.1:' + MLX_PORT + '/v1';
const GB = 1024 ** 3;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function getMlxPaths(dataRoot, profileId) {
  const root = path.join(dataRoot, 'mlx');
  const venv = path.join(root, '.venv');
  const modelRoot = path.join(root, 'models', profileId || 'unselected');
  return { root, venv, python: venvPython(venv, 'darwin'),
    model: modelRoot, marker: path.join(modelRoot, 'orvion-ready.json') };
}

function supportsMlx(platform = process.platform, arch = process.arch, ramGB = os.totalmem() / GB) {
  return platform === 'darwin' && arch === 'arm64' && appleMemoryBudget(ramGB) >= 2;
}

const SERVER_GUARD = String.raw`
import os, json
from mlx_lm import server
limit = int(os.environ.get("ORVION_MLX_CONTEXT", "8192"))
original_post = server.APIHandler.do_POST
original_validate = server.APIHandler.validate_model_parameters

def post(self):
    try:
        size = int(self.headers.get("Content-Length", "0"))
        if self.headers.get("Origin") or not 0 < size <= 512 * 1024:
            self._set_completion_headers(403 if self.headers.get("Origin") else 413)
            self.end_headers()
            self.wfile.write(b'{"error":"Local native clients only, request size limited"}')
            return
    except ValueError:
        self.send_error(400)
        return
    return original_post(self)

def validate(self):
    original_validate(self)
    model = self.response_generator.cli_args.model
    if self.requested_model not in (model, "default_model") or self.adapter is not None or self.requested_draft_model != "default_model":
        raise ValueError("Only the selected Orvion model may run")
    if self.max_tokens > 2048:
        raise ValueError("Maximum generation: 2048 tokens")
    encoded = json.dumps(self.body, ensure_ascii=False)
    tokenizer = self.response_generator.model_provider.tokenizer
    # Reserve template overhead; if the default model is still loading allow only
    # short requests (e.g. the readiness probe).
    count = len(tokenizer.encode(encoded)) if tokenizer is not None else len(encoded.encode("utf-8"))
    if count + self.max_tokens + 256 > limit:
        raise ValueError("Context too long for the Orvion memory profile")
    if any(isinstance(m.get("content"), list) and any(x.get("type") != "text" for x in m["content"] if isinstance(x,dict)) for m in self.body.get("messages",[]) if isinstance(m,dict)):
        raise ValueError("MLX text-only profile")

server.APIHandler.do_POST = post
server.APIHandler.validate_model_parameters = validate
server.main()
`;

function mlxServerArgs(modelPath) {
  return ['-c', SERVER_GUARD, '--model', modelPath, '--host', '127.0.0.1',
    '--port', String(MLX_PORT), '--allowed-origins', 'http://127.0.0.1:' + MLX_PORT, '--max-tokens', '2048',
    '--prompt-cache-size', '1', '--prompt-cache-bytes', '2147483648', '--prefill-step-size', '512',
    '--decode-concurrency', '1', '--prompt-concurrency', '1',
    '--chat-template-args', '{"enable_thinking":false}', '--log-level', 'WARNING'];
}

function isMlxReady(p, profile) {
  try {
    const m = JSON.parse(fs.readFileSync(p.marker, 'utf8'));
    if (m.version !== MLX_VERSION || m.revision !== profile.revision || m.model !== profile.repo) return false;
    fs.accessSync(p.python, fs.constants.X_OK);
    const index = path.join(p.model, 'model.safetensors.index.json');
    const files = fs.existsSync(index) ? [...new Set(Object.values(JSON.parse(fs.readFileSync(index,'utf8')).weight_map || {}))] : ['model.safetensors'];
    return files.length > 0 && files.every(f => /^[\w.-]+\.safetensors$/.test(f) && fs.statSync(path.join(p.model, f)).size > 0)
      && ['config.json', 'tokenizer.json', 'tokenizer_config.json'].every(f => fs.statSync(path.join(p.model,f)).size > 0);
  } catch { return false; }
}

function portFree(port = MLX_PORT) {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

function terminate(child) {
  if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch {} }
}

class MlxEngine {
  constructor(dataRoot) {
    this.dataRoot = dataRoot;
    this.paths = getMlxPaths(dataRoot);
    this.activeProfile = null;
    this.setupChild = null;
    this.setupBusy = false;
    this.cancelled = false;
    this.child = null;
    this.starting = null;
    this.up = false;
    this.stopRequested = false;
    this.detail = '';
  }
  status() {
    const installedIds = MLX_PROFILES.filter(p=>isMlxReady(getMlxPaths(this.dataRoot,p.id),p)).map(p=>p.id);
    return { supported: supportsMlx(), installedIds, activeId:this.activeProfile?.id || '', up: this.up,
      installing: this.setupBusy, starting: Boolean(this.starting),
      detail: this.detail, endpoint: MLX_ENDPOINT };
  }
  env(offline = false) {
    // Isolate HF data and disable credential discovery. No model code execution.
    return { ...process.env, PYTHONUNBUFFERED: '1', HF_HOME: path.join(this.paths.root,'hf'), HF_HUB_CACHE:path.join(this.paths.root,'hf','hub'), HF_ENDPOINT:'https://huggingface.co', HF_HUB_DISABLE_TELEMETRY:'1',
      HF_HUB_DISABLE_IMPLICIT_TOKEN: '1', HF_HUB_OFFLINE: offline ? '1' : '0',
      TRANSFORMERS_OFFLINE: offline ? '1' : '0',
      HF_TOKEN: '', HUGGING_FACE_HUB_TOKEN: '', ORVION_MLX_CONTEXT: os.totalmem()/GB<=8?'4096':'8192' };
  }
  async runSetup(file, args, progress) {
    if (this.cancelled) throw new Error('Installation annulée.');
    await new Promise((resolve, reject) => {
      const proc = spawn(file, args, { env: this.env(), detached: true, stdio: ['ignore','pipe','pipe'] });
      this.setupChild = proc;
      let last = '';
      for (const stream of [proc.stdout,proc.stderr]) stream.on('data', chunk => {
        last = (last + chunk.toString()).slice(-800);
        progress(last.split(/[\r\n]/).filter(Boolean).at(-1)?.slice(-180) || 'Installation…');
      });
      const timer = setTimeout(() => terminate(proc), 2 * 60 * 60 * 1000);
      proc.once('error', err => { clearTimeout(timer); if (this.setupChild === proc) this.setupChild = null; reject(err); });
      proc.once('close', code => {
        clearTimeout(timer);
        if (this.setupChild === proc) this.setupChild = null;
        if (code === 0 && !this.cancelled) resolve();
        else reject(new Error(this.cancelled ? 'Installation annulée.' : 'Installation MLX interrompue : ' + last.trim().slice(-350)));
      });
    });
  }
  async setup(id, progress = () => {}) {
    const profile = getMlxProfile(id);
    if (!supportsMlx() || !profile) return {ok:false,error:'Profil MLX non disponible.'};
    const p = getMlxPaths(this.dataRoot,id);
    if (isMlxReady(p,profile)) return {ok:true,message:'MLX et ce modèle sont déjà installés.'};
    if (this.setupBusy || this.child || this.starting) return { ok:false, error:'MLX est déjà occupé.' };
    const disk = getDiskSpaceGB(p.root);
    const fit = mlxFit(profile,{platform:process.platform,arch:process.arch,totalRamGB:os.totalmem()/GB,disk});
    if (fit.fit==='incompatible' || !disk) return {ok:false,error:disk?fit.reason:'Espace disque non vérifié.'};
    const uv = macExecutable('uv');
    if (!fs.existsSync(uv)) return { ok:false, error:'Installez uv (https://docs.astral.sh/uv/getting-started/installation/) puis réessayez.' };
    this.setupBusy = true; this.cancelled = false;
    try {
      fs.mkdirSync(p.model, { recursive:true, mode:0o700 });
      fs.rmSync(p.marker, { force:true });
      progress('Préparation de Python 3.12 natif ARM64…');
      if (!fs.existsSync(p.python)) await this.runSetup(uv, ['venv','--python','3.12',p.venv], progress);
      await this.runSetup(p.python, ['-c','import platform; assert platform.machine() == "arm64", "Python ARM64 requis"'], progress);
      progress('Installation de MLX-LM ' + MLX_VERSION + '…');
      await this.runSetup(uv, ['pip','install','--python',p.python,'mlx-lm=='+MLX_VERSION], progress);
      progress('Téléchargement de '+profile.name+' (~'+profile.diskGB+' Gio)…');
      await this.runSetup(p.python, ['-c',
        'import sys; from huggingface_hub import snapshot_download; snapshot_download(repo_id=sys.argv[1], revision=sys.argv[2], local_dir=sys.argv[3], token=False, allow_patterns=["*.json","*.jinja","*.safetensors"])',
        profile.repo, profile.revision, p.model], progress);
      fs.writeFileSync(p.marker, JSON.stringify({ model:profile.repo, version:MLX_VERSION, revision:profile.revision }), {mode:0o600});
      if (!isMlxReady(p,profile)) throw new Error('Fichiers du modèle incomplets.');
      this.detail = 'Prêt à démarrer';
      return { ok:true, message:'MLX installé. Activez le moteur pour lancer le modèle.' };
    } catch (err) {
      try { fs.rmSync(p.marker,{force:true}); } catch {}
      this.detail = err.message;
      return { ok:false, error:err.message };
    } finally { this.setupBusy = false; }
  }
  cancelSetup() {
    if (this.setupBusy) { this.cancelled = true; terminate(this.setupChild); }
  }
  async start(profileId, ollamaPort = 11434) {
    const profile = getMlxProfile(profileId);
    if (!profile) return {ok:false,error:'Choisissez un modèle MLX dans le catalogue.'};
    if (this.up && this.child && this.activeProfile?.id===profileId) return {ok:true,message:'MLX déjà actif.'};
    if (this.starting || this.setupBusy) return {ok:false,error:'MLX est déjà occupé.'};
    this.stopRequested = false;
    this.starting = (async()=>{
      if (this.child) {
        this.up=false; terminate(this.child);
        for(let i=0;this.child && i<100;i++) await sleep(100);
        if(this.child || this.stopRequested) return {ok:false,error:'Arrêt du modèle précédent en cours.'};
      }
      this.paths = getMlxPaths(this.dataRoot,profileId);
      this.activeProfile = profile;
      return this._start(ollamaPort);
    })().finally(() => { this.starting = null; });
    return this.starting;
  }
  async _start(ollamaPort) {
    if (!supportsMlx() || !isMlxReady(this.paths,this.activeProfile) || mlxFit(this.activeProfile,{platform:process.platform,arch:process.arch,totalRamGB:os.totalmem()/GB},true).fit !== 'optimal') return {ok:false,error:'Installez d’abord MLX dans Modèles & Matériel.'};
    if (this.setupBusy || this.child) return {ok:false,error:'MLX est occupé, attendez son arrêt.'};
    // Do not unload or kill a model used by another app. Two 20+ GB models
    // cannot safely coexist on a 36 GB Mac.
    try {
      const port = Number(ollamaPort);
      if (Number.isInteger(port) && port > 0 && port < 65536) {
        const res = await fetch('http://127.0.0.1:'+port+'/api/ps',{signal:AbortSignal.timeout(2000)});
        if (res.ok) {
          const ps = await res.json();
          if ((ps.models || []).some(m=>Number(m.size || m.size_vram || 0) > 2*GB))
            return {ok:false,error:'Un gros modèle Ollama est encore chargé. Déchargez-le (ollama stop NOM_DU_MODÈLE) avant de démarrer MLX.'};
        }
      }
    } catch {} // No local Ollama listener, no model to unload.
    if (!(await portFree())) return {ok:false,error:'Port local 11435 occupé ; aucun serveur externe ne sera arrêté.'};
    if (this.stopRequested) return {ok:false,error:'Démarrage annulé.'};
    this.detail = 'Chargement du modèle…';
    const proc = spawn(this.paths.python, mlxServerArgs(fs.realpathSync(this.paths.model)), { env:this.env(true), detached:true, stdio:['ignore','ignore','pipe'] });
    this.child = proc;
    let last = '';
    proc.stderr.on('data', chunk => { last = (last + chunk.toString()).slice(-500); });
    const clear = () => { if (this.child === proc) { this.child = null; this.up = false; } };
    proc.once('error', err => { last = err.message; clear(); });
    proc.once('exit', clear);
    try {
      let listening = false;
      for (let n=0; n<180 && this.child===proc && !this.stopRequested; n++) {
        try {
          const response = await fetch(MLX_ENDPOINT+'/models',{signal:AbortSignal.timeout(1000)});
          const json = response.ok ? await response.json() : {};
          if (json.data?.some(m=>m.id===fs.realpathSync(this.paths.model))) { listening = true; break; }
        } catch (err) { if (!last) last = err.message; }
        await sleep(1000);
      }
      if (listening && this.child===proc && !this.stopRequested) {
        // HTTP readiness alone is not proof of working inference.
        const warmup = await fetch(MLX_ENDPOINT+'/chat/completions',{
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({model:fs.realpathSync(this.paths.model),messages:[{role:'user',content:'Réponds OK.'}],max_tokens:4,stream:false}),
          signal:AbortSignal.timeout(180000)
        });
        const answer = warmup.ok ? await warmup.json() : {};
        if (typeof answer.choices?.[0]?.message?.content !== 'string' || this.child!==proc || this.stopRequested)
          throw new Error('Test d’inférence MLX sans réponse ou annulé.');
        this.up = true; this.detail = 'MLX natif actif';
        return {ok:true,message:'MLX natif actif : '+this.activeProfile.name+'.'};
      }
      throw new Error(last.trim() || 'Démarrage MLX impossible ou délai dépassé.');
    } catch (err) {
      terminate(proc);
      this.detail = err.message;
      return {ok:false,error:err.message};
    }
  }
  stop() {
    this.stopRequested = true;
    this.up = false;
    this.detail = 'Arrêt demandé';
    terminate(this.child);
    return {ok:true,message:'Arrêt du moteur MLX géré par Orvion demandé.'};
  }
  async stopAndWait() {
    this.stop();
    for(let i=0; (this.child || this.starting) && i<100; i++) await sleep(100);
    return !this.child && !this.starting;
  }
}

module.exports = { SERVER_GUARD,MLX_VERSION,MLX_PORT,MLX_ENDPOINT,getMlxPaths,supportsMlx,mlxServerArgs,isMlxReady,MlxEngine };
