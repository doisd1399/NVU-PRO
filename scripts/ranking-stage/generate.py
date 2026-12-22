"""Ranking podium stage (dark theme) - drawn layer by layer, no photographs.

Generates two transparent layers used by the Ranking podium:
  wall: the soft top light of the page (also painted behind the app header and status bar)
  stage: beams, haze, floor, the three pedestals and their floor reflections (no names), crown and leader light

Coordinates are in a 842 px wide reference (2x of a 421 dp phone). The app positions the frames, photos,
numbers and names with the same coordinates (see RankingPodiumStage.css).

Usage: python3 scripts/ranking-stage/generate.py OUT_DIR   (then node scripts/ranking-stage/render.cjs OUT_DIR)
"""
import sys, os, math
OUT=sys.argv[1]
H=1870
K=0.833
def pedestal(g, cx, rx, cy, ry, t, bottom, tabL, tabR, gold=False):
    L, Rr = cx-rx, cx+rx
    def ef(x): 
        d=max(0.0,1-((x-cx)/rx)**2); return math.sqrt(d)
    def yt(x): return cy+ry*ef(x)          # front edge of the deck top
    def yb(x): return cy+t+ry*ef(x)        # bottom edge of the deck side wall
    xs=[L+i*(Rr-L)/120 for i in range(121)]
    def poly(pts): return "M"+" L".join(f"{x:.1f},{y:.1f}" for x,y in pts)+" Z"
    s=[]
    # recessed body
    s.append(f'<path d="M{L+2},{cy} L{L+2},{bottom-8} A{rx-2},9 0 0 0 {Rr-2},{bottom-8} L{Rr-2},{cy} Z" fill="url(#body{g})"/>')
    s.append(f'<path d="M{L+3},{cy+t+8} L{L+3},{bottom-10}" stroke="url(#rimV)" stroke-width="2" opacity=".55"/>')
    s.append(f'<path d="M{Rr-3},{cy+t+8} L{Rr-3},{bottom-10}" stroke="url(#rimV)" stroke-width="2" opacity=".55"/>')
    # front of the cylinder: lip face = body tone; a thin groove at each side; the seat rises with soft shoulders
    sh=22
    s.append(f'<path d="{poly([(x,yt(x)) for x in xs]+[(x,yb(x)+2) for x in reversed(xs)])}" fill="url(#lip{g})"/>')
    for side in (0,1):
        if side==0: rng=[x for x in xs if x<=tabL]
        else: rng=[x for x in xs if x>=tabR]
        def th(x):
            f=(x-L)/(tabL-L) if side==0 else (Rr-x)/(Rr-tabR)
            f=max(0,min(1,f)); return (4+6.5*f)*(1-f**3)
        top=[(x,yb(x)) for x in rng]; bot=[(x,yb(x)+th(x)) for x in reversed(rng)]
        s.append(f'<path d="{poly(top+bot)}" fill="#040707" opacity=".96"/>')
        s.append(f'<path d="M'+" L".join(f"{x:.1f},{yb(x)+th(x)+.6:.1f}" for x in rng)+f'" fill="none" stroke="#5b7474" stroke-opacity=".22" stroke-width="1"/>')
    # seat top edge: from the groove end, up the shoulder, across under the deck edge
    def seat_y(x):
        if x<tabL+sh:
            u=(x-tabL)/sh; u=max(0,min(1,u)); k=1-(1-u)**2.2
            return yb(tabL)+ (yt(x)+3-yb(tabL))*k
        if x>tabR-sh:
            u=(tabR-x)/sh; u=max(0,min(1,u)); k=1-(1-u)**2.2
            return yb(tabR)+ (yt(x)+3-yb(tabR))*k
        return yt(x)+3
    sx=[tabL+i*(tabR-tabL)/80 for i in range(81)]
    seat=[(x,seat_y(x)) for x in sx]
    s.append(f'<path d="{poly(seat+[(tabR,bottom-6),(tabL,bottom-6)])}" fill="url(#seat{g})" mask="url(#tabFade{g})"/>')
    s.append(f'<path d="M'+" L".join(f"{x:.1f},{y+.5:.1f}" for x,y in seat)+f'" fill="none" stroke="{"#86f3ea" if gold else "#8fb1b1"}" stroke-opacity="{.6 if gold else .38}" stroke-width="1.1"/>')
    s.append(f'<path d="M'+" L".join(f"{x:.1f},{y-1:.1f}" for x,y in seat)+f'" fill="none" stroke="#050808" stroke-opacity=".35" stroke-width="1.3"/>')
    # lit top edge of the seat and the deck front edge
    s.append(f'<path d="M{L},{cy} A{rx},{ry} 0 0 0 {Rr},{cy}" fill="none" stroke="url(#edgeL{g})" stroke-width="1.3" opacity=".7"/>')
    # deck top
    s.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="url(#deck{g})"/>')
    defs=f'''
    <clipPath id="clipBody{g}"><path d="M{L},{cy-ry-40} L{Rr},{cy-ry-40} L{Rr},{bottom-8} A{rx},9 0 0 1 {L},{bottom-8} Z"/></clipPath>
    <linearGradient id="tfv{g}" gradientUnits="userSpaceOnUse" x1="0" y1="{cy+ry}" x2="0" y2="{bottom}"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity=".75"/></linearGradient>
    <mask id="tabFade{g}" maskUnits="userSpaceOnUse" x="-200" y="0" width="1242" height="2000"><rect x="{L}" y="{cy}" width="{2*rx}" height="{bottom-cy+4}" fill="url(#tfv{g})"/></mask>
    <linearGradient id="body{g}" gradientUnits="userSpaceOnUse" x1="{L}" x2="{Rr}" y1="0" y2="0">
      <stop offset="0" stop-color="#40605f"/><stop offset=".03" stop-color="#131718"/><stop offset=".13" stop-color="#14181a"/><stop offset=".28" stop-color="#22272a"/><stop offset=".42" stop-color="{"#2a2f32" if gold else "#2d3235"}"/>
      <stop offset=".58" stop-color="{"#2a2f32" if gold else "#2e3336"}"/><stop offset=".72" stop-color="#22272a"/><stop offset=".87" stop-color="#14181a"/><stop offset=".97" stop-color="#131718"/><stop offset="1" stop-color="#4a6b6b"/></linearGradient>
    <linearGradient id="tab{g}" gradientUnits="userSpaceOnUse" x1="{tabL}" x2="{tabR}" y1="0" y2="0">
      <stop offset="0" stop-color="#1e2224" stop-opacity=".0"/><stop offset=".08" stop-color="#22272a"/><stop offset=".3" stop-color="#2b3033"/><stop offset=".5" stop-color="{"#2a3033" if gold else "#2f3437"}"/>
      <stop offset=".7" stop-color="#2b3033"/><stop offset=".92" stop-color="#22272a"/><stop offset="1" stop-color="#1e2224" stop-opacity="0"/></linearGradient>
    <linearGradient id="wall{g}" gradientUnits="userSpaceOnUse" x1="0" y1="{cy}" x2="0" y2="{cy+t+ry}"><stop offset="0" stop-color="{"#7ff0e6" if gold else "#b5c7c7"}" stop-opacity="{.22 if gold else .10}"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="lip{g}" gradientUnits="userSpaceOnUse" x1="{L}" x2="{Rr}" y1="0" y2="0">
      <stop offset="0" stop-color="#40605f"/><stop offset=".025" stop-color="#1d2224"/><stop offset=".15" stop-color="#202527"/><stop offset=".5" stop-color="#262b2d"/><stop offset=".85" stop-color="#202527"/><stop offset=".975" stop-color="#1d2224"/><stop offset="1" stop-color="#4a6b6b"/></linearGradient>
    <linearGradient id="seat{g}" gradientUnits="userSpaceOnUse" x1="{tabL}" x2="{tabR}" y1="0" y2="0">
      <stop offset="0" stop-color="#2a2f31" stop-opacity="0"/><stop offset=".12" stop-color="#2a2f31" stop-opacity=".8"/><stop offset=".5" stop-color="{"#2d3335" if gold else "#30363a"}"/><stop offset=".88" stop-color="#2a2f31" stop-opacity=".8"/><stop offset="1" stop-color="#2a2f31" stop-opacity="0"/></linearGradient>
    <linearGradient id="wallD{g}" gradientUnits="userSpaceOnUse" x1="{L}" x2="{Rr}" y1="0" y2="0">
      <stop offset="0" stop-color="#1b2223"/><stop offset=".1" stop-color="#090c0d"/><stop offset=".5" stop-color="#0a0d0e"/><stop offset=".9" stop-color="#090c0d"/><stop offset="1" stop-color="#1b2223"/></linearGradient>
    <linearGradient id="rim{g}" gradientUnits="userSpaceOnUse" x1="{L}" x2="{Rr}" y1="0" y2="0">
      <stop offset="0" stop-color="#5a7c7d"/><stop offset=".04" stop-color="#2a3b3c"/><stop offset=".1" stop-color="#000"/><stop offset=".9" stop-color="#000"/><stop offset=".96" stop-color="#34494a"/><stop offset="1" stop-color="#6f9797"/></linearGradient>
    <linearGradient id="deck{g}" gradientUnits="userSpaceOnUse" x1="0" y1="{cy-ry}" x2="0" y2="{cy+ry}">
      <stop offset="0" stop-color="{"#1d3e40" if gold else "#2a3335"}"/><stop offset=".5" stop-color="{"#1f3436" if gold else "#272d2f"}"/><stop offset="1" stop-color="{"#24393a" if gold else "#2c3234"}"/></linearGradient>
    <linearGradient id="edgeL{g}" gradientUnits="userSpaceOnUse" x1="{L}" x2="{Rr}" y1="0" y2="0">
      <stop offset="0" stop-color="#b9e3e1" stop-opacity=".95"/><stop offset=".12" stop-color="#7fa7a6" stop-opacity=".6"/><stop offset=".3" stop-color="#4f6f6f" stop-opacity=".3"/><stop offset=".5" stop-color="{"#7ff0e6" if gold else "#5b8484"}" stop-opacity="{.75 if gold else .5}"/><stop offset=".7" stop-color="#4f6f6f" stop-opacity=".3"/><stop offset=".88" stop-color="#8ab3b2" stop-opacity=".65"/><stop offset="1" stop-color="#cdf2f0" stop-opacity="1"/></linearGradient>
    '''
    return defs, "\n".join(s)

