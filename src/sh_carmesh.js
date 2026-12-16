// Voiture du joueur en vrai maillage (construit en code dans Blender, pièce par pièce). Le rendu reste le nôtre :
// une matière par numéro, reflets pris dans le cube d'environnement, bandes calculées, vitres en transparence.
import { MONDE } from './monde.js';
import { HEAD, COMMON } from './sh_common.js';
import { FOLDS, SURFACES } from './sh_bodywork.js';
import { CAGE_GLSL } from './cage.js';      // CAGE
// >>> DÉTAIL outils d'habillage partagés avec les voitures tracées au rayon : dessous de caisse en relief, verre brisé
import { DETAIL_GLSL } from './sh_car.js';
// >>> MONDES phares et feux allumés la nuit
import { adapteCarMesh } from './sh_mondes.js';
// <<< MONDES
// <<< DÉTAIL

// Numéros de matière, dans l'ordre de carmesh.js :
// 0 paint, 1 chrome, 2 glass, 3 rubber, 4 black, 5 lens_red, 6 lens_clear, 7 lens_amber, 8 reflector, 9 leather,
// 10 interior_dark, 11 wheel_metal, 12 brake, 13 under, 14 wood, 15 dial

export const CARMESH_VS = HEAD + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aMg;      // matière + 16 × groupe, occlusion de 0 à 255
uniform mat4 uViewProj;
uniform vec3 uCarPos;
uniform mat3 uCarRot;
uniform vec4 uRoue;      // pivot de la roue, 1 si c'est une roue
uniform vec2 uSpin;      // angle de roulement, angle de braquage
// dégâts, mêmes uniformes que les voitures tracées au rayon (posés par crash.carUniforms)
uniform float uDmgOn;
uniform vec4 uDmgA;      // quatre enfoncements : position locale, profondeur
uniform vec4 uDmgB;
uniform vec4 uDmgC;
uniform vec4 uDmgD;
uniform vec4 uDmgR;      // leur étalement (1 / m²)
uniform vec4 uCrush;     // raccourcissement avant, arrière ; décalage du choc avant, arrière (-1 gauche … 1 droite)
uniform vec4 uCrush2;    // pavillon affaissé, capot gondolé, coffre gondolé
uniform vec4 uWheel;     // roue pliée : AVG, AVD, ARG, ARD
uniform vec4 uCrashC;    // pare-chocs arrière (0 en place, 0 à 1 il pend, 2 arraché), vitres (1 étoilées, 2 tombées), feux arrière cassés, pare-chocs avant
uniform vec4 uCrashD;    // feux de détresse, côté du pare-chocs avant qui pend, côté de l'arrière
${CAGE_GLSL}
${FOLDS}
out float vDmg;
out vec3 vLocal;
out vec3 vRest;
out vec3 vNrm;
out vec3 vWorld;
out vec2 vMg;
void main(){
  vec3 p = aPos, n = aNrm;
  float grp = floor(aMg.x / 16.0 + 0.01);
  float dmg = 0.0;
  bool roue = uRoue.w > 0.5, casse = uDmgOn > 0.5;
  if (roue) {
    float c = cos(uSpin.x), s = sin(uSpin.x);
    p.yz = vec2(p.y * c - p.z * s, p.y * s + p.z * c);
    n.yz = vec2(n.y * c - n.z * s, n.y * s + n.z * c);
    c = cos(uSpin.y); s = sin(uSpin.y);
    p.xz = vec2(p.x * c + p.z * s, -p.x * s + p.z * c);
    n.xz = vec2(n.x * c + n.z * s, -n.x * s + n.z * c);
    if (casse) {
      // roue pliée : elle braque de travers et se couche ; les roues avant reculent avec le nez écrasé
      bool avant = uRoue.z > 0.0;
      float cote = sign(uRoue.x);
      float wb = avant ? (uRoue.x < 0.0 ? uWheel.x : uWheel.y) : (uRoue.x < 0.0 ? uWheel.z : uWheel.w);
      if (wb > 0.0) {
        float a1 = wb * 0.42 * cote, a2 = wb * 0.30 * cote;
        c = cos(a1); s = sin(a1);
        p.xz = vec2(p.x * c + p.z * s, -p.x * s + p.z * c); n.xz = vec2(n.x * c + n.z * s, -n.x * s + n.z * c);
        c = cos(a2); s = sin(a2);
        p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c); n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
      }
      if (avant) p.z -= panelDepth(uRoue.x,uCrush.x,uCrush.z) * 0.24;
    }
    p += uRoue.xyz;
  } else if (casse) {
    // zones de froissement : l'avant et l'arrière se raccourcissent en accordéon, le pavillon s'affaisse
    const float ZF = 1.10, LF = 1.25, ZR = -1.68, LR = 0.66;
    float cf = panelDepth(p.x,uCrush.x,uCrush.z), cr = panelDepth(p.x,uCrush.y,uCrush.w);
    if ((p.z > ZF && cf > 0.) || (p.z < ZR && cr > 0.)) {
      bool front = p.z > 0.;
      float z0 = front ? ZF : ZR;
      float len = front ? LF : LR;
      float force = front ? cf : cr;
      float t = abs(p.z-z0)/len;
      float ratio = 1.-min(force/len,front ? .62 : .60);
      vec3 wing = wingFold(p,front ? force : 1.6*force);
      float side = sign(p.x);
      p.x += side * wing.x;
      n.yz -= side*n.x * wing.yz;
      p.z = z0 + (p.z-z0)*ratio;
      n.z /= ratio;
      dmg += force*(front ? 2.6 : 3.2)*smoothstep(0.,.5,t);
    }
    if (uCrush2.x > 0.0 && p.y > 0.86) {
      float h=p.y-.86;
      float t=smoothstep(.0,.39,h);
      vec3 roof=roofFold(p);
      p.y-=h*roof.x;
      n.y/=max(.26,1.-roof.x);
      n.xz+=n.y*h*roof.yz;
      p.x+=sign(p.x)*.11*t*uCrush2.x;
      dmg += uCrush2.x * 3.0 * t;
    }
    // Le bord du capot se relève du côté chargé et forme un pli en biais.
    vec3 fold = foldProfile(aPos)+railBend(aPos);
    n.xz -= n.y*fold.yz;
    n = normalize(n);
    p.y += fold.x;
    dmg += abs(fold.x)*4.8;
    // quatre enfoncements : la tôle recule vers le cœur de la caisse, en plis irréguliers, et la normale suit
    for (int i = 0; i < 4; i++) {
      vec4 D = i == 0 ? uDmgA : (i == 1 ? uDmgB : (i == 2 ? uDmgC : uDmgD));
      if (D.w <= 0.0) continue;
      float r1 = i == 0 ? uDmgR.x : (i == 1 ? uDmgR.y : (i == 2 ? uDmgR.z : uDmgR.w));
      vec3 q = aPos - D.xyz;
      float dist2 = dot(q,q)*r1;
      if (dist2 > 2.85) continue;
      float k = D.w * exp(-dist2*dist2);
      bool flank=abs(D.x)>.58 && abs(D.z)<2.02;
      vec3 dir = normalize(D.y > 1.0 ? vec3(0.,-1.,0.) :
        vec3(-D.x,0.065,-D.z*(flank ? .14 : .47)));
      // Le pli remonte en travers du creux, puis ressort sous le jonc.
      // Différentielle analytique du déplacement, y compris les deux arêtes.
      vec3 axis=vec3(.16,1.,uPleat[i])*sqrt(r1);
      float u=dot(q,axis);
      vec2 scale=vec2(4.5,6.0);
      vec2 x=(vec2(u)+vec2(.065,-.225))*scale;
      vec2 ridge=max(vec2(0.),1.-abs(x));
      float amp=min(.061,D.w*.235)*smoothstep(.022,.145,D.w);
      vec2 load=amp*vec2(.87,-1.);
      float foldHeight=dot(ridge*ridge,load);
      float slope=dot(-2.*scale*sign(x)*ridge,load);
      float envelope=max(0.,1.-.52*dist2);
      vec3 g=q*r1*(-4.*dist2*k-2.08*envelope*foldHeight)
             +axis*(envelope*envelope*slope);
      n=normalize(n-g*dot(dir,n)/max(.35,1.+dot(dir,g)));
      p+=dir*(k+foldHeight*envelope*envelope);
      dmg+=k*4.3 + abs(slope)*.49*envelope;
    }
    // pare-chocs qui pend d'un côté avant de tomber
    if (grp > 0.5 && grp < 2.5) {
      float hg = grp < 1.5 ? uCrashC.w : uCrashC.x, sd = 0.5 + 0.5 * p.x * (grp < 1.5 ? uCrashD.y : uCrashD.z) / 0.96;
      if (hg > 0.0 && hg < 1.5) { p.y -= hg * 0.30 * sd; p.z += (grp < 1.5 ? 1.0 : -1.0) * hg * 0.06 * sd; }
    }
  }
  // >>> CAGE forme d'ensemble : déplacement direct, normale corrigée par le gradient du champ (différences finies)
  if (casse && uCage2.w > 0.5) {
    vec3 o = cageOff(p);
    const float e = 0.02;
    vec3 jx = (cageOff(p + vec3(e, 0.0, 0.0)) - o) / e, jy = (cageOff(p + vec3(0.0, e, 0.0)) - o) / e, jz = (cageOff(p + vec3(0.0, 0.0, e)) - o) / e;
    n = normalize(n - vec3(dot(jx, n), dot(jy, n), dot(jz, n)));
    p += o; dmg += length(o) * 1.5;
  }
  // <<< CAGE
  vDmg = min(dmg, 1.0);
  vLocal = p;
  // Pour une roue, aPos est déjà relatif au moyeu, avant rotation.
  vRest = aPos;
  vNrm = n;
  vMg = vec2(aMg.x, aMg.y * (1.0/255.0));
  vWorld = uCarPos + uCarRot * p;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
  // pare-chocs arraché : ses triangles sortent de l'image
  if (uDmgOn > 0.5 && ((grp == 1.0 && uCrashC.w > 1.5) || (grp == 2.0 && uCrashC.x > 1.5))) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const CARMESH_FS = adapteCarMesh(HEAD + COMMON + `
in vec3 vLocal;
in vec3 vRest;
in vec3 vNrm;
in vec3 vWorld;
in vec2 vMg;
uniform mat3 uCarRot;
uniform vec3 uCarPos;
uniform vec4 uCarRoad;    // s, d, cap de la route, angle des roues
uniform vec4 uCarState;   // frein, braquage, vitesse, 1 = voiture du joueur
uniform vec3 uPaint;
uniform vec3 uPaint2;
uniform highp samplerCube uEnv;
uniform float uEnvOn;
uniform float uPass;      // 0 : pièces opaques ; 1 : vitres et verres, en transparence
uniform vec4 uRoue;
uniform float uDmgOn;
uniform vec4 uCrashC;
uniform vec4 uCrashD;
in float vDmg;
uniform highp sampler2DShadow uShadow;   // la voiture vue du soleil, dans son propre repère
uniform mat4 uShadowMat;
uniform float uShadowOn;
out vec4 o;
// >>> DÉTAIL
uniform vec4 uCrush2;
${DETAIL_GLSL}
${SURFACES}
// <<< DÉTAIL

// Ombre que la voiture porte sur elle-même : le pavillon sur le coffre, le becquet, les rétroviseurs, l'habitacle.
float ombrePropre(vec3 p, vec3 n){
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMat * vec4(p + n * 0.016, 1.0);
  vec3 q = sc.xyz * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 1.0;
  float t = 1.5 / float(textureSize(uShadow, 0).x), z = min(q.z,1.0) - 0.0016;
  float s = texture(uShadow, vec3(q.xy, z)) * 2.0;
  s += texture(uShadow, vec3(q.xy + vec2(t, t), z)) + texture(uShadow, vec3(q.xy + vec2(-t, t), z));
  s += texture(uShadow, vec3(q.xy + vec2(t, -t), z)) + texture(uShadow, vec3(q.xy + vec2(-t, -t), z));
  return s / 6.0;
}

vec3 envAt(vec3 R, float lod){
  if (uEnvOn > 0.5) {
    vec3 e = textureLod(uEnv, R, lod).rgb;
    if (uLdr > 0.5) e = e * e * 16.0;
    return e;
  }
  vec3 sol = mix(vec3(0.045, 0.040, 0.036), hazeColor(R), smoothstep(-0.05, 0.0, R.y) * 0.6);
  return R.y > 0.0 ? skyBase(R) : sol;
}
vec3 doux(vec3 e, float k){ return e / (1.0 + k * max(e.r, max(e.g, e.b))); }

void main(){
  vec3 p = vLocal;
  // >>> DÉTAIL taille d'un pixel sur la surface, pour l'anticrénelage des motifs
  vec3 pxX=dFdx(vLocal), pxY=dFdy(vLocal);
  { vec3 fw = abs(pxX)+abs(pxY); gPx = 0.5 * (fw.x + fw.y + fw.z) + 1e-5; }
  // <<< DÉTAIL
  float m = floor(mod(vMg.x, 16.0) + 0.5);
  float ao = vMg.y;
  vec3 n = normalize(vNrm);
  // tôle froissée : dans les zones touchées, la surface prend des facettes vives (la normale vient de la forme déformée)
  float stress = 0.;
  if (vDmg > 0.03) {
    vec3 nf = cross(pxX,pxY);
    nf *= inversesqrt(max(1e-22,dot(nf,nf)));
    if (dot(nf, n) < 0.0) nf = -nf;
    stress = 1. - clamp(dot(nf,n),0.,1.);
    n = normalize(mix(n, nf, smoothstep(0.06, 0.60, vDmg) * 0.38));      // TÔLE : des facettes discrètes ; à 0,85 chaque triangle du maillage ressortait
  }
  // Un reflet suit le creux de chaque panneau et les arêtes d'un pli.
  // Perturbation en espace objet pour garder le motif fixé à la tôle.
  float ridge=0.0;
  if (m < 0.5) {
    float skin = 1.0 - smoothstep(0.008,0.036,gPx);
    // Pli du panneau et peau d'orange du vernis. La matière reste attachée
    // au maillage de repos quand la tôle se déforme.
    vec2 metalUV=vRest.xz+vec2(.48,.84)*vRest.y;
    vec2 peel=texture(uGrain,metalUV*1.4).gb-.5;
    n.xz+=peel*.018*skin;
    vec3 wave = sin(vRest.zxy * vec3(7.2,10.1,11.5) + vRest.yzx*4.1);
    n += wave * (0.006 + skin * 0.003);
    // Le flanc embouti renvoie un trait de ciel sous la ceinture. Sur le
    // retour de tôle, la seconde pente reprend la couleur de la chaussée.
    float flank = smoothstep(.64,.90,abs(n.x)) * (1.-smoothstep(1.87,2.21,abs(vRest.z)));
    float moulding = vRest.y-.81-.015*vRest.z;
    float band = 1.-smoothstep(.008,.067,abs(moulding));
    n.y += flank * (.058 + .105*band - .135*(1.-smoothstep(.0,.047,abs(moulding+.044))));
    if (vDmg > 0.05) {
      // L'émail éclate aux ruptures de pente. La lumière reste attachée
      // aux arêtes géométriques quand la caméra tourne autour de l'épave.
      ridge = smoothstep(.018,.22,stress)*smoothstep(.28,.90,vDmg)*skin;
    }
    n = normalize(n);
  }
  vec3 nW = normalize(uCarRot * n);
  vec3 rdW = normalize(vWorld - uCam);
  vec3 V = -rdW;
  if (dot(nW, V) < 0.0) { nW = -nW; n = -n; }
  float ndv = clamp(dot(nW, V), 0.0, 1.0);
  vec3 R = reflect(rdW, nW);
  float ax = abs(vRest.x);
  vec2 sunL = sunLocal(uCarRoad.z);
  float tEl = sunTanEl();
  float vis = 1.0 - palmShadow(vec2(uCarRoad.x + p.z, uCarRoad.y + p.x), p.y, sunL, tEl);
  float localShade=streetShade(vWorld);
  vis*=1.-.87*localShade;
  // >>> DÉTAIL même calcul, mais les deux ombres sont gardées à part : le dessous de caisse s'en sert sans l'occlusion cuite (elle le noircit)
  float visD = vis * (uShadowOn > 0.5 ? ombrePropre(p, n) : 1.0);
  vis = uShadowOn > 0.5 ? visD * smoothstep(0.02, 0.22, ao) : vis * smoothstep(0.10, 0.50, ao);   // ombre propre ; sans elle, le soleil n'entre pas dans les creux
  // <<< DÉTAIL
  float ndl = max(dot(nW, uSunDir), 0.0);
  float rs = clamp(dot(R, uSunDir), 0.0, 1.0);
  float sunSpec = pow(rs, 900.0) * 55.0 + pow(rs, 60.0) * 1.1;
  vec3 sun = SUN_E * ndl * vis;
  vec3 amb = ambient(nW) * ao*(1.-.15*localShade);
  if (m<3.5 || (m>=4.5 && m<8.5) || (m>10.5 && m<12.5))
    amb += roadBounce(uCarRot*p,vWorld.y,nW)*ao;
  float aoR = mix(0.30, 1.0, ao);
  vec3 col;
  float alpha = 0.0;

  if (m < 0.5) {
    // peinture vernie : deux bandes crème, paillettes, poussière en bas de caisse
    float up = smoothstep(0.28, 0.55, n.y);
    float aa = clamp(gPx*0.42, 0.002, 0.035);
    float st = smoothstep(0.076-aa,0.076+aa,ax) * (1.0-smoothstep(0.304-aa,0.304+aa,ax)) * up;
    float pinD = min(abs(ax - 0.048), abs(ax - 0.332));
    float pin = (1.0-smoothstep(0.005-aa,0.005+aa,pinD))*min(1.0,0.008/aa)*up;
    // Deux filets sérigraphiés, qui se rejoignent devant le passage de roue.
    float coach = 0.;
    if (ax>.83 && abs(vRest.z)<1.01 && vRest.y<.60) {
      float slope = smoothstep(.49,.99,-vRest.z);
      float lineY = vRest.y-.393-.046*slope;
      float width = .022-.009*slope;
      float body = 1.-smoothstep(width-aa,width+aa,abs(lineY));
      float keyline = (1.-smoothstep(.004-aa,.004+aa,abs(lineY-.043+.015*slope)))*min(1.,.006/aa);
      coach = max(body,keyline)*smoothstep(.54,.91,abs(n.x))*(1.-smoothstep(.89,.96,abs(vRest.z)));
    }
    vec3 alb = mix(uPaint, uPaint2, max(max(st, pin*.9),coach*.86));
    float dust = (1.0-smoothstep(0.24, 0.62, vRest.y)) * (0.45 + 0.55 * vnoise(vec2(vRest.z * 5.0, vRest.y * 9.0))) * 0.40;
    alb = mix(alb, vec3(0.19, 0.16, 0.125), dust * 0.55);
    // Reflet clair de la couche de vernis, pigment plus dense face caméra.
    float F=.044+.956*pow(1.-ndv,5.);
    float flip=smoothstep(.09,.73,1.-ndv)*(1.-st)*(1.-dust);
    alb*=mix(vec3(1.),vec3(.89,1.085,1.14),flip);
    vec3 dif = alb * (sun + amb) * (0.72 + 0.28 * ndv);
    // Le vernis renvoie un lobe net. La base métallisée garde un reflet
    // teinté plus large, sans double échantillonnage sur le profil tactile.
    float rough = min(1.0, dust + vDmg*0.76);
    vec3 e1 = doux(envAt(R, 0.22 + rough*2.0), 0.17);
    vec3 e2 = uQ > 0.5 ? doux(envAt(R, 2.85), 0.35) : e1;
    float rim = pow(1.0-ndv, 2.0);
    vec3 baseCoat = e2 * alb * (0.16 + rim * 0.42) * (1.0 - st);
    float glint = pow(rs, 105.) * (.17 + .64*rim);
    col = (dif + baseCoat * aoR) * (1.0 - F*0.48)
      + e1 * (F*1.30+.064*ndv) * aoR + SUN_E * (sunSpec + glint) * vis * (1.0-rough*0.64);
    // Sous le vernis, l'alu réfléchit la teinte à travers deux épaisseurs
    // de laque. Garder les bandes crème opaques et les bas de caisse mats.
    vec3 pigment = alb/max(.09,max(alb.r,max(alb.g,alb.b)));
    float coat = (1.-rough)*(1.-st)*(1.-F)*aoR;
    col += pigment * (e2*.101 + e1*.052) * coat * (.57 + .54*rim);
    // L'épaisseur du vernis se lit dans la bande claire qui longe
    // l'épaule. Les éraflures cassent ce filet sur la carrosserie froissée.
    float lip=.811+.044*smoothstep(.68,1.9,abs(vRest.z))-.071*smoothstep(1.92,2.27,abs(vRest.z));
    float rollLine=(1.-smoothstep(.002,.016+aa,abs(lip-vRest.y)))*smoothstep(.78,.902,ax);
    col+=(e2*.32+vec3(.075,.059,.052))*rollLine*(1.-rough)*aoR;
    col += streetCoat(R,nW,ndv,vWorld.y)*aoR*(1.-.53*rough);
    // Le galbe des ailes au-dessus des roues prend un petit filet du ciel.
    if (ax>.82 && vRest.y<.845) {
      float arch = length(vec2(vRest.z-(vRest.z>0.?1.4:-1.38),vRest.y-.345));
      float curve = 1.-smoothstep(.003,.025+aa,abs(arch-.418));
      col += curve*(.48+.52*nW.y)*smoothstep(.51,.93,abs(n.x))*
        (min(e2,vec3(1.))*.27 + vec3(.07,.085,.095)+.18*amb)*coat;
    }
    col = waterBeads(col,vRest,n,e1,sun+amb,coat);
    // Emboutissage, jeu entre panneaux et mince reflet de leur biseau.
    vec3 bp=vec3(abs(vRest.x),vRest.yz);
    vec2 sideBox=abs(bp.zy-vec2(.15,.646))-vec2(.522,.215);
    float edgeSide=length(max(sideBox,0.))+min(max(sideBox.x,sideBox.y),0.)-.041;
    float edgeDeck=max(bp.x-.718,abs(bp.z+1.93)-.312);
    float edgeHood=max(bp.x-.742,abs(bp.z-1.491)-.643);
    float cut=abs(n.x)>.54&&bp.x>.8?abs(edgeSide):
      (n.y>.46&&bp.y>.8?min(abs(edgeDeck),abs(edgeHood)):1.);
    float cov=min(1.,.005/(.001+gPx));
    float seam=(1.-smoothstep(.001,.004+aa,cut))*cov;
    float bevel=(1.-smoothstep(.001,.004+aa,abs(cut-.007)))*cov;
    col=mix(col,vec3(.004)*amb,seam*.91);
    col+=bevel*(min(e2,vec3(1.))*.12+sun*.032)*aoR;
    // Filtrer les inclusions en fonction de la taille couverte par un pixel.
    // À distance, seule la couleur du reflet large reste visible.
    if(gPx<.006 && coat>0.01 && vis>.01) {
      vec3 fc=floor(vRest*380.);
      float fk=hash21(fc.xz+fc.y*17.);
      vec3 fn=normalize(nW+(hash32(fc.xz+fc.y*5.)-.5)*.55);
      float flake=smoothstep(.90,.99,fk)*pow(max(dot(fn,normalize(V+uSunDir)),0.),26.);
      col+=SUN_E*(flake*.83*vis*coat*(1.-smoothstep(.0014,.006,gPx)));
    }
    // TÔLE abîmée (les plaques sombres en mosaïque faisaient un camouflage en pixels) : le vernis se ternit par larges plages douces,
    // de fines rayures allongées mettent l'apprêt à nu, quelques éclats de métal au plus fort du choc
    if (vDmg > 0.075) {
    float dg = smoothstep(0.08, 0.60, vDmg);
    float plage = vnoise(vec2(vRest.z * 2.3 + vRest.y * 1.1, vRest.x * 2.1 - vRest.y * 1.7)) * 0.6 + vnoise(vec2(vRest.z * 5.1 - vRest.y * 2.0, vRest.x * 4.7 + vRest.y * 3.1) + 9.0) * 0.4;
    float terne = dg * (0.40 + 0.60 * smoothstep(0.30, 0.70, plage));
    vec3 mat = alb * (sun + amb) * 0.80 + doux(envAt(R, 4.0), 0.5) * 0.05 * aoR;        // peinture sans vernis : plus de reflet net
    col = mix(col, mat, terne * 0.85);
    vec3 nu = vec3(0.30, 0.30, 0.31) * (sun + amb) + envAt(R, 3.0) * 0.16 * aoR;
    float ry = vnoise(vec2(vRest.z * 3.5 + vRest.y * 6.0, vRest.y * 70.0 + vRest.x * 45.0)) * 0.7 + vnoise(vec2(vRest.z * 9.0, vRest.y * 120.0 - vRest.x * 80.0) + 3.0) * 0.3;
    col = mix(col, nu, smoothstep(0.71, 0.81, ry) * dg * 0.55);
    float chip = vnoise(vec2(vRest.z * 47.0 + vRest.y * 21.0, vRest.x * 43.0 - vRest.y * 29.0));
    float eclat = max(smoothstep(.80,.90,chip)*smoothstep(.45,.85,vDmg),ridge*smoothstep(.32,.65,chip));
    col = mix(col,vec3(.11,.105,.096)*(sun+amb),ridge*.65);
    nu += min(e1,vec3(1.25))*ridge*.39;
    col = mix(col, nu * 1.25, eclat * 0.8);
    }
    if (uDmgOn > 0.5) col = paintTransfer(col,vRest,sun+amb,e2);
  } else if (m < 1.5) {
    // chrome
    float polish=texture(uGrain,vec2(vRest.x+vRest.z,vRest.y*5.)*.86).r;
    col = envAt(R,0.66+polish*.78) * vec3(.78,.795,.82) * aoR + SUN_E * sunSpec * vis;
    col *= .94+.12*polish;
  } else if (m < 2.5 || (m > 5.5 && m < 6.5)) {
    // vitres teintées et verres de phare : reflet ajouté, ce qui est derrière assombri
    float Fg = 0.085 + 0.915 * pow(1.0 - ndv, 5.0);
    vec3 e0 = envAt(R, 0.0);
    // >>> RÉALISME vitres teintées (on voyait l'habitacle comme sans vitre) ; reflet moins écrasé (avant : e0² / (e0 + 0.75), 60 % transmis)
    e0 = e0 / (1.0 + 0.22 * max(e0.r, max(e0.g, e0.b)));
    col = e0 * Fg * 0.92 + SUN_E * sunSpec * vis * 0.6;
    alpha = (1.0 - Fg) * (m < 2.5 ? 0.36 : 0.90);
    // Fils chauffants sous le verre, sérigraphie en bord de lunette.
    if(m<2.5){
      bool rear=vRest.z<-.68&&abs(n.z)>.28;
      vec2 pane=vec2(vRest.x+vRest.z*.43,vRest.y+vRest.z);
      vec4 soot=texture(uGrain,pane*.73)-.5;
      float dust=smoothstep(.07,.38,soot.a+.37*soot.r);
      float fine=1.-smoothstep(.005,.028,gPx);
      if(rear){
        float line=abs(fract(vRest.y*27.5+.42)-.5);
        float bus=(1.-smoothstep(.006,.02,abs(abs(vRest.x)-.592)));
        float wire=(1.-smoothstep(.018,.054+gPx*12.,line))*step(abs(vRest.x),.587);
        float film=(wire*.33+bus*.37)*fine;
        col+=vec3(.18,.095,.037)*film*(sun+amb);
        alpha*=1.-film;
      }
      col+=min(e0,vec3(1.))*vec3(.048,.065,.069)+(.021*dust)*amb;
      col = waterBeads(col,vRest,n,e0,sun+amb,1.);
      alpha*=.94-.086*dust;
    } else if(vRest.z>1.7){
      // Prismes verticaux bombés des deux verres de phare.
      vec2 cell=vec2(abs(vRest.x)-.72,vRest.y-.64);
      float ribs=.5+.5*cos(cell.x*414.);
      float ring=length(cell)/.1;
      float relief=(ribs-.45)*(1.-smoothstep(.005,.016,gPx));
      col*=.60+.44*relief+.26*smoothstep(.69,.85,ring)+.70*exp(-ring*ring*6.);
      col+=vec3(.31,.28,.23)*(sun+amb)*max(0.,relief)*.31;
    }
    // <<< RÉALISME
    if (uDmgOn > 0.5 && m < 2.5 && uCrashC.y > 0.5) {
      bool lat = abs(vRest.x)>0.58 && abs(n.x)>0.48;
      vec2 uv = lat ? vec2(vRest.z,vRest.y-1.06) : (vRest.z > 0.0 ?
        vec2(vRest.x,(vRest.y-1.06)*1.9) : vec2(vRest.x,vRest.z+1.20));
      float hole;
      float crack = brokenPane(vRest,uv,lat,vRest.z>0.0,0.31,hole);
      vec3 shard = vec3(0.80,0.86,0.84)*(amb+SUN_E*(0.25+ndl*vis))*0.62 + SUN_E*pow(rs,14.0)*0.5*vis;
      shard += min(e0,vec3(1.4))*.25*crack;
      col = mix(col,shard,crack)*(1.0-hole);
      alpha = mix(alpha*(1.0-crack),1.0,hole);
    } else if (uDmgOn > 0.5 && m>5.5 && vRest.z>1.65 &&
        mod(floor(uCrashD.w/(vRest.x<0.0 ? 1.0 : 2.0)),2.0)>0.5) {
      col = brokenReflector(vRest.xy,sun+amb,e0);
      alpha = 0.08;
    }
  } else if (m < 3.5) {
    // gomme
    float F = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
    col = vec3(0.017, 0.017, 0.018) * (sun + amb) + envAt(R, 4.0) * 0.05 * F * aoR;
    if (uRoue.w>.5){
      vec3 wheel=vRest;
      float rr=length(wheel.yz);
      float fall=1.-smoothstep(.013,.043,gPx);
      float bead=(1.-smoothstep(.001,.004+gPx,abs(rr-.247)))*.54+(1.-smoothstep(.001,.004+gPx,abs(rr-.304)))*.68;
      float ribs=cos(rr*770.)*(1.-smoothstep(.003,.008,gPx));
      float belt=abs(wheel.x);
      float tracks=1.-smoothstep(.003,.006+gPx,abs(fract(belt*22.)-.51)*.045);
      float patina=texture(uGrain,vec2(wheel.y,wheel.z)*1.3).r;
      col*=1.+(bead+.18*ribs+.29*patina)*fall;
      if(rr>.319){
        col*=1.-.74*tracks*fall;
        if(uQ>.5 && gPx<.026)col*=treadBlocks(belt,atan(wheel.y,wheel.z+.00001),rr);
      }
      float shoulder=smoothstep(.278,.32,rr)*(1.-smoothstep(.325,.341,rr));
      col+=vec3(.019,.018,.016)*shoulder*(.42+.58*patina)*(sun+amb)*fall;
    }
  } else if (m < 4.5) {
    // plastique et peinture noirs
    float F = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
    col = vec3(0.013, 0.013, 0.014) * (sun + amb) + doux(envAt(R, 3.0), 0.3) * 0.30 * F * aoR + SUN_E * sunSpec * vis * 0.05;
    // Panneau arrière nervuré, avec un cabochon central émaillé.
    if (uRoue.w<.5 && vRest.z< -2.24 && ax<.711 && abs(vRest.y-.71)<.133) {
      vec2 cap = vec2(vRest.x,vRest.y-.715);
      float r = length(cap);
      if (r < .05 && vRest.z< -2.283) {
        float w = min(.015,.6*gPx+.0002);
        float rim = 1.-smoothstep(.0008,.002+w,abs(r-.044));
        float stripes = 1.-smoothstep(.001,.0035+w,min(abs(cap.y+.007),min(abs(cap.y+.017),abs(cap.y+.027))));
        float disc = (1.-smoothstep(.033-w,.033+w,r))*max(smoothstep(-w,w,cap.y-.001),stripes);
        vec3 gold = vec3(.97,.61,.22) * (.46+amb+.48*sun) + vec3(.24,.16,.09);
        col += gold*(disc+.44*rim)*(.46+.36*aoR);
      } else if (abs(vRest.z+2.254)<.002) {
        float y=cap.y+.005;
        float fin=.5+.5*cos(y*414.);
        float spec=.27+.73*fin*fin*(1.-smoothstep(.003,.012,gPx));
        float edge=1.-smoothstep(.002,.005+gPx,abs(abs(y)-.115));
        col += (spec*.045+edge*.15)*(vec3(.12,.155,.19)+min(amb+sun,vec3(1.3)));
      }
    }
  } else if (m < 5.5) {
    // Cabochons rouges. Prismes radiaux, anneaux de Fresnel et filament.
    // Les coordonnées de repos continuent de suivre les déformations.
    float feu=step(vRest.z,-1.5)*step(.6,vRest.y);
    vec2 q=vec2(.5,0.);
    float r=length(q);
    float detail=1.-smoothstep(.005,.019,gPx);
    float facets=sin(18.*atan(q.y,q.x+.0001))*sin(r*44.)*detail;
    float rings=cos(r*51.)*detail;
    float optic=.60+.32*cos(r*18.)+.19*rings+.21*facets;
    float crown=exp(-pow(abs((r-.753)*12.),2.));
    float bulb=exp(-3.95*dot(q,q));
    float on=(0.015 + 5.5 * uCarState.x);
    vec3 lamp=vec3(1.,.030,.006)*(.24+.37*optic+1.38*crown)
             +vec3(1.,.116,.039)*bulb*(1.07+.65*uCarState.x);
    col=vec3(.256,.009,.006)*(ambient(nW)+SUN_E*(.29+ndl*vis))*(.58+.54*optic+bulb*.47);
    // Réflecteur annulaire, lentille centrale rouge sombre au repos.
    float lit = smoothstep(.29,.55,r)*(1.-smoothstep(.83,.965,r));
    float lens = 1.-smoothstep(.18,.68,r);
    float light = (.19+.81*lit+.27*bulb+.07*facets)*(.9+.1*q.y);
    col *= .54 + .35*lit + .35*(1.-lens);
    col += feu*lamp*on*light*(1.-.54*smoothstep(.91,1.,r));
    col += feu*vec3(.22,.018,.004)*(.34+lit)*aoR;
    col += feu*vec3(1.,.66,.40)*.24*(1.-smoothstep(.012,.062+gPx*5.,abs(r-.42)))*detail*max(0.,q.y+.28);
    col+=doux(envAt(R,.89),.46)*(.036+.118*pow(1.-ndv,3.)) + SUN_E * sunSpec * vis * .52;
    col+=vec3(.69,.51,.34)*feu*max(0.,q.y)*crown*.13;
    if (feu > 0.5 && uDmgOn > 0.5 && mod(floor(uCrashC.z / (p.x < 0.0 ? 1.0 : 2.0)), 2.0) > 0.5)
      col = crackedTail(q,amb+sun,doux(envAt(R,1.65),.32));
  } else if (m < 7.5) {
    // verre ambré
    col = vec3(0.55, 0.19, 0.012) * (ambient(nW) + SUN_E * (0.25 + ndl * vis)) * 0.55 + doux(envAt(R, 0.0), 0.3) * (0.03 + 0.30 * pow(1.0 - ndv, 4.0)) + SUN_E * sunSpec * vis * 0.5;
  } else if (m < 8.5) {
    // bol de réflecteur
    col = envAt(R, 2.0) * 0.72 * aoR + vec3(0.90, 0.84, 0.70) * 0.22 + SUN_E * sunSpec * vis * 0.3;
  } else if (m < 9.5) {
    // cuir fauve
    col = vec3(0.30, 0.165, 0.075) * (sun + amb) + envAt(R, 4.0) * 0.045 * pow(1.0 - ndv, 3.0) * aoR;
  } else if (m < 10.5) {
    col = vec3(0.028, 0.026, 0.025) * (sun + amb);
  } else if (m < 11.5) {
    // alliage des jantes
    col = vec3(0.34, 0.34, 0.35) * (sun + amb) * 0.55 + doux(envAt(R, 2.0), 0.2) * 0.55 * aoR + SUN_E * sunSpec * vis * 0.45;
    if (uRoue.w>.5 && uQ>.5) {
      float rr=length(vRest.yz);
      float turned=cos(rr*917.)*(1.-smoothstep(.002,.008,gPx));
      col*=.95+.12*turned+.28*trait(rr-.201,.004);
    }
    if (uRoue.w>.5) {
      float radius=length(vRest.yz);
      float rim=smoothstep(.195,.218,radius);
      float finish=.3+.7*smoothstep(.03,.107,abs(vRest.x));
      // Finition diamantée des branches et bord poli à l'extérieur.
      vec3 lathe=(.045+.15*rim+vec3(.3,.32,.35)*amb)*finish;
      col += lathe + smoothstep(.52,.96,abs(n.x))*vec3(.09,.087,.076);
      col *= .32;
    } else if (vRest.z< -2.38 && ax < .197 && vRest.y>.39 && vRest.y<.53) {
      col *= .11;
    }
  } else if (m < 12.5) {
    col = vec3(0.15, 0.145, 0.14) * (sun + amb) + envAt(R, 3.0) * 0.10 * aoR;
    if (uRoue.w>.5) {
      float rotor = length(vRest.yz);
      float burnish = smoothstep(.10,.13,rotor);
      col += (.046 + .066*burnish)*vec3(1.,.92,.8);
    }
  } else if (m < 13.5) {
    col = vec3(0.010, 0.010, 0.010) * (sun + amb);
    // >>> DÉTAIL le dessous n'est plus une dalle noire : ligne d'échappement et silencieux, arbre de transmission, pont, longerons, carter,
    // réservoir, dessinés en relief sur le plancher ; passages de roue en tôle poussiéreuse. Sur le toit ou en plein vol, il est éclairé.
    if (uRoue.w < 0.5) {
      if (n.y < -0.5 && p.y < 0.33) col = dessousCaisse(p.xz, uCarRot, V, visD, uPaint);
      else col = vec3(0.034, 0.031, 0.028) * (0.6 + 0.8 * vnoise(vec2(p.z * 14.0, p.y * 14.0 + p.x * 9.0))) * (SUN_E * ndl * visD + ambient(nW) * mix(0.35, 1.0, ao));
      col *= mix(0.14, 1.0, max(smoothstep(-0.55, 0.15, nW.y), smoothstep(0.35, 1.30, vWorld.y)));       // sombre seulement tourné vers le sol et près de lui
    }
    // <<< DÉTAIL
  } else if (m < 14.5) {
    // bois verni
    float F = 0.05 + 0.95 * pow(1.0 - ndv, 5.0);
    col = vec3(0.20, 0.075, 0.026) * (sun + amb) + envAt(R, 1.0) * F * 0.5 * aoR;
  } else {
    col = vec3(0.62, 0.60, 0.52) * (sun + amb) * 0.7;
    // Petit éclairage de plaque sous le bouclier arrière.
    if (vRest.z < -2.36) {
      float w=clamp(.62*gPx,.001,.014);
      float line=max(ax-.196,abs(vRest.y-.464)-.061);
      float trim=(1.-smoothstep(0.,.003+w,abs(line)))*min(1.,.004/w);
      vec2 sq=vec2(ax-.175,abs(vRest.y-.465)-.052);
      float screw=1.-smoothstep(.003,.006+w,length(sq));
      float light=1.-smoothstep(.015,.21,length(vec2(ax*.66,.545-vRest.y)));
      col=(col*.84+vec3(.30,.257,.178)*(.14+.74*light))*(1.-.76*max(trim,screw));
    }
  }
  // roue qui tourne vite : les branches se fondent
  if (uRoue.w > 0.5 && m > 0.5 && (m < 1.5 || m > 10.5) && m < 12.5) {
    vec3 moyen = vec3(0.105, 0.105, 0.110) * (ambient(nW) + SUN_E * ndl * vis) + envAt(R, 4.0) * 0.22;
    // Le cercle poli reste net même quand les branches se fondent.
    float band = smoothstep(.19,.212,length(vRest.yz));
    col = mix(col, moyen+vec3(.038,.04,.042), sat((uCarState.z - 6.0) / 24.0) * (.53-.48*band));
  }
  ${MONDE.id==='neon'?`
  if(m<2.5 && R.y>.06 && vWorld.y<7.71){
    vec2 tangent=vec2(sin(uCarRoad.z),cos(uCarRoad.z));
    vec2 side=vec2(tangent.y,-tangent.x);
    vec2 point=vWorld.xz-uCarPos.xz+R.xz*(7.71-vWorld.y)/R.y;
    vec2 at=uCarRoad.xy+vec2(dot(point,tangent),dot(point,side));
    float weight=(.117+.44*pow(1.-ndv,2.3))*(1.-.68*vDmg)*smoothstep(.06,.16,R.y);
    col+=aoR*ceilingBounce(at,.191)*weight;
  }`:''}
  // L'étincelle se lit dans le chrome et les lèvres de tôle. Elle
  // s'amortit sur la gomme et disparaît là où le vitrage est tombé.
  if (uStrike.w > .0) {
    float response = 1.;
    if (uPass > .5) response = m<2.5 ? .64*(1.-alpha) : .42;
    else if (m<.5) response = 1.-.33*vDmg+.49*ridge;
    else if (m<1.5 || m==11.) response=1.12;
    else if (m==3. || m==4. || m==9. || m==10.) response=.26;
    else if (m==13.) response=.52;
    col += strikeLight(vWorld,nW,V)*response;
  }
  vec3 fin = applyHaze(col, rdW, length(vWorld - uCam));
  if (uPass > 0.5) o = vec4(enc(fin, 0.0).rgb, alpha);
  else o = enc(fin, 0.0);
}
`);      // MONDES

export const CARMESH_DEPTH_FS = HEAD + `
void main(){}
`;
