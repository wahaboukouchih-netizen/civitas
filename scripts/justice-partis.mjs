// Remplit data/justice-partis.json : nombre de condamnations par parti et par période, d'après
// les données ouvertes de casier-politique.fr (Raphaël Jolivet, licence CC BY-NC-SA 4.0).
// Uniquement des totaux : aucun nom, aucune date, aucune affaire, aucune peine n'est écrit dans le fichier.
// Les chiffres sont repris tels quels, sans tri, pour rester égaux à ceux de la source.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'justice-partis.json');
const DEPUIS = 2000, PAS = 5;
// Même ordre que le graphique de la source
const PARTIS = [['PCF', /^Parti communiste (français|de France)/], ['LFI', /France insoumise/], ['Écolos', /Écologistes|Verts/], ['PS', /^Parti socialiste/],
  ['Centre', /^(Mouvement démocrate|Union pour la démocratie|Renaissance|Union des démocrates et ind|Horizons|Les Centristes)/], ['LR', /^Les Républicains/], ['RN', /^Rassemblement national/], ['Autres', /./]];

const r = await fetch('https://casier-politique.fr/data/affaires.json', { headers: { 'User-Agent': 'Hemiclair/1.0' }, signal: AbortSignal.timeout(30000) });
if (!r.ok) throw new Error(`source : ${r.status}`);
const src = await r.json();
const fin = Math.floor((new Date().getFullYear() - DEPUIS) / PAS);
const partis = PARTIS.map(([nom]) => ({ nom, n: Array(fin + 1).fill(0), gens: new Set() })), tous = new Set();
let total = 0;
src.personnalites.forEach((p, i) => p.condamnations.forEach((c) => {
  if (!(c.annee >= DEPUIS)) return;
  const k = partis[PARTIS.findIndex(([, re]) => re.test(c.parti || 'Sans parti'))];
  k.n[Math.min(fin, Math.floor((c.annee - DEPUIS) / PAS))]++; k.gens.add(i); tous.add(i); total++;
}));
const avant = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')).total : 0;
if (total < 200 || total < avant * 0.8) throw new Error(`total suspect (${total}, avant ${avant}) : fichier inchangé`);
fs.writeFileSync(OUT, JSON.stringify({ maj: src.mise_a_jour, licence: src.licence, depuis: DEPUIS, pas: PAS, total, personnes: tous.size, partis: partis.map((p) => ({ nom: p.nom, n: p.n, personnes: p.gens.size })) }) + '\n');
console.log(`${total} condamnations, ${tous.size} personnes`);
