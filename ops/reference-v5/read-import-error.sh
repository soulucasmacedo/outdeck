set -Eeuo pipefail
python3 - <<'PY'
import re
from pathlib import Path
lines=Path('/root/outdeck-release-20261005/reference-v5/import-final.log').read_text().splitlines()
for line in lines[-25:]:
    line=re.sub(r'Bearer\s+\S+','Bearer [redacted]',line,flags=re.I)
    line=re.sub(r'[A-Za-z0-9_+/=-]{24,}','[redacted]',line)
    print(line[:260])
PY
