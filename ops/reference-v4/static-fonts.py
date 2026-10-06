"""Create fixed regular/bold weights for the isolated LibreOffice renderer."""
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root / "vendor" / "fonttools"))
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

fontdir = root / "processor" / "assets" / "fonts"
for family in ("Manrope", "Montserrat"):
    for weight, style in ((400, "Regular"), (700, "Bold")):
        font = TTFont(fontdir / f"{family}-Variable.ttf")
        instance = instantiateVariableFont(font, {"wght": weight}, inplace=True, updateFontNames=True)
        instance.save(fontdir / f"{family}-{style}.ttf")
        print(f"{family} {style}: weight={instance['OS/2'].usWeightClass}, static={'fvar' not in instance}")