peds=[
 ('s',157,126,731,20,21,868,98,216),
 ('g',421,135,708,27,22,875,343,499,True),
 ('b',687,126,731,20,21,868,628,746),
]
defs=[];body=[]
for p in peds:
    d,b=pedestal(*p); defs.append(d); body.append(b)

# beams: (u, peak y, strength, length)
edges=[(541,512,.4),(730,522,1.0),(918,524,1.0),(1060,588,.95),(1120,524,1.0),(1257,570,.8)]
beam=[]
for u,py,a in edges:
    # edge line drawn in sheared space: x' = x + K*y
    beam.append(f'<g opacity="{a}">'
      f'<rect x="{u}" y="470" width="96" height="460" fill="url(#face)"/>'
      f'<rect x="{u-11}" y="470" width="22" height="460" fill="url(#glowV{int(py)})" filter="url(#b6)"/>'
      f'<rect x="{u-1.3}" y="470" width="2.6" height="460" fill="url(#coreV{int(py)})"/></g>')
grads=set(py for _,py,_ in edges)
gdefs=''.join(f'''<linearGradient id="coreV{int(py)}" gradientUnits="userSpaceOnUse" x1="0" y1="470" x2="0" y2="930">
 <stop offset="0" stop-color="#9ff" stop-opacity="0"/><stop offset="{(py-30-470)/460:.3f}" stop-color="#7ef2ea" stop-opacity=".35"/><stop offset="{(py-470)/460:.3f}" stop-color="#e8fffe"/>
 <stop offset="{(py+40-470)/460:.3f}" stop-color="#6aefe6" stop-opacity=".95"/><stop offset="{(py+110-470)/460:.3f}" stop-color="#36c4ba" stop-opacity=".5"/><stop offset="1" stop-color="#1b8a84" stop-opacity=".15"/></linearGradient>
<linearGradient id="glowV{int(py)}" gradientUnits="userSpaceOnUse" x1="0" y1="470" x2="0" y2="930">
 <stop offset="0" stop-color="#3de0d6" stop-opacity="0"/><stop offset="{(py-470)/460:.3f}" stop-color="#3de0d6" stop-opacity=".9"/><stop offset="{(py+90-470)/460:.3f}" stop-color="#22b8af" stop-opacity=".45"/><stop offset="1" stop-color="#138078" stop-opacity=".12"/></linearGradient>''' for py in grads)


