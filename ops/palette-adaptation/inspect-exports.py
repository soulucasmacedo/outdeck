import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from PIL import Image, ImageOps, ImageDraw

root = Path(__file__).parent / 'artifacts'
names = ['brutal_editorial-marsala', 'creator_portfolio-ocean', 'rounded_brand-dark']
report = []
for name in names:
    folder = root / name
    payload = json.loads((root / (name + '.json')).read_text(encoding='utf8'))
    expected = set(payload['theme_config']['brand_palette'].values())
    with zipfile.ZipFile(folder / 'presentation.pptx') as deck:
        slides = sorted(n for n in deck.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', n))
        assert len(slides) == 8
        colors = set()
        for slide in slides:
            document = ET.fromstring(deck.read(slide))
            colors.update(e.attrib['val'] for e in document.iter() if e.tag.endswith('}srgbClr'))
        required = {payload['theme_config']['brand_palette'][key] for key in ['background', 'ink', 'primary']}
        assert required.issubset(colors), (name, 'missing principal palette roles', required - colors)
        assert colors.issubset(expected | {'000000', 'FFFFFF'}), (name, 'foreign colors', colors - expected)
    manifest = json.loads((folder / 'manifest.json').read_text(encoding='utf8'))
    assert manifest['validation']['warnings'] == []
    assert all(manifest['validation'][key] for key in ['pptx_non_empty', 'pptx_zip_valid', 'pdf_generated', 'thumbnails_generated'])
    thumbs = sorted(folder.glob('preview_slide_*.png'))
    assert len(thumbs) == 8
    sheet = Image.new('RGB', (1632, 1870), '#e7e3de')
    draw = ImageDraw.Draw(sheet)
    for i, thumb in enumerate(thumbs):
        image = Image.open(thumb).convert('RGB')
        assert image.width > 0 and image.height > 0
        image = ImageOps.contain(image, (800, 450))
        x = 8 + (i % 2) * 816
        y = 20 + (i // 2) * 462
        sheet.paste(image, (x, y))
        draw.text((x, y - 14), f'{name} | {i + 1}', fill='#252525')
    sheet.save(root / (name + '-contact.png'))
    report.append({'name': name, 'slides': 8, 'palette': payload['theme_config']['brand_palette'], 'pptx_colors': sorted(colors), 'unused_palette_colors': sorted(expected - colors), 'thumbnails': 8, 'warnings': []})
(root / 'export-results.json').write_text(json.dumps({'status': 'passed', 'decks': report}, indent=2), encoding='utf8')
print(json.dumps({'exports': 6, 'slides': 24, 'palette_in_pptx_xml': 'passed', 'thumbnails': 24}))
