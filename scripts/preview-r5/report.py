from pathlib import Path
import json
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image

root=Path('verification/r5')
root.mkdir(parents=True,exist_ok=True)
before={p.name:p for p in (root/'before').glob('*.png')}
after={p.name:p for p in (root/'after').glob('*.png')}
names=sorted(before.keys()|after.keys())
W,H=1440,960
c=canvas.Canvas(str(root/'NVU-R5-preview-real.pdf'),pagesize=(W,H))
c.setTitle('NVU PRO | Preview R5 real - experimental')
def header(title,sub):
    c.setFillColor('#111213');c.rect(0,0,W,H,fill=1,stroke=0)
    c.setFillColor('#5ed3c7');c.setFont('Helvetica-Bold',16);c.drawString(34,H-34,'NVU PRO   /   R5 PREVIEW')
    c.setFillColor('#ffffff');c.setFont('Helvetica-Bold',26);c.drawString(34,H-73,title)
    c.setFillColor('#b7c0c2');c.setFont('Helvetica',13);c.drawString(34,H-96,sub)
def label(x,y,s):
    c.setFillColor('#b7c0c2');c.setFont('Helvetica-Bold',15);c.drawString(x,y,s)
def image(p,x,y,w,h):
    if not p:
        label(x+20,y+h/2,'Captura indisponível - consultar logs');return
    with Image.open(p) as im:
        iw,ih=im.size
    k=min(w/iw,h/ih)
    c.drawImage(ImageReader(str(p)),x+(w-iw*k)/2,y+(h-ih*k)/2,iw*k,ih*k,mask='auto')
header('Comparação R4 x R5 - componentes reais','Capturas Chromium de componentes reais e CSS compilado; dados de teste, sem acesso à produção.')
c.setFont('Helvetica',20);c.setFillColor('#ffffff')
for i,t in enumerate([
    'Base: propostas R3 e R4 aplicadas à cópia temporária do CI.',
    'Proposta experimental aplicada apenas na cópia temporária do CI.',
    f'Capturas disponíveis: antes {len(before)} | depois {len(after)} | pares {len(before.keys()&after.keys())}.',
    'Escopo: ferramentas, painéis, trabalho atual, ranking e perfil; Arena: apenas shell.',
    'Não é uma versão de entrega. Não comprova funcionamento em Android real ou Electron.',
    'Consulte os JSONs e os logs para capturas ausentes, exceções e medidas.',
    'R5: densidade por altura, cabeçalho e composição por página; sem regras operacionais.',
    'As imagens são estáticas; não demonstram a fluidez de uma animação.'
]):
    c.drawString(34,H-165-i*42,t)
c.showPage()
for name in names:
    header(name.replace('.png','').replace('-','  /  '),'Mesma fixture e viewport. Sem retoques nas capturas.')
    label(34,H-130,'BASE R4');label(W/2+18,H-130,'PROPOSTA R5')
    image(before.get(name),34,42,W/2-52,H-190)
    image(after.get(name),W/2+18,42,W/2-52,H-190)
    c.showPage()
# Full-size pages for visual inspection at low height; no fabricated elements.
for name in sorted(after):
    if 'touch-964x434-dark' in name or ('touch-915x412-' in name and any(name.startswith(k) for k in ('central-','driver-dashboard-','driver-work-','driver-mode-','ranking-'))):
        header('R5 | '+name.replace('.png',''),'Vista ampliada da proposta, na resolução capturada.')
        image(after[name],34,45,W-68,H-155)
        c.showPage()
c.save()
# Contact sheets are review aids, not a substitute for the original PNGs.
from PIL import ImageDraw
for phase,paths in [('before',before),('after',after)]:
    selected=[p for n,p in sorted(paths.items()) if 'touch-964x434-dark' in n or 'touch-915x412-dark' in n or 'desktop-1280x720-dark-0' in n or 'desktop-1280x720-0' in n]
    for batch in range(0,len(selected),12):
        group=selected[batch:batch+12]
        sheet=Image.new('RGB',(1800,360*((len(group)+2)//3)),'white')
        draw=ImageDraw.Draw(sheet)
        for i,p in enumerate(group):
            with Image.open(p) as im:
                im.thumbnail((580,325))
                x=(i%3)*600;y=(i//3)*360
                sheet.paste(im,(x+(600-im.width)//2,y+25))
                draw.text((x+6,y+5),p.stem,fill='black')
        sheet.save(root/f'contact-{phase}-{batch//12+1}.jpg',quality=90)
summary={}
for phase in ('before','after'):
    summary[phase]=[]
    for p in sorted((root/phase).glob('*.json')):
        summary[phase].append(json.loads(p.read_text()))
(root/'manifest.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
issues=[]
for phase,suites in summary.items():
    for suite in suites:
        for record in suite.get('records',[]):
            geo=record.get('geo',{})
            if geo and (geo['documentWidth']>geo['viewport'][0]+2 or geo.get('outside') or geo.get('overlap') or geo.get('internalOverflow')):
                issues.append({'phase':phase,'suite':suite['suite'],'filename':record.get('filename'),'documentWidth':geo['documentWidth'],'viewport':geo['viewport'],'outside':geo.get('outside',[]),'overlap':geo.get('overlap',[]),'internalOverflow':geo.get('internalOverflow',[])})
(root/'geometry-review.json').write_text(json.dumps(issues,ensure_ascii=False,indent=2))
print('PDF generated:',len(names),'comparison pages; geometry review flags:',len(issues),'(manual review required).')
expected_suites={'fleet','reports','assignment','chat','trips','senior'}
expected_modes={'desktop':10,'touch':12}
expected_pairs=len(expected_suites)*sum(expected_modes.values())+72
missing=[]
for phase,suites in summary.items():
    found={(s['suite'],s['mode']):s for s in suites}
    for suite in sorted(expected_suites):
        for mode,count in expected_modes.items():
            data=found.get((suite,mode),{})
            records=data.get('records',[])
            captures=sum(bool(r.get('filename')) for r in records)
            if captures!=count or data.get('errors') or any(r.get('error') for r in records):
                missing.append({'phase':phase,'suite':suite,'mode':mode,'expected':count,'captured':captures,'errors':data.get('errors',[]),'capture_errors':[r['error'] for r in records if 'error' in r]})
(root/'capture-completeness.json').write_text(json.dumps({'expected_pairs':expected_pairs,'actual_pairs':len(before.keys()&after.keys()),'incomplete':missing},ensure_ascii=False,indent=2))
if missing or len(before)!=expected_pairs or before.keys()!=after.keys():
    raise SystemExit(f'Preview incomplete: {len(before.keys()&after.keys())}/{expected_pairs} pairs, {len(missing)} incomplete suite/mode/phase combinations')
print(f'R5_CAPTURE_COMPLETENESS_PASS {expected_pairs} pairs')
