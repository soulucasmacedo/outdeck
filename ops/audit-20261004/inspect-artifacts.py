import json, pathlib, re, zipfile, xml.etree.ElementTree as ET

root = pathlib.Path(__file__).parent / 'evidence'
ns = {'a':'http://schemas.openxmlformats.org/drawingml/2006/main','p':'http://schemas.openxmlformats.org/presentationml/2006/main'}
for label in ['recovered','new-generation','renderer']:
    folder = root / label
    candidates = list(folder.glob('*.pptx'))
    if not candidates:
        continue
    target = candidates[0]
    with zipfile.ZipFile(target) as archive:
        corrupt = archive.testzip()
        slides = sorted((p for p in archive.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml',p)), key=lambda p:int(re.search(r'(\d+)\.xml',p)[1]))
        fonts, words, native_text, native_shapes, pictures = set(), [], 0, 0, 0
        for name in slides:
            xml = ET.fromstring(archive.read(name))
            native_shapes += len(xml.findall('.//p:sp',ns))
            pictures += len(xml.findall('.//p:pic',ns))
            text = [node.text or '' for node in xml.findall('.//a:t',ns)]
            native_text += len(text)
            words.append(text)
            fonts.update(n.attrib.get('typeface') for n in xml.findall('.//a:latin',ns))
        charts = [name for name in archive.namelist() if re.fullmatch(r'ppt/charts/chart\d+\.xml',name)]
        svg_names = [name for name in archive.namelist() if name.startswith('ppt/media/') and name.endswith('.svg')]
        patterns = []
        for name in svg_names:
            text = archive.read(name).decode('utf-8',errors='replace')
            if '<pattern' in text:
                patterns.append({'file':name,'pattern_units':'userSpaceOnUse' in text,'has_image': '<image' in text,'module':re.search(r'<pattern[^>]*width="([^"]+)"[^>]*height="([^"]+)"',text).groups() if re.search(r'<pattern[^>]*width="([^"]+)"[^>]*height="([^"]+)"',text) else None})
        facts = {'sample':label,'zipIntegrity':corrupt is None,'slides':len(slides),'nativeTextRuns':native_text,'nativeShapes':native_shapes,'imageObjects':pictures,'fonts':sorted(f for f in fonts if f),'fontFilesEmbedded':len([n for n in archive.namelist() if n.startswith('ppt/fonts/')]),'nativeCharts':len(charts),'editableChartWorkbooks':len([n for n in archive.namelist() if n.endswith('.xlsx')]),'svgAssets':len(svg_names),'tiledPatterns':patterns,'pptxBytes':target.stat().st_size,'pdfBytes':next(folder.glob('*.pdf')).stat().st_size}
        (folder / 'structure.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),encoding='utf-8')
        (folder / 'texts.json').write_text(json.dumps(words,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps(facts,ensure_ascii=False))
