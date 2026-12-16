import { avenues, moveAvenues } from './avenues.js';
import { populateLife, motionLife } from './neighborhood.js';
// Tout est ancré dans les coordonnées de la route. Ne consomme aucun tirage
// du trafic ou de la casse. Les copies éloignées restent hors chaussée.
import { MX } from './mondes.js';
import { MONDE } from './monde.js';
import { visible } from './visibility.js';

const coast=MONDE.id==='cote',night=MONDE.id==='neon',port=MONDE.id==='port',mesa=MONDE.id==='canyon';
const PI=Math.PI, TAU=2*PI;
const gondola=[[.74,.115,.046],[.004,.305,.30],[.75,.43,.073],[.74,.58,.39]];
const noise=i=>{const x=Math.sin(i*149.13+9.1)*1632.793;return x-Math.floor(x)};
const fabric=night?[[.028,.148,.19],[.39,.043,.081],[.137,.086,.269]]:[[.025,.304,.31],[.61,.10,.056],[.82,.438,.076]];
const junction=s=>Math.abs(s-Math.max(1,Math.round(s/MONDE.JCT))*MONDE.JCT);

const coral=[1,.065,.048],turquoise=[.018,.46,.57],marigold=[1,.41,.028];
const leather=[.46,.171,.038],straw=[.89,.527,.193];
// Les accessoires restent dans le repère de leur support. Seuls le chapeau
// et la bouée suivent des objets cassables, identifiés à la construction.
function hang(set,key,s,d,y,angle,k=1,color){
  const {x,z,th}=set.w.toRender(s,d,set.tmp);
  const m=set.library[key];
  const a={key,m,x,y,z,th:th+angle,k,color,s,d,angle,r:k*Math.hypot(m.x,m.y,m.z)};
  const type=key==='flamingo'?'kiosque':key==='tenGallon'?'cactus':null;
  if(type)a.support=set.casse.liste.find(o=>o.type===type&&Math.abs(o.s-s)<.02&&Math.abs(o.d-d)<.02);
  set.cameos.push(a);
}

