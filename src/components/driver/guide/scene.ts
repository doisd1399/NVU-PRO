/**
 * Luz-guia: a foto do veículo é o ambiente do Trabalho atual. Cena WebGL2 com duas passagens:
 * 1) mundo: foto, chão molhado, luz da estrela e vidro dos painéis; 2) estrela: cristal traçado raio a raio.
 * Os sombreadores são os da prévia aprovada. A compilação corre em paralelo (KHR_parallel_shader_compile) para não
 * travar a abertura da página.
 *
 * Na tela inicial a imagem do veículo é sempre a foto comum, em HTML, do primeiro ao último quadro (uVeu = 0): a cena desenha
 * por cima só a estrela e a luz dela, com fundo transparente. Uma foto nunca troca de lugar com a outra depois da abertura.
 * A cena inteira (uVeu = 1) só entra quando a pessoa sai da tela inicial: escolha do modo, explorar e partida.
 *
 * A entrada do app usa só a estrela daqui, sozinha num canvas do tamanho dela (`createLoneStar`).
 */
const VS = `#version 300 es
in vec2 a;uniform vec4 uBox;uniform vec2 uRes;void main(){vec2 p=mix(uBox.xy,uBox.zw,a);gl_Position=vec4(p.x/uRes.x*2.-1.,1.-p.y/uRes.y*2.,0,1);}`;
const COMUM = `#version 300 es
precision highp float;precision highp int;
uniform sampler2D T;uniform vec2 uRes;uniform float uK,uTime,uLod;
uniform vec4 uFoto;           // x,y,w,h da foto na tela
uniform vec4 uClear;          // x0,x1: onde a foto surge na horizontal; y1: fim do reflexo; w: altura do véu do topo (negativa: escuro nos dois temas)
uniform float uCorre;         // 1: a foto corre na tela, contas mais leves
uniform vec2 uFaixa;          // parte da altura da foto que aparece (0,1: inteira); o resto ficou fora no ajuste da pessoa
uniform vec2 uBorda;          // faixas em que o alto e o pé da foto se dissolvem (0: sem dissolver)
uniform vec2 uDia;uniform vec3 uWipe; // tema de/para e o círculo de luz da troca
uniform float uFoco;          // 0 nítido .. 1 desfocado (escolha do modo)
uniform vec3 uBgN,uBgD,uSfN,uSfD;
out vec4 o;
float SS(float a,float b,float x){x=clamp((x-a)/(b-a),0.,1.);return x*x*(3.-2.*x);}
vec3 SS(float a,float b,vec3 x){x=clamp((x-a)/(b-a),0.,1.);return x*x*(3.-2.*x);}
float qd(float x){return x*x;}
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float luz(vec3 c){return dot(c,vec3(.25,.6,.15));}
vec3 foto(vec2 uv,float l){vec3 c=textureLod(T,uv,l+uLod).rgb;return c*c;}
/* ampliação bicúbica (Catmull-Rom em 5 leituras): foto menor que a tela mantém as bordas, em vez do borrado da ampliação comum */
vec3 nitida(vec2 uv){vec2 n=vec2(textureSize(T,0)),s=uv*n,c=floor(s-.5)+.5,f=s-c;
  vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w=w1+w2,m=(c+w2/w)/n,a=(c-1.)/n,b=(c+2.)/n;
  vec4 r=vec4(textureLod(T,m,0.).rgb,1.)*w.x*w.y+vec4(textureLod(T,vec2(m.x,a.y),0.).rgb,1.)*w.x*w0.y+vec4(textureLod(T,vec2(m.x,b.y),0.).rgb,1.)*w.x*w3.y
    +vec4(textureLod(T,vec2(a.x,m.y),0.).rgb,1.)*w0.x*w.y+vec4(textureLod(T,vec2(b.x,m.y),0.).rgb,1.)*w3.x*w.y;
  vec3 k=clamp(r.rgb/r.a,0.,1.);return k*k;}
float dia(vec2 p){float r=length(p-uWipe.xy);return mix(uDia.x,uDia.y,SS(uWipe.z+40.,uWipe.z-140.,r));}
/* cor crua do lugar em p: x fora da foto espelha e desfoca. Em cima e embaixo a foto se dissolve na própria cor da borda, muito
   desfocada e esticada: não há linha onde ela acaba nem imagem repetida ao contrário. */
float kB;vec3 cB;
float naFaixa(float y){return (y-uFaixa.x)/(uFaixa.y-uFaixa.x);}
float daFaixa(float y){return mix(uFaixa.x,uFaixa.y,y);}
float pe(float y){return uBorda.y>0.?SS(1.-uBorda.y,1.+uBorda.y*.3,y):SS(1.,1.012,y);}
vec3 lugar(vec2 p,float l,out float chao){
  vec2 uv=(p-uFoto.xy)/uFoto.zw;float ox=max(max(-uv.x,uv.x-1.),0.);l+=SS(0.,.2,ox)*5.;
  float y=naFaixa(uv.y);chao=pe(y);float a=uBorda.x-y,b=y-1.+uBorda.y;kB=max(uBorda.x>0.?SS(0.,uBorda.x,a):step(y,0.),uBorda.y>0.?SS(0.,uBorda.y,b):step(1.,y));
  vec3 c=vec3(0);if(kB<1.)c=foto(clamp(uv,vec2(-9.,daFaixa(.004)),vec2(9.,daFaixa(.996))),l);cB=c;
  if(kB>0.){float v=daFaixa(a>0.?.07+a*.125:.93-max(b,0.)*.125);cB=vec3(0);
    if(uCorre>.5)cB=(foto(vec2(uv.x-.13,v),7.)+foto(vec2(uv.x,v),7.)*2.+foto(vec2(uv.x+.13,v),7.))*.25;
    else{for(int i=-3;i<=3;i++){float x=float(i)*.067;cB+=foto(vec2(uv.x+x,v),6.4)*exp(-x*x/.0173);}cB/=3.445;}c=mix(c,cB,kB);}
  return c;}
/* o que o cristal reflete: a foto ao redor dele, já desfocada (uma leitura só) */
vec3 perto(vec2 p){return foto(clamp((p-uFoto.xy)/uFoto.zw,vec2(-9.,.01),vec2(9.,.99)),3.4);}
/* noite e dia do que não é foto: chão molhado e reflexos no cristal */
vec3 clima(vec3 c,float D){float l=luz(c);float q=SS(.50,.95,c.r)*SS(.10,.42,c.r-c.b);
  vec3 n=pow(max(c,0.),vec3(1.12))*vec3(.25,.325,.35)+c*q*2.5;vec3 m=max(mix(vec3(l),c,1.20)*vec3(1.30,1.27,1.22),0.);return mix(n,m,D);}
vec3 saida(vec3 c,vec2 p){c=c/(1.+max(max(c.r,c.g),c.b)*.12);c=sqrt(max(c,0.));return c+(h1(p+fract(uTime))-.5)/170.;}
`;
/** Quanto da luz da foto fica: a mesma medida de --som em DriverGuide.css. */
const DIM = .86;
/** A cor do resultado (uAmb): turquesa no prazo, laranja fora dele; o branco do cristal continua branco. */
const TOM = `vec3 tom(vec3 c){return mix(c,vec3(max(c.g,c.b),mix(c.r,(c.g+c.b)*.5,.30),c.r*.8),uAmb);}`;
const FS_MUNDO = COMUM + `
#define SOMBRA ${DIM.toFixed(3)}
uniform float uNit,uRas,uAmb,uNeb;uniform vec4 uRev; // chegada: uRev é a luz que revela o caminhão (x, y, raio, quanto se vê antes dela); uNeb, a névoa das viagens
${TOM}
uniform float uTxt;uniform vec4 uWin;uniform vec2 uWinF;uniform float uLente;      // janela nítida da prévia 1
uniform vec4 uPl[5];uniform vec3 uPlA[5];    // painéis: opacidade, realce, pista
uniform vec3 uS;uniform float uSI,uSR;       // estrela: posição, raio; intensidade; alcance
uniform sampler2D uBase;uniform int uModo;     // foto já tratada, do tamanho da tela: 1 grava, 2 lê
uniform vec4 uOnda;                          // anel: x,y,raio,força
uniform vec2 uFarol;                         // varredura dos faróis: x, força
uniform float uEst,uExp,uVeu;uniform vec3 uTr[14];
float caixa(vec2 p,vec4 b,float ch){vec2 c=b.xy+b.zw*.5,q=p-c,h=b.zw*.5;vec2 e=abs(q)-h;float d=max(e.x,e.y);
  float a=(-(q.x+h.x)-(q.y+h.y)+ch)*.7071,z=((q.x-h.x)+(q.y-h.y)+ch)*.7071;return max(d,max(a,z));}
/* véus de leitura: a mesma conta com e sem a luz da estrela */
float vD,vEsc,vLei,vVis,vFim,vTopo,vPe,vLen;vec3 vBg;
vec3 veus(vec3 c){
  c=mix(c,1.-(1.-min(c,1.))*mix(.30,.50,vEsc),vLei);
  vec3 lado=mix(sqrt(vBg),sqrt(max(c,0.)),vVis);lado=mix(mix(vBg,c,vVis),lado*lado,vD); // de dia a borda da foto some por igual, sem estourar no branco
  c=mix(vBg,mix(lado,c,uLente),mix(vFim,(.32+.68*vLen)*mix(vFim,1.,vLen),uLente));if(vEsc<.5)c=mix(c,mix(vBg*.35,vBg,vD),vTopo);
  c*=vPe;
  c=mix(c,mix(c*.45,mix(c,vBg,.40),vD),uFoco);
  if(vEsc>.5)c=mix(c/(1.+vTopo*max(luz(c)-.35,0.)*1.6),uBgN*.35,vTopo); // o cabeçalho é branco: um céu muito claro cede um pouco mais
  return c;}
/* leva a cor de B para S por cima do que já está na página, sem depender de o navegador aceitar soma de luz */
vec4 sobre(vec3 B,vec3 S){B=clamp(sqrt(max(B,0.)),0.,1.);S=clamp(sqrt(max(S,0.)),0.,1.);
  vec3 m=max((B-S)/max(B,.02),(S-B)/max(1.-B,.02));float a=clamp(max(max(m.r,m.g),m.b),0.,1.);if(a<.003)return vec4(0);
  return vec4(clamp(S-B*(1.-a),0.,a),a);}
void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y*uK-gl_FragCoord.y)/uK,p0=p;
  if(uVeu<=0.&&uModo!=1&&uOnda.w<=.001&&uRas<=.004&&uFarol.y<=.001&&length(p-uS.xy)>uSR*3.4&&(p.y<uFoto.y+uFoto.w*uFaixa.y-70.||abs(p.x-uS.x)>(uS.z*1.6+16.)*2.6)){o=vec4(0);return;}
  float D=dia(p),an=0.;
  if(uOnda.w>.001){an=exp(-qd((length(p-uOnda.xy)-uOnda.z)/26.))*uOnda.w;p+=normalize(p-uOnda.xy+.01)*an*-16.;}
  float ch;vec2 uv=(p-uFoto.xy)/uFoto.zw;float uy=naFaixa(uv.y),sol=uFoto.y+uFoto.w*uFaixa.y;
  float vx=mix(SS(uClear.x,uClear.y,p.x),1.,uExp);
  float lente=0.;if(uLente>.001){lente=SS(1.,-1.,caixa(p,uWin,20.));vec2 wf=uWin.xy+uWin.zw-p;lente*=SS(0.,uWinF.x,wf.x)*SS(0.,uWinF.y,wf.y);}
  float des=max(uFoco*4.2,uLente*(1.-lente)*4.6)+SS(0.,.05,-uv.x)*(1.-uLente)*3.5; // a foto fica nítida inteira; só o espelhado fora dela desfoca
  vec3 cru;if(uModo==2&&uy<1.){ch=pe(uy);cru=texelFetch(uBase,ivec2(gl_FragCoord.xy),0).rgb;cru*=cru;}else{
  cru=lugar(p,des,ch);
  /* nitidez: devolve o detalhe que a ampliação da foto apaga; some onde a cena está desfocada */
  float nit=uNit*SS(.5,.0,des);if(nit>.01&&uy<1.&&uy>.012&&uv.x>0.&&uv.x<1.){if(uLod<.01&&des<.01)cru=nitida(uv);vec3 a=sqrt(cru);a=max(a+clamp(a-sqrt(foto(uv,1.15)),-.12,.12)*nit,0.);cru=mix(a*a,cB,kB);}}
  if(uModo==1){o=vec4(sqrt(cru),1.);return;}
  /* A foto do motorista aparece como ele anexou, só um pouco mais escura (o mesmo tanto da página) para a estrela se destacar.
     O clima da cena só entra no chão, logo abaixo dela. */
  cru*=mix(uRev.w,1.,SS(uRev.z+30.,uRev.z-190.,length(p-uRev.xy)));
  float solo=max(ch,SS(sol-90.,sol,p.y)*(1.-uExp));
  vec3 c=cru,lz=vec3(0);if(solo>0.)c=mix(cru,clima(cru,D),solo);c*=mix(SOMBRA*SOMBRA,1.,ch);c=mix(c,mix(uBgN,uBgD,D),uNeb);cru*=1.-uNeb; // lz: só a luz da estrela e dos faróis
  float mol;
  vec3 bg=mix(uBgN,uBgD,D);
  /* luz da estrela sobre a foto: relevo tirado da própria imagem, serve para qualquer veículo */
  vec3 L=vec3(uS.xy-p,uSR*.42);float ds=length(L);L/=ds;
  float at=uSR*uSR/(ds*ds*1.0+uSR*uSR*.12);at*=SS(uSR*3.4,uSR*.6,ds);
  float for_=uSI*(1.-ch*.75)*mix(1.,.10,D);
  if(at*for_>.004){vec3 N=vec3(0,0,1);if(des<2.&&uCorre<.5){ // desfocada ou correndo, a foto não tem relevo que se perceba
  vec2 e=vec2(2.2/uFoto.z,0);float l0=max(1.,des);
  float gx=luz(foto(clamp(uv+e.xy,0.,1.),l0))-luz(foto(clamp(uv-e.xy,0.,1.),l0)),gy=luz(foto(clamp(uv+e.yx*2.1,0.,1.),l0))-luz(foto(clamp(uv-e.yx*2.1,0.,1.),l0));
  N=normalize(vec3(-gx*2.6,-gy*2.6,1.));}
  float df=max(dot(N,L),0.),sp=pow(max(dot(reflect(-L,N),vec3(0,0,1)),0.),22.);
  vec3 cor=mix(mix(vec3(.62,1.,.96),vec3(1.,.74,.44),uAmb),vec3(1.,1.,.98),uExp*.75);
  lz+=cru*cor*df*at*for_*.36+cor*sp*at*for_*.035*(.3+luz(cru));}
  /* faróis varrendo a cena na partida */
  if(uFarol.y>.001){float fx=p.x-uFarol.x;float fa=SS(0.,-90.,fx)*uFarol.y,fb=exp(-qd(fx/70.))*uFarol.y;
  lz+=cru*(fa*.34+fb*.55)*mix(1.,.25,D)*(1.-ch*.5)+tom(vec3(.55,1.,.97))*fb*.05;}
  /* chão: a cor do piso que se perde e um clarão suave da estrela nele */
  if(ch>0.){vec3 piso=mix(foto(vec2(uv.x,daFaixa(.985)),5.5)*vec3(.09,.13,.145),bg*1.0,D*.9);
  float me=SS(0.,.30,uy-1.);mol=mix(mix(.86,.97,D),mix(.50,.18,D),me);c=mix(c,c*mol+piso*(1.-mol),ch);lz*=mix(1.,mol,ch);}
  if(p.y>sol-70.){
  float ris=exp(-qd((p.x-uS.x)/(uS.z*1.6+16.)))*exp(-max(p.y-sol,0.)/(uSR*.7))*SS(sol-70.,sol+50.,p.y)*exp(-qd((uS.y-sol)/80.));
  lz+=tom(vec3(.35,.98,.92))*ris*uSI*mix(.05,.02,D);}
  /* de dia o chão continua por baixo do texto, como à noite: em vez de sumir, ele clareia (o texto é escuro) */
  vD=D;vBg=bg;vLen=lente;vFim=mix(SS(uClear.z,sol-4.,p.y),1.,uExp);vVis=mix(mix(.10,1.,vx),1.,uExp);vEsc=step(uClear.w,0.);float dt=D*(1.-vEsc);
  vLei=SS(uTxt-mix(70.,64.,vEsc),uTxt+mix(8.,44.,vEsc),p.y)*D*(1.-uExp)*(1.-uLente);
  float ini=(1.-uLente)*max(uFoto.y+uFoto.w*uFaixa.x-45.,0.),alto=clamp(1.-(p.y-ini)/max(abs(uClear.w)*mix(mix(1.5,1.75,vEsc),1.3,dt)-ini,60.),0.,1.);vTopo=alto*alto*(3.-2.*alto)*mix(.93,.92,min(uFoco*3.2,1.))*(1.-uExp*.45)*(1.-lente);
  vPe=1.-.48*SS(uTxt+8.,uTxt+64.,p.y)*(1.-D)*(1.-uExp)*(1.-uFoco);
  vec3 B=uVeu<1.?veus(c):vec3(0),S;c=veus(c+lz);S=c;
  /* rastro */
  float tr=0.;if(uRas>.004)for(int i=0;i<13;i++){vec2 a=uTr[i].xy,b=uTr[i+1].xy-a,q=p-a;float h=clamp(dot(q,b)/(dot(b,b)+.01),0.,1.);float dd=length(q-b*h),w=uS.z*.10*(1.-float(i)/14.)+.6;tr=max(tr,exp(-dd*dd/(w*w*2.))*uTr[i].z);}
  vec3 cor2=tom(mix(vec3(.10,.85,.78),vec3(.0,.10,.10),D))*tr*.8;c+=cor2;S+=cor2;if(D>.5){float k=tr*.35*(D*2.-1.);vec3 kt=tom(vec3(.02,.35,.36))*(1.+uAmb*1.2);c=mix(c,kt,k);S=mix(S,kt,k);}
  /* vidro dos painéis: recebe a luz da estrela na borda e na face */
  for(int i=0;i<5;i++){float A=uPlA[i].x;if(A<.003)continue;vec4 b=uPl[i];float s=caixa(p,b,min(20.,b.w*.3));if(s>30.)continue;
    float in_=SS(.7,-.7,s)*A;float d2=length(p-uS.xy),g=uSR*uSR*.5/(d2*d2+uSR*uSR*.10);g*=SS(uSR*3.,0.,d2);
    float jan=i==0?lente:0.;
    vec3 sf=mix(uSfN,uSfD,D);vec3 fundo=mix(c,sf,mix(.86,.90,D));fundo+=vec3(.05,.34,.32)*g*.050*uSI*(1.-D);fundo-=vec3(.42,.05,.06)*min(g,2.)*.16*D;
    float ho=uPlA[i].y;fundo+=mix(vec3(.004,.030,.029),vec3(-.05,-.004,-.004),D)*ho;
    float pista=uPlA[i].z;if(pista>.001){ /* estrada de luz sob a estrela */
      float hy=uS.y+uS.z*1.18,yy=(p.y-hy)/(b.y+b.w-hy+30.);
      if(yy>.0){float z=1./(yy+.055),x=(p.x-uS.x)*z/(b.w*1.25),fade=SS(.0,.10,yy)*exp(-qd((p.x-uS.x)/(b.w*.95)));
        float t=uTime*uEst;float wx=(z/(b.w*1.25)+abs(x)*z/(b.y+b.w-hy+30.))/uK*1.2+.012;
        float bord=SS(wx+.02,.02,abs(abs(x)-.92)),meio=SS(wx+.035,.035,abs(x))*SS(.42,.5,abs(fract(z*.30+t)-.5)*2.)*step(abs(x),.2);
        float agua=ns(vec2(x*7.,z*2.+t*2.));
        vec3 k=mix(vec3(.10,.86,.80),vec3(.0,.62,.62),D);
        float som=(bord*.42+meio*.95)*fade;float cen=SS(.16,.05,abs((uS.x-b.x)/b.z-.5));som*=1.-cen*SS(.10,.42,yy)*.80;fundo=mix(fundo,k,som*pista*mix(.62,.72,D));
        fundo+=vec3(.05,.55,.51)*exp(-abs(p.x-uS.x+(agua-.5)*26.)/(uS.z*.45+z*2.))*exp(-yy*(2.4+cen*3.))*pista*.26*(1.-D)*(.5+agua);}
    }
    float rim=SS(1.4,.1,abs(s+.7))*A;
    if(i==0){vec3 v=mix(B,sf,.88*in_*(1.-jan));S=v+(S-B)*(1.-.82*in_*(1.-jan));B=v;} // o vidro do Painel já está na página
    c=mix(c,fundo,in_*(1.-jan));
    vec3 bl=mix(vec3(.030,.042,.044),vec3(.70,.78,.79),D);bl=mix(bl,mix(vec3(.18,1.,.93),vec3(.0,.62,.60),D),clamp(g*mix(1.3,.55,D)*min(uSI,1.4)+ho*.55,0.,1.));
    c=mix(c,bl,rim*.95);c+=vec3(.05,.7,.64)*exp(-abs(s)/7.)*g*.10*uSI*(1.-D)*A;}
  /* poeira iluminada */
  if(length(p-uS.xy)<uSR*2.2)for(int i=0;i<2;i++){float s=i==0?46.:78.;vec2 q=p/s+vec2(uTime*(.05+.04*float(i)),-uTime*.03);vec2 id=floor(q),f=fract(q)-.5;float r=h1(id+float(i)*17.);vec2 of=vec2(r,h1(id+9.))-.5;
    float m=SS(.030,.0,length(f-of*.8))*step(.55,r)*(.5+.5*sin(uTime*1.7+r*40.));float d2=length(p-uS.xy);vec3 po=mix(tom(vec3(.6,1.,.96)),vec3(-.12,-.05,-.05),D)*m*SS(uSR*2.2,0.,d2)*uSI*.42;c+=po;S+=po;}
  vec3 aro=mix(tom(vec3(.12,.95,.88)),mix(vec3(.0,-.12,-.12),vec3(.02,-.10,-.24),uAmb),D)*an*.42;c+=aro;S+=aro;
  c=max(c,0.);c*=1.+max(max(c.r,c.g),c.b)*.12;o=vec4(min(saida(c,gl_FragCoord.xy),1.),1);
  if(uVeu<1.)o=mix(sobre(B,S),o,uVeu);}`;
