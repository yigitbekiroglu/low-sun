import { Wake } from './wake.js';
// Low Sun : boucle de jeu, rendu, commandes.
import { Stunts, dashboard } from './pilotage.js';
import { Program, beginPrograms, finishPrograms, makeTexture, makeTarget, freeTarget, perspective, viewFromBasis, mul4, v3 } from './glx.js';
import { PHONE_AA } from './sh_common.js';
import { STRIP_VS, ROAD_FS, RIGHT_FS, LEFT_FS, OCEAN_VS, OCEAN_FS, SKY_VS, SKY_FS } from './sh_world.js';
import { BOX_VS, BOX_FS, PALM_VS, PALM_FS, PEOPLE_VS, PEOPLE_FS, CARD_VS, CARD_FS, BIRD_VS, BIRD_FS } from './sh_objects.js';
import { CAR_VS, CAR_FS } from './sh_car.js';
// >>> ENGINS
import { ENGIN_FS } from './sh_engin.js';
import { ENGINS, NUM, echelle, gabarit, GAB_ECH } from './engins.js';      // DEMAIN-VOITURES : gabarit, GAB_ECH
import { cagePose } from './cage.js';      // CAGE engins
import { GX } from './sh_mondes.js';
// <<< ENGINS
import { FS_VS, DOWN_FS, COMPOSITE_FS, FINAL_FS, AO_FS } from './sh_post.js';      // RÉALISME AO_FS
import { rearLights } from './bodywork.js';
import { World, CAR_PAINTS, mulberry32, JCT } from './world.js';
import { boxMesh, cubeMesh, palmMesh } from './meshes.js';
import { visible, visibleTrees, reflectedBoxes, REFLECTION_MARGIN } from './visibility.js';
import { Sound } from './audio.js';
// >>> MAILLAGE
import { CarMesh } from './carmesh.js';
// <<< MAILLAGE
// >>> POINTS
import { Score } from './score.js';
// <<< POINTS
// >>> PARTIE écran de fin rapide, profil et records (src/partie.js)
import { Partie } from './partie.js';
// <<< PARTIE
// >>> PIETONS
import { Pietons3d, PORTEE } from './pietons3d.js';
// <<< PIETONS
// >>> CRASH mode crash
import { Crash } from './crash.js';
// <<< CRASH
// >>> CASSE rouler partout, tout casser
import { Sunlight } from './sunlight.js';
import { Scenery } from './scenery.js';
import { Casse } from './casse.js';
// <<< CASSE
// >>> MONDES choix du monde (?monde=, touche N, bouton Vue de la manette, bouton à l'écran)
import { MONDE, MONDES, changerMonde, allerMonde, ORIGINAL } from './monde.js';
// <<< MONDES
// >>> NIVEAUX carrefours de crash (?mode=carrefour&niveau=N, touche J)
import { Niveaux, VIT_COMPTE } from './niveaux.js';
import { installerLibre, logo } from './ui_libre.js';      // UI-LIBRE écrans de la conduite libre dans le style des carrefours
// <<< NIVEAUX

const Q = new URLSearchParams(location.search);
if (Q.get('hud') === '0') document.documentElement.classList.add('no-hud');
const num = (k, d) => (Q.has(k) && !Number.isNaN(parseFloat(Q.get(k))) ? parseFloat(Q.get(k)) : d);
const CAP = Q.has('cap');
const TAKE = CAP && Q.get('filmTake') === '1';
const isTouch = matchMedia('(pointer: coarse)').matches;
const QUAL = Q.get('q') === 'low' ? 0 : Q.get('q') === 'high' ? 1 : (isTouch ? 0 : 1);
const AO_ON = QUAL > 0 && num('ao', 1) > 0;
window.__qual = QUAL;
const autoDrive = !Q.has('bot') && !Q.has('crashbot') && (!Q.has('mode') || (Q.get('mode') === 'crash' && Q.get('demo') === '1'))
  && (Q.get('demo') === '1' || (!CAP && !Q.has('demo') && !Q.has('orbit')));
const canvas = document.getElementById('c');
const hint = document.getElementById('hint');
const errBox = document.getElementById('err');
const fail = (msg) => { errBox.textContent = msg; errBox.style.display = 'block'; console.error(msg); };

errBox.dataset.stage = 'WebGL 2';
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: CAP });
if (!gl) { fail('WebGL 2 is unavailable. Please enable hardware acceleration.'); throw new Error('no webgl2'); }
let lost = false;
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  lost = true;
  window.game?.sound.suspend();
});
canvas.addEventListener('webglcontextrestored', () => location.reload());

let LDR = Q.has('ldr') || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
const hdrFmt = () => (LDR
  ? { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE }
  : { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT });
if (!LDR) { const t = makeTarget(gl, 4, 4, hdrFmt(), true); if (!t.ok) LDR = true; freeTarget(gl, t); }
const ldrFmt = { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
beginPrograms(gl);
// Envoyer d'abord les deux programmes les plus lourds pendant la création du monde.
const P = {};
P.car = new Program(gl, CAR_VS, CAR_FS, 'voiture');
P.engin = new Program(gl, CAR_VS, ENGIN_FS, 'engin');

// --- monde et textures de données ---
errBox.dataset.stage = 'World and controls';
const world = new World();
// Sur la côte, le départ de la démo cadre les deux voitures dans le
// premier plan au ras du sol, avec l'approche à vitesse normale.
world.p.s = num('s0', autoDrive && MONDE.id === 'cote' ? 558 : 40);
world.p.d = num('d0', 1.95);
world.cruise = num('cruise', 21);
world.p.v = world.cruise;
const sound = new Sound();
// >>> CRASH
const crash = new Crash({ gl, world, sound, Q });
// >>> POINTS
const score = new Score({ crash, hud: Q.get('hud') !== '0' });
// <<< POINTS
// >>> SONS le son connaît la circulation (souffle des voitures croisées) ; l'IA de bord commente, avec sous-titres
sound.world = world;
sound.voixOn = Q.get('voix') !== '0';
let remisesVues = 0;
const subBox = document.getElementById('sub');
let subTimer = 0;
sound.onSub = (texte, duree) => {
  if (!subBox || Q.get('hud') === '0') return;
  subBox.innerHTML = '<b>Murphy</b>'; subBox.appendChild(document.createTextNode(texte));
  subBox.classList.add('on'); clearTimeout(subTimer); subTimer = setTimeout(() => subBox.classList.remove('on'), duree * 1000);
};
score.onEvent = (e) => { if (e) sound.say(e, e !== 'choc_leger'); };
// >>> POINTS fin de partie : on repart de zéro ailleurs sur la carte (le fondu au noir cache le saut) ; classement avec L ou en touchant le score
score.onFin = () => {
  if (world.scenario) return;
  const k = 1 + Math.floor(Math.random() * 14), ou = [-640, -330, 130, 470][Math.floor(Math.random() * 4)];
  const s = k * JCT + ou;
  world.p.s = s < 40 ? s + JCT : s; world.p.d = ORIGINAL || Math.random() < 0.5 ? 1.95 : 5.45;
  if (crash.pb) { crash.pb.s = world.p.s; crash.pb.d = world.p.d; }
  world.restartTraffic();
  cam.d = world.p.d;
};
{
  const sb = document.getElementById('score'), tb = document.getElementById('top');
  if (sb) sb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); score.classement(); });
  if (tb) tb.addEventListener('pointerdown', (e) => { if (e.target.closest('ol, .n')) { e.stopPropagation(); return; } e.preventDefault(); e.stopPropagation(); score.classement(false); });
  addEventListener('keydown', (e) => { if ((e.key === 'l' || e.key === 'L') && !e.repeat) score.classement(); });
}
// <<< POINTS
// >>> PARTIE fin de partie : RESTART = nouvelle course (newRace), CHANGE WORLD = écran de choix, PROFILE = records ; ?runover=0 garde l'ancien décompte
const partie = Q.get('runover') === '0' ? null : new Partie({ score, crash, world, sound, MONDE, MONDES, isTouch: matchMedia('(pointer: coarse)').matches,
  restart: () => newRace(), changerMonde: () => selecteur.ouvrir(), classement: () => score.classement(true) });
if (partie && !CAP) {
  const R0 = partie.p.reglages;
  if (R0.muet) sound.setMuted(true);
  if (Number.isFinite(R0.radio)) sound.radioI = (R0.radio + 1) % 1000;      // on reprend au morceau suivant
}
window.partie = partie;
// <<< PARTIE
// >>> NIVEAUX
const niveau = new Niveaux({ world, crash, score, sound, partie, Q, CAP, isTouch: matchMedia('(pointer: coarse)').matches });
crash.onRemise = () => niveau.remise();
window.niveau = niveau;
installerLibre();      // UI-LIBRE
// <<< NIVEAUX
// radio de bord : titre affiché quelques secondes, bouton ou touche R pour changer de morceau
sound.radioOn = Q.get('radio') !== '0';
const radioBox = document.getElementById('radio'), radioBtn = document.getElementById('radiobtn');
let radioTimer = 0;
sound.onRadio = (titre, station) => {
  if (!radioBox || Q.get('hud') === '0') return;
  radioBox.innerHTML = '<span></span><b></b>'; radioBox.firstChild.textContent = station; radioBox.lastChild.textContent = titre;
  radioBox.classList.add('on'); clearTimeout(radioTimer); radioTimer = setTimeout(() => radioBox.classList.remove('on'), 5000);
};
if (radioBtn) {
  if (!sound.radioOn || Q.get('hud') === '0') radioBtn.style.display = 'none';
  radioBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); sound.start(); sound.radioSuivant(); });
}
// <<< SONS
// <<< CRASH
{
  const nd = new Uint8Array(256 * 256 * 4), r = mulberry32(12345);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.floor(r() * 256);
  var noiseTex = makeTexture(gl, 256, 256, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, wrap: gl.REPEAT, data: nd, mips: true });
  var palmTex = makeTexture(gl, 1024, 2, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.NEAREST, data: world.palmTable });
}
// Deux cartes partagées, avec un pixel neutre si le transfert est
// interrompu. Le matériau est utilisable avant la fin du téléchargement.
function surfaceMap(file, size, unit) {
  const fmt={internal:gl.RGBA8,format:gl.RGBA,type:gl.UNSIGNED_BYTE,wrap:gl.REPEAT};
  const map={texture:makeTexture(gl,1,1,{...fmt,data:new Uint8Array([128,128,128,128])})};
  map.ready=fetch('decor/'+file).then(async response=>{
    if(!response.ok) throw Error('Carte indisponible '+file);
    const data=new Uint8Array(await response.arrayBuffer());
    if(data.length!==size*size*4) throw Error('Carte incomplète '+file);
    if(lost)return;
    gl.activeTexture(gl.TEXTURE0+unit);
    const fallback=map.texture;
    map.texture=makeTexture(gl,size,size,{...fmt,data,mips:true});
    gl.deleteTexture(fallback);
    gl.activeTexture(gl.TEXTURE0);
  }).catch(e=>console.warn(e.message));
  return map;
}
const grain=surfaceMap('grain.bin',512,8);
const relief=surfaceMap('relief.bin',384,9);
// >>> CASSE
const casse = new Casse({ gl, world, crash, score, sound, palmTex });
// <<< CASSE

// --- programmes ---
{
  P.road = new Program(gl, STRIP_VS, ROAD_FS, 'route');
  P.right = new Program(gl, STRIP_VS, RIGHT_FS, 'plage');
  P.left = new Program(gl, STRIP_VS, LEFT_FS, 'ville');
  P.ocean = new Program(gl, OCEAN_VS, OCEAN_FS, 'mer');
  P.sky = new Program(gl, SKY_VS, SKY_FS, 'ciel');
  P.box = new Program(gl, BOX_VS, BOX_FS, 'boites');
  P.palm = new Program(gl, PALM_VS, PALM_FS, 'palmiers');
  P.people = new Program(gl, PEOPLE_VS, PEOPLE_FS, 'passants');
  P.card = new Program(gl, CARD_VS, CARD_FS, 'ombres');
  if (!MONDE.nuit && MONDE.oiseaux !== 0) P.bird = new Program(gl, BIRD_VS, BIRD_FS, 'mouettes');
  P.down = new Program(gl, FS_VS, DOWN_FS, 'halo-reduction');
  P.comp = new Program(gl, FS_VS, COMPOSITE_FS, 'composition');
  P.final = new Program(gl, FS_VS, FINAL_FS, 'final');
  if (AO_ON) P.ao = new Program(gl, FS_VS, AO_FS, 'occlusion');
}
// Le téléchargement des maillages et le travail du pilote graphique se chevauchent.
const wake = new Wake(gl, QUAL);
const scenery = new Scenery(gl,isTouch);
const sunlight=new Sunlight(gl,isTouch);
casse.scenery = scenery;
const sceneryReady = scenery.load().catch(e=>console.warn(e.message));
const heroMesh = new CarMesh(gl, isTouch ? 512 : 1024);
const meshReady = Q.get('mesh') === '0' ? null : heroMesh.load('car/coupe.glb').then(() => { window.__mesh = heroMesh.tris; }).catch(e => console.warn(String(e)));
const pietons = new Pietons3d(gl, isTouch && !QUAL && !CAP);
const peopleReady = Q.get('pietons') === '0' ? null : pietons.load().catch(e => console.warn(String(e)));

// --- géométrie ---
const F = Float32Array.BYTES_PER_ELEMENT;
const mkVao = (fn) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); fn(); gl.bindVertexArray(null); return v; };
const attr = (loc, size, stride, off, div = 0) => {
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
  gl.vertexAttribDivisor(loc, div);
};
const staticBuf = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
const dynBuf = (bytes) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW); return b; };