export function populate(set,w){
  set.loose??=[];
  set.cameos??=[];
  for(const a of set.cameos)if(a.support?.parti && set.casse.partis.has(a.support.k)){
    a.start=set.casse.time;
    // La bouée rejoint le sable entre deux mâts. Sa trajectoire reste
    // fixée au décollage même si le quartier est reconstruit en plein vol.
    if(a.key==='flamingo'){
      const gap=ds=>set.casse.liste.every(o=>o.parti || o.type!=='mat' ||
        Math.abs(o.s-a.s-ds*(o.d-a.d)/11.4)>3.2);
      a.forward=[8.1,14.7,2.4,-4.2].find(gap)??8.1;
    }
    set.loose.push(a);
  }
  set.cameos.length=0;
  if(port)set.carriers=[];
  if(coast)for(const item of set.casse.liste){
    if(item.parti || item.type!=='bar')continue;
    set.at('festoon',item.s,24.5,w.sol(item.s,27.5));
  }
  const B=w.boxes,b0=Math.max(0,Math.floor((w.builtS-203)/120)),b1=Math.floor((w.builtS+680)/120);
  populateLife(set,w,b0,b1);
  avenues(set,w,b0,b1);
  for(let b=b0;b<=b1;b++){
    const s=120*b,r=noise(b);
    if(night && b%2===1){
      for(let i=0;i<3;i++)
        hang(set,'koi',s+29+i*4.8,13.96,10.01,-.58,1.03-.117*i,[coral,turquoise,marigold][i]);
    }
    if(night){      // AKYAZI : pas de tours de centre-ville derrière le boulevard de la côte
      const ns=night?'1':'0';
      for(const p of [28,92])if(junction(s+p)>43)
        set.at('midtown'+ns,s+p,-97-18*noise(s+p),-.5,.78,1.01+noise(2*s+p)*1.7,1,.1*r);
    }
    if(coast){
      if(b%9===6){
        const k=1.47;
        set.at('pier',s+88,80,-1.6,k,k,k,-1.24);
        const pivot=w.toRender(s+88,80,{});
        set.pivots.push({x:pivot.x,y:21*k-1.6,z:pivot.z,th:pivot.th-1.24,k});
      }
      if(b%3===1&&junction(s+35)>65)for(let i=0;i<3;i++)set.at('sail',s+26+i*19,107+52*noise(b+i),-1.56,.8+noise(b*11+i)*.77);
    }
    if(port){
      if(junction(s+60)>40){
        set.at('hoist',s+60,0,0);
        if(b%4===0||b%8===2)hang(set,'skipper',s+60,10.46,34,2.47);
        if(b%4===1)set.at('gate',s+51,0,0,1,1,1,PI*.5);
      }
      if(b%3===1)set.at('refinery',s+27,-78,0,1.06+r*.53);
    }
    if(mesa){
      if(b%8===2){
        hang(set,'aerostat',s+29,38,22,.75,1,coral);
        hang(set,'aerostat',s+96,92,47,.1,.81,turquoise);
        hang(set,'aerostat',s+130,25,44,.38,.63,marigold);
      }
      // Le tablier, les traversées et le profil de collision restent dégagés.
      for(let j=0;j<6;j++){
        const k=6*b+j,a=20*k+9+noise(k+127)*5;
        if(junction(a)<30||MX.gorge(a)>.01)continue;
        const edge=MX.W(a),g=noise(k*3+27);
        set.at('bluff'+Math.floor(4*noise(k+12)),a,-edge-8,-1.2,
          24+noise(k-22)*9,14+g*27,16+noise(k+4)*3,(g-.5)*.14);
        if(a>w.builtS-92 && a<w.builtS+(set.touch?97:193)){
          // Les cailloux se calent sur le pied des strates. Les arêtes de
          // la route et les traversées du canyon restent libres.
          const v=-Math.max(13.5,edge-2.8);
          set.at('talus',a,v,w.sol(a,v),2.62+g,1.72+g,.9,.16*(g-.5));
          // Des îlots au pied de la paroi, plus bas et clairsemés vers
          // le bord de la route. Ne jamais en placer sur le pont.
          const budget=set.touch?5:14;
          for(let j=0;j<budget;j++){
            const seed=381*k+17*j;
            const along=a-9.75+19.5*noise(seed+2);
            if(junction(along)<19 || MX.gorge(along)>.01)continue;
            const left=MX.W(along),side=-10.8-noise(seed+3)*Math.max(1,left-12.7);
            const floor=w.sol(along,side),size=.55+noise(seed+6)*1.17;
            const rot=TAU*noise(seed+9);
            set.at('sage',along,side,floor-.035,size,size*.86,size,rot);
            set.at('contact',along,side,floor+.021,1.34*size,1,1.21*size,rot);
            if(!set.touch&&j%4===0){
              const s1=along+.9,small=.43+.48*noise(seed+14);
              set.at('sage',s1,side,w.sol(s1,side)-.04,small,small,small,-rot);
              if(g>.14)set.at('talus',along,side+.56,w.sol(along,side+.56),.46,.55,.42,rot);
            }
          }
        }
        if(noise(k+91)>.54)
          set.at('bluff'+(k%4),a+5,-edge-19,-2,38,44+noise(k+93)*34,25,.09);
      }
      if(b%4===2){
        set.at('mesa1',s+113,77,11,48,52,45,r);
        set.at('mesa0',s+82,70,8,24,40,31,-r);
        set.at('mesa1',s+75,64,6,17,29,16,1.32);
      }
      if(b%2!==0){
        const h=57+64*r;
        set.at('mesa0',s+85,128+r*24,h*.27,86+r*52,h,89,r*2);
        set.at('mesa1',s+27,124+r*22,h*.19,54+r*46,h*.75,75,r);
      }
      if(b%8===0&&b>=8){
        set.at('tank',s+66,47,-.24,1.25,1.25,1.25,1.5);
        set.at('fuel',s+23,22,6.4,1,1,1,PI*.5);
      }
    }
  }
  if(coast)for(const item of set.casse.liste){
    if(item.parti||item.type!=='guirlande'||item.b.length!==8)continue;
    const first=B[item.b[0]+12],last=B[item.b[7]+12];
    if(junction(first)>18 && junction(last)>18)
      set.at('bunting',item.s,9.4,5.85,(last-first)*9/7,1,1);
  }
  for(let i=0;i<w.nBoxes*16;i+=16){
    const s=B[i+12],d=B[i+13],x=B[i+4],h=B[i+5],z=B[i+6],sty=B[i+7],y=B[i+1],seed=B[i+11];
    // Remplacer le rectangle du cerf-volant et sa queue de cinq carrés.
    // Les derniers segments peuvent manquer en bord de carrefour.
    if(coast && sty===6 && Math.abs(x-.04)<.001 && y>10 && d>35){
      if(h===1.5 && Math.abs(z-1.3)<.01){
        const side=23+.19*(d-38);
        set.hidden[i>>4]=1;
        if(s<w.builtS+523)hang(set,'octopus',s,side,w.sol(s,side),2.38,
          .74+.014*(y-16),[coral,marigold,turquoise][Math.floor(noise(s)*3)]);
      }else if(Math.abs(h-.2)<.01 && Math.abs(z-.2)<.01)set.hidden[i>>4]=1;
    }
    if(x<=0||s<w.builtS-134||s>w.builtS+345)continue;
    if(coast && sty===6 && Math.abs(d-17.3)<.01 && Math.abs(x-3.9)<.01 && Math.abs(h-.16)<.01)
      hang(set,'flamingo',s,d,y+h,2.67,1.17);
    if(mesa && sty===15 && h>4.19 && x>.53 && Math.abs(d)<16.8 && junction(s)>19){
      const yaw=d<0?1.03:2.14;
      set.at('sheriff',s,d,y+h,1,1,1,yaw);
      hang(set,'tenGallon',s,d,y+h-.039,yaw,1.12,noise(s)>.48?leather:straw);
    }
    const near=s<w.builtS+(set.touch?93:174)&&s>w.builtS-91;
    if(sty===10 && B[i+14]===1){
      set.hidden[i>>4]=1;
      set.add('roadRail',B[i],y,B[i+2],B[i+3]+(z>x?PI/2:0),Math.max(x,z)/5,h,1);
      continue;
    }
    const face=d+z*.5;
    if(mesa && sty===12 && d>30 && !set.hidden[i>>4]){
      // Les anciennes buttes étaient constituées de 2, 4 ou 17 boîtes.
      // Remplacer le groupe entier pour garder un seul couronnement.
      let count=1;
      while(count<4 && i+count*16<w.nBoxes*16 && B[i+16*count+7]===12 &&
        B[i+16*count+12]===s && B[i+16*count+13]===d)count++;
      if(count>1){
        const top=i+16*(count-1),height=B[top+1]+B[top+5]-y;
        if(count===3 && x>72)count=17;
        set.at(count===4?'spire':seed>.4?'mesa1':'mesa0',s,d,y+height*.5,x,height,z);
        for(let j=0;j<count;j++)set.hidden[(i>>4)+j]=1;
      }
    }
    if(mesa && near){
      if(sty===12 && x<12 && h<7 && y>-3 && !set.hidden[i>>4]){
        set.hidden[i>>4]=1;
        set.at(seed>.46?'sandstone':'sandstoneB',s,d,y+.5*h,x,h,z);
      }
      if(sty===6 && Math.abs(d+10.2)<.01 && Math.abs(h-1.25)<.01){
        if(noise(s)<.43)continue;
        const side=noise(s)*2.98;
        set.at('dust',s+4,d-side,w.sol(s+4,d-side),4,1.76,2,noise(s+.1));
        if(side>.95)set.at('yucca',s+1.7,d-side,w.sol(s+1.7,d-side),.52+.11*side);
      }
    }
    if(port){
      // La file de canetons suit le bord supérieur d'une pile de conteneurs.
      if(sty===20 && Math.abs(d+16.65)<.01 && Math.abs(s%240-71.1)<.12 &&
         !(i+32<w.nBoxes*16 && B[i+39]===20 && B[i+44]===s && B[i+45]===d)){
        for(let j=0;j<3;j++){
          const k=1.12-.169*j;
          set.at('duckling',s+3.14-j*3.06,d+.14,y+h,k,k,k,.42);
        }
      }
      if(sty===24 && Math.abs(h-13.6)<.02 && Math.abs(x-6)<.01){
        set.hidden[i>>4]=1;
        if(d<25)set.carriers.push(i);
      }
      if(sty===6 && h===12 && x>119 && d===58)set.at('hull',s,45,0);
      if(sty===5 && Math.abs(d-44.9)<.01 && Math.abs(h-.45)<.01){
        set.hidden[i>>4]=1;
        set.at('porthole',s,45,y+h*.5);
      }
      if(near && sty===20 && x>11.9 && d> -24 && d< -11 && h>2.4)
        set.at('manifest',s,face,y+h*.5);
    }
    if(port && sty===6 && Math.abs(h-.90)<.01 && x===14 && d===37){
      set.hidden[i>>4]=1;
      set.at('hatch',s,d,y);
    }

    const block=(sty===0 || sty===1) && y===0 && x>=9 && face< -12 && face> -18 && h>6;
    if(mesa){
      if(sty===5 && x===22 && z===12 && Math.abs(y-5.15)<.02){
        set.hidden[i>>4]=1;
        set.at('forecourt',s,d,0);
      }
      if(sty===0 && x===22 && d===38)set.at('garage',s,d-z*.5,0,1,1,1,PI);
    }
    if(port && near){
      if(sty===10 && B[i+14]===2)set.at('dockFence',s,d,y,x/5,1,1);
      if(sty===5 && d===-15 && y===24 && Math.abs(x-3.2)<.01){
        set.hidden[i>>4]=1;
        set.at('floodlights',s,d,0);
      }
      if(sty===20 && x>11.9 && Math.abs(d+16.65)<.02 && seed<.23)
        set.add('containerVents',B[i]+Math.sin(B[i+3])*x*.5,y+.04,
          B[i+2]+Math.cos(B[i+3])*x*.5,B[i+3]-PI*.5,1,1,1);
      if(sty===22 && x===55)set.at('wharf',s,face,y,.95,h/14,1);
      if(sty===20 && x>11.9 && ((d>45 && d<49) || (d< -14 && d> -18))){
        const side=d>0?-1:1;
        for(let j=0;j<Math.round(h/2.6);j++)
          set.at('rib',s,d+z*.5*side,y+j*2.6,1,1,1,d>0?PI:0);
      }
    }
    if((night||coast) && y===0 && d> -82 && d< -10 && x>8 && h>6 && sty<=3){
      const palette=night?'1':'0';
      // Une maison est rigide, même dans un virage. Partir du repère
      // de la boîte, plutôt que de réévaluer la route sous chaque fenêtre.
      const yaw=B[i+3],sin=Math.sin(yaw),cos=Math.cos(yaw);
      const fix=(name,along,out,up,xs=1,ys=1,zs=1,rot=0,tint)=>{
        set.add(name,B[i]+sin*along+cos*out,up,B[i+2]+cos*along-sin*out,
          yaw+rot,xs,ys,zs,tint);
        return set.list[set.list.length-1];
      };
      const front=z*.5;
      if(sty>=2){
        if(junction(s)>x*.5+12){
          fix('arcade'+palette,0,front,0,x,1,.88);
          if(near)for(const dir of [-1,1])
            fix('arcade'+palette,dir*x*.5,0,0,z,1,.86,-dir*PI*.5);
        }
        fix('structure'+palette,0,front,0,x,h,1);
        if(near)for(const dir of [-1,1])
          fix('structure'+palette,dir*x*.5,0,0,z,h,1,-dir*PI*.5);
        fix('cornice',0,0,h-.06,x*.941,1.36,z*.943);
        if(seed>.39)fix('lanternRoof',0,0,h+1.08,x,1.12+seed*1.93,z);
        if(near){
          const floor=sty===2?3.6:3.3;
          const step=sty===2?6:4;
          for(let j=step;j*floor<h-4;j+=step)fix('gallery',0,0,j*floor,x,1,z);
        }
      }
      if(near){
        fix('acUnit',.23*x,z*.32,h);
        if(seed>.28)fix('acUnit',-.02*x,z*.32,h);
        if(seed>.79)fix('relay',-x*.28,0,h);
        else if(seed<.28)fix('cistern',-x*.29,0,h,.89,.89,.89);
        if(block){
          fix('flank'+palette,0,front,0,x,h,1);
          fix('edge'+palette,0,front,h-.02,x+.21);
          const gap=sty===1?3.2:3.3,columns=Math.max(1,Math.round(x/(sty===1?4.2:3.5)));
          const rows=Math.min(7,Math.round((h-.9)/gap));
          const width=x/columns,entrance=Math.floor((columns-1)*seed);
          const canvas=fabric[Math.floor(noise(s+71)*fabric.length)];
          for(let c=0;c<columns;c++){
            const offset=(c+.5)*width-x*.5;
            const isDoor=c===entrance;
            const frame=fix(isDoor?'lobby'+palette:'showcase',offset,front,0,
              width*(isDoor ? .83 : sty===1 ? .924 : .70));
            frame.shopS=s+offset;
            frame.shopWidth=width*(sty===1 ? .42 : .33);
          }
          if(seed>.48)fix('finial',(entrance+.5)*width-x*.5,front,h+.125,Math.min(width*1.5,5.1),.81,1);
          for(let j=1;j<rows;j++){
            const sill=j*gap+.789;
            for(let c=0;c<columns;c++){
              const u=(c+.5)*width-x*.5;
              const pick=noise(Math.floor(s)*13+c*23+j);
              if(j<4 && pick>(coast?.62:.84) && c!==entrance)
                fix('cascade',u,front+(sty===1?.67:.25),sill+.018,Math.min(1.43,width*.43),1,1);
              if(sty===1){
                // En bord de mer la dalle filante existe déjà.
                if(night && ((c===0||c===columns-1)||c===entrance))
                  fix('bow',u,front,j*gap,width);
                if((j===rows-1 && pick>.17)||pick>.88)
                  fix('shell',u,front,j*gap,width*1.12,1,1,0,canvas);
                continue;
              }
              fix('sill'+palette,u,front,sill,width);
              if(pick>.71 && c!==1 && c!==entrance)fix('juliet'+palette,u,front,sill,width);
              else if(pick<.24)fix('jalousie',u,front,sill+1.22,width);
              if(j===rows-1 && pick>.26 && c!==entrance)
                fix('shell',u,front,j*gap,width,1,1,0,canvas);
            }
          }
          if(seed<.67)fix('brise',0,z*.36,h,x*.83,1,2.1);
          if(coast && sty===0 && noise(s*13)>.53){
            const floors=Math.min(6,Math.floor((h-.2)/3.3));
            for(let j=1;j<floors;j++)fix('loggia',-x*.29,front,j*3.3+.28,Math.min(3.24,x*.23),1,1.1);
          }
          if(x>14 && noise(Math.floor(s))>.62){
            // Escalier de service latéral, à l'écart des enseignes.
            const floors=Math.min(6,Math.floor((h-2.8)/3.25));
            for(let j=0;j<floors;j++)fix('stair',x*.5+.75,z*.21,4.6+j*3.10,1,1,1,-PI*.5);
          }
        }
      }
    }
    if(coast && block){
      set.at('artdeco',s,face,h-.23,x+.31,1,1);
      if(sty===1 || noise(s)>.56)set.at('slatsFacade',s,face,1.44+.5*h,x,h-2.86,1,0,[B[i+8],B[i+9],B[i+10]]);
    }
    if(port && near){
      if(sty===6 && Math.abs(h-34)<.01 && Math.abs(d-16)<1)
        set.at('railCrane',s,d,0,1,1,1,PI);
      if(sty===20 && x>11.9 && d> -24 && d< -11 && h>2.4)
        set.at('lockers',s-x*.5,d,y+1.29,1,1,1,PI*.5);
    }
    if(coast&&sty===5&&d< -13&&d> -15&&h>4&&x<.2&&noise(Math.round(s*2))>.52){
      set.at(noise(s)>.52?'sign0':'sign1',s,-12.64,7.6,2.45,7.6,.45,PI*.5);
    }
    if(night&&block){
      set.at('fluting',s,d+z*.5,y+1.55+h*.5,x,h-3.1,1);
      if(s>=0 && Math.abs(s%240-79)<x*.5){
        const yaw=1.125,side=face+3.28;
        set.at('maneki',s,side,5.94,1,1,1,yaw);
        hang(set,'paw',s+1.197*Math.cos(yaw)-.53*Math.sin(yaw),
          side+1.197*Math.sin(yaw)+.53*Math.cos(yaw),5.25,yaw);
      }
    }
    if(night&&sty===8&&d<0&&x>4){
      for(let j=-2;j<=2;j++)set.at('lantern',s+j*x*.18,d+.55,y-.38,.55,.65,.55);
    }
    if(mesa&&d>-23&&d<26&&sty===12&&x>1){
      set.at('yucca',s+x*.57,d+(d<0?.82:-.68),y+.21,.6+seed*.47);
    }
  }
}

