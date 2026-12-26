// Robot de mise à jour de Civitas.
// Lancé chaque nuit par GitHub Actions (.github/workflows/mise-a-jour.yml).
// Il réécrit data/data.json avec :
//   - les derniers scrutins publics de l'Assemblée nationale (open data officiel),
//   - les derniers votes du Parlement européen (API HowTheyVote.eu),
//   - les derniers titres de l'actualité politique (flux RSS des médias).
// Si une source ne répond pas, la section correspondante garde les données de la veille.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'data.json');
const TMP = process.env.CIVITAS_TMP || path.join(ROOT, 'tmp');

const N_AN = 80;      // nombre de scrutins de l'Assemblée gardés
const N_EU = 20;      // nombre de votes européens gardés (votes principaux)
const N_NEWS = 40;    // nombre d'articles gardés
const NEWS_DAYS = 14; // âge maximum d'un article, en jours

// Médias suivis : ajoutez une ligne par flux RSS.
const FEEDS = [
  { src: 'LCP', url: 'https://lcp.fr/rss-actualites.xml' },
];

// En-tête HTTP : caractères ASCII uniquement
const UA = { 'User-Agent': 'Civitas/1.0 (application citoyenne d information politique)' };

// ---------- outils ----------
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const num = (v) => {
  if (v == null) return 0;
  if (typeof v === 'object') v = v['#text'] ?? 0;
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? 0 : n;
};
function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith('.json')) out.push(p);
  }
  return out;
}
function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
async function getJSON(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} sur ${url}`);
  return r.json();
}
async function getText(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} sur ${url}`);
  return r.text();
}
const ucfirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// Catégorie d'après des mots-clés (simple et transparent).
const CATS = [
  ['Procédure', /suspension de séance|article 58|rappel au règlement|motion de rejet préalable|motion de renvoi/i],
  ['Institutions', /motion de censure|constitution|règlement intérieur|rules of procedure|élection|électoral|referendum|référendum|déclaration du gouvernement/i],
  ['Budget', /financ|budget|fiscal|impôt|impot|taxe|\btva\b|\bvat\b|dette|ordonnance/i],
  ['Santé', /santé|sante|médic|medic|pharmac|hôpital|hopital|soins|health|maladie/i],
  ['Social', /social|sociale|\brsa\b|retraite|prestation|allocation|chômage|chomage|travail|emploi|salari|pension|worker|employment/i],
  ['Logement', /logement|loyer|habitat|housing|locatif/i],
  ['Environnement', /climat|énergie|energie|environnement|méthane|methane|émission|emission|climate|energy|biodiversit/i],
  ['Agriculture', /agricul|farm|pêche|peche|alimentation|food/i],
  ['Sécurité et justice', /sécurité|securite|police|justice|pénal|penal|prison|terror|defen[cs]e|défense|armée/i],
  ['Éducation', /école|ecole|éducation|education|enseignement|université|universite|erasmus/i],
  ['International', /accord|traité|traite|convention|ukraine|switzerland|suisse|international|étranger|foreign|trade|commerce/i],
  ['Présidentielle', /présidentielle|presidentielle|candidat|2027/i],
];
function category(text, fallback = 'Autres') {
  for (const [name, re] of CATS) if (re.test(text)) return name;
  return fallback;
}

// ---------- Assemblée nationale ----------
function loadOrganes() {
  const map = {};
  for (const f of walk(path.join(TMP, 'organes'))) {
    const j = readJSON(f, null);
    const o = j && j.organe;
    if (o && o.uid) map[o.uid] = o.libelle || o.libelleAbrege || o.uid;
  }
  return map;
}