// Le sol physique commence seulement 96 m derrière le joueur. Lorsque la
// caméra se retourne, une bande à résolution décroissante ferme l'horizon.
// Aucune case de trafic, de mobilier ou de collision supplémentaire.
const historyRows = isTouch ? 18 : 30;
const strips = {};
for (const [name, arr, k] of [['road', world.roadV, 2], ['right', world.rightV, world.rightK], ['left', world.leftV, world.leftK]]) {
  const prefix=historyRows*k*6, full=new Float32Array(arr.length+prefix);
  const idx = World.stripIndices(world.ROWS+historyRows, k);
  let vb;
  const va = mkVao(() => {
    vb = dynBuf(full.byteLength);
    attr(0, 3, 6 * F, 0); attr(1, 3, 6 * F, 3 * F);
    staticBuf(gl.ELEMENT_ARRAY_BUFFER, idx);
  });
  strips[name] = { va, vb, arr, prefix, k, full, n: idx.length };
}
// La vue auxiliaire reçoit uniquement les sommets du prolongement.
// rangee réutilise le profil de la montagne, y compris la gorge du pont.
const rearView = {
  road:world.road, _a:{}, rightK:world.rightK, leftK:world.leftK,
  roadV:strips.road.full,rightV:strips.right.full,leftV:strips.left.full
};
const groundKeys=['road','right','left'];
function uploadGround(){
  const {origin,sStart}=world;
  for(let r=0;r<historyRows;r++){
    const a=(historyRows-r)/historyRows;
    const s=sStart-(112*a+702*a*a*a);
    if(MONDE.id==='canyon'){
      world.rangee.call(rearView,r,s,origin.x,origin.z);
      continue;
    }
    // Sur le littoral le profil de la chaussée reste identique.
    const p=world.road.at(s,rearView._a), sn=Math.sin(p.th), cs=Math.cos(p.th);
    for(const name of groundKeys){
      const {arr,full,k}=strips[name];
      for(let j=0;j<k;j++){
        const t=j*6, i=r*k*6+t, d=arr[t+4];
        const limit=p.k*d>.85?.85/p.k:d;
        full[i]=p.x-origin.x+cs*limit; full[i+1]=arr[t+1]; full[i+2]=p.z-origin.z-sn*limit;
        full[i+3]=s; full[i+4]=d; full[i+5]=p.th;
      }
    }
  }
  for(const name of groundKeys){
    const {vb,full,arr,prefix}=strips[name];
    full.set(arr,prefix);
    put(vb,full);
  }
}
const inst = {};
{
  const m = boxMesh();
  const vertex = staticBuf(gl.ARRAY_BUFFER, m.v);
  const index = staticBuf(gl.ELEMENT_ARRAY_BUFFER, m.idx);
  const boxes = () => {
    let ib;
    const va = mkVao(() => {
      gl.bindBuffer(gl.ARRAY_BUFFER, vertex);
      attr(0, 3, 6 * F, 0); attr(1, 3, 6 * F, 3 * F);
      ib = dynBuf(16 * F);
      for (let i = 0; i < 4; i++) attr(2 + i, 4, 16 * F, i * 4 * F, 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    });
    return { va, ib, n: m.idx.length };
  };
  inst.box = boxes();
  inst.carbox = boxes();
  inst.carboxAll = boxes();
  inst.reflection = Array.from({ length: 6 }, boxes);
}
{
  const m = palmMesh();
  let ib;
  const va = mkVao(() => {
    staticBuf(gl.ARRAY_BUFFER, m.v);
    attr(0, 3, 9 * F, 0); attr(1, 3, 9 * F, 3 * F); attr(2, 2, 9 * F, 6 * F); attr(3, 1, 9 * F, 8 * F);
    ib = dynBuf(world.palms.byteLength);
    attr(4, 4, 8 * F, 0, 1); attr(5, 4, 8 * F, 4 * F, 1);
    staticBuf(gl.ELEMENT_ARRAY_BUFFER, m.idx);
  });
  inst.palm = { va, ib, n: m.idx.length, trunk: m.nTronc };
}
{
  let ib;
  const va = mkVao(() => {
    staticBuf(gl.ARRAY_BUFFER, new Float32Array([-1, 0, 1, 0, 1, 1, -1, 1]));
    attr(0, 2, 2 * F, 0);
    ib = dynBuf(world.people.byteLength);
    attr(1, 4, 8 * F, 0, 1); attr(2, 4, 8 * F, 4 * F, 1);
  });
  inst.people = { va, ib };
}
{
  let ib;
  const va = mkVao(() => {
    staticBuf(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]));
    attr(0, 2, 2 * F, 0);
    ib = dynBuf(world.cards.byteLength);
    attr(1, 4, 8 * F, 0, 1); attr(2, 4, 8 * F, 4 * F, 1);
  });
  inst.card = { va, ib };
}
const carMesh = cubeMesh();
const carVao = mkVao(() => { staticBuf(gl.ARRAY_BUFFER, carMesh.v); attr(0, 3, 3 * F, 0); staticBuf(gl.ELEMENT_ARRAY_BUFFER, carMesh.idx); });
const birdVao = mkVao(() => { staticBuf(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1])); attr(0, 2, 2 * F, 0); });
const oceanVao = mkVao(() => { staticBuf(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1])); attr(0, 2, 2 * F, 0); });
const emptyVao = gl.createVertexArray();

// On redéclare chaque tampon au lieu de l'écraser : le GPU n'a pas à attendre l'image en cours.
const put = (buf, arr, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW, 0, n === undefined ? arr.length : Math.max(n, 8)); };
const treeScratch = new Float32Array(world.palms.length);
const boxScratch = new Float32Array(world.boxes.length);
let sceneryVersion = 0;
function uploadBoxes() {
  const data = scenery.rebuild(world, casse);
  inst.box.count = scenery.ready ? scenery.n : world.nBoxes;
  put(inst.box.ib, data, inst.box.count * 16);
  sceneryVersion++;
}
function reflectionBoxes(face) {
  const group = inst.reflection[face], p = ENV.pos;
  if (group.version !== sceneryVersion || Math.abs(p[0]-group.x) > REFLECTION_MARGIN ||
      Math.abs(p[1]-group.y) > REFLECTION_MARGIN || Math.abs(p[2]-group.z) > REFLECTION_MARGIN) {
    group.version = sceneryVersion;
    group.x = p[0]; group.y = p[1]; group.z = p[2];
    group.count = reflectedBoxes(face, p, world.boxes, world.nBoxes, boxScratch);
    if (group.count) put(group.ib, boxScratch, group.count * 16);
  }
  return group;
}
function uploadWorld(quoi = 'tout') {
  if (quoi === 'tout') {
    uploadGround();
    uploadBoxes();
  }
  put(inst.people.ib, world.people, world.nPeople * 8);
  put(inst.card.ib, world.cards, world.nCards * 8);
}

// --- cibles de rendu et résolution ---
const SCALES = [1, 0.85, 0.72, 0.6, 0.5];
const fixedScale = num('scale', 0);
const stunt = new Stunts(score);
const showDash = dashboard(Q.get('hud') !== '0', isTouch);
// Même finesse de départ sur téléphone et sur ordinateur. La résolution
// reste ajustable si plusieurs images consécutives sont trop coûteuses.
let scaleIdx = 1;
const T = { scene: null, ldr: null, down: [] };
// Les quatre niveaux sont lus directement par la composition, sans pyramide montante.
const NB = 4;
function allocTargets(retry = false) {
  const sc = fixedScale > 0 ? fixedScale : SCALES[scaleIdx];
  const w = Math.max(64, Math.round(canvas.width * sc / 2) * 2), h = Math.max(64, Math.round(canvas.height * sc / 2) * 2);
  if (!retry && T.scene?.w === w && T.scene.h === h) return;
  freeTarget(gl, T.scene); freeTarget(gl, T.ldr);
  T.down.forEach(t => freeTarget(gl, t));
  freeTarget(gl, T.ao);
  T.scene = makeTarget(gl, w, h, hdrFmt(), 'tex');      // PROFONDEUR : la profondeur est lue par le flou de mise au point
  T.ldr = makeTarget(gl, w, h, ldrFmt);
  if (AO_ON) T.ao = makeTarget(gl, Math.max(2, w >> 1), Math.max(2, h >> 1), ldrFmt);
  T.down = [];
  let bw = w, bh = h;
  for (let i = 0; i < NB; i++) {
    bw = Math.max(4, bw >> 1); bh = Math.max(4, bh >> 1);
    T.down.push(makeTarget(gl, bw, bh, hdrFmt()));
  }
  if (!T.scene.ok || !T.ldr.ok || (AO_ON && !T.ao.ok) || T.down.some(t => !t.ok)) {
    if (gl.isContextLost()) return;
    // Le test HDR 4 × 4 peut réussir sans que le tampon pleine taille tienne.
    if (!LDR && !ENV.tex) { LDR = true; return allocTargets(true); }
    if (!CAP && !fixedScale && scaleIdx < SCALES.length - 1) {
      scaleIdx++;
      return allocTargets(true);
    }
    throw new Error('Could not allocate the WebGL render targets');
  }
}
// Les barres du navigateur et les changements d'orientation peuvent produire
// des dizaines de tailles transitoires. Un seul jeu de cibles à la fin.
let viewportDirty = true, resizeTimer, lastDpr = 0;
function viewportChanged() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { viewportDirty = true; }, 100);
}
if (!CAP) {
  addEventListener('resize', viewportChanged);
  window.visualViewport?.addEventListener('resize', viewportChanged);
}
let cssWidth = 1, landscape;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, num('dpr', 2));
  if (!CAP && !viewportDirty && lastDpr === dpr) return;
  viewportDirty = false;
  lastDpr = dpr;
  cssWidth = canvas.clientWidth;
  const cssHeight = canvas.clientHeight;
  const horizontal = cssWidth > cssHeight;
  if (isTouch && landscape !== undefined && horizontal !== landscape) {
    // Le doigt reste posé pour accélérer. Le prochain mouvement est exprimé
    // dans l’autre repère, sans provoquer un coup de volant à la rotation.
    for (const p of pointers.values()) { p.x0 = p.x; p.reanchor = true; }
    tilt.on = false;
  }
  landscape = horizontal;
  let w = Math.round(cssWidth * dpr), h = Math.round(cssHeight * dpr);
  const m = Math.max(w, h), cap = (isTouch && !CAP && !fixedScale) ? 1512 : 1920;
  if (m > cap) { w = Math.round(w * cap / m); h = Math.round(h * cap / m); }
  if (TAKE) { w = 1920; h = 1080; }
  w = Math.max(2, w); h = Math.max(2, h);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  allocTargets();
}

