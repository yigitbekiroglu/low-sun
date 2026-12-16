// >>> ROUTES
// Des routes différentes d'un monde à l'autre, et d'un niveau à l'autre.
// 1) CHAUSSÉE : chaque monde a son revêtement (ton, âge, gravillons, joints de dalles, fissures colmatées, flaques, poussière ou sable
//    sur les bords) et ses marquages (couleurs, axe, tirets, lignes de rive, passages piétons, ligne d'arrêt, plots). Les réglages sont
//    lus ici et passés au shader de la route (sh_world.js) sous forme de constantes GLSL. Aucun motif en grille : tous les bruits sont
//    tournés (le bruit de valeur seul dessine des carrés), pas de rapiéçage rectangulaire.
// 2) TRACÉ DES NIVEAUX (?mode=carrefour&niveau=N) : chaque niveau a son approche (S, lacets, longue ligne droite, courbe qui cache le
//    carrefour), en courbure seulement. Tout le jeu (voitures, crash, scénarios) vit en coordonnées de route (s, d) : une courbure
//    ajoutée ne change rien à la physique tant qu'elle reste sous 0,0031 (au-delà, la voiture tire un peu vers l'extérieur). Le
//    carrefour lui-même reste droit (±70 m), les rues transversales ne sont donc pas déformées. Plus le soleil propre à un niveau, et
//    une circulation d'ambiance plus rapide et plus désordonnée.
import { MONDE } from './monde.js';

