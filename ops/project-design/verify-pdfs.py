"""Inspect every rendered page and native PPTX text; creates review sheets only."""
import json, re, sys, zipfile, unicodedata, xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw

root = Path(sys.argv[1]).resolve()
reports = []
normalize = lambda value: re.sub(r'\s+', '', unicodedata.normalize('NFKC', value)).replace('\u00ad', '')
for folder in sorted(p for p in root.iterdir() if p.is_dir() and (p / 'presentation.pptx').exists()):
    pictures = sorted(folder.glob('preview_slide_*.png'), key=lambda p: int(re.search(r'_(\d+)\.png$', p.name).group(1)))
    assert len(pictures) == 8, (folder.name, 'slide count')
    sheet = Image.new('RGB', (1440, 4 * 435 + 45), (224, 220, 211))
    draw = ImageDraw.Draw(sheet); draw.text((18, 16), folder.name, fill=(30, 25, 22))
    for i, file in enumerate(pictures):
        picture = Image.open(file).convert('RGB')
        assert picture.width > 1000 and picture.height > 500
        sheet.paste(ImageOps.contain(picture, (700, 394)), (10 + (i % 2) * 720, 45 + (i // 2) * 435))
        draw.text((15 + (i % 2) * 720, 445 + (i // 2) * 435), f'{i+1:02d}', fill=(50, 40, 30))
    sheet.save(root / (folder.name + '-gallery.jpg'), quality=94)
    ns={'a':'http://schemas.openxmlformats.org/drawingml/2006/main'}
    with zipfile.ZipFile(folder / 'presentation.pptx') as pptx:
        assert pptx.testzip() is None
        xmls=[name for name in pptx.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', name)]
        assert len(xmls)==8
        fonts=set(); texts=[]; checked_paragraphs=0
        pdf_pages=(folder / 'presentation-text.txt').read_text(encoding='utf-8').split('\f')
        assert len([page for page in pdf_pages if page.strip()]) == 8
        for file in sorted(xmls, key=lambda value: int(re.search(r'slide(\d+)\.xml', value).group(1))):
            page=ET.fromstring(pptx.read(file))
            fonts.update(e.attrib['typeface'] for e in page.findall('.//a:latin',ns))
            texts.extend(e.text or '' for e in page.findall('.//a:t',ns))
            pdf_text=normalize(pdf_pages[int(re.search(r'slide(\d+)\.xml', file).group(1))-1])
            for paragraph in page.findall('.//a:p',ns):
                text=normalize(''.join(e.text or '' for e in paragraph.findall('.//a:t',ns)))
                if text:
                    assert text in pdf_text, (folder.name, file, 'PDF lost text', text[:90])
                    checked_paragraphs+=1
        assert texts and not any('Metadado interno' in t for t in texts)
    font_lines=(folder / 'presentation-fonts.txt').read_text(encoding='utf-8').splitlines()[2:]
    assert font_lines and all(re.search(r'\byes\s+yes\s+yes\s+\d+\s+\d+\s*$', line) for line in font_lines if line.strip()), (folder.name, 'PDF font embedding')
    reports.append({'deck':folder.name,'pages':len(pictures),'native_text_runs':len(texts),'fonts':sorted(fonts),'zip_integrity':'passed','pdf_paragraphs_preserved':checked_paragraphs,'pdf_fonts_embedded':'passed'})
(root / 'package-checks.json').write_text(json.dumps(reports,indent=2,ensure_ascii=False),encoding='utf-8')
print(json.dumps(reports))