const FS_ESTRELA = COMUM + `
uniform float uAmb;
${TOM}
uniform vec2 uC;uniform float uR,uAbre,uTor,uAneis,uBolha,uAl,uEspelho,uGlow,uArco,uCarga;uniform mat3 uM;uniform float uRol;
const float Z=.27;
bool corta(vec3 ro,vec3 rd,out float tn,out float tf,out vec3 nn,out vec3 nf){
  tn=-1e4;tf=1e4;nn=nf=vec3(0);
  for(int i=0;i<6;i++){vec3 n;float d=1.;if(i<4)n=vec3(i%2==0?3.:-3.,1.,i<2?1./Z:-1./Z);else{n=vec3(i==4?1.:-1.,-1.,0.);d=0.;}
    float k=length(n);n/=k;d/=k;float b=dot(n,rd),a=d-dot(n,ro);
    if(abs(b)<1e-5){if(a<0.)return false;continue;}float t=a/b;
    if(b<0.){if(t>tn){tn=t;nn=n;}}else if(t<tf){tf=t;nf=n;}}
  return tn<tf&&tf>0.;}
mat2 rt(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float Dg;
vec3 ceu(vec3 d,vec2 p){ /* d em espaço da tela: x direita, y cima, z para dentro */
  float a=SS(.86,.95,dot(d,normalize(vec3(-.62,.60,-.50)))),b=SS(.17,.09,abs(d.x-.66))*SS(.95,.5,abs(d.y)),
        c=SS(.90,.97,dot(d,normalize(vec3(-.2,-.86,.45)))),e=SS(.10,.03,abs(d.y+d.x*.35-.30))*SS(.2,.8,d.z);
  vec3 w=clima(perto(p+vec2(d.x,-d.y)*uR*2.4),Dg);w*=min(1.,.40/max(luz(w),.001)); // um pôr do sol em volta não estoura o cristal no branco
  vec3 n=w*1.5+vec3(4.2,4.6,4.6)*a+vec3(1.5,2.6,2.6)*b+vec3(.1,1.6,1.5)*c+vec3(.5,2.4,2.3)*e+vec3(.004,.03,.03);
  vec3 g=mix(w,vec3(.86,.89,.89),.45)*(.62+.45*d.y)+vec3(1.1)*a+vec3(.55,.62,.62)*b-vec3(.36,.24,.22)*SS(.12,.0,abs(d.x+.42))+vec3(.0,.28,.26)*c;
  return mix(n,max(g,0.),Dg);}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y*uK-gl_FragCoord.y)/uK;vec2 p=(px-uC)/uR;p.y=-p.y;
  if(uEspelho>.5){p.y=-p.y;p.x+=(ns(vec2(p.x*3.,px.y*.13-uTime*1.4))-.5)*.16*(1.+p.y*-.4);}
  Dg=dia(uC);float len=length(p);
  if(len>4.){o=vec4(0);return;}
  /* o cristal cabe numa esfera: fora dela só há anéis e brilho, e os raios nem são calculados */
  float esf=1.03*(1.+uAbre);bool dentro=len<esf*6./sqrt(36.-esf*esf);
  vec3 O=vec3(0,0,-6),R=normalize(vec3(p,6.));vec3 ro=uM*O,rd=uM*R;
  float best=1e4;int bk=-1;vec3 bn=vec3(0),bro=vec3(0),brd=vec3(0);float btf=0.;vec3 bnf=vec3(0);mat3 bA=mat3(1);
  if(dentro)for(int k=0;k<4;k++){mat2 q=rt(float(k)*1.5707963);vec3 a=ro,b=rd;a.xy=q*a.xy;b.xy=q*b.xy;a.y-=uAbre;
    float s=uTor*(k%2==0?1.:-1.);mat2 tw=rt(s);a.xz=tw*a.xz;b.xz=tw*b.xz;
    float tn,tf;vec3 nn,nf;if(corta(a,b,tn,tf,nn,nf)&&tn<best&&tn>0.){best=tn;bk=k;bn=nn;bro=a;brd=b;btf=tf;bnf=nf;}}
  vec3 col=vec3(0);float al=0.;
  float bri=mix(1.,.42,Dg);
  if(bk>=0){
    mat2 qi=rt(-float(bk)*1.5707963),ti=rt(-uTor*(bk%2==0?1.:-1.));mat3 Mi=transpose(uM);
    vec3 h=bro+brd*best;float ed=1e3;for(int i=0;i<6;i++){vec3 n;float d=1.;if(i<4)n=vec3(i%2==0?3.:-3.,1.,i<2?1./Z:-1./Z);else{n=vec3(i==4?1.:-1.,-1.,0.);d=0.;}float k=length(n);float s=(d-dot(n,h))/k;if(dot(n/k,bn)<.999)ed=min(ed,s);}
    vec3 v;vec3 rl=reflect(brd,bn);
    v=rl;v.xz=ti*v.xz;v.xy=qi*v.xy;v=Mi*v;vec3 refl=ceu(v,px);
    float fr=.055+.945*pow(clamp(1.-dot(-brd,bn),0.,1.),5.);
    vec3 d=refract(brd,bn,1./1.55),q=h-bn*1e-4;vec3 ab=mix(vec3(2.9,.16,.26),vec3(1.55,.16,.20)*(1.+1.1*SS(46.,22.,uR)),Dg),T3=vec3(1),dn=vec3(0);float nuc=0.;
    for(int i=0;i<5;i++){if(luz(T3)<.02)break;float tn,tf;vec3 nn,nf;corta(q,d,tn,tf,nn,nf);tf=max(tf,0.);
      vec3 cc=vec3(0,-uAbre*.55,0)-q;float tc=clamp(dot(cc,d),0.,tf);float dc=length(cc-d*tc);nuc+=exp(-dc*dc*26.)*luz(T3)*(i==0?1.:.6);
      T3*=exp(-ab*tf);q+=d*tf;
      vec3 r=refract(d,-nf,1.53),g=refract(d,-nf,1.56),b=refract(d,-nf,1.60);
      if(dot(g,g)>.01){vec3 s;v=g;v.xz=ti*v.xz;v.xy=qi*v.xy;s.g=ceu(Mi*v,px).g;
        v=dot(r,r)>.01?r:g;v.xz=ti*v.xz;v.xy=qi*v.xy;s.r=ceu(Mi*v,px).r;v=dot(b,b)>.01?b:g;v.xz=ti*v.xz;v.xy=qi*v.xy;s.b=ceu(Mi*v,px).b;
        float kf=.08+.6*pow(clamp(1.-dot(d,nf),0.,1.),4.);dn+=T3*s*(1.-kf);T3*=kf;}
      d=reflect(d,nf);q+=d*1e-4;}
    dn+=T3*mix(vec3(.02,.20,.19),vec3(.35,.86,.84),Dg);
    float pul=1.+.10*sin(uTime*2.1)+uCarga*1.6;
    dn+=mix(vec3(.42,1.,.95)*1.9,vec3(.25,.95,.92)*.95,Dg)*nuc*pul*uGlow;
    col=mix(dn,refl,fr);if(Dg>.01){float cl=luz(max(col,0.));vec3 cd=mix(vec3(.0,.13,.16),vec3(.02,.60,.60),SS(.03,.30,cl));cd=mix(cd,vec3(.30,.98,.94),SS(.24,.62,cl));cd=mix(cd,vec3(1.),SS(.75,1.5,cl));col=mix(col,mix(col,cd,.85),Dg);}float fio=SS(.020,.002,ed);col+=mix(vec3(.55,1.5,1.42),vec3(.9),Dg)*fio*.55;
    al=1.;}
  /* anéis de giroscópio: passam na frente e atrás do cristal */
  if(uAneis>.003&&len<2.3)for(int i=0;i<2;i++){float f=float(i),an=uTime*(i==0?.35:-.27)+f*1.9;vec3 n=normalize(vec3(sin(an)*.55,.86,cos(an)*.42-(.22+f*.1)));
    float t=-dot(O,n)/dot(R,n);vec3 q=O+R*t;float r=length(q),ra=mix(.7,1.34+f*.24,uAneis);vec3 u=normalize(cross(n,vec3(.2,.1,1))),w=cross(n,u);float a=atan(dot(q,w),dot(q,u))/6.2831853;
    float fw=1.6/(uR*uK)+.004;float li=SS(fw+.010,fw*.2,abs(r-ra));float com=pow(fract(a+uTime*(i==0?.16:-.12)*(1.+uCarga*5.)),7.);if(i==1)com=pow(1.-fract(a+uTime*.12*(1.+uCarga*5.)),7.);
    float tk=SS(.45,.5,abs(fract(a*24.)-.5))*SS(.055,.05,abs(r-ra-.05))*.35;float oc=(bk>=0&&best<t)?.10:1.;float lo=uAneis*oc*mix(.55,1.,SS(.6,-.8,q.z));
    vec3 k=mix(vec3(.16,1.,.93),vec3(.01,.32,.34),Dg);float am=clamp((li*(.16+com*1.1)+tk*.6)*lo,0.,1.);
    if(Dg<.5){col+=k*am*1.5*(1.-Dg);}else{col=mix(col,k,am*.9);al=max(al,am*.9);}}
  /* brilho */
  float cai=SS(4.,1.1,len);vec2 q=rt(uRol)*p;float ha=.20/(1.+len*len*8.)+.045*exp(-len*1.3);float ris=(exp(-abs(q.y)*30.)*exp(-abs(q.x)*1.35)+exp(-abs(q.x)*30.)*exp(-abs(q.y)*1.35));
  vec3 hal=(vec3(.07,.62,.57)*ha+vec3(.30,1.,.94)*ris*.34)*cai*uGlow*(1.+uCarga*1.4)*(1.-uEspelho);col+=hal*mix(1.,.0,Dg);
  if(Dg>.01&&uEspelho<.5&&bk<0){float hg=clamp(ha*1.5+ris*.45,0.,.8)*cai*Dg*(1.+uCarga);vec3 hc=vec3(.0,.70,.68)*hg;col=col*(1.-hg)+hc;al=max(al,hg*.62);}
  if(Dg>.3){float s=.0;s=exp(-dot(p-vec2(.10,-.22),p-vec2(.10,-.22))*2.3)*.16*Dg;col=mix(col,col,1.);al=max(al,s*step(float(bk),-.5));}
  /* bolha NVU: película fina ao redor do cristal */
  if(uBolha>.003){float rb=1.46,ll=len/rb,aa=2./(uR*uK*rb);float m=SS(1.+aa,1.-aa,ll);if(m>0.){float nz=sqrt(max(1.-ll*ll,0.));float rim=pow(clamp(1.-nz,0.,1.),2.4);vec3 n=vec3(p/rb,-nz);
      vec3 fi=.5+.5*cos(6.2831*(nz*1.5+vec3(0,.33,.66)+ns(p*1.7+uTime*.25)*.9));vec3 v=reflect(vec3(0,0,1),n);
      vec3 k=mix(vec3(.10,.85,.80),vec3(.10,.45,.46),Dg)*rim*.95+fi*(rim*.42+.030)+ceu(v,px)*(.035+rim*.18);
      float sp=SS(.13,.02,length(p-vec2(-.62,.78)*1.02))+.6*SS(.06,.0,length(p-vec2(.72,-.72)));k+=sp*mix(vec3(1.4),vec3(1.),Dg);
      float a2=clamp(mix(.10,.10,Dg)+rim*mix(.35,.55,Dg)+sp*.8,0.,1.)*m*uBolha;col=col*(1.-a2*.6)+k*m*uBolha;al=max(al,a2);
      if(uArco>.003){}}
    float ar=atan(p.x,p.y)/6.2831853;ar=fract(ar);float ex=SS(.022,.008,abs(len-1.62))*step(ar,uArco)*uBolha;vec3 k=mix(vec3(.18,1.1,1.02),vec3(.01,.32,.34),Dg);col=mix(col,k,ex);al=max(al,ex);}
  float ap=uAl;if(uEspelho>.5)ap*=SS(.35,-1.,p.y)*.42;
  col=tom(max(col,0.));col=col/(1.+max(max(col.r,col.g),col.b)*.10);
  o=vec4(mix(sqrt(col),sqrt(col/max(al,.004))*al,Dg)*ap,al*ap);o.rgb=min(o.rgb,1.);o.a=max(o.a,max(max(o.r,o.g),o.b));}`; // o brilho cobre a página na medida da própria luz