STAGE_TOP, STAGE_H = 440, 550

common_defs=f"""
 <radialGradient id="haze" gradientUnits="userSpaceOnUse" cx="421" cy="650" r="430" gradientTransform="translate(0 650) scale(1 .62) translate(0 -650)">
  <stop offset="0" stop-color="#16605d" stop-opacity=".55"/><stop offset=".45" stop-color="#114a48" stop-opacity=".35"/><stop offset=".8" stop-color="#0c2a2a" stop-opacity=".15"/><stop offset="1" stop-color="#0c2a2a" stop-opacity="0"/></radialGradient>
 <linearGradient id="vigL" x1="0" x2="1"><stop offset="0" stop-color="#05090a" stop-opacity=".75"/><stop offset=".22" stop-color="#05090a" stop-opacity=".0"/><stop offset=".78" stop-color="#05090a" stop-opacity="0"/><stop offset="1" stop-color="#05090a" stop-opacity=".75"/></linearGradient>
 <linearGradient id="face" x1="0" x2="1"><stop offset="0" stop-color="#2bd2c6" stop-opacity=".34"/><stop offset=".3" stop-color="#1fa59c" stop-opacity=".18"/><stop offset=".7" stop-color="#127b75" stop-opacity=".06"/><stop offset="1" stop-color="#0f5f5a" stop-opacity="0"/></linearGradient>
 <linearGradient id="beamMask" gradientUnits="userSpaceOnUse" x1="0" y1="470" x2="0" y2="930">
  <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".03" stop-color="#fff" stop-opacity=".2"/><stop offset=".065" stop-color="#fff"/><stop offset=".72" stop-color="#fff" stop-opacity=".85"/><stop offset=".9" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
 <linearGradient id="vmg" gradientUnits="userSpaceOnUse" x1="0" y1="330" x2="0" y2="970"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".28" stop-color="#fff" stop-opacity=".9"/><stop offset=".85" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
 <mask id="vm" maskUnits="userSpaceOnUse" x="-200" y="0" width="1242" height="2000"><rect x="0" y="330" width="842" height="640" fill="url(#vmg)"/></mask>
 <linearGradient id="floorG" gradientUnits="userSpaceOnUse" x1="0" y1="862" x2="0" y2="972"><stop offset="0" stop-color="#0b1112" stop-opacity=".7"/><stop offset=".45" stop-color="#0d1414" stop-opacity=".45"/><stop offset="1" stop-color="#131718" stop-opacity="0"/></linearGradient>
 <linearGradient id="dim" gradientUnits="userSpaceOnUse" x1="0" y1="440" x2="0" y2="990"><stop offset="0" stop-color="#070b0c" stop-opacity="0"/><stop offset=".36" stop-color="#070b0c" stop-opacity=".5"/><stop offset=".78" stop-color="#070b0c" stop-opacity=".33"/><stop offset="1" stop-color="#070b0c" stop-opacity="0"/></linearGradient>
 <mask id="bm" maskUnits="userSpaceOnUse" x="-200" y="0" width="1242" height="2000"><rect x="0" y="470" width="842" height="460" fill="url(#beamMask)"/></mask>
 <filter id="b6" x="-2" y="-.1" width="5" height="1.2"><feGaussianBlur stdDeviation="5"/></filter>
 <filter id="b14" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="14"/></filter>
 <filter id="b3" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="3"/></filter>
 <filter id="b8" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="8"/></filter>
 <radialGradient id="flare"><stop offset="0" stop-color="#f3fffe"/><stop offset=".18" stop-color="#9ff6ee" stop-opacity=".8"/><stop offset=".5" stop-color="#2fd6ca" stop-opacity=".25"/><stop offset="1" stop-color="#2fd6ca" stop-opacity="0"/></radialGradient>
 <linearGradient id="rimV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9bc6c5"/><stop offset=".5" stop-color="#4e7a7a"/><stop offset="1" stop-color="#2f5656"/></linearGradient>
 <linearGradient id="reflFade" gradientUnits="userSpaceOnUse" x1="0" y1="868" x2="0" y2="935"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
 <mask id="rm" maskUnits="userSpaceOnUse" x="-200" y="0" width="1242" height="2000"><rect x="0" y="866" width="842" height="80" fill="url(#reflFade)"/></mask>
 {gdefs}
 {''.join(defs)}"""