// ---------------------------------------------------------------------------------------------------------------------
// 1) Chaussée par monde. Valeurs neutres = la route d'origine.
// ---------------------------------------------------------------------------------------------------------------------
// ton : multiplie l'albédo ; age : grisaille de l'asphalte oxydé (0 neuf) ; agg : gravillons clairs ; serpents : fissures colmatées au
// bitume (traits noirs brillants) ; dalles : pas des joints transversaux de béton (0 = asphalte), biais : joints en biais (m par m),
// beton : part de béton ; ornieres : traces de roues sombres et huileuses ; flaques ; poussiere : couleur, quantité, largeur du bord
// gagné, côté (0 les deux, 1 droite), voile : film de poussière en traînées sur toute la chaussée ; mat : réduit le brillant.
// Marquages : axe 0 double jaune continu, 1 tirets blancs simples, 2 double blanc avec bande verte (route néerlandaise à 80),
// 3 large ligne jaune continue, 4 terre-plein peint (deux lignes jaunes, hachures en biais) ; cAxe, cVoie, cRive : couleurs ;
// tiret : [pas, longueur] des lignes de voie ; rive : 0 continue, 1 en tirets courts ; usure : 0 neuf, 1 très effacé ;
// zebre : 0 bandes, 1 bandes larges, 2 bandes bornées de deux lignes, 3 pointillés de vélo (blocs carrés sur l'axe de la rue = non :
// on garde des bandes) ; arret : ligne d'arrêt ; dents : dents de requin (cédez-le-passage) devant le carrefour ; plots : plots
// rétroréfléchissants ; vibrante : bande rugueuse sur la rive.
const NEUTRE = {
  ton: [1, 1, 1], age: 0, agg: 0, serpents: 0, dalles: 0, biais: 0, beton: 0, cBeton: [0.20, 0.195, 0.185], ornieres: 0, flaques: 0,
  poussiere: [0.5, 0.45, 0.38], pq: 0, pl: 0.8, pcote: 0, voile: 0, mat: 0,
  axe: 0, cAxe: [0.50, 0.33, 0.045], cVoie: [0.50, 0.49, 0.46], cRive: [0.50, 0.49, 0.46], tiret: [12, 3], rive: 0, usure: 0.5,
  zebre: 0, arret: 1, dents: 0, plots: 1, vibrante: 0,
  // >>> SOL détail de surface (sh_world.js) : huile (taches d'huile et gouttes au milieu des files, plus près des carrefours et du point
  // du niveau), fissures (faïençage dans les traces de roues), joints (fissures longues le long des lignes de voie et du bord),
  // gomme (traces de freinage avant les lignes d'arrêt et le point du niveau), regards (avaloirs et regards près des bordures, salissure
  // du caniveau), rails (voies ferrées qui traversent la chaussée, en biais), miroir (les flaques reflètent davantage), cHuile (teinte).
  huile: 0, fissures: 0, joints: 0, gomme: 0, regards: 0, rails: 0, miroir: 0, cHuile: [0.020, 0.019, 0.018],
  // <<< SOL
};
export const ROUTES = {
  // LOW SUN COAST : boulevard de bord de mer, asphalte délavé par le soleil et le sel, sable qui déborde côté plage,
  // fissures colmatées, double jaune fané, plots, passages piétons en bandes larges
  cote: { ton: [1.06, 1.0, 0.93], age: 0.55, agg: 0.35, serpents: 0.75, ornieres: 0.25, huile: 0.30, fissures: 0.30, joints: 0.4, gomme: 0.35, /* SOL */ poussiere: [0.62, 0.52, 0.40], pq: 0.95, pl: 1.4, pcote: 1, voile: 0.10,
    usure: 0.55, axe: 1, cAxe: [0.50, 0.49, 0.46], zebre: 1 },
  // NEON BAY : asphalte noir presque neuf, flaques dans les ornières, terre-plein peint hachuré, peinture fraîche et brillante
  neon: { huile: 0.45, fissures: 0.15, joints: 0.3, gomme: 0.35, miroir: 1, cHuile: [0.012, 0.012, 0.016], /* SOL */ ton: [0.92, 0.94, 1.0], age: 0.0, agg: 0.15, serpents: 0.2, ornieres: 0.55, flaques: 0.75, axe: 4, cAxe: [0.55, 0.38, 0.05], usure: 0.12,
    tiret: [9, 3], zebre: 2, poussiere: [0.10, 0.10, 0.11], pq: 0.0 },
  // IRON DOCKS : chaussée en dalles de béton (joints en biais, épaufrures), huile et rouille dans les traces des camions,
  // tout le marquage en jaune industriel très usé, pas de plots
  port: { huile: 0.85, fissures: 0.45, joints: 0.7, gomme: 0.8, regards: 1, rails: 1, cHuile: [0.022, 0.018, 0.014], /* SOL */ ton: [1.0, 0.98, 0.95], beton: 0.85, cBeton: [0.155, 0.150, 0.142], dalles: 6.5, biais: 0.12, ornieres: 0.9, flaques: 0.35, agg: 0.2,
    axe: 3, cAxe: [0.52, 0.40, 0.06], cVoie: [0.50, 0.40, 0.08], cRive: [0.50, 0.40, 0.08], tiret: [8, 4], usure: 0.8, plots: 0, zebre: 0,
    poussiere: [0.24, 0.22, 0.20], pq: 0.5, pl: 0.9 },
  // RED MESA : enrobé cuit par le soleil, gravillons rougis, sable rouge soufflé sur les deux bords et en voile, double jaune
  // farineux, bande rugueuse sur la rive, plots
  canyon: { huile: 0.25, fissures: 0.85, joints: 0.9, gomme: 0.55, regards: 0, cHuile: [0.030, 0.022, 0.018], /* SOL */ ton: [1.10, 0.97, 0.88], age: 0.75, agg: 0.8, serpents: 0.45, ornieres: 0.2, poussiere: [0.62, 0.36, 0.22], pq: 1.0, pl: 1.6, voile: 0.35, mat: 0.3,
    usure: 0.7, cAxe: [0.55, 0.40, 0.12], cRive: [0.52, 0.48, 0.42], vibrante: 1, zebre: 0 },
};
export const RT = Object.assign({}, NEUTRE, ROUTES[MONDE.id] || {});

