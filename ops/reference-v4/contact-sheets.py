from pathlib import Path
from PIL import Image, ImageOps, ImageDraw

root=Path(__file__).resolve().parent/'review'
families=['brand_mono','portfolio_coral','power_lime','resume_olive','fashion_grid','campaign_cream','pitch_orange']
for f,family in enumerate(families):
    canvas=Image.new('RGB',(1200,3*675+45),(230,226,219))
    ImageDraw.Draw(canvas).text((20,16),family,fill=(45,36,32))
    for j in range(3):
        picture=Image.open(root/'gallery'/f'preview_slide_{f*3+j}.png').convert('RGB')
        canvas.paste(ImageOps.contain(picture,(1200,675)),(0,45+j*675))
    canvas.save(root/'gallery'/f'{family}.png')
print('Seven contact sheets created for visual review.')