stage=f"""<svg xmlns="http://www.w3.org/2000/svg" width="842" height="{STAGE_H}" viewBox="0 {STAGE_TOP} 842 {STAGE_H}"><defs>{common_defs}</defs>
<rect x="0" y="{STAGE_TOP}" width="842" height="{STAGE_H}" fill="url(#dim)"/>
<rect x="0" y="300" width="842" height="700" fill="url(#haze)"/>
<g mask="url(#bm)"><g transform="skewX(-39.8)">
 <rect x="560" y="470" width="170" height="460" fill="#060c0d" opacity=".7"/>
 <rect x="980" y="470" width="150" height="460" fill="#0a1415" opacity=".5"/>
 {''.join(beam)}
</g></g>
<rect x="0" y="330" width="842" height="640" fill="url(#vigL)" mask="url(#vm)"/>
<ellipse cx="285" cy="800" rx="16" ry="85" fill="#2aa9a3" opacity=".55" filter="url(#b14)"/>
<ellipse cx="557" cy="800" rx="16" ry="85" fill="#2aa9a3" opacity=".55" filter="url(#b14)"/>
<ellipse cx="20" cy="820" rx="22" ry="60" fill="#1f8c87" opacity=".45" filter="url(#b14)"/>
<ellipse cx="822" cy="820" rx="22" ry="60" fill="#1f8c87" opacity=".45" filter="url(#b14)"/>
<rect x="0" y="862" width="842" height="110" fill="url(#floorG)"/>
<ellipse cx="421" cy="886" rx="360" ry="28" fill="#1b6e6a" opacity=".5" filter="url(#b14)"/>
<ellipse cx="157" cy="880" rx="95" ry="10" fill="#2aa49d" opacity=".45" filter="url(#b8)"/>
<ellipse cx="687" cy="880" rx="95" ry="10" fill="#2aa49d" opacity=".45" filter="url(#b8)"/>
<g mask="url(#rm)"><g transform="translate(0 1740) scale(1 -1)">{''.join(body)}</g></g>
<rect x="0" y="868" width="842" height="60" fill="#22a39b" opacity=".10" mask="url(#rm)"/>
{''.join(body)}
<ellipse cx="421" cy="884" rx="140" ry="11" fill="#2fe3d6" opacity=".7" filter="url(#b8)"/>
<ellipse cx="421" cy="900" rx="90" ry="14" fill="#1fb8ad" opacity=".45" filter="url(#b8)"/>
<ellipse cx="421" cy="882" rx="95" ry="4" fill="#c6fffb" opacity=".95" filter="url(#b3)"/>
<ellipse cx="421" cy="882" rx="60" ry="1.2" fill="#ffffff"/>
<ellipse cx="421" cy="737" rx="95" ry="9" fill="#33e6da" opacity=".55" filter="url(#b8)"/>
<circle cx="338" cy="548" r="26" fill="url(#flare)" opacity=".9"/>
<g transform="translate(400 503)" filter="drop-shadow(0 0 6px rgba(60,230,220,.8))">
 <path d="M2,10 L11,18 L20,4 L29,18 L38,10 L35,28 L5,28 Z" fill="#53e6dc"/>
 <rect x="5" y="30.5" width="30" height="4" rx="1.2" fill="#8ff3ec"/>
</g>
</svg>"""