export type GuideStarState = { x: number; y: number; r: number; yaw: number; pit: number; rol: number; abre: number; tor: number; al: number; aneis: number; bolha: number; arco: number; luz: number; alc: number; glow: number; carga: number };
export type GuideFrame = {
  w: number; h: number; k: number; t: number; foto: number[]; dia: number[]; wipe: number[]; clear: number[]; foco: number;
  win: number[]; winF: number[]; txt: number; lente: number; pl: Float32Array; plA: Float32Array; e: GuideStarState;
  onda: number[]; farol: number[]; vel: number; exp: number; tr: number[]; espelho: number;
  /** Faixas em que o alto e o pé da foto se dissolvem, em fração da altura dela. */
  borda: number[];
  /** Começo e fim da parte da foto que aparece na altura, em fração dela. */
  faixa: number[];
  /** A foto está correndo na tela: nitidez extra e relevo não aparecem e custam caro. */
  corre: boolean;
  /** 0: só a estrela e a luz, sobre a foto da página; 1: a cena inteira. */
  veu: number;
  /** Chegada: a luz que revela a foto — x, y, raio e quanto dela se vê antes. Sem isto a foto aparece inteira. */
  rev?: number[];
  /** 0: turquesa; 1: laranja (fora do prazo). */
  amb?: number;
  /** Névoa da cor da página sobre a foto, de 0 a 1. */
  neb?: number;
};
export type GuideScene = {
  /** Troca a foto. Vai para a placa em faixas, uma por vez, e só aparece quando está inteira. `false`: outra foto chegou antes. */
  photo: (image: GuidePhoto) => Promise<boolean>;
  /** A foto que está na cena continua: descarta outra que ainda estivesse a caminho. */
  keep: () => void;
  size: (width: number, height: number) => void;
  draw: (frame: GuideFrame) => void;
  /** A placa ainda está presa em um quadro muito lento, ou descansando dele: desenhar agora só faria fila e atrasaria os toques. */
  behind: () => boolean;
  /** Desenha fora da tela: a placa de vídeo conclui os sombreadores antes de a página abrir. Devolve se ela é rápida o bastante para o primeiro quadro. */
  warm: () => boolean;
  destroy: () => void;
};
export type GuidePhoto = HTMLCanvasElement | ImageBitmap;
type Program = { pr: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

const linear = (hex: string) => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2);
const COLORS: Record<string, number[]> = { uBgN: linear("#0d1011"), uBgD: linear("#f7fafa"), uSfN: linear("#14191a"), uSfD: linear("#ffffff") };
const multiply = (a: number[], b: number[]) => {
  const r: number[] = [];
  for (let c = 0; c < 3; c++) for (let l = 0; l < 3; l++) r[c * 3 + l] = a[l] * b[c * 3] + a[3 + l] * b[c * 3 + 1] + a[6 + l] * b[c * 3 + 2];
  return r;
};

