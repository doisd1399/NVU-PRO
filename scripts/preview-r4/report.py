from pathlib import Path
import json
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image

root=Path('verification/r4')
root.mkdir(parents=True,exist_ok=True)
before={p.name:p for p in (root/'before').glob('*.png')}
after={p.name:p for p in (root/'after').glob('*.png')}
names=sorted(before.keys()|after.keys())
W,H=1440,960
c=canvas.Canvas(str(root/'NVU-R4-preview-real.pdf'),pagesize=(W,H))
c.setTitle('NVU PRO | Preview R4 real - experimental')
def header(title,sub):
    c.setFillColor('#111213');c.rect(0,0,W,H,fill=1,stroke=0)
    c.setFillColor('#5ed3c7');c.setFont('Helvetica-Bold',16);c.drawString(34,H-34,'NVU PRO   /   R4 PREVIEW')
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
header('Comparação R3 x R4 - componentes reais','Capturas Chromium de componentes reais e CSS compilado; dados de teste, sem acesso à produção.')
c.setFont('Helvetica',20);c.setFillColor('#ffffff')
for i,t in enumerate([
    'Base: proposta R3 aplicada à cópia temporária do CI.',
    'Proposta experimental aplicada apenas na cópia temporária do CI.',
    f'Capturas disponíveis: antes {len(before)} | depois {len(after)} | pares {len(before.keys()&after.keys())}.',
    'Escopo: frota, relatórios, designação, chat, viagens e Painel Sênior.',
    'Não é uma versão de entrega. Não comprova funcionamento em Android real ou Electron.',
    'Consulte os JSONs e os logs para capturas ausentes, exceções e medidas.',
    'R4: mudanças de CSS, sem alteração de regras operacionais.',
    'As imagens são estáticas; não demonstram a fluidez de uma animação.'
]):
    c.drawString(34,H-165-i*42,t)
c.showPage()
for name in names:
    header(name.replace('.png','').replace('-','  /  '),'Mesma fixture e viewport. Sem retoques nas capturas.')
    label(34,H-130,'BASE R3');label(W/2+18,H-130,'PROPOSTA R4')
    image(before.get(name),34,42,W/2-52,H-190)
    image(after.get(name),W/2+18,42,W/2-52,H-190)
    c.showPage()
c.save()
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
            if geo and (geo['documentWidth']>geo['viewport'][0]+2 or geo.get('outside')):
                issues.append({'phase':phase,'suite':suite['suite'],'filename':record.get('filename'),'documentWidth':geo['documentWidth'],'viewport':geo['viewport'],'outside':geo.get('outside',[])})
(root/'geometry-review.json').write_text(json.dumps(issues,ensure_ascii=False,indent=2))
print('PDF generated:',len(names),'comparison pages; geometry review flags:',len(issues),'(manual review required).')
expected_suites={'fleet','reports','assignment','chat','trips','senior'}
expected_modes={'desktop':8,'touch':10}
expected_pairs=len(expected_suites)*sum(expected_modes.values())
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
print(f'R4_CAPTURE_COMPLETENESS_PASS {expected_pairs} pairs')
