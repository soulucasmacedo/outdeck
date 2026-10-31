//! Text layout: greedy word wrapping, kerning, alignment and line metrics.
//! All positions are in EMU so layouts are zoom independent.

use crate::font::Font;

pub const EMU_PER_PT: f64 = 12700.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Align {
    Left,
    Center,
    Right,
    Justify,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VAlign {
    Top,
    Middle,
    Bottom,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlacedGlyph {
    pub gid: u16,
    /// Pen x relative to the line start (EMU).
    pub x: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    /// Visible glyphs (spaces are omitted; they only advance the pen).
    pub glyphs: Vec<PlacedGlyph>,
    /// Advance width excluding trailing spaces (EMU).
    pub width: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TextLayout {
    pub lines: Vec<Line>,
    /// Distance between baselines (EMU).
    pub line_height: f64,
    /// Baseline offset from the top of a line box (EMU), half-leading included.
    pub baseline: f64,
    /// Font size in EMU (em square).
    pub em: f64,
    /// Widest line (EMU); for justified text the box width when wrapped.
    pub width: f64,
    pub height: f64,
}

impl TextLayout {
    /// Horizontal offset of a line inside a box of `box_w` EMU.
    pub fn line_offset(&self, line: &Line, align: Align, box_w: f64) -> f64 {
        match align {
            Align::Left | Align::Justify => 0.0,
            Align::Center => (box_w - line.width) * 0.5,
            Align::Right => box_w - line.width,
        }
    }
}

struct Cluster {
    gid: u16,
    adv: f64,
    space: bool,
    /// A line may break after this character.
    break_after: bool,
}

/// Lays out `text` with font size `size_emu` (em in EMU) wrapping at
/// `max_width` EMU (`<= 0` or non-finite disables wrapping).
pub fn layout(font: &Font, size_emu: f64, max_width: f64, text: &str, line_height_mult: f64, align: Align) -> TextLayout {
    let upem = font.units_per_em as f64;
    let scale = size_emu / upem;
    let natural = (font.ascender as f64 - font.descender as f64 + font.line_gap as f64) * scale;
    let mult = if line_height_mult.is_finite() && line_height_mult > 0.0 { line_height_mult } else { 1.0 };
    let line_height = natural * mult;
    let baseline = font.ascender as f64 * scale + (line_height - natural) * 0.5;
    let wrap = if max_width.is_finite() && max_width > 0.0 { max_width } else { f64::INFINITY };

    let space_gid = font.glyph_index(' ');
    let mut lines = Vec::new();
    for para in text.split('\n') {
        let clusters = shape(font, scale, para, space_gid);
        let mut start = 0;
        if clusters.is_empty() {
            lines.push(Line { glyphs: Vec::new(), width: 0.0 });
            continue;
        }
        while start < clusters.len() {
            let end = fit_line(&clusters, start, wrap);
            let last_in_para = end >= clusters.len();
            let justify = align == Align::Justify && !last_in_para && wrap.is_finite();
            lines.push(build_line(&clusters[start..end], justify, wrap));
            start = end;
        }
    }
    let width = lines.iter().map(|l| l.width).fold(0.0, f64::max);
    let height = lines.len() as f64 * line_height;
    TextLayout { lines, line_height, baseline, em: size_emu, width, height }
}

fn shape(font: &Font, scale: f64, para: &str, space_gid: u16) -> Vec<Cluster> {
    let mut out: Vec<Cluster> = Vec::with_capacity(para.len());
    let mut prev: Option<u16> = None;
    for c in para.chars() {
        let (c, repeat) = match c {
            '\r' => continue,
            '\t' => (' ', 4),
            c if c.is_control() => continue,
            c => (c, 1),
        };
        // No-break space is shaped like a regular glyph so it never breaks.
        let space = c.is_whitespace() && c != '\u{a0}';
        let gid = if space { space_gid } else { font.glyph_index(c) };
        for _ in 0..repeat {
            let mut adv = font.advance(gid) as f64 * scale;
            if let (Some(p), Some(last)) = (prev, out.last_mut()) {
                // Kerning adjusts the advance of the left glyph.
                last.adv += font.kerning(p, gid) as f64 * scale;
            }
            if !adv.is_finite() {
                adv = 0.0;
            }
            out.push(Cluster { gid, adv, space, break_after: space || c == '-' || c == '/' || c == '\u{2013}' });
            prev = Some(gid);
        }
    }
    out
}

/// Returns the exclusive end index of the line starting at `start`.
fn fit_line(cl: &[Cluster], start: usize, wrap: f64) -> usize {
    let mut pen = 0.0;
    let mut last_break: Option<usize> = None;
    for (i, c) in cl.iter().enumerate().skip(start) {
        if !c.space && i > start && pen + c.adv > wrap + 1e-6 {
            // Overflow: break at the last opportunity, or before this char.
            return last_break.unwrap_or(i);
        }
        pen += c.adv;
        if c.break_after {
            last_break = Some(i + 1);
        }
    }
    cl.len()
}

fn build_line(cl: &[Cluster], justify: bool, wrap: f64) -> Line {
    // Trailing spaces hang outside the measured width.
    let visible_end = cl.iter().rposition(|c| !c.space).map_or(0, |i| i + 1);
    let width: f64 = cl[..visible_end].iter().map(|c| c.adv).sum();
    let inner_spaces = cl[..visible_end].iter().filter(|c| c.space).count();
    let extra = if justify && inner_spaces > 0 && wrap > width { (wrap - width) / inner_spaces as f64 } else { 0.0 };
    let mut glyphs = Vec::with_capacity(visible_end);
    let mut pen = 0.0;
    for c in &cl[..visible_end] {
        if c.space {
            pen += c.adv + extra;
        } else {
            glyphs.push(PlacedGlyph { gid: c.gid, x: pen });
            pen += c.adv;
        }
    }
    Line { glyphs, width: if extra > 0.0 { wrap } else { width } }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::font::Font;

    fn manrope() -> Font {
        let path = format!("{}/../ops/reference-v4/processor/assets/fonts/Manrope-Regular.ttf", env!("CARGO_MANIFEST_DIR"));
        Font::parse(std::fs::read(path).unwrap()).unwrap()
    }

    fn width_of(f: &Font, size: f64, s: &str) -> f64 {
        layout(f, size, 0.0, s, 1.0, Align::Left).width
    }

    #[test]
    fn single_line_without_wrap() {
        let f = manrope();
        let size = 18.0 * EMU_PER_PT;
        let l = layout(&f, size, 0.0, "Ação, coração", 1.0, Align::Left);
        assert_eq!(l.lines.len(), 1);
        assert!(l.width > size * 4.0 && l.width < size * 10.0);
        let natural = (f.ascender as f64 - f.descender as f64 + f.line_gap as f64) * size / f.units_per_em as f64;
        assert!((l.height - natural).abs() < 1e-6);
    }

    #[test]
    fn wraps_words_at_width() {
        let f = manrope();
        let size = 18.0 * EMU_PER_PT;
        let word = width_of(&f, size, "ênfase");
        let space = width_of(&f, size, "ênfase ênfase") - 2.0 * word;
        // Room for exactly two words per line.
        let max = word * 2.0 + space + word * 0.5;
        let l = layout(&f, size, max, "ênfase ênfase ênfase ênfase ênfase", 1.0, Align::Left);
        assert_eq!(l.lines.len(), 3);
        assert_eq!(l.lines[0].glyphs.len(), 12);
        assert_eq!(l.lines[2].glyphs.len(), 6);
        assert!(l.width <= max);
    }

    #[test]
    fn hard_breaks_hyphens_and_long_words() {
        let f = manrope();
        let size = 12.0 * EMU_PER_PT;
        let l = layout(&f, size, 0.0, "Linha 1\nLinha 2\n\nfim", 1.15, Align::Left);
        assert_eq!(l.lines.len(), 4);
        assert!(l.lines[2].glyphs.is_empty());
        assert!((l.height - 4.0 * l.line_height).abs() < 1e-6);

        // Break after the hyphen when "guarda-" fits but the whole word does not.
        let first = width_of(&f, size, "guarda-");
        let l = layout(&f, size, first * 1.05, "guarda-chuva", 1.0, Align::Left);
        assert_eq!(l.lines.len(), 2);
        assert_eq!(l.lines[0].glyphs.len(), 7);

        // An over-long word falls back to character breaking.
        let m = width_of(&f, size, "m");
        let l = layout(&f, size, m * 3.2, "mmmmmmmmm", 1.0, Align::Left);
        assert_eq!(l.lines.len(), 3);
        assert!(l.lines.iter().all(|x| x.glyphs.len() == 3));

        // Even a width smaller than one glyph makes progress.
        let l = layout(&f, size, 1.0, "abc", 1.0, Align::Left);
        assert_eq!(l.lines.len(), 3);
    }

    #[test]
    fn justify_fills_lines_except_the_last() {
        let f = manrope();
        let size = 14.0 * EMU_PER_PT;
        let max = width_of(&f, size, "ação ação") * 1.3;
        let l = layout(&f, size, max, "ação ação ação ação ação", 1.0, Align::Justify);
        assert_eq!(l.lines.len(), 3);
        for line in &l.lines[..l.lines.len() - 1] {
            assert!((line.width - max).abs() < 1e-6);
        }
        assert!(l.lines.last().unwrap().width < max);
    }

    #[test]
    fn alignment_offsets() {
        let f = manrope();
        let l = layout(&f, 100_000.0, 0.0, "abc", 1.0, Align::Left);
        let line = &l.lines[0];
        assert_eq!(l.line_offset(line, Align::Left, 1e6), 0.0);
        assert!((l.line_offset(line, Align::Right, 1e6) - (1e6 - line.width)).abs() < 1e-9);
        assert!((l.line_offset(line, Align::Center, 1e6) - (1e6 - line.width) / 2.0).abs() < 1e-9);
    }
}