// --- commandes ---
const input = { steer: 0, gas: 0, brake: 0 };
const keys = new Set();
const pointers = new Map();
const tilt = { on: false, raw: 0, asked: false, off: Q.get('tilt') === '0' };
let userActive = false, hintTimer = 0;
function onOrient(e) {
  if (e.beta == null || e.gamma == null) return;
  const b = e.beta * Math.PI / 180, g = e.gamma * Math.PI / 180;
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b);
  const ang = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
  const sx = ang === 90 ? -uy : (ang === 270 || ang === -90) ? uy : ang === 180 ? -ux : ux;
  tilt.raw = -sx;
  tilt.on = true;
}
function askTilt() {
  if (tilt.asked || tilt.off || typeof DeviceOrientationEvent === 'undefined') return;
  tilt.asked = true;
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().then(r => { if (r === 'granted') addEventListener('deviceorientation', onOrient); }).catch(() => { tilt.asked = false; });
  } else addEventListener('deviceorientation', onOrient);
}
function gesture() {
  demoInput();      // DÉMO
  sound.start();
  askTilt();
  if (!userActive) { userActive = true; hintTimer = 3.5; }
}
canvas.addEventListener('pointerdown', e => {
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  pointers.set(e.pointerId, { x0: e.clientX, x: e.clientX });
  gesture(); e.preventDefault();
});
canvas.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  if (p.reanchor) { p.x0 = e.clientX; p.reanchor = false; }
  p.x = e.clientX;
});
const pUp = e => { pointers.delete(e.pointerId); };
canvas.addEventListener('pointerup', e => { pUp(e); askTilt(); });
canvas.addEventListener('pointercancel', pUp);
canvas.addEventListener('lostpointercapture', pUp);
canvas.addEventListener('touchend', () => askTilt(), { passive: true });
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  if (!e.repeat && !niveau.mode && !e.metaKey && !e.ctrlKey && (e.key === 'v' || e.key === 'V')) {
    const next = new URLSearchParams(location.search);
    next.set('demo','1'); next.delete('mode'); next.delete('s0');
    next.delete('crashbot'); next.delete('bot');
    location.search = next.toString();
    return;
  }
  if (!e.repeat && (e.key === 'm' || e.key === 'M')) sound.setMuted(!sound.muted);
  if (!e.repeat && (e.key === 'r' || e.key === 'R')) sound.radioSuivant();
  /* >>> MONDES */ if ((e.key === 'n' || e.key === 'N') && !e.repeat) changerMonde(e.shiftKey ? -1 : 1); /* <<< MONDES */
  gesture();
});
// Le premier geste lance la radio, y compris sur les boutons de l'interface.
for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, () => sound.start(), { capture: true, passive: true });
// <<< MUSIQUE
addEventListener('keyup', e => keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
function clearControls() {
  keys.clear(); pointers.clear();
  tilt.raw = 0; tilt.on = false;
}
addEventListener('blur', clearControls);

// >>> COMPLET passer la fin d'un accident : Entrée, A ou un toucher (nouvel appui seulement)
const skipEl = document.createElement('div');
skipEl.id = 'skip'; skipEl.textContent = isTouch ? 'Tap to skip' : 'Enter / A to skip';
if (Q.get('hud') !== '0') document.body.appendChild(skipEl);
let skipOn = false;
addEventListener('keydown', e => { if (e.key === 'Enter' && !e.repeat && !(partie && partie.ouvert) && !selecteur.ouvert && crash.passer()) e.preventDefault(); });
canvas.addEventListener('pointerdown', () => { if (!(partie && partie.ouvert)) crash.passer(); });
// <<< COMPLET
// Manettes à disposition standard
const pad = { on: false, steer: 0, gas: 0, brake: 0, prev: [], sw: false, hintSet: false };

const PAD_HINT = 'LS steer · RT gas · LT brake · X radio · Y top 100 · LB profile · View worlds';      // MONDES : View ; PARTIE : LB
function pollPad() {
  if (pad.blocked) return;
  let list;
  try { list = navigator.getGamepads?.(); }
  catch {
    // Une vue intégrée peut refuser l'accès aux manettes.
    pad.on = false; pad.steer = pad.gas = pad.brake = 0;
    pad.blocked = true;
    return;
  }
  let g = null;
  for (const x of list || []) if (x && x.connected !== false) { g = x; break; }
  if (!g) { pad.on = false; pad.steer = pad.gas = pad.brake = 0; return; }
  const b = (i) => (g.buttons[i] ? (typeof g.buttons[i] === 'object' ? g.buttons[i].value || (g.buttons[i].pressed ? 1 : 0) : g.buttons[i]) : 0);
  const pr = (i) => !!(g.buttons[i] && (g.buttons[i].pressed || b(i) > 0.5));
  const lt = b(6), rt = b(7);
  const edge = (i) => { const now = pr(i), w = !!pad.prev[i]; pad.prev[i] = now; return now && !w; };
  const eA = edge(0), eX = edge(2), eY = edge(3), eStart = edge(9), any = g.buttons.some((_, i) => pr(i) || b(i) > 0.2) || g.axes.some(a => Math.abs(a || 0) > 0.3);
  if (!pad.on) { pad.on = true; if (!pad.hintSet && hint) { pad.hintSet = true; hint.textContent = PAD_HINT; if (Q.get('hud') !== '0' && !CAP) hint.classList.add('on'); } }
  // >>> PARTIE fronts déjà lus (A, X, Y, Start) redonnés tels quels : un second edge(0) rendait toujours faux (A ne marchait pas dans l'écran de choix)
  const edgeP = (i) => (i === 0 ? eA : i === 2 ? eX : i === 3 ? eY : i === 9 ? eStart : edge(i));
  // <<< PARTIE
  /* >>> NIVEAUX */ if (niveau.manette(edgeP)) { pad.steer = pad.gas = pad.brake = 0; if (any) gesture(); return; } /* <<< NIVEAUX */
  /* >>> MONDES */ if (selecteur.ouvert) { selecteur.manette(edgeP, pr); pad.steer = pad.gas = pad.brake = 0; return; } /* <<< MONDES */
  // >>> PARTIE écran de fin et profil : A agit, B ferme, croix choisit, LB profil, Y classement depuis le profil
  if (partie && partie.manette({ a: eA, b: edge(1), y: eY, lb: edge(4), haut: edge(12), bas: edge(13), gauche: edge(14), droite: edge(15) })) { pad.steer = pad.gas = pad.brake = 0; if (any) gesture(); return; }
  // <<< PARTIE
  if (any) gesture();
  /* >>> COMPLET */ if (eA) crash.passer(); /* <<< COMPLET */
  if (eStart) newRace();      // Start / Menu : nouvelle course, à tout moment
  if (eX) { sound.start(); sound.radioSuivant(); }
  if (eY) score.classement();
  /* >>> MONDES bouton Vue (Back) : écran de choix du monde */ if (edge(8)) selecteur.basculer(); /* <<< MONDES */
  let ax = g.axes[0] || 0;
  ax = Math.abs(ax) < 0.15 ? 0 : Math.sign(ax) * (Math.abs(ax) - 0.15) / 0.85;
  if (pr(14)) ax -= 1;
  if (pr(15)) ax += 1;
  pad.steer = Math.max(-1, Math.min(1, ax));
  pad.gas = rt > 0.05 ? rt : 0;
  pad.brake = Math.max(lt > 0.05 ? lt : 0, pr(0) ? 1 : 0);
  void eA;
}
// La démo de conduite libre passe la main dès le premier geste. Elle ne reprend jamais
// le volant en cours de partie, même si on relâche les touches dans une longue ligne droite.
const DEMO_OK = !niveau.mode && autoDrive;
const DEMO_DRIVE = 3.2, DEMO_RUSH = 5.3, DEMO_AFTER = 9;
const demo = { on: false, t: 0, phase: 'drive', hitT: 0, taken: false, cleared: false };
const demoBox = document.createElement('div');
demoBox.id = 'demo'; demoBox.innerHTML = '<b>LOW SUN</b> ' + (isTouch ? 'Tap to drive' : 'Press ↑ to drive');
if (Q.get('hud') !== '0' && !CAP) document.body.appendChild(demoBox);
function demoStart() {
  if (!DEMO_OK || demo.on) return;
  if (crash.playerDyn || crash.fadePhase || crash.bodies.length) crash.clearAll();
  if (!crash.on) crash.setMode(true);
  demo.on = true; demo.t = 0; demo.phase = 'drive'; demo.cleared = false; demo.force = false; bot.t = 1; bot.lane = !ORIGINAL && world.p.d > 3.7 ? 5.45 : 1.95;
  score.demo = true; demoBox.classList.add('on');
}
function demoScoreReset() {
  stunt.reset();
  score.serie = null; score.total = 0; score.vu = 0; score.pop = []; score.fin = 0;
  score.partie = { autos: 0, objets: 0, tours: 0, series: 0, max: 0 };
  score.remVues = crash.stats.remises || 0;
}
function demoStop() {
  if (!demo.on) return;
  demo.on = false; demoBox.classList.remove('on');
  // reprise propre : plus d'épave, voiture sur la route, temps normal, vitesse raisonnable
  if (crash.playerDyn || crash.fadePhase || crash.bodies.length) crash.clearAll();
  crash.tempsNormal();
  if (demo.phase === 'crash') {
    world.p.v = world.cruise;
    cam.d = world.p.d; cam.heading = world.road.at(world.p.s, tA).th;
  }
  demoScoreReset(); score.demo = false;
  const f = document.getElementById('fin'); if (f) f.classList.remove('on');
  if (hint && Q.get('hud') !== '0' && !CAP) { hint.classList.add('on'); hintTimer = 3.5; }
}
// Nouvelle course (bouton Start/Menu de la manette) : voiture, score et circulation remis à neuf, ailleurs sur le boulevard
function newRace() {
  /* >>> NIVEAUX Start : on recommence le niveau */ if (niveau.on) { niveau.aller(niveau.k); return; } /* <<< NIVEAUX */
  crash.clearAll();
  demoScoreReset(); score.demo = demo.on;
  const f = document.getElementById('fin'); if (f) f.classList.remove('on');
  if (score.onFin) score.onFin(0, 0);
  const p = world.p; p.slip = p.slipRate = p.springRoll = p.springPitch = 0; p.v = world.cruise; p.yaw = 0; p.steer = 0; p.roll = 0; p.pitch = 0; p.brake = 0;
  if (crash.pb) { crash.pb.vs = p.v; crash.pb.vd = 0; }
}
function demoInput() { demo.taken = true; demoStop(); }
['pointerdown', 'touchstart', 'wheel'].forEach(ev => addEventListener(ev, () => demoInput(), { passive: true, capture: true }));
function demoFrame(dt) {
  if (!DEMO_OK || demo.taken) return;
  if (!demo.on) demoStart();
  demo.t += dt;
  if (demo.phase === 'drive' && demo.t >= DEMO_DRIVE) demo.phase = 'rush';
  if (demo.phase === 'rush' && demo.t >= DEMO_RUSH) demo.phase = 'attack';
  if (demo.phase !== 'crash' && crash.playerDyn) { demo.phase = 'crash'; demo.hitT = demo.t; }
  if (demo.phase === 'attack' && demo.t > DEMO_RUSH + 4) { demo.phase = 'crash'; demo.hitT = demo.t; demo.force = true; crash.fadePhase = 1; }      // rien touché : on boucle quand même
  if (demo.phase === 'crash') {
    // le crash reste à l'écran ~10 s : la remise automatique du module de crash attend la fin de la démo
    if (demo.t - demo.hitT < DEMO_AFTER && crash.fadePhase === 1 && !demo.cleared && !demo.force) { crash.fadePhase = 0; crash.fade = 0; }
    if (demo.t - demo.hitT > DEMO_AFTER && !crash.fadePhase && !demo.cleared) crash.fadePhase = 1;
    // au noir : on enlève les épaves sans casser le fondu, puis on repart
    if (crash.fadePhase === 2 && !demo.cleared) { const f = crash.fade; crash.clearAll(); crash.fade = f; crash.fadePhase = 2; demo.cleared = true; demoScoreReset(); }
    if (demo.cleared && !crash.fadePhase) { demo.t = 0; demo.phase = 'drive'; demo.cleared = false; demo.force = false; bot.lane = !ORIGINAL && world.p.d > 3.7 ? 5.45 : 1.95; bot.t = 1; }
  }
}
function demoDrive() {
  const p = world.p;
  if (demo.phase === 'crash') { input.steer = crash.pb.air ? (crash.pb.w[2] > 0 ? -0.86 : 0.86) : 0; input.gas = 0; input.brake = 0; return true; }
  if (demo.phase !== 'attack') return false;
  // à fond vers la voiture la plus proche devant, de préférence celle d'en face
  let T = null, best = 1e9;
  for (const c of world.traffic) { if (c.body) continue; const g = c.s - p.s; if (g < 8 || g > 170) continue; const k = c.dir < 0 ? g * 0.6 : g; if (k < best) { best = k; T = c; } }
  const to = T ? T.d : -1.95;
  input.steer = Math.max(-1, Math.min(1, (to - p.d) * 0.3 - p.yaw * 3.0));
  input.gas = 1; input.brake = 0;
  return true;
}
// <<< DÉMO

const BOT = Q.has('bot');
const bot = { lane: 1.95, t: 1, speed: num('speed', 0) };
function readInput(dt) {
  const p = world.p;
  if (demo.on && (window.__input || window.__tilt !== undefined)) demoInput();
  if (window.__tilt !== undefined) { tilt.on = true; tilt.raw = window.__tilt; userActive = true; }
  if (window.__input) { input.steer = window.__input.steer || 0; input.gas = window.__input.gas || 0; input.brake = window.__input.brake || 0; return; }
  if (demo.on && demoDrive()) return;      // DÉMO
  if (BOT || (!userActive && !demo.taken) || demo.on) {
    bot.t -= dt;
    // le pilote automatique double les voitures plus lentes quand l'autre file est libre
    const devant = (lane) => { let g = 1e9; for (const c of world.traffic) if (c.dir > 0 && Math.abs(c.d - lane) < 1 && c.s > p.s - 7) g = Math.min(g, c.s - p.s); return g; };
    const autre = !ORIGINAL && bot.lane < 3 ? 5.45 : 1.95;
    if (bot.t < 0 && devant(bot.lane) < 24 + p.v * 1.2 && devant(autre) > devant(bot.lane) + 28) { bot.lane = autre; bot.t = 2.5; }
    input.steer = Math.max(-1, Math.min(1, (bot.lane - p.d) * 0.22 - p.yaw * 3.2));
    const vb = demo.on ? 27 : bot.speed;
    input.gas = vb > 0 && p.v < vb ? 1 : 0;
    input.brake = 0;
    // DÉMO : pendant la balade, on garde ses distances (le crash, c'est pour la fin)
    if (demo.on) {
      // la montée : plein gaz, on se faufile dans la file la plus dégagée (même celle d'en face) pour garder le choc pour la fin
      const gapL = (lane) => { let g = 1e9; for (const c of world.traffic) if (!c.body && Math.abs(c.d - lane) < 1.4 && c.s > p.s - 4) g = Math.min(g, (c.s - p.s) * (c.dir > 0 ? 1 : 0.45)); return g; };
      let best = bot.lane; for (const l of (ORIGINAL ? [1.95, -1.95] : [1.95, 5.45, -1.95])) if (gapL(l) > gapL(best) + 10) best = l;
      bot.lane = best;
      input.steer = Math.max(-1, Math.min(1, (bot.lane - p.d) * 0.26 - p.yaw * 3.2));
      // balade rapide (~180 km/h) en slalom, puis plein gaz les dernières secondes
      const gap = gapL(bot.lane);
      if (demo.phase === 'rush') { input.gas = 1; if (gap < 6 + p.v * 0.35) { input.gas = 0; input.brake = 0.8; } }      // freinage d'urgence seulement
      else { input.gas = p.v < 47 ? 1 : 0; if (gap < 14 + p.v * 0.7) { input.gas = 0; input.brake = 0.7; } }
    }
    return;
  }
  let st = 0;
  if (keys.has('ArrowLeft') || keys.has('a') || keys.has('q')) st -= 1;
  if (keys.has('ArrowRight') || keys.has('d')) st += 1;
  const pointer = pointers.size ? pointers.values().next().value : null;
  if (tilt.on && !(pointer && Math.abs(pointer.x - pointer.x0) > 12)) {
    let t = tilt.raw / 0.36;
    t = Math.sign(t) * Math.max(0, Math.abs(t) - 0.06) / 0.94;
    st += Math.max(-1, Math.min(1, t));
  } else if (pointers.size) {
    const first = pointers.values().next().value;
    st += Math.max(-1, Math.min(1, (first.x - first.x0) / Math.max(60, cssWidth * 0.13)));
  }
  input.steer = Math.max(-1, Math.min(1, st));
  const kb = keys.has('ArrowDown') || keys.has('s') || keys.has(' ');
  const kg = keys.has('ArrowUp') || keys.has('w') || keys.has('z');
  input.brake = (kb || pointers.size >= 2) ? 1 : 0;
  input.gas = (!input.brake && (kg || pointers.size === 1)) ? 1 : 0;
  // >>> MANETTE
  if (pad.on) {
    input.steer = Math.max(-1, Math.min(1, input.steer + pad.steer));
    input.brake = Math.max(input.brake, pad.brake);
    input.gas = input.brake ? 0 : Math.max(input.gas, pad.gas);
  }
  // <<< MANETTE
}

// --- caméra ---
const proj = new Float32Array(16), view = new Float32Array(16), vp = new Float32Array(16);
const cam = { heading: 0, d: world.p.d, pos: [0, 2.3, -7], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1], tanX: 1, tanY: 1, shake: 0 };
const tA = {};
const ORBIT = Q.has('orbit') ? num('orbit', 0) * Math.PI / 180 : null;
function updateCamera(dt) {
  const p = world.p, a = world.road.at(p.s, tA);
  const ox = world.origin.x, oz = world.origin.z;
  cam.heading += ((a.th + p.yaw * 0.30) - cam.heading) * (1 - Math.exp(-dt * 3.5));
  /* >>> CASSE hors chaussée, la caméra tourne avec la voiture */ cam.heading += casse.capCamera() * (1 - Math.exp(-dt * 3.5)); /* <<< CASSE */
  cam.d += (p.d - cam.d) * (1 - Math.exp(-dt * 6.5));
  const k = p.v / 72;
  cam.kick = (cam.kick || 0) + (Math.max(0, p.acc) / 17 - (cam.kick || 0)) * (1 - Math.exp(-dt * 3));
  // Léger recul au dérapage, puis plongée amortie au freinage.
  const slip = Math.abs(p.slip);
  const back = num('camb', 6.35) + k * 1.1 + cam.kick * 0.55 + 1.3 * slip - p.brake * 0.16, height = num('camh', 2.32) + 0.28 * slip, pitch = num('camp', 0.136) + 0.22 * p.pitch;
  const fx = Math.sin(cam.heading), fz = Math.cos(cam.heading);
  const bx = a.x + Math.cos(a.th) * cam.d - ox, bz = a.z - Math.sin(a.th) * cam.d - oz;
  let pos = [bx - fx * back, height, bz - fz * back];
  let f = [fx * Math.cos(pitch), -Math.sin(pitch), fz * Math.cos(pitch)];
  // Départ en trois quarts arrière, puis raccord progressif sur la caméra de conduite.
  // On reste dans la file du joueur et l'on garde le point de fuite devant la voiture.
  if (demo.on && demo.t < 3.2 && !crash.cam.on) {
    const x = Math.min(1,demo.t / 3.2);
    cam.reveal = 1 - x*x*(3-2*x);
  } else cam.reveal = (cam.reveal || 0) * Math.exp(-dt*6);
  if (cam.reveal > 0.001 && !crash.cam.on) {
    const k = cam.reveal, side = k * (canvas.width < canvas.height ? 0.91 : 1.54);
    pos[0] += fz * side + fx * k * 0.73;
    pos[2] += -fx * side + fz * k * 0.73;
    pos[1] -= k * 0.61;
    f = v3.norm([f[0] - fz * side * 0.15, f[1] + k*0.045, f[2] + fx * side * 0.15]);
  }
  if (ORBIT !== null) {
    const h = a.th + p.yaw + ORBIT + num('orbv', 0) * Math.PI / 180 * time, R = num('orbr', 6.5), H = num('orbh', 1.6);   // orbv : tour de la voiture, en degrés par seconde
    const od = p.d + num('orbd', 0);      // orbd : décale le centre de l'orbite sur le côté (pour regarder le trottoir ou la plage)
    const cx = a.x + Math.cos(a.th) * od - ox, cz = a.z - Math.sin(a.th) * od - oz;
    pos = [cx - Math.sin(h) * R, H, cz - Math.cos(h) * R];
    f = v3.norm([cx - pos[0], 0.7 - H, cz - pos[2]]);
  }
  /* >>> CASSE la caméra suit la hauteur du sol (trottoir, plage) */ pos[1] += casse.camY; /* <<< CASSE */
  // >>> CRASH caméra de crash pendant le ralenti
  { const cc = crash.camera(pos, f); if (cc) { pos = cc.pos; f = cc.f; } }
  // >>> DEMAIN-VOITURES vue d'essai, en capture seulement : window.__vue = { pos, cible } (repère du rendu)
  if (CAP && window.__vue) { const V = window.__vue; pos = V.pos.slice(); f = v3.norm([V.cible[0] - pos[0], V.cible[1] - pos[1], V.cible[2] - pos[2]]); }
  // <<< DEMAIN-VOITURES
  // <<< CRASH
  // léger tremblement avec la vitesse
  const sh = 0.010 * k * k + cam.shake;
  cam.shake *= Math.exp(-dt * 6);
  pos[0] += Math.sin(time * 37.1) * sh; pos[1] += Math.sin(time * 51.7 + 1.3) * sh * 0.8;
  let r = v3.norm([f[2], 0, -f[0]]);
  let u = v3.cross(f, r);
  const roll = -p.steer * 0.010 * Math.min(1, k * 2) - p.slip * 0.052;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r2 = [r[0] * cr + u[0] * sr, r[1] * cr + u[1] * sr, r[2] * cr + u[2] * sr];
  u = [u[0] * cr - r[0] * sr, u[1] * cr - r[1] * sr, u[2] * cr - r[2] * sr];
  r = r2;
  cam.pos = pos; cam.f = f; cam.r = r; cam.u = u;
  const aspect = canvas.width / canvas.height;
  let tanY = Math.tan(32.5 * Math.PI / 180) / Math.max(aspect, 16 / 9) * (aspect >= 16 / 9 ? aspect / (16 / 9) : 1);
  tanY = Math.tan(32.5 * Math.PI / 180) * 9 / 16;
  if (aspect < 16 / 9) tanY = Math.min(Math.tan(37 * Math.PI / 180), Math.tan(32.5 * Math.PI / 180) / aspect);
  tanY *= num('fov', 1) * (1 + 0.20 * k * k + 0.035 * (cam.kick || 0));
  // >>> CRASH
  tanY *= crash.fovK;
  // Récupérer du champ latéral en portrait au changement de plan.
  // Facteur constant pendant le choc, aucune animation de focale ajoutée.
  if (crash.cam.on && aspect < .84)
    tanY *= 1 + .38 * Math.min(1, (.84-aspect)/.38);
  // <<< CRASH
  cam.tanY = tanY; cam.tanX = tanY * aspect;
  perspective(proj, 2 * Math.atan(tanY), aspect, 0.4, 26000);
  viewFromBasis(view, r, u, f, pos);
  mul4(vp, proj, view);
}
function project(x, y, z) {
  const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12], cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13], cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  return [cx / cw * 0.5 + 0.5, cy / cw * 0.5 + 0.5, cw];
}

