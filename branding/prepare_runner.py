from pathlib import Path
from PIL import Image

root = Path(__file__).parent
out = root.parent / 'expo/assets/images'
source = Image.open(root / 'bounty-runner.png').convert('RGB')
source.resize((1024,1024),Image.Resampling.LANCZOS).save(out / 'icon.png')
# Remove only the near-black matte, preserving the runner and gold print.
red = source.getchannel('R')
alpha = red.point(lambda x: max(0, min(255,(x-24)*255/202)))
source.putalpha(alpha)
logo = source.crop(alpha.getbbox())
logo.thumbnail((600,600),Image.Resampling.LANCZOS)
logo.save(out / 'runner.png')
for name, size, scale in [('adaptive-icon',1024,.46),('splash-icon',512,.78),('favicon',128,.83),('favicon-32',32,.94)]:
    img = Image.new('RGBA',(size,size),(2,2,4,255 if name.startswith('favicon') else 0))
    mark = logo.copy()
    mark.thumbnail((round(size*scale),)*2,Image.Resampling.LANCZOS)
    img.alpha_composite(mark,((size-mark.width)//2,(size-mark.height)//2))
    img.save(out / (name+'.png'))
