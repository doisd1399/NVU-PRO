from pathlib import Path
import json
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image

root=Path('verification/r3')
root.mkdir(parents=True,exist_ok=True)
before={p.name:p for p in (root/'before').glob('*.png')}
after={p.name:p for p in (root/'after').glob('*.png')}
names=sorted(before.keys()|after.keys())
W,H=1440,960
c=canvas.Canvas(str(root/'NVU-R3-preview-real.pdf'),pagesize=(W,H))
c.setTitle('NVU PRO | Preview R3 real - experimental')
def header(title,sub):
    c.setFillColor('#111213');c.rect(0,0,W,H,fill=1,stroke=0)
    c.setFillColor('#5ed3c7');c.setFont('Helvetica-Bold',16);c.drawString(34,H-34,'NVU PRO   /   R3 PREVIEW')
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
header('Comparação do código real, antes e depois','Capturas Chromium de componentes reais e CSS compilado; dados de teste, sem acesso à produção.')
c.setFont('Helvetica',20);c.setFillColor('#ffffff')
for i,t in enumerate([
    'Base: 8e7f47e451971f53bd3f98c95814f46987589618.',
    'Proposta experimental aplicada apenas na cópia temporária do CI.',
    f'Capturas disponíveis: antes {len(before)} | depois {len(after)} | pares {len(before.keys()&after.keys())}.',
    'Arena: apenas estrutura de navegação (fixture). Ranking: sessão e dados simulados.',
    'Não é uma versão de entrega. Não comprova funcionamento em Android real ou Electron.',
    'Consulte os JSONs e os logs para capturas ausentes, exceções e medidas.',
    'Ganhos e viagens: sem contagem na proposta. Meta e demais animações preservadas no código.',
    'As imagens são estáticas; não demonstram a fluidez de uma animação.'
]):
    c.drawString(34,H-165-i*42,t)
c.showPage()
for name in names:
    header(name.replace('.png','').replace('-','  /  '),'Mesma fixture e viewport. Sem retoques nas capturas.')
    label(34,H-130,'ANTES');label(W/2+18,H-130,'PROPOSTA R3')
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
print('PDF generated:',len(names),'comparison pages; inspect screenshots and logs before approval.')
if not before or not after:raise SystemExit('Preview incomplete: no before or after screenshots')