// >>> MAILLAGE voiture du joueur en vrai maillage ; tant qu'il n'est pas chargé (ou avec ?mesh=0), la voiture tracée au rayon reste
const MESH_CULL = { front: gl.FRONT, back: gl.BACK }[Q.get('mcull')] || 0;
let heros = null;
const wreckInverse = new Float32Array(9);
let wreckHeight = 0;
const poseHero = { pos: [0, 0, 0], rot: new Float32Array(9) };
const piecesTmp = [];
const OMBRE_PROPRE = Q.get('ombre') !== '0';
function drawHeroMesh(c, pass) {
  const pr = heroMesh.prog, b = world.road.at(c.s, tA), ox = world.origin.x, oz = world.origin.z;
  setCommon(pr);
  pr.set('uEnv', 2); pr.set('uEnvOn', ENV.on ? 1 : 0);
  pr.set('uCarPos', b.x + Math.cos(b.th) * c.d - ox, 0, b.z - Math.sin(b.th) * c.d - oz);
  pr.set('uCarRot', carMatrix(c.heading, c.roll, c.pitch, carRot));
  /* >>> CASSE la voiture suit le sol */ if (c.y) pr.set('uCarPos', b.x + Math.cos(b.th) * c.d - ox, c.y, b.z - Math.sin(b.th) * c.d - oz); /* <<< CASSE */
  pr.set('uCarRoad', c.s, c.d, c.th, c.wheel % (Math.PI * 2));
  pr.set('uCarState', c.brake, c.steer, c.v, 1);
  pr.set('uPaint', c.paint); pr.set('uPaint2', c.paint2);
  pr.set('uShadowOn', heroMesh.shOk && OMBRE_PROPRE ? 1 : 0); pr.set('uShadowMat', heroMesh.shMat); pr.set('uShadow', 4);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, heroMesh.shTex);
  crash.carUniforms(pr, c);
  if (MESH_CULL) { gl.enable(gl.CULL_FACE); gl.cullFace(MESH_CULL); } else gl.disable(gl.CULL_FACE);
  const dm = crash.on && crash.pb ? crash.pb.dm : null;
  if (pass === 0) {
    heroMesh.drawOpaque(c, dm);
    // les pièces arrachées à la voiture du joueur : les vraies pièces du maillage, à la pose donnée par le module de crash
    crash.piecesJoueurAilleurs = true;
    if (crash.on && crash.pieces) for (const e of crash.pieces(piecesTmp)) if (e.joueur) { pr.set('uCarRoad', e.s, e.d, c.th, 0); heroMesh.drawPiece(e); }
  } else { gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ONE); heroMesh.drawGlass(dm); }
  gl.disable(gl.CULL_FACE);
}
// <<< MAILLAGE

function carMatrix(heading, roll, pitch, out) {
  const ch = Math.cos(heading), sh = Math.sin(heading), cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // Base directe, sans quatre tableaux temporaires par voiture et par image.
  out[0] = cr*ch - sr*sp*sh; out[1] = sr*cp; out[2] = -cr*sh - sr*sp*ch;
  out[3] = -sr*ch - cr*sp*sh; out[4] = cr*cp; out[5] = sr*sh - cr*sp*ch;
  out[6] = cp*sh; out[7] = sp; out[8] = cp*ch;
  return out;
}

