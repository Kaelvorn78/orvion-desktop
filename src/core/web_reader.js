'use strict';

const net = require('net');

/**
 * Lecteur Web sécurisé & contrôlé (anti-SSRF strict + autorisation par domaine).
 * Ne contourne jamais offlineStrict et bloque toute IP privée/locale/métadonnées.
 */

function isPrivateIp(host) {
  const ipType = net.isIP(host);
  if (!ipType) return false;
  if (ipType === 4) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  const lower = host.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  if (lower.startsWith('::ffff:')) {
    return isPrivateIp(lower.slice(7));
  }
  return false;
}

function validatePublicUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return { ok: false, error: 'URL vide.' };
  let normalized = raw;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(normalized)) {
    normalized = `https://${normalized}`;
  }
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return { ok: false, error: 'URL invalide.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Seuls les protocoles http:// et https:// sont autorisés.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return { ok: false, error: 'Nom d’hôte absent.' };
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    isPrivateIp(host)
  ) {
    return { ok: false, error: 'Accès bloqué (adresse locale ou réseau privé).' };
  }
  return { ok: true, url: parsed.toString(), domain: host };
}

function isDomainAllowed(webConfig, domain) {
  const d = String(domain || '').toLowerCase().trim();
  if (!d) return false;
  const list = Array.isArray(webConfig && webConfig.allowedDomains) ? webConfig.allowedDomains : [];
  return list.some((allowed) => {
    const a = String(allowed || '').toLowerCase().trim();
    return a && (d === a || d.endsWith(`.${a}`));
  });
}

function decodeEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function extractReadableHtml(html, fallbackUrl = '') {
  const raw = String(html || '');
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeEntities((titleMatch ? titleMatch[1] : fallbackUrl).replace(/\s+/g, ' ').trim()).slice(0, 180);

  let body = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');

  const articleMatch = body.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = body.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  if (articleMatch && articleMatch[1].length > 300) body = articleMatch[1];
  else if (mainMatch && mainMatch[1].length > 300) body = mainMatch[1];

  const text = decodeEntities(
    body
      .replace(/<\/?(?:p|div|li|h[1-6]|br|tr|section|article|blockquote)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 18000);

  return { title: title || fallbackUrl, text };
}

async function fetchWebPage(rawUrl, { timeoutMs = 10000, maxBytes = 2 * 1024 * 1024 } = {}) {
  const check = validatePublicUrl(rawUrl);
  if (!check.ok) return check;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(check.url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Orvion-LocalReader/2.8 (+https://github.com/Kaelvorn78/orvion-desktop)',
        Accept: 'text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.5',
      },
    });
    if (!resp.ok) {
      return { ok: false, error: `Échec HTTP ${resp.status} sur ${check.domain}.` };
    }
    const finalCheck = validatePublicUrl(resp.url || check.url);
    if (!finalCheck.ok) {
      return { ok: false, error: 'Redirection bloquée vers une adresse locale/privée.' };
    }
    const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
    if (ctype && !/text\/|xml|json/.test(ctype)) {
      return { ok: false, error: `Type de contenu non textuel ignoré (${ctype.split(';')[0]}).` };
    }
    const rawBuf = Buffer.from(await resp.arrayBuffer());
    const sliced = rawBuf.subarray(0, maxBytes).toString('utf8');
    const extracted = /html|xml/.test(ctype) || /<html/i.test(sliced)
      ? extractReadableHtml(sliced, finalCheck.url)
      : { title: finalCheck.domain, text: sliced.trim().slice(0, 18000) };

    if (!extracted.text) {
      return { ok: false, error: 'Aucun texte lisible extrait de cette page.' };
    }
    return {
      ok: true,
      url: finalCheck.url,
      domain: finalCheck.domain,
      title: extracted.title,
      text: extracted.text,
      charCount: extracted.text.length,
    };
  } catch (err) {
    return { ok: false, error: `Lecture impossible : ${err.name === 'AbortError' ? 'délai dépassé' : err.message}` };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  validatePublicUrl,
  isDomainAllowed,
  extractReadableHtml,
  fetchWebPage,
};
