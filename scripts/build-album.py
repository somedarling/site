#!/usr/bin/env python3
"""Generate a safe, static Neocities album page from items.json."""
import json, html, pathlib
root=pathlib.Path(__file__).resolve().parents[1]
out=root/'public/album'
items=json.loads((out/'items.json').read_text(encoding='utf-8'))
if not isinstance(items,list): raise ValueError('items.json must be an array')
def e(s): return html.escape(str(s or ''),quote=True)
cards=[]
for item in reversed(items):
    paths=item.get('images',[item.get('path','')])
    paths=[p for p in paths if isinstance(p,str) and p.startswith('images/') and '/' not in p[7:] and p.lower().endswith(('.png','.jpg','.jpeg','.gif','.webp'))]
    if not paths: continue
    title=e(item.get('title') or '無題の一枚')
    desc=e(item.get('description') or '')
    images=''.join(f'<a href="{e(path)}" target="_blank" rel="noopener"><img loading="lazy" src="{e(path)}" alt="{title}"></a>' for path in paths)
    cards.append(f'<article class="tile">{images}<div class="caption"><strong>{title}</strong>{f"<p>{desc}</p>" if desc else ""}</div></article>')
page='''<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>よもくれ画帖</title><style>
:root{font-family:"Yu Mincho","Hiragino Mincho ProN",Georgia,serif;color:#625a55;background:#efe6d9}*{box-sizing:border-box}body{margin:0;min-height:100vh;background-color:#efe6d9;background-image:radial-gradient(circle at 17% 13%,#b4a99a44 0 1px,transparent 1.5px),radial-gradient(circle at 79% 61%,#97b5b744 0 1px,transparent 1.6px);background-size:131px 149px,197px 223px}header{text-align:center;padding:40px 15px 20px}h1{font-size:clamp(1.7rem,5vw,2.3rem);letter-spacing:.12em;margin:0 0 12px}header p{font-size:.88rem;color:#77706c}main{max-width:1100px;margin:auto;padding:20px 20px 80px}.gallery{columns:3 230px;column-gap:18px}.tile{display:inline-block;width:100%;break-inside:avoid;background:#fffaf0c9;margin:0 0 18px;padding:12px}.tile[hidden]{display:none}.tile a+a{display:block;margin-top:8px}.pagination{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:24px}.pagination a{padding:8px 12px;background:#fffaf0c9}.pagination a[aria-current=page]{font-weight:bold;text-decoration:none;background:#c5dfdc}.tile img{display:block;width:100%;height:auto}.caption{padding:10px 5px 4px;overflow-wrap:anywhere}.caption strong{font-size:.95rem}.caption p{font-size:.88rem;white-space:pre-wrap;line-height:1.7;margin:7px 0}.empty{text-align:center;background:#fffaf0b8;padding:55px 20px;color:#7b716c}a{color:inherit}footer{text-align:center;padding:10px 0 35px;font-size:.82rem;color:#7b716c}@media(max-width:520px){main{padding:10px 16px 60px}.tile{padding:9px}}
</style></head><body><header><h1><a href="/album/" style="text-decoration:none">よもくれ画帖</a></h1><p>描いたもの、見つけたもの、日々のかけら。</p></header><main><div class="gallery">'''+(''.join(cards) if cards else '<p class="empty">まだ画像はありません。</p>')+'''</div><nav class="pagination" aria-label="ページ切り替え"></nav></main><footer>4ki · album</footer><script>
const cards=[...document.querySelectorAll('.tile')], perPage=10, total=Math.max(1,Math.ceil(cards.length/perPage));
const nav=document.querySelector('.pagination');
function show(){const raw=Number(new URLSearchParams(location.search).get('page')||1);const page=Number.isInteger(raw)?Math.max(1,Math.min(total,raw)):1;cards.forEach((card,i)=>card.hidden=i<(page-1)*perPage||i>=page*perPage);nav.replaceChildren();if(total<=1)return;function link(n,label){const a=document.createElement('a');const url=new URL(location.href);url.searchParams.set('page',n);a.href=url.href;a.textContent=label;if(n===page)a.setAttribute('aria-current','page');nav.append(a)}if(page>1)link(page-1,'前へ');for(let n=1;n<=total;n++)link(n,String(n));if(page<total)link(page+1,'次へ')}
show();
</script></body></html>'''
(out/'index.html').write_text(page,encoding='utf-8')
print('Generated',out/'index.html','with',len(cards),'articles')
