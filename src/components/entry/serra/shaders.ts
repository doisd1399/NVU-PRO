/** Os sombreadores da Serra do Mar e o jeito de prepará-los sem segurar a linha que desenha. */
export type Program = { pr: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
/** Compila tudo em paralelo. `null`: o aparelho recusou algum, ou a placa foi reiniciada no meio. */
export async function compile(gl: WebGL2RenderingContext, sources: [vs: string, fs: string, inputs: string[]][]): Promise<Program[] | null> {
  const parallel = gl.getExtension("KHR_parallel_shader_compile"), started = sources.map(([vs, fs, inputs]) => {
    const pr = gl.createProgram()!, shaders = ([[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const).map(([type, source]) => { const shader = gl.createShader(type)!; gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(pr, shader); return shader; });
    inputs.forEach((name, i) => gl.bindAttribLocation(pr, i, name)); gl.linkProgram(pr); return { pr, shaders };
  });
  if (parallel) for (let tries = 0; tries < 900 && !gl.isContextLost() && !started.every(({ pr }) => gl.getProgramParameter(pr, parallel.COMPLETION_STATUS_KHR)); tries++) await new Promise(resolve => setTimeout(resolve, 12));
  if (gl.isContextLost()) return null;
  const made: Program[] = [];
  for (const { pr, shaders } of started) {
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.warn("[Serra do Mar] indisponível:", gl.getProgramInfoLog(pr) || shaders.map(s => gl.getShaderInfoLog(s)).join(" ")); return null; }
    shaders.forEach(shader => gl.deleteShader(shader));
    const u: Program["u"] = {};
    for (let i = (gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS) as number) - 1; i >= 0; i--) { const { name } = gl.getActiveUniform(pr, i)!; u[name.replace("[0]", "")] = gl.getUniformLocation(pr, name); }
    made.push({ pr, u });
  }
  return made;
}

/* uTela: o desenho em pontos da placa; uPlaca: a imagem da paisagem em pontos da tela; uK: quantos pontos da placa cabem num da tela */
const COMUM = `#version 300 es
precision highp float;precision highp int;
#define SS smoothstep
uniform vec2 uTela;out vec4 o;`;
/** Lugar na imagem da paisagem, de 0 a 1. Acima dela há mais céu (uSobra, em alturas da imagem), para telas compridas. */
export const LUGAR = `
uniform float uSobra;vec2 lugar(){vec2 u=vec2(gl_FragCoord.x,uTela.y-gl_FragCoord.y)/uTela;u.y=u.y*(1.+uSobra)-uSobra;return u;}`;
export const VQ = `#version 300 es
in vec2 aP;void main(){gl_Position=vec4(aP*2.-1.,0.,1.);}`;

/* ---------- a luz da hora, feita uma vez e guardada ---------- */
/* O que se guarda é gravado de baixo para cima: o primeiro ponto é o alto, como nas fotos. */
const GUARDA = `
vec2 lugar(){return gl_FragCoord.xy/uTela;}`;
/* A encosta inteira já iluminada, com o ar da distância: cada quadro lê um ponto só, em vez de quatro fotos e nove leituras do relevo. */
const ARES = `float ares(float z){return (1.-exp(-max(z-110.,0.)*.00115))*.80;}`;
const RELEVO = `uniform sampler2D uM1;float longe(vec2 u){vec2 e=1./vec2(textureSize(uM1,0));return texture(uM1,u).g*.2+.1*(texture(uM1,u+e*2.).g+texture(uM1,u-e*2.).g+texture(uM1,u+e*vec2(2,-2)).g+texture(uM1,u-e*vec2(2,-2)).g
  +texture(uM1,u+e*vec2(4,0)).g+texture(uM1,u-e*vec2(4,0)).g+texture(uM1,u+e*vec2(0,4)).g+texture(uM1,u-e*vec2(0,4)).g);}
float metros(float g){return 20.*exp(g*1.00394*log(150.));}`;
export const F_ENCOSTA = `${COMUM}${GUARDA}
uniform sampler2D uP0,uP1,uP2,uP3;uniform vec4 uLuz;uniform vec3 uBruma;${RELEVO}${ARES}
void main(){vec2 u=lugar();vec3 c=vec3(0),k;
  if(uLuz.x>.004){k=texture(uP0,u).rgb;c+=k*k*uLuz.x;}if(uLuz.y>.004){k=texture(uP1,u).rgb;c+=k*k*uLuz.y;}if(uLuz.z>.004){k=texture(uP2,u).rgb;c+=k*k*uLuz.z*.62;}if(uLuz.w>.004){k=texture(uP3,u).rgb;c+=k*k*uLuz.w;}
  c=mix(c,uBruma,ares(metros(longe(u))));o=vec4(sqrt(clamp(c*.8,0.,1.)),texture(uM1,u).r);}`;
/* x: o quanto o vento mexe; y: onde a neblina entra; z: distância */
export const F_VENTO = `${COMUM}${GUARDA}
uniform sampler2D uM2;${RELEVO}
void main(){vec2 u=lugar();o=vec4(texture(uM1,u).b,texture(uM2,u).b,longe(u),1.);}`;
/* As fotos do céu desta hora numa só, todas apontadas para o mesmo lado. */
export const F_CEU = `${COMUM}${GUARDA}
uniform sampler2D uC0,uC1,uC2;uniform vec4 uCeu,uAz;
vec3 foto(sampler2D T,vec2 u,float az){vec3 c=texture(T,vec2(u.x-(az-uAz.w)/1.5708,min(u.y,.985))).rgb;return c*c;}
void main(){vec2 u=lugar();float alto=.73304-u.y*.76794;vec3 c=vec3(0);
  if(uCeu.x>.004)c+=foto(uC0,u,uAz.x)*uCeu.x*vec3(.74,1.0,1.26)*mix(1.,.86,SS(.0,.6,alto));if(uCeu.y>.004)c+=foto(uC1,u,uAz.y)*uCeu.y*vec3(1.02,.86,.74);
  if(uCeu.z>.004){vec3 k=foto(uC2,u,uAz.z);c+=max(mix(vec3(dot(k,vec3(.3,.6,.1))),k,1.7),0.)*uCeu.z*vec3(.92,.62,.66);}
  o=vec4(sqrt(clamp(c*.55,0.,1.)),1.);}`;

/* ---------- cada quadro: céu, mar e encosta ---------- */
export const F_MUNDO = `${COMUM}${LUGAR}
uniform vec2 uPlaca;uniform float uK,uT;
uniform sampler2D uCeuT,uNuvem,uEncosta,uVento,uM2,uCosta,uOnda,uRuido,uLuaT;
uniform mat3 uRaio;uniform vec3 uCam,uSol,uSolC,uLua,uBruma,uHoriz,uAlto,uAgua,uRaso;uniform vec4 uCeu,uLuz,uEst,uMet;uniform vec3 uLuaP,uNuL,uNuS;uniform float uAz;uniform float uForca,uLuaI,uVapor,uDia,uFoc,uMar;${ARES}
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 degrade(float y){return mix(uHoriz,uAlto,SS(0.,.62,pow(max(y,0.),.62)))*uCeu.w;}
/* céu limpo na direção dada */
vec3 ceu(vec2 a){float s=uCeu.x+uCeu.y+uCeu.z;vec3 c=uCeu.w>.004?degrade(a.y):vec3(0);
  if(s>.004){vec3 A=textureLod(uCeuT,vec2(.5+(a.x-uAz)/1.5708,min((.73304-a.y)/.76794,.985)),0.).rgb;c+=A*A*1.818;}
  return c/max(s+uCeu.w,.001);}
/* as nuvens atravessam o céu e dão a volta sem emenda; cada uma muda de forma e de corpo devagar.
   x: brilho, y: quanto tapam o céu, z: a mesma coisa espalhada (a beirada que o sol ou a lua acende) */
vec3 nuvem(vec2 a,float l){vec2 u=vec2((a.x-uAz)/1.7453+uT*.0042,(.5096-a.y)/.5333);if(u.y<.004||u.y>.99)return vec3(0);
  if(l>=0.){vec3 r=textureLod(uNuvem,u,l).rgb;r.y=max(r.y-.2,0.)*1.25;return r;} // no mar elas chegam borradas: basta isto
  float g=u.x*6.28319;vec3 n=textureLod(uNuvem,u+vec2(sin(g*5.+uT*.13+u.y*11.),sin(g*8.-uT*.11+u.y*19.))*vec2(.0016,.0045),0.).rgb;
  if(n.y<.02)return n;float some=.20+.16*sin(g*3.+uT*.047+sin(u.y*7.+uT*.029)*1.6);n.y=clamp((n.y-some)/(1.-some),0.,1.);return n;}
/* nuvens com o sol no céu: claras em cima, sombra embaixo, beirada acesa perto dele */
vec3 comSol(vec2 a,vec3 c,vec3 n){if(n.y<.004)return c;float perto=uForca*exp(-distance(a,uSol.xy)*3.2),beira=clamp(n.z-n.y*.72+.1,0.,1.)*2.2,vol=mix(.55,SS(.34,1.,n.x),SS(.3,.95,n.y));n.y*=mix(SS(.12,.80,n.z),1.,uCeu.x);
  vec3 k=mix(uNuS,uNuL,vol)+uSolC*(beira*.62+vol*.10)*perto;return mix(c,mix(mix(c,uHoriz,.5),k,SS(-.01,.13,a.y)),n.y*.96);}
/* poucas estrelas, de tamanhos diferentes; some quem está atrás de nuvem, perto da lua ou do horizonte */
vec3 estrelas(vec2 a){float alto=SS(.05,.34,a.y);vec3 c=vec3(0);if(alto<=0.)return c;for(int k=0;k<2;k++){float n=k==0?15.:34.;vec2 g=a*n+float(k)*7.3,i=floor(g),f=fract(g)-.5;float r=h1(i);if(r>(k==0?.56:.66)){vec2 e=(vec2(h1(i+7.3),h1(i+3.1))-.5)*.7;float d=length(f-e)*uFoc/n/uK,b=pow(fract(r*57.),2.);
    float t=.78+.22*sin(uT*(.7+1.6*h1(i+1.7))+r*90.);c+=mix(vec3(.74,.86,1.),vec3(1.,.90,.76),h1(i+5.))*exp(-d*d*(k==0?2.2:5.))*(k==0?.20+b*.75:.07+b*.20)*t;}}return c*alto;}
/* o céu da noite: degradê, lua cheia de verdade e as nuvens passando na frente */
vec3 noturno(vec2 a,vec2 p,vec3 c,vec3 n){vec2 q=(p-uLuaP.xy)/uLuaP.z;float r=length(q),luz=exp(-r*.19)*.62+exp(-r*.055)*.38;
  c+=vec3(.20,.34,.60)*(exp(-r*.42)*.34+exp(-r*.10)*.10)*uLuaI;
  c+=estrelas(a)*(1.-.8*exp(-r*.12));
  if(r<1.04){vec3 k=textureLod(uLuaT,.5+q*.498,max(log2(192./(uLuaP.z*uK)),0.)).rgb;k*=k;c=mix(c,(k*2.1+.03)*vec3(1.05,1.,.91),SS(1.,1.-max(1.6/(uLuaP.z*uK),.02),r)*uLuaI);}
  float beira=clamp(n.z-n.y*.72+.1,0.,1.)*n.y*2.6,vol=SS(.26,.95,n.x);n.y*=SS(.16,.86,n.z);vec3 cor=mix(vec3(.012,.024,.050),vec3(.17,.225,.31),vol*vol)*(.42+1.75*luz)+vec3(.62,.70,.82)*beira*luz*(.12+.88*vol)*1.15;cor=mix(uHoriz*1.25,cor,SS(.0,.13,a.y));
  c=mix(c,cor*(.35+.65*uLuaI),n.y*mix(.94,.80,luz));return c+vec3(.10,.15,.24)*exp(-r*.9)*(1.-SS(.9,1.1,1./max(r,.01)))*uLuaI;}
void astros(vec2 a,inout vec3 c){float d=length(a-uSol.xy);
  if(uForca>.01){float baixo=SS(-.03,.02,uSol.y);c+=uSolC*uForca*(exp(-d*d*700.)*.55*baixo+exp(-d*9.)*.42+exp(-d*2.6)*.13);}
  if(uMet.w>.01){vec2 v=vec2(cos(uMet.z),sin(uMet.z)),k=a-uMet.xy;float s=dot(k,v),w=abs(dot(k,vec2(-v.y,v.x)))*uFoc;c+=vec3(.85,.95,1.)*uMet.w*SS(0.,-.004,s)*exp(min(s,0.)*16.)*exp(-w*w*.7);}}
vec3 onda(vec2 p,out float alt){vec3 a=texture(uOnda,p/61.+uT*vec2(.0061,.0105)).rgb,b=texture(uOnda,p.yx/23.+uT*vec2(-.014,.019)).rgb,c=texture(uOnda,p/7.3+uT*vec2(.043,-.031)).rgb;alt=a.b*.6+b.b*.4;return vec3((a.rg-.5)*1.1+(b.gr-.5)*.9+(c.rg-.5)*.7,0.);}
vec3 mar(vec3 d,vec2 a,vec2 u){float t=(uMar-uCam.z)/min(d.z,-1e-5);vec2 P=uCam.xy+d.xy*t;float D=length(d)*t,longe=SS(150.,2600.,D),al;
  vec3 n=onda(P,al);float brisa=texture(uRuido,P/900.+uT*.0012).r;n.xy*=mix(.34,.13,longe)*(.65+.8*brisa);vec3 N=normalize(vec3(n.xy,1.)),V=normalize(d),R=reflect(V,N);R.z=abs(R.z)+.015;R=normalize(R);
  float F=.02+.98*pow(1.-clamp(-dot(N,V),0.,1.),5.);F=min(F,.74)*mix(1.,.80,longe);
  vec2 ra=vec2(atan(R.x,R.y),asin(clamp(R.z,-1.,1.)));vec3 r=ceu(ra);if(uCeu.w<.98)r=comSol(ra,r,nuvem(ra,4.));
  /* água: funda e escura longe, verde e clara perto da areia */
  vec2 q=(P-vec2(-260.,0.))/520.;float fundo=mix(-40.,(textureLod(uCosta,clamp(q,.002,.998),clamp(log2(D/260.),0.,3.)).r*255.-128.)/6.,SS(1.,.80,q.y)*SS(0.,.10,q.x)*step(0.,q.y)*step(q.x,1.));
  float raso=SS(-15.,-.6,fundo);vec3 c=mix(uAgua*(.82+.5*al),uRaso,raso*.82);c+=uRaso*.10*SS(.55,.8,al)*(1.-longe);
  /* a encosta e as ilhas refletidas */
  float esp=texelFetch(uM2,ivec2(u*vec2(textureSize(uM2,0))),0).g*255.;if(esp>.5){float y=esp/2000.;vec4 g=textureLod(uEncosta,vec2(u.x+n.x*.010,u.y-y*2.-abs(n.y)*.02),2.2);r=mix(r,g.rgb*g.rgb*1.125,g.a*SS(130.,20.,esp)*mix(1.,.45,longe));}
  c=mix(c,r,F);
  /* rastro do sol e da lua na água */
  float lar=.050+.16*SS(1500.,120.,D),pico=pow(clamp(texture(uOnda,P/11.+uT*vec2(.05,.04)).b*1.5-.32,0.,1.),4.),x1=(a.x-uSol.x)/lar,x2=(a.x-uLua.x)/(lar*.85);
  c+=uSolC*uForca*exp(-x1*x1)*SS(.34,.02,uSol.y)*SS(-.09,.0,uSol.y)*(.20+pico*3.4)*mix(.75,1.15,longe);
  c+=vec3(.55,.70,.95)*uLuaI*exp(-x2*x2)*(.05+pico*1.15);
  c+=vec3(1.,.98,.92)*uDia*pico*pico*pico*.9*SS(.3,.9,uSol.y)*(1.-longe*.6);
  /* espuma: quebra na praia, nas pedras e cristas soltas com vento */
  float al3=texture(uRuido,P/26.+uT*.004).g,vai=.5+.5*sin(fundo*1.9+uT*.85+al3*7.),es=SS(-3.4,-.4,fundo)*SS(.55,.95,vai*.75+al3*.5)+SS(-.9,-.1,fundo)*.7;
  es+=SS(5.,1.,esp)*step(.5,esp)*(.35+.4*al3)*SS(1500.,300.,D);es+=SS(.735,.80,al+brisa*.05)*SS(.42,.6,brisa)*.30*(1.-longe);
  c=mix(c,(vec3(.10,.12,.15)+uBruma*.3+vec3(.62)*uDia+uSolC*uForca*.16),clamp(es,0.,.92));
  return mix(c,mix(uHoriz,ceu(vec2(a.x,.012)),.6),(1.-exp(-D*.00028))*.92);}
void main(){vec2 u=lugar(),p=u*uPlaca;vec3 d=uRaio*vec3(u.x*2.-1.,1.-u.y*2.,1.);vec2 a=vec2(atan(d.x,d.y),atan(d.z,length(d.xy)));
  /* acima da foto a encosta continua subindo: a mesma, virada e inclinada como a crista */
  vec2 m=u.y<0.?vec2(max(u.x+2.*u.y,0.),-u.y):u;vec4 x=texture(uVento,m);vec2 v=m;
  if(x.x>.01){float g=texture(uRuido,u*vec2(2.1,2.6)+vec2(uT*.031,uT*.008)).r,w=sin(uT*1.9+u.x*70.+u.y*43.)*.6+sin(uT*3.1+u.x*151.)*.4;v+=vec2(w*.55+g*1.5-.7,w*.25)*x.x*.0024;}
  vec4 e4=texture(uEncosta,v,-.4);vec3 land=e4.rgb*e4.rgb*1.25,f=vec3(0);
  if(e4.a>.003){
    /* sombra das nuvens passando na serra */
    float z=20.*exp(x.z*1.00394*log(150.)),nevoa=ares(z);
    if(uLuz.x>.01){vec2 P=uCam.xy+d.xy*z;float nu=textureLod(uRuido,P/420.+uT*vec2(.0130,.0035),0.).r;vec3 ar=uBruma*nevoa;land=max(land-ar,0.)*mix(1.,mix(.60,1.06,SS(.42,.60,nu)),uLuz.x*SS(1.,.5,uLuz.y))+ar;}
    /* luz da estrela sobre a mata: some no ar da distância e quase não se nota de dia */
    if(uEst.w>.01){vec2 k=(p-uEst.xy)/uEst.z;float e=dot(k,k),fe=uEst.w*pow(1.-nevoa,3.)*mix(1.,.5,uDia);land+=land*vec3(.10,.95,.90)*fe*exp(-e*2.2)*1.6+vec3(.0,.020,.019)*fe*exp(-e*3.)*(1.-uDia);}
    /* neblina que sobe do mar pelos vales */
    if(x.y>.004){float ne=textureLod(uRuido,vec2(d.x*1.25,d.z*3.4)+vec2(uT*.0060,uT*.0022),0.).b;land=mix(land,mix(uBruma,uHoriz,.5)*1.02,SS(.44,.70,ne)*x.y*uVapor*.62);}}
  if(e4.a<.997){float hz=1.2/uFoc;if(a.y<hz)f=mar(d,a,u);
    if(a.y>-hz){vec3 k=ceu(a),n=nuvem(a,-1.),dia=k;if(uCeu.w<.98)dia=comSol(a,k,n);if(uCeu.w>.02)k=mix(dia,noturno(a,p,k,n),min(uCeu.w*1.2,1.));else k=dia;astros(a,k);k=mix(k,uBruma,exp(-max(a.y,0.)*26.)*.34);f=mix(f,k,SS(-hz,hz,a.y));}}
  vec3 c=mix(f,land,e4.a);c=mix(c,c*vec3(.93,1.,1.07)*1.06,uLuz.x*.8);c=c*(1.+c*.12)/(1.+c*.22);
  o=vec4(sqrt(clamp(c,0.,1.))+(h1(gl_FragCoord.xy)-.5)/255.,1.);}`;

/* ---------- barcos e bichos do mar: recortes com as mesmas quatro luzes ---------- */
export const V_BARCO = `#version 300 es
in vec3 aP;in vec2 aU;in vec4 aC;uniform mat4 uVP;out vec2 vU;out vec4 vC;out float vZ;void main(){vU=aU;vC=aC;vZ=aP.z;gl_Position=uVP*vec4(aP,1.);}`;
const VISTA = `
uniform sampler2D uM1;float vista(float w){vec4 m=texture(uM1,lugar());return 1.-m.r*step(m.g*254.9+1.5,min(log(w/20.)*254./log(150.),252.));}`;
export const F_BARCO = `${COMUM}${LUGAR}${VISTA}
uniform sampler2D uB0,uB1,uB2,uB3,uRuido;uniform vec4 uLuz;uniform vec3 uBruma;uniform vec2 uPlaca;uniform float uMar,uT;in vec2 vU;in vec4 vC;in float vZ; /* vC: x bruma, y opacidade, z 1=reflexo, w altura do recorte */
void main(){if(vC.z<.5&&vZ<uMar)discard;float vi=vista(1./gl_FragCoord.w);if(vi<.01)discard;vec2 p=lugar()*uPlaca,u=vU;float al=vC.y;
  if(vC.z>.5){float r=texture(uRuido,vec2(p.x*.010,p.y*.05)+vec2(uT*.03,-uT*.05)).g-.5;u.x+=r*.035*vC.w;al*=.50;}
  vec4 a=texture(uB0,u);vec3 c=a.rgb*a.rgb*uLuz.x,k;if(uLuz.y>.01){k=texture(uB1,u).rgb;c+=k*k*uLuz.y;}if(uLuz.z>.01){k=texture(uB2,u).rgb;c+=k*k*uLuz.z*.75;}if(uLuz.w>.01){k=texture(uB3,u).rgb;c+=k*k*uLuz.w*1.2;}
  c=mix(c,uBruma,vC.x);if(vC.z>.5)c*=.8;c=c*(1.+c*.12)/(1.+c*.22);al*=a.a*vi;o=vec4(sqrt(c)*al,al);}`;

/* ---------- aves, folhas, brilhos, esteiras: um só desenho; aT diz o tipo (KIND em life.ts) ---------- */
export const V_VIDA = `#version 300 es
in vec3 aP;in vec2 aU;in vec4 aC;in float aT;uniform mat4 uVP;uniform vec2 uPlaca;uniform float uSobra;out vec2 vU;out vec4 vC;flat out int vT;out float vW;
void main(){vU=aU;vC=aC;vT=int(aT+.5);if(vT>=10){gl_Position=vec4(aP.x/uPlaca.x*2.-1.,1.-(aP.y/uPlaca.y+uSobra)/(1.+uSobra)*2.,0.,1.);vW=1.;}else{gl_Position=uVP*vec4(aP,1.);vW=gl_Position.w;}}`;
export const F_VIDA = `${COMUM}${LUGAR}${VISTA}
uniform sampler2D uPena,uRuido;uniform vec3 uCorLuz,uBruma;uniform float uT;in vec2 vU;in vec4 vC;flat in int vT;in float vW;
void main(){float vi=vT<10?vista(vW):1.;if(vi<.01)discard;
  if(vT==0||vT==10){vec4 t=texture(uPena,vU);vec3 c=t.rgb*t.rgb*vC.rgb*uCorLuz;if(vT==0)c=mix(c,uBruma,1.-exp(-max(vW-90.,0.)*.0016));float a=t.a*vC.a*vi;o=vec4(sqrt(min(c,1.))*a,a);}
  else if(vT==1||vT==11){float d=length(vU);if(d>1.)discard;float g=(exp(-d*d*26.)*1.2+exp(-d*5.)*.45)*SS(1.,.55,d);o=vec4(vC.rgb*g*vC.a*vi,0.);}
  else if(vT==2){float w=clamp(1.-abs(vU.x),0.,1.);o=vec4(vC.rgb*w*w*pow(clamp(1.-vU.y,0.,1.),1.6)*vC.a*vi,0.);}
  else if(vT==3){float n=texture(uRuido,vU*vec2(.35,1.4)+vec2(-uT*.03,0.)).g,b=abs(abs(vU.x)-.55*vU.y-.12);float a=(SS(.30,.02,b)+SS(.35,0.,abs(vU.x))*.5)*SS(1.,.1,vU.y)*SS(.32,.62,n+.12)*vC.a*vi;a=min(a,1.);o=vec4(sqrt(vC.rgb*(uCorLuz*.75+.02))*a,a);}
  else if(vT==4){float n=texture(uRuido,vU*.4+uT*.05).g,a=SS(1.,.2,length(vU)+n*.5)*vC.a*vi;o=vec4(sqrt(vC.rgb*(uCorLuz*.8+.02))*a,a);}
  else{float d=length(vU);if(d>1.)discard;o=vec4(vC.rgb*(.6+.4*d)*SS(1.,.8,d)*vC.a,0.);}
}`;