# Soft top light of the page: glow under the title and darker corners, fading out before the podium.
wall=f"""<svg xmlns="http://www.w3.org/2000/svg" width="842" height="700" viewBox="0 0 842 700"><defs>
 <radialGradient id="topglow" gradientUnits="userSpaceOnUse" cx="421" cy="230" r="460" gradientTransform="translate(0 230) scale(1 .55) translate(0 -230)">
  <stop offset="0" stop-color="#232a2b" stop-opacity=".6"/><stop offset=".6" stop-color="#1b2424" stop-opacity=".25"/><stop offset="1" stop-color="#1b2424" stop-opacity="0"/></radialGradient>
 <radialGradient id="topvig" gradientUnits="userSpaceOnUse" cx="421" cy="250" r="560" gradientTransform="translate(0 250) scale(1 .9) translate(0 -250)">
  <stop offset=".55" stop-color="#070b0c" stop-opacity="0"/><stop offset="1" stop-color="#070b0c" stop-opacity=".45"/></radialGradient>
 <linearGradient id="fade" x1="0" y1="0" x2="0" y2="700" gradientUnits="userSpaceOnUse"><stop offset=".68" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
 <mask id="wm" maskUnits="userSpaceOnUse" x="-200" y="0" width="1242" height="2000"><rect width="842" height="700" fill="url(#fade)"/></mask>
</defs>
<g mask="url(#wm)"><rect width="842" height="700" fill="url(#topglow)"/><rect width="842" height="700" fill="url(#topvig)"/></g>
</svg>"""