const f = (x) => { const t = (+x).toFixed(4); return t.includes('.') ? t : t + '.0'; };
const v3 = (a) => `vec3(${f(a[0])}, ${f(a[1])}, ${f(a[2])})`;
// constantes GLSL du monde, à poser en tête du shader de la route
export function glslRoutes() {
  const R = RT;
  return `
// >>> ROUTES réglages de la chaussée de ce monde (src/routes.js)
const vec3 R_TON = ${v3(R.ton)};
const float R_AGE = ${f(R.age)}, R_AGG = ${f(R.agg)}, R_SERP = ${f(R.serpents)}, R_DALLE = ${f(R.dalles)}, R_BIAIS = ${f(R.biais)}, R_BETON = ${f(R.beton)};
const vec3 R_CBETON = ${v3(R.cBeton)}, R_CPOUS = ${v3(R.poussiere)};
const float R_ORN = ${f(R.ornieres)}, R_FLAQ = ${f(R.flaques)}, R_PQ = ${f(R.pq)}, R_PL = ${f(R.pl)}, R_PCOTE = ${f(R.pcote)}, R_VOILE = ${f(R.voile)}, R_MAT = ${f(R.mat)};
const int R_AXE = ${R.axe | 0}, R_RIVE = ${R.rive | 0}, R_ZEB = ${R.zebre | 0};
const vec3 R_CAXE = ${v3(R.cAxe)}, R_CVOIE = ${v3(R.cVoie)}, R_CRIVE = ${v3(R.cRive)};
const float R_TPAS = ${f(R.tiret[0])}, R_TLON = ${f(R.tiret[1])}, R_USURE = ${f(R.usure)}, R_ARRET = ${f(R.arret)}, R_DENTS = ${f(R.dents)}, R_PLOTS = ${f(R.plots)}, R_VIBR = ${f(R.vibrante)};
const float R_JCT = ${f(MONDE.JCT)};
// >>> SOL détail de surface
const float D_HUILE = ${f(R.huile)}, D_FISS = ${f(R.fissures)}, D_JOINT = ${f(R.joints)}, D_GOMME = ${f(R.gomme)}, D_REGARD = ${f(R.regards)}, D_RAILS = ${f(R.rails)}, D_MIROIR = ${f(R.miroir)};
const vec3 D_CHUILE = ${v3(R.cHuile)};
// <<< SOL
const float R_NIVS = ${f(NIVR ? NIVR.S : -1e6)};      // point du niveau (s), ou très loin
const int R_NIVM = ${NIVR ? NIVR.marque | 0 : 0};      // marquage propre au niveau
// bruit sans grille : deux bruits de valeur tournés, et un fbm tourné à chaque octave
const mat2 R_G1 = mat2(0.80, 0.60, -0.60, 0.80), R_G2 = mat2(0.91, -0.41, 0.41, 0.91);
float rnz(vec2 p){ return 0.5 * (vnoise(R_G1 * p) + vnoise(R_G2 * p + vec2(5.3, 1.7))); }
float rfbm(vec2 p){ float a = 0.5, t = 0.0; for (int i = 0; i < 4; i++) { t += a * vnoise(p); p = R_G1 * p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return t / 0.9375; }
// <<< ROUTES
`;
}

// ---------------------------------------------------------------------------------------------------------------------
// 2) Niveaux : où (j, milieu de bloc), quel monde, quelle approche, quel soleil, quelle circulation.
// ---------------------------------------------------------------------------------------------------------------------
// courbes : lobes de courbure [u = distance avant le point du niveau (m, négatif = après), demi-longueur (m), courbure (1/m)].
// La somme des k × demi-longueur avant le point est nulle : le cap au carrefour est celui d'avant l'approche.
// tracer : 0 garde le tracé du monde, 1 l'efface sur toute l'approche (on ne roule que sur les lobes du niveau).
// marque : 1 damier jaune en biais dans le carrefour (bouche-carrefour), 2 marquage provisoire jaune de chantier,
// 3 double ligne continue renforcée + bandes rugueuses (route de digue), 4 dents de requin à l'entrée de l'anneau.
// soleil : [azimut, hauteur] en degrés, à la place de celui du monde. depart : celui du niveau (niveaux.js), pour placer la fenêtre.
export const NIV_ROUTES = {
  1: { depart: 430, monde: 'cote', j: 2, tracer: 0, courbes: [], marque: 1 },                                          // RUSH HOUR : la grande courbe de la côte
  2: { depart: 430, monde: 'port', j: 2, mi: 1, tracer: 1, courbes: [[330, 80, -0.0046], [170, 80, 0.0046]], marque: 0 },      // GATE QUEUE : chicane entre les conteneurs
  3: { depart: 470, monde: 'canyon', j: 2, mi: 1, tracer: 1, courbes: [[400, 70, 0.0045], [255, 70, -0.0045]], marque: 0 },     // BRIDGE JAM : S, puis 200 m droits sur le pont
  4: { depart: 400, monde: 'cote', j: 3, tracer: 1, courbes: [[350, 70, 0.0042], [210, 70, -0.0042], [-150, 70, 0.0025]], marque: 2, soleil: [205, 34] },   // WORK ZONE : longue ligne droite vers le chantier, plein jour
  5: { depart: 420, monde: 'port', j: 3, tracer: 1, courbes: [[320, 110, 0.0030], [150, 70, -0.0047]], marque: 4 },           // DOCKSIDE RING : courbe qui ouvre l'anneau
  6: { depart: 400, monde: 'neon', j: 2, tracer: 1, courbes: [[300, 95, -0.0034], [150, 60, 0.0054]], marque: 1 },              // NIGHT LINE : grande courbe sous la voie rapide
  7: { depart: 520, monde: 'canyon', j: 3, tracer: 1, courbes: [[300, 40, 0.0055], [190, 70, -0.0055], [95, 30, 0.0055], [-115, 55, 0.0048]], marque: 0, soleil: [115, 38] },   // SWITCHBACK T : lacets, puis la route casse après le T
  8: { depart: 540, monde: 'neon', j: 5, tracer: 1, courbes: [], marque: 3, soleil: [292, 5] },                        // NIGHT CONVOY : avenue toute droite, soleil couchant
};
// circulation d'ambiance des niveaux : vitesses multipliées, part de chauffards (bien plus vite) et de conducteurs qui louvoient
export const TRAFIC_NIV = { vit: 1.3, fous: 0.16, vFou: [1.45, 1.75], louvoie: 0.22, amp: [0.25, 0.6] };

