// Surveille les sources d'Hémiclair.
//   node scripts/sante.mjs noter   : après la mise à jour, retient la dernière réussite de chaque source (data/robot.json)
//   node scripts/sante.mjs alerte  : échoue si une source ne marche plus depuis plus de 3 jours.
// GitHub envoie alors un e-mail au propriétaire du robot. Rien ne change pour les utilisateurs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = process.env.HEMICLAIR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const lire = (f) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return {}; } };
const JOUR = 86400000, PANNE = 3, SILENCE = 100; // 100 jours : plus long que la pause d'été
// Les pétitions ne sont pas affichées dans l'appli : elles ne sont pas surveillées.
const SOURCES = { an: "Votes de l'Assemblée nationale", eu: 'Votes du Parlement européen', news: 'Actualités (LCP)', agenda: "Agenda de l'Assemblée", deputes: 'Fiches des députés', justice: 'Condamnations par parti (casier-politique.fr)' };
const now = process.env.HEMICLAIR_DATE ? Date.parse(process.env.HEMICLAIR_DATE) : Date.now();
const jours = (iso) => Math.floor((now - Date.parse(iso)) / JOUR);
const data = lire('data.json'), vu = lire('robot.json').vu || {};

if (process.argv[2] === 'noter') {
  const ok = { justice: process.env.JUSTICE === 'success', deputes: lire('deputes.json').updated === data.updated };
  for (const k of ['an', 'eu', 'news', 'agenda']) ok[k] = (data.status || {})[k] === 'ok';
  // Source encore jamais vue : le compte à rebours part d'aujourd'hui
  for (const k of Object.keys(SOURCES)) if (ok[k] || !vu[k]) vu[k] = new Date(now).toISOString();
  fs.writeFileSync(path.join(DATA, 'robot.json'), JSON.stringify({ vu }, null, 1) + '\n');
  console.log(ok);
} else if (process.argv[2] === 'alerte') {
  const pb = [];
  for (const [k, nom] of Object.entries(SOURCES)) {
    if (!vu[k]) pb.push(`${nom} : aucun passage enregistré`);
    else if (jours(vu[k]) >= PANNE) pb.push(`${nom} : en panne depuis ${jours(vu[k])} jours`);
  }
  // Source qui répond, mais ne donne plus rien de neuf (exemple : nouvelle Assemblée après des législatives)
  for (const [k, fin] of [['an', ' Une nouvelle Assemblée a peut-être été élue : adresse des données à changer.'], ['eu', '']]) {
    const d = ((data[k] || [])[0] || {}).date;
    if (!d || jours(d) > SILENCE) pb.push(`${SOURCES[k]} : aucun nouveau vote depuis ${d ? jours(d) + ' jours' : 'toujours'}.${fin}`);
  }
  for (const m of pb) console.log(`::error title=Hémiclair::${m}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, pb.length ? '## À réparer\n' + pb.map((m) => `- ${m}\n`).join('') : 'Toutes les sources répondent.\n');
  if (pb.length) process.exit(1);
  console.log('Toutes les sources répondent.');
} else { console.error('noter ou alerte ?'); process.exit(2); }
