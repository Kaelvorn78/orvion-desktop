'use strict';

const fs = require('fs');
const path = require('path');

function buildMeetingSummaryPrompt(title, transcript) {
  const safeTitle = String(title || 'Réunion locale').trim().slice(0, 120);
  const safeTranscript = String(transcript || '').trim().slice(0, 18000);
  return (
    `Tu rédiges un compte-rendu de réunion professionnel en français à partir d'une transcription locale.\n` +
    `Titre : ${safeTitle}\n\n` +
    `Retourne un Markdown clair contenant EXACTEMENT ces 4 sections :\n` +
    `## Résumé exécutif\n(3 à 5 lignes synthétiques)\n\n` +
    `## Décisions prises\n- (liste à puces, ou "Aucune décision explicite relevée.")\n\n` +
    `## Actions à mener\n- [ ] (tâche + responsable si mentionné + échéance si mentionnée)\n\n` +
    `## Points ouverts\n- (questions ou suivis restant à clarifier)\n\n` +
    `Transcription :\n<transcript>\n${safeTranscript}\n</transcript>`
  );
}

function buildFallbackMeetingSummary(transcript) {
  const clean = String(transcript || '').trim();
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const preview = lines.slice(0, 5).map((l) => `- ${l.slice(0, 220)}`).join('\n') || '- Aucun texte transcrit.';
  return (
    `## Résumé exécutif\nSynthèse extractive locale (serveur LLM inactif au moment de la génération).\n\n` +
    `## Décisions prises\n- À valider à partir de la transcription ci-dessous.\n\n` +
    `## Actions à mener\n- [ ] Relire le compte-rendu et assigner les actions.\n\n` +
    `## Points ouverts\n${preview}`
  );
}

function safeSlug(str) {
  return (
    String(str || 'reunion')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'reunion'
  );
}

function formatMeetingMarkdown({ title, dateIso, durationSec, mode, summary, transcript }) {
  const d = dateIso ? new Date(dateIso) : new Date();
  const labelDate = Number.isNaN(d.getTime()) ? String(dateIso || '') : d.toLocaleString('fr-FR');
  const mins = Math.max(0, Math.floor((Number(durationSec) || 0) / 60));
  const secs = Math.max(0, Math.floor((Number(durationSec) || 0) % 60));
  const durStr = `${mins} min ${String(secs).padStart(2, '0')} s`;
  const sourceLabel = mode === 'both' ? 'Audio PC (WASAPI loopback) + Micro' : 'Microphone local';

  return (
    `# Compte-rendu : ${String(title || 'Réunion locale').trim()}\n\n` +
    `- **Date** : ${labelDate}\n` +
    `- **Durée** : ${durStr}\n` +
    `- **Source audio** : ${sourceLabel} (100 % local, aucun bot externe)\n\n` +
    `${String(summary || '').trim()}\n\n` +
    `---\n\n` +
    `## Transcription complète\n\n${String(transcript || '').trim()}\n`
  );
}

function saveMeetingReport(meetingsDir, data = {}) {
  fs.mkdirSync(meetingsDir, { recursive: true });
  const now = data.dateIso ? new Date(data.dateIso) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const filename = `${stamp}-${safeSlug(data.title)}.md`;
  const fullPath = path.join(meetingsDir, filename);
  const markdown = formatMeetingMarkdown({ ...data, dateIso: now.toISOString() });
  fs.writeFileSync(fullPath, markdown, 'utf8');
  return {
    ok: true,
    filename,
    path: fullPath,
    title: String(data.title || 'Réunion locale').trim(),
    size: Buffer.byteLength(markdown, 'utf8'),
    updatedAt: now.toISOString(),
  };
}

function listMeetings(meetingsDir) {
  try {
    if (!fs.existsSync(meetingsDir)) return [];
    return fs
      .readdirSync(meetingsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map((e) => {
        const full = path.join(meetingsDir, e.name);
        const st = fs.statSync(full);
        let title = e.name.replace(/\.md$/i, '');
        try {
          const head = fs.readFileSync(full, 'utf8').slice(0, 260);
          const m = head.match(/^#\s+Compte-rendu\s*:\s*(.+)$/m);
          if (m) title = m[1].trim();
        } catch { /* ignore */ }
        return { filename: e.name, path: full, title, size: st.size, updatedAt: st.mtime.toISOString() };
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  } catch {
    return [];
  }
}

function resolveSafeMeetingPath(meetingsDir, filename) {
  const clean = path.basename(String(filename || ''));
  if (!clean || !clean.toLowerCase().endsWith('.md')) return null;
  const resolvedRoot = path.resolve(meetingsDir);
  const resolvedFile = path.resolve(resolvedRoot, clean);
  if (!resolvedFile.startsWith(resolvedRoot + path.sep)) return null;
  return resolvedFile;
}

function deleteMeeting(meetingsDir, filename) {
  const full = resolveSafeMeetingPath(meetingsDir, filename);
  if (!full || !fs.existsSync(full)) return { ok: false, error: 'Compte-rendu introuvable.' };
  fs.rmSync(full, { force: true });
  return { ok: true, meetings: listMeetings(meetingsDir) };
}

module.exports = {
  buildMeetingSummaryPrompt,
  buildFallbackMeetingSummary,
  formatMeetingMarkdown,
  saveMeetingReport,
  listMeetings,
  resolveSafeMeetingPath,
  deleteMeeting,
};