// une circulation plus vive : chaque voiture d'ambiance d'un niveau passe par chahut() (tirage propre, pour ne pas décaler les tirages
// du niveau) ; vitesse multipliée et dispersée, quelques chauffards, quelques conducteurs qui louvoient dans leur voie (c.zig)
let graine = 0x2f6b1d;
const rr = () => { graine = (graine + 0x6D2B79F5) | 0; let t = Math.imul(graine ^ (graine >>> 15), 1 | graine); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export function chahut(c, louvoyer = true) {
  const T = TRAFIC_NIV;
  let v = c.v * T.vit * (0.82 + rr() * 0.36);
  if (rr() < T.fous) v *= T.vFou[0] + rr() * (T.vFou[1] - T.vFou[0]);
  c.v = c.cur = Math.min(v, c.cross ? 24 : 42);
  if (louvoyer && rr() < T.louvoie) { c.zig = (T.amp[0] + rr() * (T.amp[1] - T.amp[0])) * (rr() < 0.5 ? -1 : 1); c.zw = 0.025 + rr() * 0.05; c.zp = rr() * 6.28; c.d0 = c.d; }
  return c;
}

const Q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams('');
const nQ = parseInt(Q.get('niveau'), 10);
const NR = Q.get('mode') === 'carrefour' && NIV_ROUTES[nQ] && NIV_ROUTES[nQ].monde === MONDE.id ? NIV_ROUTES[nQ] : null;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// le niveau en cours (ou null) : point S, approche, départ (lu par niveaux.js pour placer la fenêtre)
export const NIVR = NR ? Object.assign({ n: nQ, S: NR.j * MONDE.JCT + (NR.mi ? MONDE.JCT / 2 : 0) }, NR) : null;
// soleil du niveau : world.js lit MONDE.sun à son chargement, ce module est chargé avant (sh_world.js l'importe)
if (NIVR && NIVR.soleil) MONDE.sun = NIVR.soleil.slice();

// courbure de la route pendant un niveau : celle du monde (effacée sur l'approche si tracer), plus les lobes du niveau
const bosse = (x, hl) => 1 - smooth(hl * 0.5, hl, Math.abs(x));
export function courbeNiveau(s, k0) {
  if (!NIVR) return k0;
  const u = NIVR.S - s, dep = NIVR.depart || 560;
  // fenêtre de l'approche : de 120 m avant le départ jusqu'à 250 m après le point
  const m = NIVR.tracer ? smooth(-(dep + 160), -(dep + 60), -u) * (1 - smooth(170, 260, -u)) : 0;
  let k = k0 * (1 - m);
  for (const [uc, hl, kk] of NIVR.courbes) k += kk * bosse(u - uc, hl);
  // le carrefour reste droit, comme les autres carrefours du monde
  const jd = Math.abs(s - Math.round(s / MONDE.JCT) * MONDE.JCT);
  if (NIVR.courbes.length) k = k0 * (1 - m) + (k - k0 * (1 - m)) * smooth(60, 85, jd);
  return k;
}
// <<< ROUTES
