# BMI4U daily SEO audit: python3 scripts/seo-audit.py .  (checks title/description length, canonical, h1, og tags, img alt, JSON-LD, sitemap coverage, broken internal links)
import sys, os, re, json, glob
from html.parser import HTMLParser
root = sys.argv[1]
class P(HTMLParser):
    def __init__(s):
        super().__init__(); s.title=''; s.intitle=False; s.metas=[]; s.links=[]; s.h1=0; s.imgs=[]; s.a=[]; s.ld=[]; s.inld=False; s.buf=''; s.lang=None
    def handle_starttag(s,t,a):
        a=dict(a)
        if t=='html': s.lang=a.get('lang')
        if t=='title': s.intitle=True
        if t=='meta': s.metas.append(a)
        if t=='link': s.links.append(a)
        if t=='h1': s.h1+=1
        if t=='img': s.imgs.append(a)
        if t=='a' and a.get('href'): s.a.append(a['href'])
        if t=='script' and a.get('type')=='application/ld+json': s.inld=True; s.buf=''
    def handle_endtag(s,t):
        if t=='title': s.intitle=False
        if t=='script' and s.inld: s.inld=False; s.ld.append(s.buf)
    def handle_data(s,d):
        if s.intitle: s.title+=d
        if s.inld: s.buf+=d
sm=open(os.path.join(root,'sitemap.xml')).read()
smurls=set(re.findall(r'<loc>(.*?)</loc>',sm))
files=sorted(f for f in os.listdir(root) if f.endswith('.html'))
titles={}
for f in files:
    p=P(); p.feed(open(os.path.join(root,f),encoding='utf-8').read())
    m=lambda k,v: next((x.get('content') for x in p.metas if x.get(k)==v),None)
    desc=m('name','description'); robots=m('name','robots') or ''
    canon=next((x.get('href') for x in p.links if x.get('rel')=='canonical'),None)
    url='https://bmi4u.com/' + ('' if f=='index.html' else f)
    issues=[]
    t=p.title.strip(); titles.setdefault(t,[]).append(f)
    if not t: issues.append('no title')
    elif len(t)>65: issues.append(f'title long ({len(t)})')
    elif len(t)<25: issues.append(f'title short ({len(t)})')
    if not desc: issues.append('no meta description')
    elif not 70<=len(desc)<=165: issues.append(f'description length {len(desc)}')
    if not canon: issues.append('no canonical')
    elif canon!=url: issues.append(f'canonical {canon}')
    if p.h1!=1: issues.append(f'h1 count {p.h1}')
    if not p.lang: issues.append('no html lang')
    if not m('property','og:title'): issues.append('no og:title')
    if not m('property','og:image'): issues.append('no og:image')
    if not m('name','viewport'): issues.append('no viewport')
    noalt=[i.get('src') for i in p.imgs if i.get('alt') is None]
    if noalt: issues.append(f'{len(noalt)} img without alt')
    for b in p.ld:
        try: json.loads(b)
        except Exception as e: issues.append(f'bad JSON-LD: {e}')
    noindex='noindex' in robots
    if not noindex and url not in smurls: issues.append('missing from sitemap')
    if noindex and url in smurls: issues.append('noindex but in sitemap')
    for h in p.a:
        if h.startswith(('http','mailto','tel','#','javascript','whatsapp')): continue
        path=h.split('#')[0].split('?')[0]
        if path and not os.path.exists(os.path.join(root,path.lstrip('/'))): issues.append(f'broken link {h}')
    print(f"{f}: {'OK' if not issues else '; '.join(issues)}{' [noindex]' if noindex else ''}")
import glob as _g
alts={}
for f in files:
    h=open(os.path.join(root,f),encoding='utf-8').read()
    u='https://bmi4u.com/' + ('' if f=='index.html' else f)
    alts[u]={x for x in re.findall(r'hreflang="[^"]+" href="([^"]+)"',h) if x!=u}
    if 'lang="hi"' in h[:300] and not alts[u]: print('HREFLANG missing on Hindi page', f)
for u,o in alts.items():
    for x in o:
        if u not in alts.get(x,set()): print('HREFLANG not reciprocal', u, '->', x)
for t,fs in titles.items():
    if len(fs)>1: print('DUPLICATE TITLE', t, fs)