function describeAN(title, res, p, c, a) {
  const t = title.toLowerCase();
  let what;
  if (/motion de censure/.test(t)) what = 'Motion de censure : si elle est adoptée, le gouvernement doit démissionner.';
  else if (/motion de rejet/.test(t)) what = 'Motion de rejet préalable : si elle est adoptée, le texte est rejeté sans être examiné.';
  else if (/suspension de séance|article 58|rappel au règlement/.test(t)) what = 'Vote de procédure : il porte sur le déroulement de la séance, pas sur le fond du texte.';
  else if (/déclaration du gouvernement/.test(t)) what = 'Vote sur une déclaration du gouvernement.';
  else if (/^l'ensemble|^l’ensemble/.test(t)) what = 'Vote sur l’ensemble du texte : il décide si le texte est adopté à cette étape de son examen.';
  else if (/amendement/.test(t) && /suppression/.test(t)) what = 'Amendement de suppression : il proposait de retirer cette partie du texte.';
  else if (/amendement/.test(t)) what = 'Vote sur un amendement, c’est-à-dire une proposition de modification du texte.';
  else if (/^l'article|^l’article|^article/.test(t)) what = 'Vote sur un article du texte.';
  else what = 'Scrutin public de l’Assemblée nationale.';
  let out = `${what} ${res ? 'Adopté' : 'Rejeté'} par ${p} voix pour, ${c} contre et ${a} abstention${a > 1 ? 's' : ''}.`;
  const gap = Math.abs(p - c);
  if (gap > 0 && gap <= 5) out += ` Écart serré : ${gap} voix.`;
  return out;
}

function parseScrutin(j, orgs) {
  const s = j && j.scrutin;
  if (!s) return null;
  const n = num(s.numero);
  const d = (s.syntheseVote && s.syntheseVote.decompte) || {};
  const p = num(d.pour), c = num(d.contre), a = num(d.abstentions);
  const res = String((s.sort && (s.sort.code || s.sort.libelle)) || '').toLowerCase().startsWith('adopt');
  const raw = String(s.titre || (s.objet && s.objet.libelle) || '').trim().replace(/\s+/g, ' ');
  const title = ucfirst(raw.replace(/\.$/, ''));
  const groups = arr(s.ventilationVotes && s.ventilationVotes.organe && s.ventilationVotes.organe.groupes && s.ventilationVotes.organe.groupes.groupe)
    .map((g) => {
      const v = g.vote || {};
      const dv = v.decompteVoix || v.decompte || {};
      return [orgs[g.organeRef] || g.organeRef || 'Groupe', num(dv.pour), num(dv.contre), num(dv.abstentions)];
    })
    .filter((g) => g[1] + g[2] + g[3] > 0);
  return {
    id: `an-${n}`,
    inst: 'AN',
    n,
    date: String(s.dateScrutin || '').slice(0, 10),
    type: (s.typeVote && s.typeVote.libelleTypeVote) || '',
    cat: category(raw),
    res,
    title,
    p, c, a,
    votants: num(s.syntheseVote && s.syntheseVote.nombreVotants),
    maj: num(s.syntheseVote && s.syntheseVote.nbrSuffragesRequis),
    brief: describeAN(raw, res, p, c, a),
    groups,
    links: [['Analyse complète du scrutin', `https://www.assemblee-nationale.fr/dyn/17/scrutins/${n}`]],
  };
}

// Positions individuelles des députés sur les scrutins gardés (pour « Mon député »)
// P = pour, C = contre, A = abstention, N = non-votant déclaré, - = n'a pas pris part au vote
const POSITIONS = { ids: [], byActeur: {} };
function collectPositions(s, id) {
  const idx = POSITIONS.ids.push(id) - 1;
  const groupes = arr(s.ventilationVotes && s.ventilationVotes.organe && s.ventilationVotes.organe.groupes && s.ventilationVotes.organe.groupes.groupe);
  for (const g of groupes) {
    const dn = (g.vote && g.vote.decompteNominatif) || {};
    for (const [key, code] of [['pours', 'P'], ['contres', 'C'], ['abstentions', 'A'], ['nonVotants', 'N']]) {
      for (const v of arr(dn[key] && dn[key].votant)) {
        const ref = v && (typeof v.acteurRef === 'object' ? v.acteurRef['#text'] : v.acteurRef);
        if (!ref) continue;
        (POSITIONS.byActeur[ref] ||= {})[idx] = code;
      }
    }
  }
}

function updateAN(prev) {
  const dir = path.join(TMP, 'scrutins');
  const files = walk(dir);
  if (!files.length) throw new Error('aucun fichier de scrutin trouvé dans ' + dir);
  const orgs = loadOrganes();
  // Les fichiers s'appellent VTANR5L17V<numéro>.json : on ne lit que les plus récents.
  const byNum = files
    .map((f) => ({ f, n: parseInt((path.basename(f).match(/V(\d+)\.json$/) || [])[1] || '0', 10) }))
    .sort((x, y) => y.n - x.n)
    .slice(0, N_AN);
  const prevById = Object.fromEntries((prev || []).map((v) => [v.id, v]));
  const out = [];
  for (const { f } of byNum) {
    const j = readJSON(f, null);
    const v = parseScrutin(j, orgs);
    if (!v || !v.n) continue;
    collectPositions(j.scrutin, v.id);
    const old = prevById[v.id];
    if (old && old.manual) { v.brief = old.brief; v.manual = true; if (old.links) v.links = old.links; }
    out.push(v);
  }
  out.sort((x, y) => (y.date.localeCompare(x.date)) || (y.n - x.n));
  return out;
}

// ---------- Parlement européen ----------
async function updateEU(prev) {
  const list = await getJSON('https://howtheyvote.eu/api/votes?sort_by=date&sort_order=desc&page_size=60');
  const main = arr(list.results).filter((v) => v.is_main !== false).slice(0, N_EU);
  const prevById = Object.fromEntries((prev || []).map((v) => [v.id, v]));
  const out = [];
  for (const v of main) {
    const id = `eu-${v.id}`;
    try {
      const dtl = await getJSON(`https://howtheyvote.eu/api/votes/${v.id}`);
      const t = (dtl.stats && dtl.stats.total) || {};
      const frRow = arr(dtl.stats && dtl.stats.by_country).find((x) => x.country && x.country.code === 'FRA');
      const fr = frRow ? [num(frRow.stats.FOR), num(frRow.stats.AGAINST), num(frRow.stats.ABSTENTION)] : null;
      const title = dtl.display_title || (dtl.procedure && dtl.procedure.title) || v.display_title || 'Vote';
      const old = prevById[id];
      out.push({
        id,
        inst: 'EU',
        date: String(dtl.timestamp || v.timestamp || '').slice(0, 10),
        cat: category(title + ' ' + (dtl.description || '')),
        res: dtl.result === 'ADOPTED',
        status: dtl.result || '',
        title: old && old.manual ? old.title : title,
        lang: old && old.manual ? 'fr' : 'en',
        p: num(t.FOR), c: num(t.AGAINST), a: num(t.ABSTENTION),
        fr,
        brief: old && old.manual ? old.brief : (dtl.description || ''),
        manual: !!(old && old.manual),
        links: [['Détail du vote (HowTheyVote.eu)', `https://howtheyvote.eu/votes/${v.id}`]],
      });
    } catch (e) {
      if (prevById[id]) out.push(prevById[id]);
      console.warn('Vote européen ignoré :', v.id, e.message);
    }
  }
  if (!out.length) throw new Error('aucun vote européen récupéré');
  return out;
}

// ---------- Actualités (RSS) ----------
function decode(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
}
export function parseRSS(xml, src) {
  const items = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const b = m[0];
    const t = tag(b, 'title');
    const u = tag(b, 'link') || tag(b, 'guid');
    const when = new Date(tag(b, 'pubDate') || tag(b, 'dc:date'));
    if (!t || !/^https?:\/\//.test(u) || Number.isNaN(when.getTime())) continue;
    items.push({ iso: when.toISOString(), src, t, u, tag: category(t, 'Politique') });
  }
  return items;
}
async function updateNews(prev) {
  let fresh = [];
  let ok = 0;
  for (const f of FEEDS) {
    try { fresh = fresh.concat(parseRSS(await getText(f.url), f.src)); ok++; }
    catch (e) { console.warn('Flux ignoré :', f.src, e.message); }
  }
  if (!ok) throw new Error('aucun flux RSS récupéré');
  const seen = new Set();
  const limit = Date.now() - NEWS_DAYS * 86400000;
  return fresh.concat(prev || [])
    .filter((n) => n && n.u && !seen.has(n.u) && seen.add(n.u) && new Date(n.iso).getTime() >= limit)
    .sort((x, y) => y.iso.localeCompare(x.iso))
    .slice(0, N_NEWS);
}

// ---------- À venir : ordre du jour des prochaines séances ----------
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const txt = (x) => (typeof x === 'string' ? x : (x && (x['#text'] || x.libelle || x.objet)) || '');
function updateAgenda() {
  const files = walk(path.join(TMP, 'agenda'));
  if (!files.length) throw new Error('aucun fichier d’agenda trouvé');
  const now = Date.now();
  const from = now - 12 * 3600000, to = now + 21 * 86400000;
  const out = [];
  for (const f of files) {
    const r = (readJSON(f, null) || {}).reunion;
    if (!r) continue;
    const start = Date.parse(r.timeStampDebut);
    if (!(start >= from && start <= to)) continue;
    // On ne garde que les séances publiques (pas les réunions de commission)
    if (!/seance/i.test(String(r['@xsi:type'] || r.typeReunion || ''))) continue;
    if (/annul|report/i.test(String((r.cycleDeVie && r.cycleDeVie.etat) || ''))) continue;
    const odj = r.ODJ || {};
    let items = arr(odj.resumeODJ && odj.resumeODJ.item).map(txt);
    if (!items.length) items = arr(odj.pointsODJ && odj.pointsODJ.pointODJ).map(txt);
    items = items.map(clean).filter(Boolean);
    if (!items.length) continue;
    out.push({
      id: r.uid,
      iso: new Date(start).toISOString(),
      items: items.slice(0, 12).map((t) => ({ t: ucfirst(t), vote: /vote|scrutin/i.test(t), cat: category(t, '') })),
    });
  }
  return out.sort((a, b) => a.iso.localeCompare(b.iso)).slice(0, 30);
}

// ---------- À venir : pétitions de l'Assemblée (plateforme Decidim, API GraphQL) ----------
async function updatePetitions() {
  const api = 'https://petitions.assemblee-nationale.fr/api';
  const queries = [
    '{ initiatives { id title { translation(locale: "fr") } state publishedAt signatureEndDate onlineVotes } }',
    '{ initiatives { id title { translation(locale: "fr") } state publishedAt signatureEndDate } }',
  ];
  let list = null, lastErr;
  for (const query of queries) {
    try {
      const r = await fetch(api, { method: 'POST', headers: { ...UA, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
      if (!r.ok) throw new Error(`${r.status} sur ${api}`);
      const j = await r.json();
      if (j.errors && !(j.data && j.data.initiatives)) throw new Error(j.errors.map((e) => e.message).join(' ; '));
      list = j.data.initiatives; break;
    } catch (e) { lastErr = e; }
  }
  if (!list) throw lastErr || new Error('pétitions indisponibles');
  const count = (v) => {
    if (v == null) return null;
    if (typeof v === 'number') return v;
    if (typeof v === 'string') { try { return count(JSON.parse(v)); } catch { return num(v); } }
    if (typeof v === 'object') return v.total != null ? num(v.total) : Object.values(v).reduce((s, x) => s + num(x), 0);
    return null;
  };
  const now = Date.now();
  return list
    .map((p) => ({
      id: p.id,
      t: clean(p.title && (p.title.translation || p.title)),
      state: p.state || '',
      iso: p.publishedAt || '',
      end: p.signatureEndDate || '',
      n: count(p.onlineVotes),
      u: `https://petitions.assemblee-nationale.fr/initiatives/i-${p.id}`,
    }))
    .filter((p) => p.t && /publish|open|ouvert/i.test(p.state) && (!p.end || Date.parse(p.end) >= now - 86400000))
    .map((p) => ({ ...p, cat: category(p.t, 'Autres') }))
    .sort((a, b) => (b.n || 0) - (a.n || 0) || b.iso.localeCompare(a.iso))
    .slice(0, 30);
}

// ---------- Mon député : liste des députés en exercice + leurs votes ----------
const uidOf = (u) => (u && typeof u === 'object' ? u['#text'] : u) || '';
const metier = (m) => (typeof m === 'string' ? clean(m.replace(/^\(\d+\)\s*-\s*/, '')) : '');
// Nom, sigle et couleur officiels de chaque groupe politique
function groupesPolitiques() {
  const map = {};
  for (const f of walk(path.join(TMP, 'organes'))) {
    const o = (readJSON(f, null) || {}).organe;
    if (!o || o.codeType !== 'GP') continue;
    map[o.uid] = { abr: o.libelleAbrev || o.libelleAbrege || o.uid, nom: o.libelle || '', couleur: /^#[0-9a-f]{6}$/i.test(o.couleurAssociee || '') ? o.couleurAssociee : '#8D949A' };
  }
  return map;
}
// Contacts publiés par l'Assemblée : e-mail, permanences avec leur téléphone, site et réseaux sociaux
function contacts(adresses) {
  const L = arr(adresses && adresses.adresse), txt = (v) => (typeof v === 'string' ? clean(v).replace(/[\s,]+$/, '') : '');
  const val = (type) => L.filter((x) => String(x.type) === type).map((x) => txt(x.valElec)).filter(Boolean);
  const compte = (type, re) => { const v = (val(type)[0] || '').replace(/^(https?:\/\/)?([\w-]+\.)*(x|twitter|facebook|instagram)\.com\//i, '').replace(/^x?@/i, '').replace(/^(?!profile\.php)([^?]*)\?.*$/, '$1').replace(/\/+$/, ''); return re.test(v) ? v : ''; };
  const mails = val('15').filter((m) => /^[\w.+'-]+@[\w.-]+\.\w+$/.test(m));
  const site = val('22')[0] || '';
  const c = {
    m: mails.find((m) => /@assemblee-nationale\.fr$/i.test(m)) || mails[0] || '',
    p: L.filter((x) => String(x.type) === '2').map((x) => ({
      a: [[txt(x.intitule)], [txt(x.numeroRue), txt(x.nomRue)], [txt(x.complementAdresse)], [txt(x.codePostal), txt(x.ville)]].map((g) => g.filter(Boolean).join(' ')).filter(Boolean).join(', '),
      t: L.filter((y) => String(y.type) === '11' && y.adresseDeRattachement === x.uid).map((y) => txt(y.valElec).replace(/\D/g, '')).filter((t) => /^0\d{9}$/.test(t)),
    })).filter((x) => x.a),
    w: /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/[\w./%-]*)?$/i.test(site) ? (/^https?:/i.test(site) ? site : 'http://' + site) : '',
    x: compte('24', /^\w{1,20}$/),
    f: compte('25', /^(profile\.php\?id=\d+|[\p{L}\p{N}_.%/-]+)$/u),
    i: compte('29', /^[\w.]+$/),
  };
  for (const k of Object.keys(c)) if (!c[k].length) delete c[k];
  return c;
}
function updateDeputes(orgs) {
  const files = walk(path.join(TMP, 'organes')).filter((f) => /[\\/]acteur[\\/]/.test(f) || /PA\d+\.json$/.test(f));
  const deputes = [];
  const groupes = groupesPolitiques();
  for (const f of files) {
    const a = (readJSON(f, null) || {}).acteur;
    if (!a) continue;
    const id = uidOf(a.uid);
    const ident = (a.etatCivil && a.etatCivil.ident) || {};
    const mandats = arr(a.mandats && a.mandats.mandat);
    const depute = mandats.find((m) => m.typeOrgane === 'ASSEMBLEE' && !m.dateFin);
    if (!depute) continue;
    const lieu = (depute.election && depute.election.lieu) || {};
    const gp = mandats.find((m) => m.typeOrgane === 'GP' && !m.dateFin);
    const gpRef = gp && gp.organes && uidOf(gp.organes.organeRef);
    const pos = POSITIONS.byActeur[id] || {};
    deputes.push({
      id,
      nom: clean(`${ident.prenom || ''} ${ident.nom || ''}`),
      civ: ident.civ || '',
      dep: String(lieu.numDepartement || ''),
      depNom: lieu.departement || '',
      circo: num(lieu.numCirco),
      groupe: (gpRef && orgs[gpRef]) || '',
      g: (gpRef && groupes[gpRef] && groupes[gpRef].abr) || '',
      place: num(depute.mandature && depute.mandature.placeHemicycle),
      tri: ident.alpha || ident.nom || '',
      ne: String((a.etatCivil && a.etatCivil.infoNaissance && a.etatCivil.infoNaissance.dateNais) || '').slice(0, 10),
      metier: metier(a.profession && a.profession.libelleCourant),
      c: contacts(a.adresses),
      v: POSITIONS.ids.map((_, i) => pos[i] || '-').join(''),
      fiche: `https://www.assemblee-nationale.fr/dyn/deputes/${id}`,
    });
  }
  if (!deputes.length) throw new Error('aucun député trouvé');
  deputes.sort((x, y) => x.dep.localeCompare(y.dep, 'fr', { numeric: true }) || x.circo - y.circo);
  const presents = new Set(deputes.map((d) => d.g));
  return { scrutins: POSITIONS.ids, groupes: Object.values(groupes).filter((g) => presents.has(g.abr)), deputes };
}

// ---------- programme principal ----------
async function main() {
  const prev = readJSON(OUT, {});
  const data = { updated: new Date().toISOString(), status: {}, an: prev.an || [], eu: prev.eu || [], news: prev.news || [], agenda: prev.agenda || [], petitions: prev.petitions || [] };
  const steps = [
    ['an', () => updateAN(prev.an)],
    ['eu', () => updateEU(prev.eu)],
    ['news', () => updateNews(prev.news)],
    ['agenda', () => updateAgenda()],
    ['petitions', () => updatePetitions()],
  ];
  for (const [key, run] of steps) {
    try { data[key] = await run(); data.status[key] = 'ok'; console.log(`${key} : ${data[key].length} éléments`); }
    catch (e) { data.status[key] = 'erreur'; console.warn(`${key} : données de la veille conservées (${e.message})`); }
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data, null, 1) + '\n');

  // Fichier séparé pour « Mon député » (chargé seulement quand on en a besoin)
  if (data.status.an === 'ok') {
    try {
      const dep = updateDeputes(loadOrganes());
      fs.writeFileSync(path.join(ROOT, 'data', 'deputes.json'), JSON.stringify({ updated: data.updated, ...dep }) + '\n');
      console.log(`deputes : ${dep.deputes.length} députés`);
    } catch (e) { console.warn('deputes : fichier de la veille conservé (' + e.message + ')'); }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
