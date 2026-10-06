#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-audit-20261004
for label in recovered new-generation renderer; do
 docker exec -u 0 outdeck-processor-reference-v4 mkdir -p "/tmp/outdeck-pdf-audit/$label"
 if [ "$label" = renderer ]; then filename=presentation.pdf; else filename=deck.pdf; fi
 docker cp "$release/evidence/$label/$filename" "outdeck-processor-reference-v4:/tmp/outdeck-pdf-audit/$label/deck.pdf" >/dev/null
 docker exec -u 0 outdeck-processor-reference-v4 pdfinfo "/tmp/outdeck-pdf-audit/$label/deck.pdf" > "$release/evidence/$label/pdfinfo.txt"
 docker exec -u 0 outdeck-processor-reference-v4 pdffonts "/tmp/outdeck-pdf-audit/$label/deck.pdf" > "$release/evidence/$label/pdffonts.txt"
 docker exec -u 0 outdeck-processor-reference-v4 pdftotext -raw "/tmp/outdeck-pdf-audit/$label/deck.pdf" - > "$release/evidence/$label/text.txt"
 printf 'sample=%s\n' "$label"
 sed -n '/^Pages:/p; /^Page size:/p; /^File size:/p; /^PDF version:/p' "$release/evidence/$label/pdfinfo.txt"
done
