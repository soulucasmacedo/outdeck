from pathlib import Path
from PIL import Image, ImageOps, ImageDraw
root=Path(__file__).resolve().parent/'preview-artifacts'
for family in ['brutal_editorial','creator_portfolio','rounded_brand','live-generation']:
    sheet=Image.new('RGB',(1440,4*435+45),(220,216,207))
    ImageDraw.Draw(sheet).text((18,16),family,fill=(30,25,22))
    for i in range(8):
        picture=Image.open(root/family/f'preview_slide_{i}.png').convert('RGB')
        sheet.paste(ImageOps.contain(picture,(700,394)),(10+(i%2)*720,45+(i//2)*435))
        ImageDraw.Draw(sheet).text((15+(i%2)*720,445+(i//2)*435),f'{i+1:02d}',fill=(50,40,30))
    sheet.save(root/f'{family}-gallery.jpg',quality=94)
print('Contact sheets: 32 slides.')
