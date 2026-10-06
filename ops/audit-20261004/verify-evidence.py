from pathlib import Path
import hashlib
import json
import re
import zipfile
from PIL import Image

root = Path(__file__).resolve().parent
report = root / 'RELATORIO-COMPLETO.md'
missing = []
for target in re.findall(r'\]\(([^)]+)\)', report.read_text(encoding='utf-8')):
    if target.startswith(('http:', 'https:')):
        continue
    if not (root / target).is_file():
        missing.append(target)
if missing:
    raise RuntimeError('Missing report references: ' + ', '.join(missing))

pdfs = list((root / 'evidence').rglob('*.pdf'))
pptxs = list((root / 'evidence').rglob('*.pptx'))
pngs = list((root / 'evidence').rglob('*.png'))
assert len(pdfs) == 3 and len(pptxs) == 3 and len(pngs) == 28
for file in pptxs:
    with zipfile.ZipFile(file) as archive:
        assert archive.testzip() is None, file
for file in pdfs:
    assert file.read_bytes().startswith(b'%PDF-'), file
for file in pngs:
    with Image.open(file) as image:
        image.verify()

manifest = []
for file in sorted(pdfs + pptxs + pngs):
    data = file.read_bytes()
    manifest.append({'path': file.relative_to(root).as_posix(), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
summary = {'reportReferencesExist': True, 'pdfFiles': len(pdfs), 'pptxFiles': len(pptxs), 'pngPreviews': len(pngs), 'artifactBytes': sum(x['bytes'] for x in manifest), 'files': manifest}
(root / 'evidence' / 'local-artifact-manifest.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({key: value for key, value in summary.items() if key != 'files'}))