/** Foto inteira à vista, sem luz que a revele. */
const INTEIRA = [0, 0, 1e4, 1];
/** Linhas da foto enviadas à placa de vídeo por vez. */
const STRIP = 128;

/** Compila em paralelo, sem travar quem chama. Devolve null quando o aparelho recusa algum sombreador ou perde a placa. */
async function compile(gl: WebGL2RenderingContext, sources: string[]): Promise<Program[] | null> {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const started = sources.map(fs => {
    const pr = gl.createProgram()!;
    const shaders = ([[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]] as const).map(([type, source]) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(pr, shader);
      return shader;
    });
    gl.bindAttribLocation(pr, 0, "a"); gl.linkProgram(pr);
    return { pr, shaders };
  });
  if (parallel) {
    for (let tries = 0; tries < 600; tries++) {
      if (gl.isContextLost()) return null;
      if (started.every(({ pr }) => gl.getProgramParameter(pr, parallel.COMPLETION_STATUS_KHR))) break;
      await new Promise(resolve => setTimeout(resolve, 16));
    }
  }
  const programs: Program[] = [];
  for (const { pr, shaders } of started) {
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) {
      console.warn("[Luz-guia] cena indisponível:", gl.getProgramInfoLog(pr) || shaders.map(s => gl.getShaderInfoLog(s)).join(" "));
      return null;
    }
    shaders.forEach(shader => gl.deleteShader(shader));
    const u: Program["u"] = {};
    for (let i = 0, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS) as number; i < n; i++) {
      const info = gl.getActiveUniform(pr, i)!;
      u[info.name.replace("[0]", "")] = gl.getUniformLocation(pr, info.name);
    }
    programs.push({ pr, u });
  }
  return programs;
}
/** Giro da estrela. */
const turned = (yaw: number, pit: number, rol: number) => {
  const [cy, sy, cx, sx, cz, sz] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pit), Math.sin(pit), Math.cos(rol), Math.sin(rol)];
  return multiply([cz, -sz, 0, sz, cz, 0, 0, 0, 1], multiply([1, 0, 0, 0, cx, sx, 0, -sx, cx], [cy, 0, -sy, 0, 1, 0, sy, 0, cy]));
};