// --- rendu ---
let time = 0;
const carsA = new Float32Array(32), carsB = new Float32Array(32);
const trafficLights = QUAL && (MONDE.id==='neon'||MONDE.id==='port') ? new Float32Array(12) : null;
const carRot = new Float32Array(9);
const drawList = [];
const parked = [];
const VITESSE = num('vitesse', 1.3);      // PHYSIQUE-EN-LIGNE ; 1,3 depuis le 10 déc. (Lovis : « juste un peu plus accéléré, 1,3 peut-être »), avant 1,5
const NSDF = num('nsdf', Q.get('q') === 'low' || (isTouch && Q.get('q') !== 'high') ? 18 : 26), MAXCARBOX = 900;      // DEMAIN-VOITURES : 26 voitures détaillées sur ordinateur (18 avant)
const carBoxes = new Float32Array(MAXCARBOX * 16), carBoxesAll = new Float32Array(MAXCARBOX * 16);
let nCarBox = 0, nCarBoxAll = 0;
const tB = {};
const CAB_OFF = [-0.45, -0.15, -0.55, -0.20], CAB_LEN = [2.5, 2.2, 3.1, 2.4], CAB_H = [0.42, 0.46, 0.60, 0.54];
const SHAPES = [[0, 0, 0], [1, 0.02, 0], [2, 0.17, 0], [1, 0.10, 0]];
// >>> DEMAIN-VOITURES moins de voitures pareilles : huit gabarits (silhouette du nuanceur, proportions, portes), des teintes d'époque
// par famille de peinture, un habillage tiré une fois par voiture (métallisé, toit deux tons, saleté, jantes).
// sh : uShape.xy ; K : largeur, hauteur, longueur (la voiture reste à l'échelle uEch par-dessus) ; p2 : deux portes ;
// cab : forme de la cabine des boîtes lointaines (décalage, longueur, hauteur, pente avant, recul du pavillon).
const GAB = [
  { sh: [0, 0.00], K: [1.00, 1.00, 1.00], p2: 0, cab: [-0.40, 2.50, 0.44, 0.62, -0.35] },      // 0 coupé fastback
  { sh: [1, 0.02], K: [1.00, 1.00, 1.00], p2: 0, cab: [-0.15, 2.30, 0.46, 0.50, -0.05] },      // 1 berline
  { sh: [2, 0.17], K: [1.00, 1.00, 1.00], p2: 0, cab: [-0.55, 3.10, 0.60, 0.30, -0.30] },      // 2 break
  { sh: [1, 0.10], K: [1.00, 1.00, 1.00], p2: 0, cab: [-0.20, 2.40, 0.54, 0.48, -0.05] },      // 3 grande berline
  { sh: [0, 0.06], K: [0.95, 1.03, 0.94], p2: 1, cab: [-0.40, 2.40, 0.50, 0.55, -0.30] },      // 4 citadine à hayon
  { sh: [1, 0.07], K: [1.03, 0.94, 1.06], p2: 0, cab: [-0.20, 2.45, 0.50, 0.50, -0.05] },      // 5 paquebot
  { sh: [1, 0.00], K: [1.00, 0.95, 1.03], p2: 1, cab: [-0.25, 2.20, 0.44, 0.55, -0.10] },      // 6 coupé hardtop
  { sh: [1, 0.04], K: [0.97, 1.02, 0.90], p2: 0, cab: [-0.15, 2.25, 0.48, 0.48, -0.05] },      // 7 compacte
];
const GAB_DEF = [0, 1, 2, 3];      // forme d'origine → gabarit, quand la voiture n'en a pas tiré
// teintes par famille (r, g, b, métallisé) ; la première est celle d'origine. La famille 7 (ambre des taxis) ne change pas.
const TEINTES = [
  [[0.012, 0.012, 0.014, 0.3], [0.010, 0.013, 0.032, 0.9], [0.030, 0.017, 0.011, 0.8]],
  [[0.30, 0.30, 0.31, 1.0], [0.23, 0.26, 0.31, 0.9], [0.50, 0.49, 0.45, 0.0]],
  [[0.16, 0.17, 0.18, 0.8], [0.46, 0.46, 0.44, 0.0], [0.085, 0.095, 0.105, 0.9]],
  [[0.30, 0.03, 0.025, 0.2], [0.44, 0.032, 0.026, 0.0], [0.13, 0.014, 0.020, 0.9], [0.52, 0.13, 0.034, 0.0]],
  [[0.04, 0.08, 0.18, 0.5], [0.11, 0.25, 0.44, 0.0], [0.020, 0.15, 0.18, 0.7], [0.05, 0.11, 0.30, 0.9]],
  [[0.36, 0.33, 0.27, 0.0], [0.52, 0.45, 0.30, 0.0], [0.27, 0.20, 0.11, 0.9], [0.46, 0.29, 0.035, 0.0]],
  [[0.12, 0.14, 0.12, 0.3], [0.16, 0.34, 0.27, 0.0], [0.10, 0.13, 0.035, 0.5], [0.025, 0.095, 0.055, 0.9]],
  [[0.38, 0.20, 0.04, 0.0]],
];
const TOIT2 = [[0.55, 0.50, 0.40], [0.62, 0.62, 0.60], [0.015, 0.015, 0.016]];      // toit crème, blanc ou noir
const hh = (x) => { const s = Math.sin(x * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// L'habillage d'une voiture : gabarit, teinte, look (métallisé, toit deux tons 0 à 3, saleté, jantes 0 à 4), échelle. Gardé sur l'objet
// qui la porte (voiture de la circulation, épave, ou une table pour les voitures garées, repérées par leur place).
const habGaree = new Map();
function habiller(c) {
  const o = c.src || c.body || null;
  const parkK = c.body && c.body.parkK !== null && c.body.parkK !== undefined ? c.body.parkK : (!o ? Math.round((c.s - 3.3) / 6.6) : null);
  const H0 = o && o._hab ? o._hab : (parkK !== null && habGaree.get(parkK + c.paint * 1e6));
  if (H0 && H0.paint === c.paint && H0.shape === c.shape) return H0;
  const tir = parkK !== null ? hh(parkK * 0.731 + 5.0) : (c.tir || (o && o.tir) || 0.5);
  let g = c.src && (!c.src.type || c.src.type === 'auto') ? gabarit(c.src) : -1, ech = c.src ? echelle(c.src) : 1;
  if (g < 0) {
    // garées et voitures sans tirage : un gabarit et une taille déduits de leur place, pour qu'elles gardent le même aspect en devenant des épaves
    const h = hh(tir * 91.7), s = c.shape | 0;
    g = s === 0 ? (h < 0.45 ? 4 : 0) : s === 1 ? (h < 0.3 ? 6 : h < 0.6 ? 7 : 1) : s === 2 ? 2 : (h < 0.55 ? 5 : 3);
    if (parkK !== null || !c.src) ech = GAB_ECH[g][0] + hh(tir * 13.3) * (GAB_ECH[g][1] - GAB_ECH[g][0]);
  }
  const fam = TEINTES[c.paint] || TEINTES[0], h1 = hh(tir * 17.1), kt = h1 < 0.30 ? 0 : 1 + Math.floor((h1 - 0.30) / 0.70 * (fam.length - 1) * 0.9999);
  const T4 = fam[Math.min(kt, fam.length - 1)], lumi = T4[0] * 0.3 + T4[1] * 0.55 + T4[2] * 0.15;
  const G = GAB[g];
  const h2 = hh(tir * 29.3), h3 = hh(tir * 41.9), h4 = hh(tir * 57.7);
  let toit = 0;
  if (g !== 3 && g !== 5 && c.paint !== 7 && h2 < 0.26) toit = lumi > 0.30 ? 3 : 1 + Math.floor(h2 / 0.13);
  const jante = h4 < 0.55 ? 0 : 1 + Math.floor((h4 - 0.55) / 0.45 * 3.999);
  // bandes de rallye sur une partie des coupés et des citadines (claires sur une caisse sombre, noires sur une claire)
  const bandes = (g === 0 || g === 4) && !toit && c.paint !== 7 && h2 >= 0.26 && h2 < 0.46 ? 1 : 0;
  const H = { paint: c.paint, shape: c.shape, g, ech, teinte: [T4[0], T4[1], T4[2]], look: [T4[3], toit, h3 * h3 * 0.85, jante], toitC: toit ? TOIT2[toit - 1] : null,
    bandes, p2: bandes ? (lumi > 0.25 ? [0.014, 0.014, 0.016] : [0.60, 0.56, 0.46]) : null,
    shV: [G.sh[0], G.sh[1], tir], forme: [G.K[0], G.K[1], G.K[2], G.p2 + (c.paint === 7 ? 2 : 0) /* taxi */] };
  if (o) { o._hab = H; o._teinte = H.teinte; } else if (parkK !== null) { if (habGaree.size > 3000) habGaree.clear(); habGaree.set(parkK + c.paint * 1e6, H); }
  if (c.body) c.body._teinte = H.teinte;
  return H;
}
// boîtes lointaines d'une voiture : châssis et roues, caisse (feux, calandre, vitres de flanc, en nuanceur), cabine en tronc de pyramide
function boitesVoiture(arr, n0, c, b, H) {
  const G = GAB[H.g], e = H.ech, kx = G.K[0] * e, ky = G.K[1] * e, kz = G.K[2] * e, dir = c.dir < 0 ? -1 : 1, ox = world.origin.x, oz = world.origin.z;
  const th = b.th + (c.yaw || 0) + (dir < 0 ? Math.PI : 0), T = H.teinte, R = H.toitC || T;
  const cx = b.x + Math.cos(b.th) * c.d - ox, cz = b.z - Math.sin(b.th) * c.d - oz, fx = Math.sin(th), fz = Math.cos(th);
  const pose = (k, dz, y, sx, sy, sz, style, r, g, bl, a, px, pw) => {
    k *= 16; arr[k] = cx + fx * dz; arr[k + 1] = y; arr[k + 2] = cz + fz * dz; arr[k + 3] = th;
    arr[k + 4] = sx; arr[k + 5] = sy; arr[k + 6] = sz; arr[k + 7] = style;
    arr[k + 8] = r; arr[k + 9] = g; arr[k + 10] = bl; arr[k + 11] = a;
    arr[k + 12] = c.s; arr[k + 13] = c.d; arr[k + 14] = px; arr[k + 15] = pw;
  };
  pose(n0, 0, 0, 3.70 * kz, 0.30 * ky, 1.70 * kx, 33, 0.012, 0.012, 0.012, 0, 0, kz);                           // châssis, roues
  pose(n0 + 1, 0, 0.26 * ky, 4.78 * kz, 0.62 * ky, 1.90 * kx, 31, T[0], T[1], T[2], H.look[0], PHARES, kz);       // caisse
  pose(n0 + 2, G.cab[0] * kz, 0.86 * ky, G.cab[1] * kz, (G.cab[2] + G.sh[1] * 0.9) * ky, 1.56 * kx, 32, R[0], R[1], R[2], G.cab[3], 0, G.cab[4] * kz);   // cabine
  return 3;
}
// <<< DEMAIN-VOITURES
const CULL = Q.get('cull') === 'back' ? gl.BACK : gl.FRONT;
const P_EXPOSURE = num('exp', MONDE.id === 'cote' ? 0.385 : 0.36 * (MONDE.expo || 1)), P_BLOOM = num('bloom', 0.075 * (MONDE.bloom || 1));      // MONDES + RÉALISME (côte : 0.385 ; autres : base 0.36 × expo du monde)

const strike = new Float32Array(4), tail = new Float32Array(2);
// L'éclair se réfléchit brièvement sur l'asphalte. Mesurer sa rémanence
// sur l'horloge de la simulation pour rester cohérent dans le ralenti.
let glintX=0,glintY=0,glintZ=0,glintStart=-1,glintPower=0;
function gatherLights(ox, oz) {
  let max = 0;
  const age=(time-glintStart)/.218;
  if(crash.playerDyn && age>=0 && age<1){
    strike[0]=glintX-ox;strike[1]=glintY;strike[2]=glintZ-oz;
    strike[3]=glintPower*(1-age)**2;
    max=strike[3]/(5+(strike[0]-cam.pos[0])**2+(strike[2]-cam.pos[2])**2);
  }else{strike[3]=0;glintPower=0}
  for (const light of crash.lum) {
    const x = light.x-ox, z = light.z-oz;
    const reflection=crash.playerDyn && light.dur<.1;
    const k = Math.min(9, light.cr) * (1-light.t/(reflection ? .218 : light.dur))**2;
    const contribution = k / (5 + (x-cam.pos[0])**2 + (z-cam.pos[2])**2);
    if (contribution <= max) continue;
    max = contribution;
    if(reflection){
      glintX=light.x;glintY=light.y;glintZ=light.z;
      glintStart=time-light.t;glintPower=Math.min(9,light.cr);
    }
    strike[0] = x; strike[1] = light.y; strike[2] = z; strike[3] = Math.min(9,k);
  }
  const b = crash.pb, dark = crash.playerDyn && (b.upY < 0.6 || b.y > 1.5);
  const lamps = crash.on ? rearLights(b.dm) : 0;
  tail[0] = dark || (lamps & 1) ? 0 : 1;
  tail[1] = dark || (lamps & 2) ? 0 : 1;
}
const VIEW = { vp, pos: [0, 0, 0], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1], tanX: 1, tanY: 1, sunDisk: 1 };
let renderId = 0;
function setCommon(pr) {
  const p = world.p;
  pr.use();
  pr.set('uViewProj', VIEW.vp); pr.set('uCam', VIEW.pos); pr.set('uSunDisk', VIEW.sunDisk);
  pr.set('uCamR', VIEW.r); pr.set('uCamU', VIEW.u); pr.set('uCamF', VIEW.f); pr.set('uTanFov', VIEW.tanX, VIEW.tanY);
  // La caméra change à chaque face. Les autres valeurs sont les mêmes
  // pour les six reflets et la vue principale.
  if (pr.renderId === renderId) return;
  pr.renderId = renderId;
  pr.set('uSunDir', world.sun); pr.set('uTime', time);
  pr.set('uSpeed', p.v); pr.set('uOriginXZ', ((world.origin.x % 1024) + 1024) % 1024, ((world.origin.z % 1024) + 1024) % 1024);
  pr.set('uCars', carsA); pr.set('uCarsB', carsB); pr.set('uLdr', LDR ? 1 : 0);
  if(scenery.vessels && pr.has('uVessels'))pr.set('uVessels',scenery.vessels);
  sunlight.uniforms(pr);
  pr.set('uGrain',8); pr.set('uRelief',9); pr.set('uNoise', 0); pr.set('uPalmTex', 1);
  pr.set('uBuildTime', world.builtT); pr.set('uHero', p.s, p.d, crash.playerDyn ? crash.pb.yaw : p.yaw + p.slip, p.brake);
  if (pr.has('uStrike')) pr.set('uStrike', strike);
  if (pr.has('uTail')) pr.set('uTail', tail);
  if (trafficLights && pr.has('uRoadSpill')) pr.set('uRoadSpill',trafficLights);
  pr.set('uFeux', feux);       // CARREFOUR
  pr.set('uQ', QUAL);          // RÉALISME
  /* >>> CASSE hauteur de la voiture (ombre hors chaussée), trous des façades */ casse.communs(pr); /* <<< CASSE */
  // Carte de la silhouette du joueur, voiture sur ses roues ou en vol.
  pr.set('uHeroSh', 4); pr.set('uHeroShMat', heroMesh.shMat); pr.set('uHeroShOn', heroMesh.ready && heroMesh.shOk && OMBRE_PROPRE ? (crash.playerDyn ? 2 : 1) : 0);
  if (crash.playerDyn && pr.has('uRoadToWreck')) {
    pr.set('uRoadToWreck', wreckInverse); pr.set('uWreckY', wreckHeight);
  }
  // <<< MAILLAGE
}

// Le décor, dessiné pour l'image du jeu (principal) ou pour une face du cube d'environnement.
function drawWorld(principal, face) {
  const p = world.p;
  for (const [k, pr] of [['road', P.road], ['right', P.right], ['left', P.left]]) {
    setCommon(pr);
    gl.bindVertexArray(strips[k].va);
    gl.drawElements(gl.TRIANGLES, strips[k].n, gl.UNSIGNED_SHORT, 0);
  }
  setCommon(P.box);
  const group = principal ? inst.box : reflectionBoxes(face);
  if (group.count) {
    gl.bindVertexArray(group.va);
    gl.drawElementsInstanced(gl.TRIANGLES, group.n, gl.UNSIGNED_SHORT, 0, group.count);
  }
  const cb = principal ? inst.carbox : inst.carboxAll, ncb = principal ? nCarBox : nCarBoxAll;
  if (ncb > 0) {
    gl.bindVertexArray(cb.va);
    gl.drawElementsInstanced(gl.TRIANGLES, cb.n, gl.UNSIGNED_SHORT, 0, ncb);
  }
  const trees = principal || ENV.palms ? visibleTrees(VIEW, world.palms, world.nPalms, treeScratch) : 0;
  if (trees) {
    setCommon(P.palm);
    put(inst.palm.ib, treeScratch, trees * 8);
    gl.bindVertexArray(inst.palm.va);
    gl.drawElementsInstanced(gl.TRIANGLES, inst.palm.n, gl.UNSIGNED_SHORT, 0, trees);
  }
  if (principal) {
    scenery.draw(setCommon, VIEW, casse, time);
    // >>> PIETONS
    pietons.draw(setCommon);
    // <<< PIETONS
    setCommon(P.people);
    P.people.set('uVolume', pietons.pret ? PORTEE : 0);       // PIETONS : les silhouettes proches laissent la place aux personnages en volume
    gl.bindVertexArray(inst.people.va);
    gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, world.nPeople);
    if (P.bird) {
      setCommon(P.bird);
      P.bird.set('uHeading', world.road.at(p.s, tA).th);
      gl.bindVertexArray(birdVao);
      gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, MONDE.oiseaux ?? 12);
    }
  }
  setCommon(P.ocean);
  gl.bindVertexArray(oceanVao);
  gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
  gl.depthFunc(gl.LEQUAL);
  setCommon(P.sky);
  gl.bindVertexArray(emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.depthFunc(gl.LESS);
}

// Cube d'environnement : la scène vue depuis la voiture, pour de vraies réflexions sur la carrosserie.
const ENV = { on: Q.get('env') !== '0', size: num('envsize', isTouch ? 128 : TAKE ? 512 : 256), palms: !isTouch, tex: null, fbs: [], tick: 0, pos: [0, 1, 0],
  faces: [
    { f: [1, 0, 0], r: [0, 0, -1], u: [0, -1, 0] }, { f: [-1, 0, 0], r: [0, 0, 1], u: [0, -1, 0] },
    { f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1] }, { f: [0, -1, 0], r: [1, 0, 0], u: [0, 0, -1] },
    { f: [0, 0, 1], r: [1, 0, 0], u: [0, -1, 0] }, { f: [0, 0, -1], r: [-1, 0, 0], u: [0, -1, 0] }],
  proj: new Float32Array(16), view: new Float32Array(16), vp: new Float32Array(16) };
function initEnv() {
  if (!ENV.on) return;
  const f = hdrFmt(), t = gl.createTexture(), n = ENV.size;
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
  for (let i = 0; i < 6; i++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, f.internal, n, n, 0, f.format, f.type, null);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const rb = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, n, n);
  let ok = true;
  for (let i = 0; i < 6; i++) {
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, t, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    ok = ok && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    ENV.fbs.push(fb);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
  if (!ok) { ENV.on = false; return; }
  ENV.tex = t;
  perspective(ENV.proj, Math.PI / 2, 1, 0.3, 26000);
}
const ALL_FACES = [0, 1, 2, 3, 4, 5];
const MOBILE_FACES = [[0, 4], [1, 5], [2, 3]];
const DESKTOP_FACES = [[0, 1, 4, 5], [0, 1, 2, 3]];
// En dernier recours, étaler les six vues des reflets sans en omettre.
const LIMITED_FACES = [[0], [4], [1], [5], [2], [3]];
function renderEnv(cx, cz) {
  if (!ENV.on) return;
  ENV.tick++;
  // À pleine vitesse, renouveler les flancs et les deux horizons au plus tard
  // toutes les deux images sur ordinateur, trois sur écran tactile.
  // Le repère local se décale tous les 64 m. Seul un vrai saut de la
  // voiture dans le monde justifie un renouvellement des six faces.
  const x = world.origin.x + cx, z = world.origin.z + cz;
  const limited = !CAP && !fixedScale && scaleIdx === SCALES.length - 1;
  const cycle = limited ? LIMITED_FACES : isTouch || scaleIdx >= 3 ? MOBILE_FACES : DESKTOP_FACES;
  const faces = TAKE || ENV.tick === 1 || Math.hypot(ENV.worldX-x, ENV.worldZ-z) > 12
    ? ALL_FACES : cycle[ENV.tick % cycle.length];
  ENV.worldX = x; ENV.worldZ = z;
  ENV.pos[0] = cx; ENV.pos[2] = cz;
  ENV.pos[1] = crash.playerDyn ? Math.max(0.4, crash.pb.y + 0.4) : 1.05 + (drawList[0].y || 0);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
  gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
  for (const i of faces) {
    const B = ENV.faces[i];
    viewFromBasis(ENV.view, B.r, B.u, B.f, ENV.pos);
    mul4(ENV.vp, ENV.proj, ENV.view);
    VIEW.vp = ENV.vp; VIEW.pos = ENV.pos; VIEW.r = B.r; VIEW.u = B.u; VIEW.f = B.f; VIEW.tanX = 1; VIEW.tanY = 1; VIEW.sunDisk = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, ENV.fbs[i]);
    gl.viewport(0, 0, ENV.size, ENV.size);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawWorld(false, i);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
  }
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_CUBE_MAP, ENV.tex);
  gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
}

