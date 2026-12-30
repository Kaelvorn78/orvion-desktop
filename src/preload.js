'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('iaLocale', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (patch) => ipcRenderer.invoke('save-config', patch),
  getStatus: (force) => ipcRenderer.invoke('get-status', Boolean(force)),
  getHardwareCatalog: (force) => ipcRenderer.invoke('get-hardware-catalog', Boolean(force)),
  applyModelSelection: (modelInfo) => ipcRenderer.invoke('apply-model-selection', modelInfo),
  ollamaPull: (tag) => ipcRenderer.invoke('ollama-pull', tag),
  ollamaRemove: (tag) => ipcRenderer.invoke('ollama-remove', tag),
  installOllama: () => ipcRenderer.invoke('install-ollama'),
  onPullProgress: (cb) => ipcRenderer.on('pull-progress', (_e, data) => cb(data)),

  startAll: () => ipcRenderer.invoke('start-all'),
  stopAll: () => ipcRenderer.invoke('stop-all'),
  applyMode: (mode) => ipcRenderer.invoke('apply-mode', mode),
  serviceAction: (service, action) => ipcRenderer.invoke('service-action', service, action),
  toggleAutostart: (enable) => ipcRenderer.invoke('toggle-autostart', Boolean(enable)),

  runDoctor: () => ipcRenderer.invoke('run-doctor'),
  tightenEnvAcl: () => ipcRenderer.invoke('tighten-env-acl'),
  vaultStatus: () => ipcRenderer.invoke('vault-status'),
  vaultSave: (key, value) => ipcRenderer.invoke('vault-save', key, value),
  vaultClear: (key) => ipcRenderer.invoke('vault-clear', key),
  listBackups: () => ipcRenderer.invoke('list-backups'),
  restoreBackup: (name) => ipcRenderer.invoke('restore-backup', name),
  pinStatus: () => ipcRenderer.invoke('pin-status'),
  pinSet: (newPin) => ipcRenderer.invoke('pin-set', newPin),
  pinVerify: (pin) => ipcRenderer.invoke('pin-verify', pin),
  exportProfile: () => ipcRenderer.invoke('export-profile'),
  importProfile: () => ipcRenderer.invoke('import-profile'),

  strataDownloadStart: (packName) => ipcRenderer.invoke('strata-download-start', packName),
  strataDownloadCancel: () => ipcRenderer.invoke('strata-download-cancel'),
  onStrataDlProgress: (cb) => ipcRenderer.on('strata-dl-progress', (_e, data) => cb(data)),
  onWindowVisibility: (cb) => ipcRenderer.on('window-visibility', (_e, visible) => cb(visible)),

  saveEnvSecrets: (updates) => ipcRenderer.invoke('save-env-secrets', updates),
  testTelegramBot: () => ipcRenderer.invoke('test-telegram-bot'),
  testCalendars: () => ipcRenderer.invoke('test-calendars'),
  searchCity: (q) => ipcRenderer.invoke('search-city', q),
  searchStation: (q) => ipcRenderer.invoke('search-station', q),
  openEnv: () => ipcRenderer.invoke('open-env'),
  runBriefingPreview: () => ipcRenderer.invoke('run-briefing-preview'),
  triggerTelegramBriefing: () => ipcRenderer.invoke('trigger-telegram-briefing'),

  openUrl: (url) => ipcRenderer.invoke('open-url', url),
  openApp: (name) => ipcRenderer.invoke('open-app', name),
  readLog: (target) => ipcRenderer.invoke('read-log', target),
  exportDiagnostic: (mode) => ipcRenderer.invoke('export-diagnostic', mode),

  getVoicesStyle: () => ipcRenderer.invoke('get-voices-style'),
  downloadSenseVoice: (voiceId) => ipcRenderer.invoke('download-sense-voice', voiceId),
  setupOrvionSense: () => ipcRenderer.invoke('setup-orvion-sense'),
  applyVoiceStyle: (payload) => ipcRenderer.invoke('apply-voice-style', payload),
  previewVoice: (voiceKey, sampleText, lengthScale) => ipcRenderer.invoke('preview-voice', voiceKey, sampleText, lengthScale),

  listChats: () => ipcRenderer.invoke('list-chats'),
  saveChat: (chat) => ipcRenderer.invoke('save-chat', chat),
  deleteChat: (id) => ipcRenderer.invoke('delete-chat', id),
  chatStreamStart: (payload) => ipcRenderer.invoke('chat-stream-start', payload),
  chatStreamAbort: () => ipcRenderer.invoke('chat-stream-abort'),
  onChatChunk: (cb) => ipcRenderer.on('chat-chunk', (_e, data) => cb(data)),
});