# 1.0.714: só o fundo (faixas de luz, névoa e luz do chão), sem pedestais nem coroa: o pódio original fica por cima.
backdrop_dark=f"""<svg xmlns="http://www.w3.org/2000/svg" width="842" height="{STAGE_H}" viewBox="0 {STAGE_TOP} 842 {STAGE_H}"><defs>{common_defs}</defs>
<rect x="0" y="{STAGE_TOP}" width="842" height="{STAGE_H}" fill="url(#dim)"/>
<rect x="0" y="300" width="842" height="700" fill="url(#haze)"/>
<g mask="url(#bm)"><g transform="skewX(-39.8)">
 <rect x="560" y="470" width="170" height="460" fill="#060c0d" opacity=".7"/>
 <rect x="980" y="470" width="150" height="460" fill="#0a1415" opacity=".5"/>
 {''.join(beam)}
</g></g>
<rect x="0" y="330" width="842" height="640" fill="url(#vigL)" mask="url(#vm)"/>
<ellipse cx="421" cy="886" rx="360" ry="28" fill="#1b6e6a" opacity=".5" filter="url(#b14)"/>
<ellipse cx="421" cy="884" rx="140" ry="11" fill="#2fe3d6" opacity=".6" filter="url(#b8)"/>
<ellipse cx="421" cy="900" rx="90" ry="14" fill="#1fb8ad" opacity=".4" filter="url(#b8)"/>
</svg>"""
# Tema claro: as mesmas faixas e a mesma luz, em verde-água suave sobre o cinza claro (sem escurecer a cena).
backdrop_light=f"""<svg xmlns="http://www.w3.org/2000/svg" width="842" height="{STAGE_H}" viewBox="0 {STAGE_TOP} 842 {STAGE_H}"><defs>{common_defs}
 <radialGradient id="hazeL" gradientUnits="userSpaceOnUse" cx="421" cy="650" r="430" gradientTransform="translate(0 650) scale(1 .62) translate(0 -650)">
  <stop offset="0" stop-color="#7fd9d2" stop-opacity=".30"/><stop offset=".5" stop-color="#a7e5e0" stop-opacity=".16"/><stop offset="1" stop-color="#cdeeed" stop-opacity="0"/></radialGradient>
 <linearGradient id="floorL" gradientUnits="userSpaceOnUse" x1="0" y1="862" x2="0" y2="972"><stop offset="0" stop-color="#5d7676" stop-opacity=".16"/><stop offset="1" stop-color="#5d7676" stop-opacity="0"/></linearGradient>
</defs>
<rect x="0" y="300" width="842" height="700" fill="url(#hazeL)"/>
<g mask="url(#bm)" opacity=".62"><g transform="skewX(-39.8)">{''.join(beam)}</g></g>
<ellipse cx="421" cy="886" rx="330" ry="24" fill="#4fc9c0" opacity=".22" filter="url(#b14)"/>
<ellipse cx="421" cy="884" rx="130" ry="9" fill="#22c6ba" opacity=".38" filter="url(#b8)"/>
</svg>"""

os.makedirs(OUT, exist_ok=True)
open(os.path.join(OUT,"backdrop-dark.svg"),"w").write(backdrop_dark)
open(os.path.join(OUT,"backdrop-light.svg"),"w").write(backdrop_light)
open(os.path.join(OUT,"stage.svg"),"w").write(stage)
open(os.path.join(OUT,"wall.svg"),"w").write(wall)
print("ok", OUT)