// >>> ENGINS liste des engins à dessiner, et leurs voitures portées (dessinées comme les autres voitures)
const engList = [];
const ePos = new Float32Array(3), eRot = new Float32Array(9), eRot2 = new Float32Array(9);
const PHARES = GX && GX.phares ? 1 : 0;
// c : entrée de la liste « autres » ; b : la route en c.s ; t : type ; proche : tracé au rayon (sinon des boîtes) ; boite : l'outil des boîtes lointaines
function enginEntree(c, b, t, proche, boite) {
  const E = ENGINS[t], src = c.src || {}, X = c.body || null, dir = c.dir || 1;
  const cross = !!src.cross && !X;
  const c1 = src.c1 || (X && X.c1) || E.p1[0], c2 = src.c2 || (X && X.c2) || E.p2[0];
  const heading = b.th + (cross ? 0 : (dir < 0 ? Math.PI : 0)) + (c.yaw || 0);
  if (proche) {
    const e = { type: t, s: c.s, d: c.d, heading, th: b.th, yawRel: c.yaw || 0, wheel: c.wheel || 0, v: c.v || 0, brake: 0, c1, c2, tir: c.tir || src._tir || 0.5, body: X, src };
    // centre de l'ombre de contact : le milieu de l'engin, qui n'est pas son origine
    const zm = (E.z0 + E.z1) * 0.5;
    e.ombre = cross ? undefined : c.s + zm * dir;
    engList.push(e);
    // remorque d'un semi qui roule encore (une fois accidenté, elle est un corps à part : voir crash.js)
    if (E.remorque && !X && src.recul) {
      const R = ENGINS[E.remorque];
      const r = cross ? { s: c.s, d: c.d - src.recul * src.dir } : { s: c.s - src.recul * dir, d: c.d };
      const br = world.road.at(r.s, tB);
      engList.push({ type: E.remorque, s: r.s, d: r.d, heading: br.th + (cross ? 0 : (dir < 0 ? Math.PI : 0)) + (c.yaw || 0), th: br.th, yawRel: c.yaw || 0, wheel: c.wheel || 0, v: c.v || 0, brake: 0, c1: src.c3 || R.p1[0], c2: src.c4 || R.p2[0], tir: (c.tir || 0.5) * 1.7 % 1, body: null, src, ombre: cross ? undefined : r.s + (R.z0 + R.z1) * 0.5 * dir });
    }
    // voitures portées par un porte-voitures qui roule encore
    if (E.cargo && !X && src.cargo) E.cargo.forEach(([y, z], k) => {
      const q = src.cargo[k]; if (!q || q.parti) return;
      const r = cross ? { s: c.s, d: c.d + z * src.dir } : { s: c.s + z * dir, d: c.d };
      drawList.push({ s: r.s, d: r.d, y, heading, yawRel: c.yaw || 0, roll: 0, pitch: 0, wheel: 0, brake: 0, steer: 0, v: 0, hero: 0, paint: CAR_PAINTS[q.paint], paint2: CAR_PAINTS[q.paint], stripes: 0, th: b.th, shape: [SHAPES[q.shape][0], SHAPES[q.shape][1], (k + 1) * 0.137] });
    });
  } else {
    // de loin : un bloc de caisse, un bloc de cabine
    const zm = (E.z0 + E.z1) * 0.5 * (cross ? 0 : dir);
    if (nCarBox < MAXCARBOX - 3) boite(carBoxes, nCarBox++, zm, 0.30, E.z1 - E.z0, E.hy - 0.35, E.hx * 2, 6, c1[0], c1[1], c1[2]);
    if (E.remorque && src.recul && nCarBox < MAXCARBOX - 3) { const R = ENGINS[E.remorque]; boite(carBoxes, nCarBox++, -src.recul * dir, 0.9, R.z1 - R.z0, R.hy - 0.95, R.hx * 2, 6, (src.c3 || R.p1[0])[0], (src.c3 || R.p1[0])[1], (src.c3 || R.p1[0])[2]); }
  }
  if (Math.abs(c.s - world.p.s) < 420 && nCarBoxAll < MAXCARBOX - 3) boite(carBoxesAll, nCarBoxAll++, (E.z0 + E.z1) * 0.5 * (cross ? 0 : dir), 0.30, E.z1 - E.z0, E.hy - 0.35, E.hx * 2, 6, c1[0], c1[1], c1[2]);
}
function dessinerEngins() {
  const pr = P.engin, ox = world.origin.x, oz = world.origin.z;
  setCommon(pr);
  pr.set('uEnv', 2); pr.set('uEnvOn', ENV.on ? 1 : 0); pr.set('uPhares', PHARES);
  for (const e of engList) {
    const E = ENGINS[e.type], X = e.body;
    pr.set('uType', NUM[e.type]); pr.set('uTir', e.tir);
    pr.set('uBoxC', 0, E.hy * 0.5 + 0.08, (E.z0 + E.z1) * 0.5); pr.set('uBoxH', E.hx + 0.34, E.hy * 0.5 + 0.14, (E.z1 - E.z0) * 0.5 + 0.12);      // DÉTAILS : 12 cm de plus en haut (avertisseurs, gyrophare)
    if (X) {
      const o = crash.pose(X, { pos: ePos, rot: eRot });
      pr.set('uCarPos', o.pos[0], o.pos[1], o.pos[2]); pr.set('uCarRot', o.rot);
    } else {
      const b = world.road.at(e.s, tA);
      pr.set('uCarPos', b.x + Math.cos(b.th) * e.d - ox, 0, b.z - Math.sin(b.th) * e.d - oz);
      pr.set('uCarRot', carMatrix(e.heading, 0, 0, eRot2));
    }
    const b = world.road.at(X ? X.s : e.s, tA);
    pr.set('uCarRoad', X ? X.s : e.s, X ? X.d : e.d, b.th, (X ? X.wheel : e.wheel) % (Math.PI * 2));
    const tourne = e.type === 'betonniere' ? (time * 0.25 + e.tir) % 1 : 0;
    pr.set('uCarState', X ? 1 : e.brake, e.type === 'pompiers' ? 1 : 0, e.v, tourne);
    const suie = X ? Math.min(1, X.suie || 0) : 0;
    pr.set('uPaint', e.c1[0], e.c1[1], e.c1[2]); pr.set('uPaint2', e.c2[0], e.c2[1], e.c2[2]); pr.set('uSuie', suie);
    if (X && X.dm && X.dm.any) {
      const D = X.dm.dents, g = (i, k) => D[i] ? [D[i].x, D[i].y, D[i].z, D[i].w][k] : 0;
      pr.set('uDmgOn', 1);
      pr.set('uDmgA', g(0, 0), g(0, 1), g(0, 2), g(0, 3)); pr.set('uDmgB', g(1, 0), g(1, 1), g(1, 2), g(1, 3));
      pr.set('uDmgC', g(2, 0), g(2, 1), g(2, 2), g(2, 3)); pr.set('uDmgD', g(3, 0), g(3, 1), g(3, 2), g(3, 3));
      pr.set('uDmgR', D[0] ? 1 / D[0].r : 1, D[1] ? 1 / D[1].r : 1, D[2] ? 1 / D[2].r : 1, D[3] ? 1 / D[3].r : 1);
      pr.set('uVitre', X.dm.glass || 0);
    } else { pr.set('uDmgOn', 0); pr.set('uVitre', 0); }
    cagePose(pr, X || null);      // CAGE engins : cage et échelle de la caisse, remis à zéro pour un engin intact
    gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
  }
}
// <<< ENGINS

const feux = new Float32Array(12);
const UN4 = [1, 1, 1, 0], LOOK0 = [0, 0, 0, 0];      // DEMAIN-VOITURES
function gatherCars() {
  const p = world.p, a = world.road.at(p.s, tA);
  // >>> CARREFOUR état des feux des trois carrefours proches, pour le rendu
  { const j0 = Math.max(1, Math.round(p.s / JCT)); for (let i = 0; i < 3; i++) { const j = j0 - 1 + i, f = j >= 1 ? world.feu(j) : null; feux[i * 4] = j >= 1 ? j * JCT : -1e6; feux[i * 4 + 1] = f ? f.bd : 2; feux[i * 4 + 2] = f ? f.tr : 0; } }
  // <<< CARREFOUR
  drawList.length = 0;
  engList.length = 0;      // ENGINS
  drawList.push({ s: p.s, d: p.d, heading: a.th + p.yaw + p.slip, yawRel: p.yaw + p.slip, roll: p.roll, pitch: -p.pitch, wheel: p.wheel, brake: p.brake, steer: p.steer, v: p.v, hero: 1, paint: [0.27, 0.46, 0.80], paint2: [0.27, 0.46, 0.80], stripes: 1, th: a.th, shape: SHAPES[0] });
  // >>> CRASH
  crash.decorateHero(drawList[0], a);
  // <<< CRASH
  /* >>> CASSE hauteur, tangage et roulis sur le terrain */ casse.decorer(drawList[0]); /* <<< CASSE */
  const autres = [];
  // DÉTAIL : un tirage par voiture (tir), pour que deux berlines de la même couleur n'aient ni la même plaque ni la même sellerie
  for (const c of world.traffic) if (c.s > p.s - 75 && c.s < p.s + 1480) autres.push({ s: c.s, d: c.d, dir: c.dir, yaw: c.yawV || 0 /* DOUBLER */, wheel: c.wheel, v: c.cur, paint: c.paint, shape: c.shape, tir: c._tir || 0.5, src: c /* ENGINS */ });
  for (const c of world.parkedNear(parked)) autres.push({ s: c.s, d: c.d, dir: c.d > 0 ? 1 : -1, wheel: 0, v: 0, paint: c.paint, shape: c.shape });      // garées : pas de tirage, pour qu'elles ne changent pas de plaque en devenant des épaves
  // >>> CARREFOUR voitures qui traversent
  for (const c of world.cross) {
    if (c.body) autres.push({ s: c.body.s, d: c.body.d, dir: 1, wheel: c.body.wheel, v: 0, paint: c.paint, shape: c.shape, body: c.body, tir: c._tir || 0.5, src: c /* ENGINS */ });
    else if (c.s > p.s - 75 && c.s < p.s + 1480) autres.push({ s: c.s, d: c.d, dir: 1, yaw: c.yaw, wheel: c.wheel, v: c.cur, paint: c.paint, shape: c.shape, tir: c._tir || 0.5, src: c /* ENGINS */ });
  }
  // <<< CARREFOUR
  // >>> CRASH épaves : leur orientation, et les voitures garées qui ont été déplacées
  crash.collect(autres);
  // <<< CRASH
  // >>> CORRECTIFS tri depuis l'endroit d'où l'on regarde (caméra de crash si elle tourne), écart latéral compris ; avant, un bus juste
  // devant la caméra de crash pouvait passer au-delà des NSDF premières places dans un carrefour chargé et devenir une boîte unie
  { const cc = crash.cam, on = cc && cc.on, rs = on ? (cc.bilan ? cc.fs * 0.35 + cc.ps * 0.65 : (cc.fs + cc.ps) * 0.5) : p.s + 25, rd = on ? (cc.fd + cc.pd) * 0.5 : p.d;
    for (const x of autres) { const ds = x.s - rs, dd = (x.d - rd) * 1.4; x._k = ds * ds + dd * dd; }
    autres.sort((x, y) => x._k - y._k);
    // les engins à moins de 90 m passent devant : ils sont grands, une boîte se voit tout de suite
    let nE = 0; const devant = [], reste = [];
    for (const x of autres) { const eng = x.body ? x.body.eng && x.body.eng !== 'auto' : x.src && x.src.type && x.src.type !== 'auto'; if (eng && x._k < 19600 && nE < 12) { devant.push(x); nE++; } else reste.push(x); }
    autres.length = 0; for (const x of devant) autres.push(x); for (const x of reste) autres.push(x); }
  // <<< CORRECTIFS
  nCarBox = 0; nCarBoxAll = 0;
  const ox = world.origin.x, oz = world.origin.z;
  for (let i = 0; i < autres.length; i++) {
    const c = autres[i], b = world.road.at(c.s, tA);
    const cx = Math.cos(b.th), sn = Math.sin(b.th), col = CAR_PAINTS[c.paint];
    const boite = (arr, n, ds, y, sx, sy, sz, style, r, g, bl) => {
      const k = n * 16, s2 = c.s + ds, b2 = ds ? world.road.at(s2, tB) : b;
      arr[k] = b2.x + Math.cos(b2.th) * c.d - ox; arr[k + 1] = y; arr[k + 2] = b2.z - Math.sin(b2.th) * c.d - oz; arr[k + 3] = b.th + (c.yaw || 0);
      arr[k + 4] = sx; arr[k + 5] = sy; arr[k + 6] = sz; arr[k + 7] = style;
      arr[k + 8] = r; arr[k + 9] = g; arr[k + 10] = bl; arr[k + 11] = 0.5;
      arr[k + 12] = s2; arr[k + 13] = c.d; arr[k + 14] = 0; arr[k + 15] = 0;
    };
    // >>> ENGINS un engin : sa propre liste de dessin, ses boîtes de loin
    const tE = c.body ? (c.body.eng || 'auto') : (c.src && c.src.type) || 'auto';
    if (tE !== 'auto') { enginEntree(c, b, tE, i < NSDF, boite); continue; }
    // <<< ENGINS
    // >>> DEMAIN-VOITURES habillage tiré une fois par voiture ; boîtes lointaines à ses proportions et à sa taille
    const H = habiller(c);
    if (i < NSDF) {
      drawList.push({ s: c.s, d: c.d, heading: b.th + (c.dir < 0 ? Math.PI : 0) + (c.yaw || 0), yawRel: c.yaw || 0, roll: 0, pitch: 0, wheel: c.wheel, brake: !c.body && c.src && c.src.frein > 0.5 ? 1 : 0 /* FREINS */, steer: 0, v: c.v, hero: 0, paint: H.teinte, paint2: H.p2 || H.toitC || H.teinte, stripes: H.bandes, th: b.th, shape: H.shV, ech: H.ech /* TAILLES */, forme: H.forme, look: H.look });
      // >>> CRASH
      crash.decorate(drawList[drawList.length - 1], c, b);
      // <<< CRASH
    } else if (nCarBox < MAXCARBOX - 3) nCarBox += boitesVoiture(carBoxes, nCarBox, c, b, H);
    if (Math.abs(c.s - p.s) < 420 && nCarBoxAll < MAXCARBOX - 3) nCarBoxAll += boitesVoiture(carBoxesAll, nCarBoxAll, c, b, H);
    // <<< DEMAIN-VOITURES
  }
  for (let i = 0; i < 8; i++) {
    const c = drawList[i];
    // >>> DEMAIN-VOITURES l'ombre de contact suit la taille et les proportions de la voiture
    const e = c && c.ech || 1, F = c && c.forme || UN4;
    // Cap réel, même en sens inverse. Les optiques éteintes ou en l'air
    // ne se reflètent plus au sol. La voiture du joueur a ses propres feux.
    if(trafficLights && i>=1 && i<=3){
      const j=(i-1)*4;
      trafficLights[j+2]=trafficLights[j+3]=0;
      if(c && !c.y && (!c.dynPos || (c.body.upY>.74 && c.body.y<.85))){
        const yaw=c.heading-c.th, mask=c.body?.dm?rearLights(c.body.dm):0;
        trafficLights[j]=Math.sin(yaw);
        trafficLights[j+1]=Math.cos(yaw);
        trafficLights[j+2]=mask&1?0:c.brake?1:.31;
        trafficLights[j+3]=mask&2?0:c.brake?1:.31;
      }
    }
    carsA[i * 4] = c ? c.s : 1e9; carsA[i * 4 + 1] = c ? c.d : 0; carsA[i * 4 + 2] = 2.30 * e * F[2]; carsA[i * 4 + 3] = 0.92 * e * F[0];
    carsB[i * 4] = 1.24 * e * F[1]; carsB[i * 4 + 1] = c ? c.yawRel : 0; carsB[i * 4 + 2] = 0.20; carsB[i * 4 + 3] = c?.dynPos ? Math.max(0, c.body.y - 0.50) : 0;
    // <<< DEMAIN-VOITURES
  }
  // >>> ENGINS les engins les plus proches prennent les places restantes de l'ombre de contact (après le joueur et les voitures proches)
  { let k = Math.min(8, Math.max(4, drawList.length));
    for (const e of engList) { if (k >= 8) break; if (e.ombre === undefined) continue; const E = ENGINS[e.type];
      carsA[k * 4] = e.ombre; carsA[k * 4 + 1] = e.d; carsA[k * 4 + 2] = (E.z1 - E.z0) * 0.5; carsA[k * 4 + 3] = E.hx * 0.95;
      carsB[k * 4] = E.hy * 0.8; carsB[k * 4 + 1] = e.yawRel || 0; carsB[k * 4 + 2] = 0.35; carsB[k * 4 + 3] = 0; k++; } }
  // <<< ENGINS
}

