'use strict';

const net = require('net');
const dns = require('node:dns/promises');
const http = require('node:http');
const https = require('node:https');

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
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && parts[2] === 100))) return true;
    if (a === 203 && b === 0 && parts[2] === 113) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  // The reader deliberately accepts only public IPv4 destinations. No IPv6
  // transition/mapped address may bypass the IPv4 checks.
  return true;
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
  if(parsed.username||parsed.password||(parsed.port&&parsed.port!=='80'&&parsed.port!=='443'))return {ok:false,error:'Identifiants ou port non standard refusés.'};
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/,'');
  if (!host) return { ok: false, error: 'Nom d’hôte absent.' };
  if (
    host === 'localhost' || !host.includes('.') ||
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

function publicAddress(host,lookup=dns.lookup){
  if(net.isIP(host))return Promise.resolve(!isPrivateIp(host)?host:null);
  return Promise.resolve(lookup(host,{all:true,verbatim:true})).then(results=>{
    if(!Array.isArray(results)||!results.length)return null;
    // Refuse private or special IPv4 endpoints in mixed results. IPv6 is
    // deliberately not used by this reader; fall back only to a public A record.
    if(results.some(r=>r.family===4&&isPrivateIp(r.address)))return null;
    return results.find(r=>r.family===4&&net.isIP(r.address)===4&&!isPrivateIp(r.address))?.address||null;
  });
}
function readPinned(url,ip,signal,maxBytes){
  const u=new URL(url),client=u.protocol==='https:'?https:http;
  return new Promise((resolve,reject)=>{
    const req=client.request(u,{
      method:'GET',agent:false,family:4,autoSelectFamily:false,signal,
      ...(u.protocol==='https:'?{rejectUnauthorized:true}:{}),
      lookup:(_hostname,opts,cb)=>opts?.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4),
      headers:{'User-Agent':'Orvion-LocalReader/3.0',Accept:'text/html,text/plain,application/xhtml+xml,application/json','Accept-Encoding':'identity'},
    },res=>{
      if(res.statusCode>=300&&res.statusCode<400){res.destroy();return reject(new Error('Redirection refusée : ouvrez et autorisez explicitement la nouvelle URL.'));}
      if(res.statusCode<200||res.statusCode>=300){res.destroy();return reject(new Error('HTTP '+res.statusCode));}
      const contentType=String(res.headers['content-type']||'').toLowerCase();
      if((contentType&&!/text\/|xml|json/.test(contentType))||(res.headers['content-encoding']&&res.headers['content-encoding']!=='identity')||Number(res.headers['content-length']||0)>maxBytes){res.destroy();return reject(new Error('Contenu non textuel ou trop volumineux.'));}
      const chunks=[];let total=0;
      res.on('data',chunk=>{total+=chunk.length;if(total>maxBytes){res.destroy();req.destroy();reject(new Error('Page trop volumineuse.'));}else chunks.push(chunk);});
      res.on('error',reject);res.on('aborted',()=>reject(new Error('Page interrompue.')));
      res.on('end',()=>resolve({contentType,raw:Buffer.concat(chunks).toString('utf8')}));
    });
    req.on('error',reject);req.end();
  });
}
async function fetchWebPage(rawUrl,{timeoutMs=10000,maxBytes=2*1024*1024,signal,lookup=dns.lookup,transport=readPinned}={}){
  const check=validatePublicUrl(rawUrl);
  if(!check.ok)return check;
  const deadline=AbortSignal.timeout(Math.max(100,Math.min(15000,Number(timeoutMs)||10000)));
  const combined=signal?AbortSignal.any([signal,deadline]):deadline;
  const cap=Math.max(1024,Math.min(2*1024*1024,Number(maxBytes)||2*1024*1024));
  let abort;
  try{
    if(combined.aborted)throw new Error('Délai ou opération interrompue.');
    const canceled=new Promise((_,reject)=>{abort=()=>reject(new Error('Délai ou opération interrompue.'));combined.addEventListener('abort',abort,{once:true});});
    const ip=await Promise.race([publicAddress(check.domain,lookup),canceled]);
    if(!ip||combined.aborted)return {ok:false,error:'Adresse DNS non publique ou opération interrompue.'};
    const result=await Promise.race([transport(check.url,ip,combined,cap),canceled]);
    const extracted=/html|xml/.test(result.contentType)||/<html/i.test(result.raw)?extractReadableHtml(result.raw,check.url):{title:check.domain,text:result.raw.trim().slice(0,18000)};
    if(!extracted.text)return {ok:false,error:'Aucun texte lisible extrait de cette page.'};
    return {ok:true,url:check.url,domain:check.domain,title:extracted.title,text:extracted.text,charCount:extracted.text.length};
  }catch(e){return {ok:false,error:'Lecture impossible : '+String(e.message||'erreur').slice(0,240)};}
  finally{if(abort)combined.removeEventListener('abort',abort);}
}

module.exports = {
  validatePublicUrl,
  isDomainAllowed,
  extractReadableHtml,
  fetchWebPage,
  publicAddress,
  readPinned,
};