// Les cabines gardent la verticale. L'avion continue son trajet quand la
// voiture s'arrête. Son cap suit la tangente, son roulis suit le virage.
export function motion(set,v,time){
  motionLife(set,v,time);
  moveAvenues(set,v,time);
  const w=set.w,m=set.library;
  for(const a of set.cameos){
    const {x,y,z,k,th,s,key}=a;
    if(!visible(v,x,y,z,a.r))continue;
    let lift=0,roll=0,pitch=0;
    const t=time+s*.173;
    if(key==='paw')roll=-.17+.258*Math.sin(4.26*t);
    if(key==='koi')pitch=.163*Math.sin(2.62*t);
    if(key==='skipper')pitch=.023*Math.sin(1.17*t);
    if(key==='octopus')roll=.146*Math.sin(1.67*t);
    if(key==='aerostat')lift=2.6*Math.sin(t*.36);
    if(key==='tenGallon'){
      // Coup de chapeau au passage, même en marche arrière.
      const phase=Math.max(0,1-Math.abs(s-w.p.s-25)/20);
      const tip=.5-.5*Math.cos(PI*phase);
      pitch=.33*tip;lift=.13*tip;
    }
    set.put(a.m,x,y+lift,z,th,k,k,k,a.color,false,Math.sin(pitch*.5),0,
      Math.sin(roll*.5),Math.cos((roll+pitch)*.5));
  }
  // Les deux accessoires s'échappent au premier choc. L'animation, calée
  // sur le temps du jeu, ne crée ni corps physique, ni contact, ni score.
  for(let i=set.loose.length-1;i>=0;i--){
    const a=set.loose[i],t=time-a.start;
    if(t<0 || t>=4 || !set.casse.partis.has(a.support.k)){
      set.loose.splice(i,1);continue;
    }
    const hat=a.key==='tenGallon',v0=hat?5.2:6.3;
    const drift=1-Math.exp(-t*1.11);
    const s=a.s+(hat?9.4:a.forward)*drift,d=a.d+(hat?-2.8:11.4)*drift;
    const p=w.toRender(s,d,set.tmp),ground=w.sol(s,d)+(hat?.162:.012);
    const land=(v0+Math.sqrt(v0*v0+19.62*Math.max(0,a.y-ground)))/9.81;
    const bounce=Math.max(0,t-land);
    const y=t<land?a.y+t*(v0-4.905*t):ground+Math.max(0,bounce*(2.69-4.905*bounce));
    if(!visible(v,p.x,y,p.z,a.r))continue;
    const spin=hat?PI*Math.min(1,t/land):.24*Math.sin(5.7*t)*Math.max(0,1-t/land);
    const scale=a.k*Math.min(1,(4-t)*2);
    set.put(a.m,p.x,y,p.z,p.th+a.angle+drift*(hat?7:3),scale,scale,scale,a.color,
      false,0,0,Math.sin(spin),Math.cos(spin));
    if(y-ground<1.65 && !set.touch){
      const spread=(hat?3.46:5.21)*scale;
      set.put(m.contact,p.x,ground-(hat?.136:0),p.z,p.th,spread,1,spread);
    }
  }
  // Même translation que les éléments de charge et la cabine dans BOX_VS.
  if(port)for(const i of set.carriers){
    const B=w.boxes,period=B[i+15],phase=time*B[i+14]+period*B[i+11];
    const u=phase-Math.floor(phase/period)*period-.5*period;
    const yaw=B[i+3],cs=Math.cos(yaw),sn=Math.sin(yaw);
    const x=B[i]+u*sn+2.6*cs,z=B[i+2]+u*cs-2.6*sn;
    if(!visible(v,x,7,z,11))continue;
    set.put(m.straddle,x,0,z,yaw,1,1,1);
    if(Math.abs(x-v.pos[0])+Math.abs(z-v.pos[2])<60){
      set.put(m.contact,x,.021,z,yaw,10,1,9);
      for(const side of [-2.6,2.6])set.put(m.contact,x+cs*side,.024,z-sn*side,yaw,9,1,2.09);
    }
  }
  if(!coast)return;
  for(const a of set.pivots){
    const {x,y,z,k,th}=a;
    if(!visible(v,x,y,z,22*k))continue;
    const turn=time*.059+.26,cs=Math.cos(th),sn=Math.sin(th);
    set.put(m.wheelRim,x,y,z,th,k,k,k,undefined,false,0,0,Math.sin(turn*.5),Math.cos(turn*.5));
    for(let j=0;j<28;j++){
      const t=turn+TAU*j/28,dx=18*k*Math.cos(t);
      set.put(Math.abs(x-v.pos[0])+Math.abs(z-v.pos[2])>(set.touch?77:133)?m.basketFar:m.basket,x+dx*sn,y+18*k*Math.sin(t),z+dx*cs,th,k,k,k,gondola[j%4]);
    }
  }
  const a=893-time*30.5, s=a+Math.round((w.p.s-a)/1610)*1610;
  if(s<0||s-w.p.s>710||s-w.p.s< -175)return;
  const phase=s*.007-4.67,d=27+27*Math.sin(phase),h=22+3.4*Math.cos(phase);
  const p=w.toRender(s,d,set.tmp);
  if(!visible(v,p.x,h,p.z,10))return;
  const roll=.143*Math.sin(phase);
  set.put(Math.abs(s-w.p.s)>(set.touch?70:110)?m.seaplaneFar:m.seaplane,p.x,h,p.z,p.th+PI+Math.atan(.189*Math.cos(phase)),1,1,1,undefined,false,Math.sin(roll*.5),0,0,Math.cos(roll*.5));
}