function fsPass(pr, target, w, h) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
  gl.viewport(0, 0, w, h);
  pr.use();
  pr.set('uLdr', LDR ? 1 : 0);
  return pr;
}
const tex = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };

function render() {
  renderId++;
  if(scenery.vessels)scenery.prepareWater(cam.pos,time);
  const S = T.scene, p = world.p;
  const ox = world.origin.x, oz = world.origin.z;
  gatherCars();
  gatherLights(ox,oz);
  sunlight.refresh(scenery,cam.pos,sceneryVersion);
  tex(9, relief.texture); tex(8, grain.texture); tex(0, noiseTex); tex(1, palmTex);
  put(inst.carbox.ib, carBoxes, nCarBox * 16);
  put(inst.carboxAll.ib, carBoxesAll, nCarBoxAll * 16);
  // >>> MAILLAGE la voiture vue du soleil, pour ses ombres propres
  if (heroMesh.ready && OMBRE_PROPRE) {
    const c = drawList[0];
    // en plein tonneau, la voiture a une vraie orientation 3D : c'est elle qui donne le sens du soleil dans son repère
    const rot = c.dynPos && c.body ? crash.pose(c.body, poseHero).rot : carMatrix(c.heading, c.roll, c.pitch, carRot);
    if (c.dynPos) {
      // R est stockée par lignes. L'envoi à WebGL par colonnes la transpose.
      wreckInverse.set(c.body.R);
      wreckHeight = poseHero.pos[1] + 0.5 * rot[4];
    }
    if (!isTouch || CAP || sunlight.refreshBody(renderId, rot, world.sun, c.steer, crash.playerDyn || c.dynPos || crash.cam.on)) {
      heroMesh.renderShadow(c, world.sun, rot, (pr) => crash.carUniforms(pr, c), crash.on && crash.pb ? crash.pb.dm : null);
    }
  }
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, heroMesh.shTex);
  // <<< MAILLAGE
  const h0 = world.road.at(p.s, tA);
  renderEnv(h0.x + Math.cos(h0.th) * p.d - ox, h0.z - Math.sin(h0.th) * p.d - oz);

  // >>> PIETONS
  pietons.update(world, time, cam);
  // <<< PIETONS
  VIEW.vp = vp; VIEW.pos = cam.pos; VIEW.r = cam.r; VIEW.u = cam.u; VIEW.f = cam.f; VIEW.tanX = cam.tanX; VIEW.tanY = cam.tanY; VIEW.sunDisk = 1;
  gl.bindFramebuffer(gl.FRAMEBUFFER, S.fb);
  gl.viewport(0, 0, S.w, S.h);
  gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // voitures, tracées au rayon
  gl.enable(gl.CULL_FACE); gl.cullFace(CULL);
  setCommon(P.car);
  gl.bindVertexArray(carVao);
  P.car.set('uEnv', 2); P.car.set('uEnvOn', ENV.on ? 1 : 0);
  P.car.set('uBoxC', 0, 0.78, 0); P.car.set('uBoxH', 1.09, 0.80, 2.50);
  heros = null;
  for (const c of drawList) {
    // >>> MAILLAGE
    if (c.hero && heroMesh.ready) { heros = c; continue; }
    // <<< MAILLAGE
    if (!c.dynPos) {
      const b = world.road.at(c.s, tA);
      const x = b.x + Math.cos(b.th) * c.d - ox, z = b.z - Math.sin(b.th) * c.d - oz;
      const form = c.forme || UN4;
      if (!visible(VIEW, x, c.y || 0, z, 3.2 * (c.ech || 1) * Math.max(form[0], form[1], form[2]))) continue;
      P.car.set('uCarPos', x, c.y || 0, z);
      P.car.set('uCarRot', carMatrix(c.heading, c.roll, c.pitch, carRot));
    }
    P.car.set('uCarRoad', c.s, c.d, c.th, c.wheel % (Math.PI * 2));
    P.car.set('uCarState', c.brake, c.steer, c.v, c.hero);
    P.car.set('uPaint', c.paint); P.car.set('uPaint2', c.paint2); P.car.set('uStripes', c.stripes); P.car.set('uShape', c.shape); P.car.set('uEch', c.ech || 1);      // TAILLES
    P.car.set('uForme', c.forme || UN4); P.car.set('uLook', c.look || LOOK0);      // DEMAIN-VOITURES
    // >>> CRASH position des épaves et dégâts
    crash.carUniforms(P.car, c);
    // <<< CRASH
    gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
  }
  // >>> ENGINS
  if (engList.length) dessinerEngins();
  // <<< ENGINS
  gl.disable(gl.CULL_FACE);
  // >>> MAILLAGE
  if (heros) drawHeroMesh(heros, 0);
  // <<< MAILLAGE

  drawWorld(true);
  /* >>> CASSE morceaux, palmiers couchés, éclats */ casse.dessinerOpaque(setCommon, P.palm); /* <<< CASSE */
  // ombres portées des passants
  gl.depthMask(false);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  scenery.lines?.draw(setCommon,VIEW,S);
  setCommon(P.card);
  gl.bindVertexArray(inst.card.va);
  gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, world.nCards);
  // >>> MAILLAGE vitres de la voiture, par-dessus le décor
  if (heros) drawHeroMesh(heros, 1);
  // <<< MAILLAGE
  gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
  /* >>> CASSE ornières, gerbes de sable et d'eau, étincelles */ casse.dessinerFx(setCommon); /* <<< CASSE */
  // >>> CRASH étincelles, verre, débris, fumée, traces de pneus
  crash.draw(setCommon, S);
  wake.draw(setCommon,time,world,cam);
  // <<< CRASH

  // halo lumineux
  gl.bindVertexArray(emptyVao);
  let src = S;
  for (let i = 0; i < NB; i++) {
    const d = T.down[i];
    const spread = i ? .77 : .5;
    fsPass(P.down, d, d.w, d.h).set('uTex', 0).set('uTexel', spread / src.w, spread / src.h).set('uFirst', i === 0 ? 1 : 0);
    tex(0, src.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    src = d;
  }
  // >>> RÉALISME occlusion ambiante à l'écran, à mi-résolution (qualité haute)
  if (AO_ON) {
    fsPass(P.ao, T.ao, T.ao.w, T.ao.h).set('uDepth', 2).set('uTanXY', cam.tanX, cam.tanY).set('uAo', num('ao', 1));
    P.ao.set('uRadiance', 0).set('uVertical',cam.r[1],cam.u[1],cam.f[1],cam.pos[1]);
    tex(0,S.tex); tex(2, S.depthTex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // <<< RÉALISME
  // composition et étalonnage
  const a = world.road.at(p.s + (MONDE.fuite || (MONDE.id === 'alpes' ? 70 : 420)), tA);      // MONDES : en lacets, le point de fuite du flou de vitesse reste proche
  const vpt = project(a.x + Math.cos(a.th) * p.d - ox, 1.0, a.z - Math.sin(a.th) * p.d - oz);
  const sun = project(cam.pos[0] + world.sun[0] * 1000, cam.pos[1] + world.sun[1] * 1000, cam.pos[2] + world.sun[2] * 1000);
  const aspect = canvas.width / canvas.height;
  const pr = fsPass(P.comp, T.ldr, T.ldr.w, T.ldr.h);
  pr.set('uScene', 0).set('uBloom', 1).set('uVP', vpt[2] > 0 ? vpt[0] : 0.5, vpt[2] > 0 ? vpt[1] : 0.6);
  pr.set('uSunUv', sun[0], sun[1], sun[2] > 0 ? 1 : 0);
  pr.set('uAspect', aspect).set('uExposure', P_EXPOSURE).set('uBloomK', P_BLOOM).set('uTime', time).set('uRays', num('rays', 0.045));
  // >>> CRASH fondu de remise sur la route, flou réduit pendant le ralenti
  pr.set('uExposure', P_EXPOSURE * crash.expo).set('uBlur', crash.cam.on ? 0 : num('blur', .52) * Math.min(.067, .053 * Math.pow(p.v / 52, 1.1)) * crash.blurK);
  // <<< CRASH
  // >>> PROFONDEUR de champ pendant les plans de crash : la mise au point suit le sujet de la caméra. Ouverture d'un objectif de cinéma
  // (capteur de 24 mm, f/3,6) : les plans serrés en longue focale ont peu de profondeur, les plans larges restent nets.
  { const cc = crash.cam, on = cc.on && Q.get('dof') !== '0';
    const zf = on ? Math.max(1.5, Math.hypot(cc.ps - cc.fs, cc.pd - cc.fd, cc.py - cc.fy)) : 10;
    pr.set('uDepth', 2).set('uDof', zf, on ? num('dof', 1) * 0.024 / (4 * 3.6 * cam.tanY * cam.tanY) : 0, 0.007);
    tex(2, S.depthTex); }
  // <<< PROFONDEUR
  pr.set('uAo', AO_ON ? num('ao', 1) : 0).set('uAoTex', 3); tex(3, AO_ON ? T.ao.tex : noiseTex);
  pr.set('uMedium', 4).set('uDiffuse', 5).set('uWide', 6);
  tex(0, S.tex); tex(1, T.down[0].tex); tex(4, T.down[1].tex);
  tex(5, T.down[2].tex); tex(6, T.down[3].tex);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const fp = fsPass(P.final, null, canvas.width, canvas.height);
  fp.set('uTex', 0).set('uTexel', 1 / T.ldr.w, 1 / T.ldr.h).set('uTime', time).set('uAspect', aspect);
  tex(0, T.ldr.tex);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
}

// Les pilotes préparent parfois le pipeline de dessin à sa première utilisation.
// Rendre une vue fixe et amorcer les formats de mélange des impacts côté scène,
// avant de démarrer l'horloge. Le canevas présenté reste intact.
async function warmRenderer() {
  render();
  const scene = T.scene;
  gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
  gl.viewport(0, 0, scene.w, scene.h);
  gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1);
  gl.enable(gl.DEPTH_TEST);
  tex(9, relief.texture); tex(8, grain.texture); tex(0, noiseTex); tex(1, palmTex);
  if (!engList.length) {
    setCommon(P.engin);
    P.engin.set('uEnv', 2);
    gl.bindVertexArray(carVao);
    gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
  }
  const fx = (pr, vao, solid = false) => {
    setCommon(pr);
    gl.bindVertexArray(vao.va);
    gl.drawArraysInstanced(solid ? gl.TRIANGLES : gl.TRIANGLE_FAN, 0, solid ? (vao.count || 36) : 4, 1);
  };
  wake.draw(setCommon,time,world,cam,true);
  gl.enable(gl.DEPTH_TEST);
  fx(crash.pDb, crash.dbVao, true);
  fx(crash.pFx, crash.fxVao);
  gl.enable(gl.BLEND); gl.depthMask(false);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  fx(crash.pSk, crash.skVao);
  fx(casse.pG, casse.gVao);
  gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
  fx(crash.pFx, crash.fxVao);
  gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  fx(crash.pFx, crash.fxVao);
  gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE, gl.ZERO, gl.ONE);
  fx(crash.pFx, crash.fxVao);
  gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.SCISSOR_TEST);
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  // Aucun readPixels ni finish. Laisser le navigateur présenter la première
  // image et répondre aux gestes pendant la préparation du pilote.
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  if (!fence) return;
  const end = performance.now() + 1500;
  while (!lost && performance.now() < end && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
    await new Promise(resolve => setTimeout(resolve, 8));
  }
  gl.deleteSync(fence);
}