/** Só a estrela de cristal, num canvas transparente do tamanho dela (entrada do app). O brilho e os anéis são os da cena inteira. */
export type LoneStar = { /** lado do canvas e raio, em pontos; densidade */ side: number; r: number; k: number; t: number; yaw: number; pit: number; rol: number; abre: number; aneis: number; /** paisagem que o cristal reflete, a partir do canto do canvas */ land: number[] };
export async function createLoneStar(gl: WebGL2RenderingContext, view: ImageBitmap | Promise<ImageBitmap>): Promise<((s: LoneStar) => void) | null> {
  const [ready, land] = await Promise.all([compile(gl, [FS_ESTRELA]), view]);
  if (!ready) { land.close(); return null; }
  const [{ pr, u }] = ready, width = land.width;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, land); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
  land.close();
  gl.useProgram(pr); for (const name in COLORS) if (u[name]) gl.uniform3fv(u[name], COLORS[name]);
  gl.uniform2f(u.uFaixa, 0, 1); gl.uniform1f(u.uAl, 1); gl.uniform1f(u.uGlow, 1);
  return s => {
    const px = Math.round(s.side * s.k); if (gl.isContextLost()) return;
    if (gl.canvas.width !== px || gl.canvas.height !== px) gl.canvas.width = gl.canvas.height = px;
    gl.viewport(0, 0, px, px); gl.disable(gl.BLEND);
    gl.uniform2f(u.uRes, s.side, s.side); gl.uniform1f(u.uK, s.k); gl.uniform1f(u.uTime, s.t); gl.uniform4fv(u.uFoto, s.land);
    gl.uniform1f(u.uLod, Math.log2(width / (s.land[2] * s.k)) - .35);
    gl.uniform4f(u.uBox, 0, 0, s.side, s.side); gl.uniform2f(u.uC, s.side / 2, s.side / 2); gl.uniform1f(u.uR, s.r);
    gl.uniformMatrix3fv(u.uM, false, turned(s.yaw, s.pit, s.rol)); gl.uniform1f(u.uRol, s.rol);
    gl.uniform1f(u.uAbre, s.abre); gl.uniform1f(u.uTor, s.abre * 1.6); gl.uniform1f(u.uAneis, s.aneis);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

/** Prepara a cena. Devolve null quando o aparelho não tem WebGL2 ou recusa os sombreadores (a tela fica na versão em HTML). */
export async function createGuideScene(canvas: HTMLCanvasElement): Promise<GuideScene | null> {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const programs = await compile(gl, [FS_MUNDO, FS_ESTRELA]);
  if (!programs) return null;
  const [world, star] = programs;
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  let texture = gl.createTexture();
  let photoWidth = 1, upload = 0;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 26, 27, 255]));

  /* A foto parada é tratada uma vez só (ampliação, nitidez, desfoque das bordas) e guardada do tamanho da tela; os quadros
     seguintes só leem um ponto. Enquanto ela se move ou muda de foco, é desenhada direto. */
  const base = gl.createTexture(), target = gl.createFramebuffer();
  let baseKey = "", lastKey = "", photoVersion = 0, baseSize = "";
  const still = (s: GuideFrame) => {
    const key = s.onda[3] > .001 ? "" : [canvas.width, canvas.height, photoVersion, s.lente, s.foco, ...s.borda, ...s.faixa.map(v => v * 40), ...s.foto, ...s.win, ...s.winF].map(v => Math.round(v * 200)).join();
    const same = Boolean(key) && key === lastKey; lastKey = key;
    if (!same) return 0;
    if (key === baseKey) return 2;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, base);
    const size = `${canvas.width}x${canvas.height}`;
    if (size !== baseSize) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
      baseSize = size;
    }
    gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, base, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok) { gl.uniform1i(world.u.uModo, 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); baseKey = key; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, base); gl.activeTexture(gl.TEXTURE0);
    return ok ? 2 : 0;
  };

  /* Sem placa de vídeo (ou com uma muito fraca) um quadro leva centenas de milésimos. Mandar outro antes de ele terminar enche a
     fila e segura a tela inteira: aí a cena espera o quadro acabar e deixa o mesmo tempo livre para o resto do app. Só conta com
     dois quadros lentos seguidos: um engasgo isolado da página não é a placa. */
  const SLOW = 70;
  let fence: WebGLSync | null = null, sent = 0, rest = 0, slow = 0;

  const common = ({ pr, u }: Program, s: GuideFrame) => {
    gl.useProgram(pr); gl.uniform1f(u.uAmb, s.amb || 0);
    gl.uniform2f(u.uRes, s.w, s.h); gl.uniform1f(u.uK, s.k); gl.uniform1f(u.uTime, s.t); gl.uniform4fv(u.uFoto, s.foto); gl.uniform2f(u.uBorda, s.borda[0], s.borda[1]); gl.uniform2f(u.uFaixa, s.faixa[0], s.faixa[1]); gl.uniform1f(u.uCorre, +s.corre);
    gl.uniform1f(u.uLod, Math.max(0, Math.log2(photoWidth / (s.foto[2] * s.k)) - .35));
    gl.uniform2fv(u.uDia, s.dia); gl.uniform3fv(u.uWipe, s.wipe);
    for (const name in COLORS) if (u[name]) gl.uniform3fv(u[name], COLORS[name]);
    if (u.uClear) gl.uniform4fv(u.uClear, s.clear);
    if (u.uFoco) gl.uniform1f(u.uFoco, s.foco);
  };
  return {
    async photo(image) {
      const mine = ++upload, { width, height } = image, next = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, next);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA8, width, height);
      // De uma vez, uma foto grande parava a tela por mais de 100 ms. Em faixas, cada pedaço cabe folgado em um quadro.
      for (let y = 0; y < height; y += STRIP) {
        if (y) await new Promise(resolve => window.setTimeout(resolve, 8));
        if (mine !== upload || gl.isContextLost()) { gl.deleteTexture(next); if ("close" in image) image.close(); return false; }
        const rows = Math.min(STRIP, height - y);
        gl.bindTexture(gl.TEXTURE_2D, next); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); gl.bindTexture(gl.TEXTURE_2D, texture);
      }
      gl.bindTexture(gl.TEXTURE_2D, next);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      gl.deleteTexture(texture); texture = next; photoWidth = width; photoVersion++;
      if ("close" in image) image.close();
      return true;
    },
    keep() { upload++; },
    size(width, height) { if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; } },
    warm() {
      if (gl.isContextLost()) return false;
      const [width, height] = [canvas.width, canvas.height], pixel = new Uint8Array(4);
      const paint = (w: number, h: number) => {
        const start = performance.now();
        gl.viewport(0, 0, w, h);
        for (const { pr, u } of programs) { gl.useProgram(pr); if (u.uBase) { gl.uniform1i(u.uBase, 1); gl.uniform1i(u.uModo, 0); gl.uniform1f(u.uVeu, 1); gl.uniform4fv(u.uRev, INTEIRA); } gl.uniform4f(u.uBox, 0, 0, 1, 1); gl.uniform2f(u.uRes, 1, 1); gl.uniform1f(u.uK, 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
        // Ler um ponto obriga a placa a terminar o desenho: é o tempo dela, não o de enviar o pedido.
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return performance.now() - start;
      };
      canvas.width = 256; canvas.height = 144;
      paint(16, 9);
      const base = Math.min(paint(16, 9), paint(16, 9)), cost = Math.min(paint(256, 144), paint(256, 144)) - base;
      canvas.width = width; canvas.height = height;
      // 256×144 é cerca de 1/40 da tela: acima de 1,2 ms, um quadro inteiro passa de 45 ms (e o primeiro, que prepara a foto, bem mais).
      return cost < 1.2;
    },
    behind() {
      const now = performance.now();
      if (fence) {
        if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && !gl.isContextLost()) return now - sent > SLOW;
        gl.deleteSync(fence); fence = null;
        slow = now - sent > SLOW ? slow + 1 : 0;
        rest = slow > 1 ? now + Math.min(now - sent, 500) : 0;
      }
      return now < rest;
    },
    draw(s) {
      if (gl.isContextLost()) return;
      const e = s.e;
      gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
      common(world, s);
      let u = world.u;
      gl.uniform4f(u.uBox, 0, 0, s.w, s.h); gl.uniform4fv(u.uWin, s.win); gl.uniform1f(u.uTxt, s.txt); gl.uniform2fv(u.uWinF, s.winF); gl.uniform1f(u.uLente, s.lente);
      gl.uniform1f(u.uNit, s.corre ? 0 : Math.min(.5, Math.max(.15, .15 + (s.foto[2] * s.k / photoWidth - 1) * .7))); let ras = 0; for (let i = 2; i < s.tr.length; i += 3) ras = Math.max(ras, s.tr[i]); gl.uniform1f(u.uRas, ras);
      gl.uniform4fv(u.uPl, s.pl); gl.uniform3fv(u.uPlA, s.plA); gl.uniform3f(u.uS, e.x, e.y, e.r); gl.uniform1f(u.uSI, e.luz); gl.uniform1f(u.uSR, e.alc);
      gl.uniform4fv(u.uOnda, s.onda); gl.uniform2fv(u.uFarol, s.farol); gl.uniform1f(u.uEst, s.vel); gl.uniform1f(u.uExp, s.exp); gl.uniform1f(u.uVeu, s.veu); gl.uniform4fv(u.uRev, s.rev || INTEIRA); gl.uniform1f(u.uNeb, s.neb || 0); gl.uniform3fv(u.uTr, s.tr);
      gl.uniform1i(u.uBase, 1); gl.uniform1i(u.uModo, still(s));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      common(star, s);
      u = star.u;
      gl.uniformMatrix3fv(u.uM, false, turned(e.yaw, e.pit, e.rol));
      gl.uniform1f(u.uR, e.r); gl.uniform1f(u.uAbre, e.abre); gl.uniform1f(u.uTor, e.tor); gl.uniform1f(u.uAl, e.al); gl.uniform1f(u.uGlow, e.glow);
      gl.uniform1f(u.uCarga, e.carga); gl.uniform1f(u.uRol, e.rol); gl.uniform1f(u.uArco, e.arco);
      const sprite = (x: number, y: number, mirror: number, extent: number) => {
        gl.uniform2f(u.uC, x, y); gl.uniform1f(u.uEspelho, mirror); gl.uniform1f(u.uAneis, mirror ? 0 : e.aneis); gl.uniform1f(u.uBolha, mirror ? 0 : e.bolha);
        gl.uniform4f(u.uBox, x - e.r * extent, y - e.r * extent, x + e.r * extent, y + e.r * extent);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      if (s.espelho > .01) {
        const b = s.pl;
        gl.enable(gl.SCISSOR_TEST); gl.scissor(b[4] * s.k, (s.h - b[5] - b[7] + 1) * s.k, b[6] * s.k, b[7] * s.k);
        gl.uniform1f(u.uAl, e.al * s.espelho);
        sprite(e.x, e.y + e.r * 2.36, 1, 1.5);
        gl.disable(gl.SCISSOR_TEST); gl.uniform1f(u.uAl, e.al);
      }
      if (e.al > .01) sprite(e.x, e.y, 0, 4);
      if (!fence) { fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); sent = performance.now(); gl.flush(); }
    },
    destroy() {
      gl.deleteTexture(texture); gl.deleteTexture(base); gl.deleteFramebuffer(target); gl.deleteBuffer(quad);
      programs.forEach(({ pr }) => gl.deleteProgram(pr));
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