// --- boucle ---
// Même suite d'impulsions à 30, 60 ou 120 Hz. Un seul dessin et un seul envoi des
// buffers modifiés par image. En temps ralenti le pas de contact ralentit lui aussi.
const STEP = 1 / 120;
// En direct, arrondir au pas le plus proche. Un peu de gigue autour
// de 16,67 ms ne doit pas alterner entre un et trois pas de conduite.
// Les captures avancent jusqu’au dernier pas intégral demandé.
let pending = CAP ? 0 : STEP * 0.5, dirty = 0, refresh = 0, audioElapsed = 0;
function tick(elapsed, uiDt = elapsed) {
  resize();
  pending += Math.min(0.25, Math.max(0, elapsed));
  while (pending + 1e-10 >= STEP) {
    simulate(STEP);
    pending -= STEP;
  }
  if (refresh) uploadWorld(refresh===2 ? 'tout' : 'passants');
  if (refresh !== 2) {
    if (dirty & 1) uploadBoxes();
    if (!refresh && dirty & 4) put(inst.card.ib, world.cards, world.nCards * 8);
  }
  dirty = refresh = 0;
  if (audioElapsed > 0) {
    sound.update(audioElapsed, world.p, input.gas, input.brake);
    audioElapsed = 0;
  }
  showDash(uiDt, crash, stunt, niveau);
  render();
}
function simulate(dt) {
  // >>> CRASH ralenti : le temps du jeu ralentit, pas l'horloge
  const dtReel = dt; dt = crash.scaleDt(dt) * (niveau.on && niveau.phase === 'compte' ? VIT_COMPTE : VITESSE);      // compte à rebours : allure de la chorégraphie des niveaux (voir VIT_COMPTE)
  //      // PHYSIQUE-EN-LIGNE : tout le jeu tourne 1,3 fois plus vite (?vitesse=1 pour l'allure en ligne)
  // <<< CRASH
  demoFrame(dtReel);      // DÉMO
  readInput(dt);
  /* >>> PARTIE */ if (partie) partie.pilote(input); /* <<< PARTIE */
  /* >>> NIVEAUX */ niveau.pilote(input); /* <<< NIVEAUX */
  // Enregistrement et relecture des commandes à la cadence de la simulation.
  if (CAP && window.__controls) window.__controls(input);
  let left = dt;
  world.allowFollowing = !CAP && !niveau.mode && !demo.on && !Q.has('bot') && !Q.has('crashbot');
  while (left > 1e-5) { const h = Math.min(left, 1 / 120); world.step(h, input); /* >>> NIVEAUX */ niveau.step(h); /* <<< NIVEAUX */ /* >>> CRASH */ crash.step(h, input); /* <<< CRASH */ /* >>> CASSE */ casse.step(h, input, time); /* <<< CASSE */ left -= h; }
  time += dt;
  wake.update(world,crash,time);
  // >>> CRASH
  stunt.step(crash, dt, dtReel);
  crash.frame(dtReel, dt, cam);
  // >>> POINTS
  score.frame(dtReel);
  /* >>> PARTIE */ if (partie && !demo.on) partie.frame(dtReel, dt); /* <<< PARTIE */
  /* >>> NIVEAUX */ niveau.frame(dtReel, dt); /* <<< NIVEAUX */
  /* >>> COMPLET indication « passer » pendant la fin d'un accident */ if (skipEl) { const on = crash.peutPasser() && !(partie && partie.ouvert) && !niveau.bilanOuvert /* NIVEAUX : rien à passer pendant le bilan */; if (on !== skipOn) { skipOn = on; skipEl.classList.toggle('on', on); } } /* <<< COMPLET */
  // <<< POINTS
  // <<< CRASH
  // >>> CASSE effets par image ; ce qui vient de casser quitte les tampons du décor
  casse.frame(dtReel, dt, cam, time);
  dirty |= casse.aEnvoyer();
  const quoi = world.needsBuild(time);
  if (quoi === 'tout') { world.build(time); refresh = 2; }
  else if (quoi) { world.buildPeople(time); refresh = refresh || 1; }
  updateCamera(dt / VITESSE);      // RETOUR-EN-LIGNE : la caméra de conduite garde son horloge d'origine (même douceur qu'en ligne), seul le jeu est accéléré
  audioElapsed += dt;
  // >>> SONS répliques liées aux crashs
  if (crash.stats.remises !== remisesVues) { remisesVues = crash.stats.remises; sound.say('remise', true); }
  // <<< SONS
  if (hintTimer > 0) { hintTimer -= dt; if (hintTimer <= 0) hint.classList.remove('on'); }
}

// Réagir vite aux images lentes répétées, sans redimensionner sur une pointe
// isolée. Remonter par paliers hors accident.
const perf = { acc: 0, n: 0, cool: 4, retry: 8, slow: 0, fast: 0, best: 16.67, late: 0, settle: 0 };
function adapt(ms) {
  if (fixedScale > 0 || CAP || ms <= 0 || ms > 250) return;
  // Cinq images lentes de suite méritent une réponse plus rapide que
  // la moyenne sur 500 ms. Ignorer les pics isolés et le redimensionnement.
  perf.settle = Math.max(0, perf.settle - ms);
  perf.late = !perf.settle && ms > 27 ? perf.late + 1 : 0;
  const urgent = perf.late >= 5 && scaleIdx < SCALES.length - 1;
  perf.acc += Math.min(ms, 50); perf.n++;
  if (!urgent && perf.acc < 500) return;
  const avg = perf.acc / perf.n;
  perf.cool -= perf.acc * 0.001;
  perf.acc = 0; perf.n = 0;
  perf.best = Math.min(perf.best * 1.005, avg);
  const target = perf.best < 10 ? 8.34 : perf.best < 13 ? 11.11 : 16.67;
  perf.slow = avg > target * 1.17 ? perf.slow + 1 : 0;
  perf.fast = avg < target * 1.045 ? perf.fast + 1 : 0;
  // Sur téléphone, cinq secondes stables permettent de retrouver jusqu'à
  // 85 % en pleine ligne droite. Le délai après surcharge reste prioritaire.
  const recoverDriving = PHONE_AA && scaleIdx > 1 && perf.fast >= 10;
  if ((urgent || perf.slow >= 2 || avg > target * 1.6) && scaleIdx < SCALES.length - 1) {
    scaleIdx++;
    perf.settle = 160; perf.late = 0;
    perf.slow = 0; perf.cool = perf.retry; perf.retry = Math.min(60, perf.retry * 2);
    viewportDirty = true;
  } else if (perf.fast >= 6 && perf.cool <= 0 && scaleIdx > 0 &&
             (world.p.v < 30 || recoverDriving) && !crash.playerDyn && !crash.cam.on) {
    scaleIdx--;
    perf.fast = 0; perf.cool = 6;
    viewportDirty = true;
  }
}

// Sur tactile, le cadran est visible d'office. ?fps conserve le diagnostic détaillé.
const fpsMode = Q.get('fps') ?? (isTouch ? 'compact' : '0');
const fpsBox = !CAP && !Q.has('capture') && Q.get('hud') !== '0' && fpsMode !== '0'
  ? document.getElementById('fps') : null;
if (fpsBox && fpsMode === 'compact') fpsBox.classList.add('compact');
let last = 0, fpsStart = null, fpsFrames = 0;
function updateFps(now) {
  // Horloge du rendu, indépendante du ralenti et des pas de simulation.
  if (fpsStart === null) { fpsStart = now; fpsFrames = 0; return; }
  fpsFrames++;
  const elapsed = now - fpsStart;
  if (elapsed < 500) return;
  const rate = String(Math.round(1000 * fpsFrames / elapsed));
  const label = fpsMode === 'compact' ? rate : `${rate} fps · ${T.scene.w}×${T.scene.h}${LDR ? ' · 8-bit' : ''}`;
  if (fpsBox.textContent !== label) fpsBox.textContent = label;
  fpsStart = now;
  fpsFrames = 0;
}
function loop(now) {
  requestAnimationFrame(loop);
  if (document.hidden || lost) { last = now; return; }
  pollPad();
  const ms = last ? now - last : 16.7;
  last = now;
  adapt(ms);
  tick(Math.min(0.067, ms / 1000));
  if (fpsBox) updateFps(now);
}

function pauseView() {
  clearControls();
  sound.suspend();
  last = 0;
}
function resumeView() {
  if (document.hidden || lost) return;
  clearControls();
  viewportDirty = true;
  last = 0;
  fpsStart = null;
  if (fpsBox) fpsBox.textContent = '';
  sound.resume();
}
document.addEventListener('visibilitychange', () => document.hidden ? pauseView() : resumeView());
addEventListener('pagehide', pauseView);
addEventListener('pageshow', e => { if (e.persisted) resumeView(); });

// >>> MONDES bouton du monde suivant, et nom du monde au départ
var selecteur;
{
  // écran de choix : une vignette par monde ; clavier (Tab ou Échap, flèches, Entrée), manette (Vue, croix, A, B), tactile
  const box = document.getElementById('selecteur'), grille = box ? box.querySelector('.grille') : null;
  const ici = Math.max(0, MONDES.findIndex(m => m.id === MONDE.id));
  const S = selecteur = { ouvert: false, i: ici, cartes: [] };
  if (grille) {
    MONDES.forEach((m, k) => {
      const c = document.createElement('div');
      c.className = 'carte' + (k === ici ? ' ici' : '');
      c.innerHTML = '<img alt=""><div><b></b><span></span></div>';
      c.querySelector('img').src = 'captures-mondes/vignettes/' + m.id + '.jpg';
      c.querySelector('b').textContent = m.nom; c.querySelector('span').textContent = m.sous;
      c.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); S.i = k; S.choisir(); });
      c.addEventListener('pointerenter', () => { S.i = k; S.maj(); });
      grille.appendChild(c); S.cartes.push(c);
    });
    box.querySelector('p').textContent = isTouch ? 'Tap a world' : 'Arrows choose · Enter drive · Esc close · N next world';
    // >>> UI-LIBRE titre en image, et sous la grille le grand titre du monde choisi
    box.querySelector('h2').innerHTML = logo('titre_mondes', 'SELECT A WORLD');
    S.det = document.createElement('div'); S.det.className = 'det'; S.det.innerHTML = '<div class="n"></div><div class="s"></div>';
    box.insertBefore(S.det, box.querySelector('p'));
    // <<< UI-LIBRE
    box.addEventListener('pointerdown', (e) => { if (e.target === box) { e.preventDefault(); S.fermer(); } });
  }
  S.maj = () => {
    S.cartes.forEach((c, k) => c.classList.toggle('sel', k === S.i));
    /* UI-LIBRE */ if (S.det && S.det.dataset.k !== String(S.i)) { const m = MONDES[S.i]; S.det.dataset.k = String(S.i); S.det.firstChild.innerHTML = logo('monde_' + m.id, m.nom); S.det.lastChild.textContent = m.sous; }
  };
  S.ouvrir = () => { if (!box) return; S.ouvert = true; S.i = ici; S.maj(); box.classList.add('on'); keys.clear(); };
  S.fermer = () => { S.ouvert = false; if (box) box.classList.remove('on'); };
  S.basculer = () => (S.ouvert ? S.fermer() : S.ouvrir());
  S.choisir = () => { if (S.i === ici) S.fermer(); else allerMonde(MONDES[S.i].id); };
  S.bouger = (dx, dy) => { const n = MONDES.length, col = matchMedia('(max-aspect-ratio: 4/3)').matches ? 2 : n; S.i = Math.max(0, Math.min(n - 1, S.i + dx + dy * col)); S.maj(); };
  S.manette = (edge, pr) => {
    if (edge(0)) S.choisir(); if (edge(1)) S.fermer();
    if (edge(12)) S.bouger(0, -1); if (edge(13)) S.bouger(0, 1); if (edge(14)) S.bouger(-1, 0); if (edge(15)) S.bouger(1, 0);
  };
  addEventListener('keydown', (e) => {
    if (!S.ouvert) { if ((e.key === 'Tab' || e.key === 'Escape') && !e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); S.ouvrir(); } return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape' || e.key === 'Tab') S.fermer();
    else if (e.key === 'Enter' || e.key === ' ') S.choisir();
    else if (e.key === 'ArrowLeft') S.bouger(-1, 0); else if (e.key === 'ArrowRight') S.bouger(1, 0);
    else if (e.key === 'ArrowUp') S.bouger(0, -1); else if (e.key === 'ArrowDown') S.bouger(0, 1);
    else if (e.key === 'n' || e.key === 'N') changerMonde(e.shiftKey ? -1 : 1);
  }, true);

  const mb = document.getElementById('mondebtn'), mo = document.getElementById('monde');
  if (mb) { if (Q.get('hud') === '0' || CAP) mb.style.display = 'none'; mb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); selecteur.basculer(); }); }
  if (mo && !DEMO_OK && Q.get('hud') !== '0' && !CAP) {
    mo.innerHTML = logo('monde_' + MONDE.id, MONDE.nom) + '<br><div class="s"></div>'; mo.lastChild.textContent = MONDE.sous;      // UI-LIBRE titre en image
    setTimeout(() => mo.classList.add('on'), 250); setTimeout(() => mo.classList.remove('on'), 3600);
  }
}
// <<< MONDES
hint.textContent = isTouch
  ? (window.isSecureContext && !tilt.off ? 'Tilt your phone to steer · one finger to accelerate · two to brake' : 'One finger to accelerate · swipe to steer · two fingers to brake')
  : 'Arrows to drive · Brake + turn to drift · J junctions · Tab worlds · V demo';      // MONDES : N ; PARTIE : P
if (Q.get('hud') !== '0' && !CAP && !DEMO_OK) hint.classList.add('on');

try {
  errBox.dataset.stage = 'Shaders';
  await finishPrograms(gl, CAP);
  // Pour les films, le tout premier plan doit être reproductible. En jeu,
  // les volumes de base permettent de démarrer même sur un réseau lent.
  if (CAP) await Promise.all([sceneryReady,grain.ready,relief.ready]);
  heroMesh.checkShadow();
  sunlight.check();
} catch (e) { fail(String(e.message || e)); throw e; }
errBox.dataset.stage = 'Render targets';
resize();
initEnv();
errBox.dataset.stage = 'Scenery · ' + MONDE.id;
world.build(0);
uploadWorld();
if (!scenery.ready) sceneryReady.then(() => {
  if (!lost && scenery.ready && !scenery.active) uploadBoxes();
});
cam.heading = world.road.at(world.p.s, tA).th;
if (DEMO_OK && !userActive) demoStart();
updateCamera(0);
errBox.dataset.stage = 'First frame · ' + MONDE.id;
if (!CAP && !lost) await warmRenderer();
delete errBox.dataset.stage;
window.game = { scenery, ready: Promise.all([meshReady, peopleReady]).then(() => ({triangles: heroMesh.tris, people: pietons.pret})), stunt, world, cam, gl, T, get time() { return time; }, input };
// >>> CRASH
window.game.crash = crash;
window.game.score = score;
window.game.sound = sound;
window.game.pietons = pietons;
// <<< CRASH
window.game.casse = casse;       // CASSE
window.game.demo = demo; window.game.newRace = newRace;         // DÉMO
if (CAP) {
  // La lecture dans la galerie utilise la même horloge que l’export, à la taille de sa fenêtre.
  {
    // The film walks the same 120 Hz clock as play. Keep accumulated dirty
    // buffers for the next displayed frame. No speculative WebGL renders.
    let takeStep = 0, drawnStep = 0;
    window.__seekTake = (step, paint = true) => {
      if (!Number.isInteger(step) || step < takeStep) throw Error('Reload a take to rewind it');
      while (takeStep < step) { simulate(STEP); takeStep++; }
      if (paint) {
        tick(0, (takeStep - drawnStep) * STEP);
        drawnStep = takeStep;
      }
      return canvas;
    };
  }
  window.__frame = (ms) => {
    // Inspecter le maillage sous un autre angle sans faire avancer la simulation.
    if (ms===0 && window.__vue) { resize(); updateCamera(0); }
    tick(ms / 1000);
  };
  /* >>> PARTIE */ window.__pollPad = pollPad;      // essais : manette simulée lue à la demande (dev/essai_flux.mjs) /* <<< PARTIE */
  window.__shot = (q = 0.92) => canvas.toDataURL('image/jpeg', q);
  window.__ready = true;
} else requestAnimationFrame(loop);

