//! TrueType (glyf-flavoured sfnt) parser: metrics, cmap, outlines (simple and
//! composite glyphs) and pair kerning from `kern` (format 0) and `GPOS`
//! (lookup type 2, formats 1 and 2, also through extension lookups).
//!
//! All reads are bounds-checked; malformed data yields `None`/errors instead
//! of panics. Unsupported tables are ignored.

use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FontError {
    Truncated,
    NotTrueType,
    MissingTable(&'static str),
    BadTable(&'static str),
}

impl FontError {
    pub fn code(self) -> i32 {
        match self {
            FontError::Truncated => -2,
            FontError::NotTrueType => -3,
            FontError::MissingTable(_) => -4,
            FontError::BadTable(_) => -5,
        }
    }
}

impl std::fmt::Display for FontError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FontError::Truncated => write!(f, "fonte truncada"),
            FontError::NotTrueType => write!(f, "formato de fonte não suportado (esperado TrueType)"),
            FontError::MissingTable(t) => write!(f, "tabela ausente: {t}"),
            FontError::BadTable(t) => write!(f, "tabela inválida: {t}"),
        }
    }
}

// ---------------------------------------------------------------------------
// Big-endian readers
// ---------------------------------------------------------------------------

fn u8_at(d: &[u8], o: usize) -> Option<u8> {
    d.get(o).copied()
}
fn u16_at(d: &[u8], o: usize) -> Option<u16> {
    let b = d.get(o..o.checked_add(2)?)?;
    Some(u16::from_be_bytes([b[0], b[1]]))
}
fn i16_at(d: &[u8], o: usize) -> Option<i16> {
    u16_at(d, o).map(|v| v as i16)
}
fn u32_at(d: &[u8], o: usize) -> Option<u32> {
    let b = d.get(o..o.checked_add(4)?)?;
    Some(u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
}
fn f2dot14_at(d: &[u8], o: usize) -> Option<f32> {
    i16_at(d, o).map(|v| v as f32 / 16384.0)
}

// ---------------------------------------------------------------------------
// Outlines
// ---------------------------------------------------------------------------

/// Outline segment in font units (y up).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Seg {
    Line { x0: f32, y0: f32, x1: f32, y1: f32 },
    Quad { x0: f32, y0: f32, cx: f32, cy: f32, x1: f32, y1: f32 },
}

#[derive(Debug, Clone, Default)]
pub struct Outline {
    pub segs: Vec<Seg>,
    pub contours: usize,
    pub x_min: f32,
    pub y_min: f32,
    pub x_max: f32,
    pub y_max: f32,
}

impl Outline {
    pub fn is_empty(&self) -> bool {
        self.segs.is_empty()
    }
}

#[derive(Clone, Copy)]
struct Pt {
    x: f32,
    y: f32,
    on: bool,
}

const MAX_COMPOSITE_DEPTH: u32 = 8;

// ---------------------------------------------------------------------------
// Font
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy)]
enum Cmap {
    Format4(usize),
    Format12(usize),
    None,
}

#[derive(Debug)]
pub struct Font {
    data: Vec<u8>,
    pub units_per_em: u16,
    pub num_glyphs: u16,
    pub ascender: i16,
    pub descender: i16,
    pub line_gap: i16,
    num_hmetrics: u16,
    long_loca: bool,
    hmtx: usize,
    loca: usize,
    glyf: usize,
    glyf_len: usize,
    cmap: Cmap,
    kern_pairs: HashMap<u32, i16>,
    /// GPOS PairPos subtables grouped by lookup (absolute offsets).
    gpos_lookups: Vec<Vec<usize>>,
    /// Memoized kerning results (left << 16 | right).
    kern_cache: std::cell::RefCell<HashMap<u32, i16>>,
}

impl Font {
    pub fn parse(data: Vec<u8>) -> Result<Font, FontError> {
        let d = &data;
        let version = u32_at(d, 0).ok_or(FontError::Truncated)?;
        if version != 0x0001_0000 && version != 0x7472_7565 {
            // 'OTTO' (CFF), 'ttcf' (collections) and others are not supported.
            return Err(FontError::NotTrueType);
        }
        let num_tables = u16_at(d, 4).ok_or(FontError::Truncated)? as usize;
        let mut tables: HashMap<[u8; 4], (usize, usize)> = HashMap::new();
        for i in 0..num_tables {
            let rec = 12 + i * 16;
            let tag = d.get(rec..rec + 4).ok_or(FontError::Truncated)?;
            let off = u32_at(d, rec + 8).ok_or(FontError::Truncated)? as usize;
            let len = u32_at(d, rec + 12).ok_or(FontError::Truncated)? as usize;
            if off.checked_add(len).is_none_or(|end| end > d.len()) {
                continue; // skip tables pointing outside the file
            }
            tables.insert([tag[0], tag[1], tag[2], tag[3]], (off, len));
        }
        let table = |t: &'static str| -> Result<(usize, usize), FontError> {
            let b = t.as_bytes();
            tables.get(&[b[0], b[1], b[2], b[3]]).copied().ok_or(FontError::MissingTable(t))
        };

        let (head, _) = table("head")?;
        let units_per_em = u16_at(d, head + 18).ok_or(FontError::BadTable("head"))?;
        if units_per_em == 0 {
            return Err(FontError::BadTable("head"));
        }
        let long_loca = i16_at(d, head + 50).ok_or(FontError::BadTable("head"))? != 0;

        let (maxp, _) = table("maxp")?;
        let num_glyphs = u16_at(d, maxp + 4).ok_or(FontError::BadTable("maxp"))?;

        let (hhea, _) = table("hhea")?;
        let ascender = i16_at(d, hhea + 4).ok_or(FontError::BadTable("hhea"))?;
        let descender = i16_at(d, hhea + 6).ok_or(FontError::BadTable("hhea"))?;
        let line_gap = i16_at(d, hhea + 8).ok_or(FontError::BadTable("hhea"))?;
        let num_hmetrics = u16_at(d, hhea + 34).ok_or(FontError::BadTable("hhea"))?;

        let (hmtx, hmtx_len) = table("hmtx")?;
        if num_hmetrics == 0 || (num_hmetrics as usize) * 4 > hmtx_len {
            return Err(FontError::BadTable("hmtx"));
        }
        let (loca, loca_len) = table("loca")?;
        let entry = if long_loca { 4 } else { 2 };
        if loca_len < (num_glyphs as usize + 1) * entry {
            return Err(FontError::BadTable("loca"));
        }
        let (glyf, glyf_len) = table("glyf")?;

        let cmap = table("cmap").ok().map_or(Cmap::None, |(off, _)| pick_cmap(d, off));

        let kern_pairs = table("kern").ok().map(|(off, len)| parse_kern(d, off, len)).unwrap_or_default();
        let gpos_lookups = table("GPOS").ok().map(|(off, _)| parse_gpos(d, off)).unwrap_or_default();

        Ok(Font {
            units_per_em,
            num_glyphs,
            ascender,
            descender,
            line_gap,
            num_hmetrics,
            long_loca,
            hmtx,
            loca,
            glyf,
            glyf_len,
            cmap,
            kern_pairs,
            gpos_lookups,
            kern_cache: Default::default(),
            data,
        })
    }

    /// Maps a Unicode scalar to a glyph id (0 = .notdef).
    pub fn glyph_index(&self, c: char) -> u16 {
        let d = &self.data;
        let cp = c as u32;
        match self.cmap {
            Cmap::Format4(o) => cmap4_lookup(d, o, cp).unwrap_or(0),
            Cmap::Format12(o) => cmap12_lookup(d, o, cp).unwrap_or(0),
            Cmap::None => 0,
        }
    }

    /// Horizontal advance in font units.
    pub fn advance(&self, gid: u16) -> u16 {
        let i = gid.min(self.num_hmetrics - 1) as usize;
        u16_at(&self.data, self.hmtx + i * 4).unwrap_or(0)
    }

    /// Pair kerning adjustment in font units (`kern` + `GPOS`).
    pub fn kerning(&self, left: u16, right: u16) -> i16 {
        if self.kern_pairs.is_empty() && self.gpos_lookups.is_empty() {
            return 0;
        }
        let key = (left as u32) << 16 | right as u32;
        if let Some(v) = self.kern_cache.borrow().get(&key) {
            return *v;
        }
        let mut v = 0i32;
        if !self.gpos_lookups.is_empty() {
            for lookup in &self.gpos_lookups {
                for &sub in lookup {
                    if let Some(k) = pair_pos_lookup(&self.data, sub, left, right) {
                        v += k as i32;
                        break;
                    }
                }
            }
        } else if let Some(k) = self.kern_pairs.get(&key) {
            v = *k as i32;
        }
        let v = v.clamp(i16::MIN as i32, i16::MAX as i32) as i16;
        let mut cache = self.kern_cache.borrow_mut();
        if cache.len() > 65_536 {
            cache.clear();
        }
        cache.insert(key, v);
        v
    }

    pub fn has_kerning(&self) -> bool {
        !self.kern_pairs.is_empty() || !self.gpos_lookups.is_empty()
    }

    fn glyph_range(&self, gid: u16) -> Option<(usize, usize)> {
        if gid >= self.num_glyphs {
            return None;
        }
        let d = &self.data;
        let g = gid as usize;
        let (a, b) = if self.long_loca {
            (u32_at(d, self.loca + g * 4)? as usize, u32_at(d, self.loca + g * 4 + 4)? as usize)
        } else {
            (u16_at(d, self.loca + g * 2)? as usize * 2, u16_at(d, self.loca + g * 2 + 2)? as usize * 2)
        };
        if a >= b || b > self.glyf_len {
            return None; // empty glyph (e.g. space) or invalid range
        }
        Some((self.glyf + a, self.glyf + b))
    }

    /// Glyph outline in font units, composites resolved. Empty for blank or
    /// invalid glyphs.
    pub fn outline(&self, gid: u16) -> Outline {
        let mut contours: Vec<Vec<Pt>> = Vec::new();
        self.collect_contours(gid, 0, &mut contours);
        build_outline(&contours)
    }

    fn collect_contours(&self, gid: u16, depth: u32, out: &mut Vec<Vec<Pt>>) -> Option<()> {
        if depth > MAX_COMPOSITE_DEPTH {
            return None;
        }
        let (start, end) = self.glyph_range(gid)?;
        let g = self.data.get(start..end)?;
        let n_contours = i16_at(g, 0)?;
        if n_contours >= 0 {
            parse_simple(g, n_contours as usize, out)
        } else {
            self.parse_composite(g, depth, out)
        }
    }

    fn parse_composite(&self, g: &[u8], depth: u32, out: &mut Vec<Vec<Pt>>) -> Option<()> {
        const ARG_WORDS: u16 = 0x0001;
        const ARGS_XY: u16 = 0x0002;
        const HAVE_SCALE: u16 = 0x0008;
        const MORE: u16 = 0x0020;
        const XY_SCALE: u16 = 0x0040;
        const TWO_BY_TWO: u16 = 0x0080;
        const SCALED_OFFSET: u16 = 0x0800;

        let mut o = 10;
        loop {
            let flags = u16_at(g, o)?;
            let child = u16_at(g, o + 2)?;
            o += 4;
            let (a1, a2) = if flags & ARG_WORDS != 0 {
                let v = if flags & ARGS_XY != 0 {
                    (i16_at(g, o)? as i32, i16_at(g, o + 2)? as i32)
                } else {
                    (u16_at(g, o)? as i32, u16_at(g, o + 2)? as i32)
                };
                o += 4;
                v
            } else {
                let v = if flags & ARGS_XY != 0 {
                    (u8_at(g, o)? as i8 as i32, u8_at(g, o + 1)? as i8 as i32)
                } else {
                    (u8_at(g, o)? as i32, u8_at(g, o + 1)? as i32)
                };
                o += 2;
                v
            };
            // Transform matrix [a c; b d] applied as x' = a*x + c*y, y' = b*x + d*y.
            let (mut a, mut b, mut c, mut dd) = (1.0f32, 0.0f32, 0.0f32, 1.0f32);
            if flags & HAVE_SCALE != 0 {
                a = f2dot14_at(g, o)?;
                dd = a;
                o += 2;
            } else if flags & XY_SCALE != 0 {
                a = f2dot14_at(g, o)?;
                dd = f2dot14_at(g, o + 2)?;
                o += 4;
            } else if flags & TWO_BY_TWO != 0 {
                a = f2dot14_at(g, o)?;
                b = f2dot14_at(g, o + 2)?;
                c = f2dot14_at(g, o + 4)?;
                dd = f2dot14_at(g, o + 6)?;
                o += 8;
            }

            let mut child_contours = Vec::new();
            // A broken component is skipped; the rest of the glyph still renders.
            if self.collect_contours(child, depth + 1, &mut child_contours).is_some() {
                for contour in &mut child_contours {
                    for p in contour.iter_mut() {
                        let (x, y) = (p.x, p.y);
                        p.x = a * x + c * y;
                        p.y = b * x + dd * y;
                    }
                }
                let (dx, dy) = if flags & ARGS_XY != 0 {
                    let (mut dx, mut dy) = (a1 as f32, a2 as f32);
                    if flags & SCALED_OFFSET != 0 {
                        let (x, y) = (dx, dy);
                        dx = a * x + c * y;
                        dy = b * x + dd * y;
                    }
                    (dx, dy)
                } else {
                    // Point matching: align child point a2 onto parent point a1.
                    let parent = out.iter().flatten().nth(a1 as usize);
                    let childp = child_contours.iter().flatten().nth(a2 as usize);
                    match (parent, childp) {
                        (Some(p), Some(q)) => (p.x - q.x, p.y - q.y),
                        _ => (0.0, 0.0),
                    }
                };
                for mut contour in child_contours {
                    for p in contour.iter_mut() {
                        p.x += dx;
                        p.y += dy;
                    }
                    out.push(contour);
                }
            }
            if flags & MORE == 0 {
                return Some(());
            }
        }
    }
}

fn parse_simple(g: &[u8], n_contours: usize, out: &mut Vec<Vec<Pt>>) -> Option<()> {
    const ON: u8 = 0x01;
    const X_SHORT: u8 = 0x02;
    const Y_SHORT: u8 = 0x04;
    const REPEAT: u8 = 0x08;
    const X_SAME: u8 = 0x10;
    const Y_SAME: u8 = 0x20;

    if n_contours == 0 {
        return Some(());
    }
    let mut ends = Vec::with_capacity(n_contours);
    for i in 0..n_contours {
        ends.push(u16_at(g, 10 + i * 2)? as usize);
    }
    let n_points = ends.last()? + 1;
    let ins_len = u16_at(g, 10 + n_contours * 2)? as usize;
    let mut o = 12 + n_contours * 2 + ins_len;

    let mut flags = Vec::with_capacity(n_points);
    while flags.len() < n_points {
        let f = u8_at(g, o)?;
        o += 1;
        flags.push(f);
        if f & REPEAT != 0 {
            let r = u8_at(g, o)?;
            o += 1;
            for _ in 0..r {
                if flags.len() >= n_points {
                    break;
                }
                flags.push(f);
            }
        }
    }

    let mut xs = Vec::with_capacity(n_points);
    let mut v = 0i32;
    for &f in &flags {
        if f & X_SHORT != 0 {
            let dx = u8_at(g, o)? as i32;
            o += 1;
            v += if f & X_SAME != 0 { dx } else { -dx };
        } else if f & X_SAME == 0 {
            v += i16_at(g, o)? as i32;
            o += 2;
        }
        xs.push(v);
    }
    let mut v = 0i32;
    let mut pts = Vec::with_capacity(n_points);
    for (i, &f) in flags.iter().enumerate() {
        if f & Y_SHORT != 0 {
            let dy = u8_at(g, o)? as i32;
            o += 1;
            v += if f & Y_SAME != 0 { dy } else { -dy };
        } else if f & Y_SAME == 0 {
            v += i16_at(g, o)? as i32;
            o += 2;
        }
        pts.push(Pt { x: xs[i] as f32, y: v as f32, on: f & ON != 0 });
    }

    let mut start = 0;
    for &end in &ends {
        if end < start || end >= n_points {
            return None;
        }
        out.push(pts[start..=end].to_vec());
        start = end + 1;
    }
    Some(())
}

/// Converts TrueType contours (on/off-curve points with implied midpoints)
/// into explicit line/quadratic segments.
fn build_outline(contours: &[Vec<Pt>]) -> Outline {
    let mut o = Outline {
        x_min: f32::MAX,
        y_min: f32::MAX,
        x_max: f32::MIN,
        y_max: f32::MIN,
        ..Default::default()
    };
    for c in contours {
        if c.len() < 2 {
            continue;
        }
        let n = c.len();
        // Find a starting on-curve point; if none, start at the midpoint of the first two.
        let (sx, sy, first) = match c.iter().position(|p| p.on) {
            Some(i) => (c[i].x, c[i].y, i),
            None => ((c[0].x + c[1].x) * 0.5, (c[0].y + c[1].y) * 0.5, 0),
        };
        let start_on = c[first].on;
        let (mut px, mut py) = (sx, sy);
        let mut ctrl: Option<(f32, f32)> = None;
        let steps = if start_on { n } else { n + 1 };
        let begin = o.segs.len();
        for k in 1..=steps {
            let p = c[(first + k) % n];
            let is_last = k == steps;
            let p = if is_last { Pt { x: sx, y: sy, on: true } } else { p };
            if p.on {
                match ctrl.take() {
                    Some((cx, cy)) => o.segs.push(Seg::Quad { x0: px, y0: py, cx, cy, x1: p.x, y1: p.y }),
                    None => o.segs.push(Seg::Line { x0: px, y0: py, x1: p.x, y1: p.y }),
                }
                px = p.x;
                py = p.y;
            } else if let Some((cx, cy)) = ctrl {
                let mx = (cx + p.x) * 0.5;
                let my = (cy + p.y) * 0.5;
                o.segs.push(Seg::Quad { x0: px, y0: py, cx, cy, x1: mx, y1: my });
                px = mx;
                py = my;
                ctrl = Some((p.x, p.y));
            } else {
                ctrl = Some((p.x, p.y));
            }
        }
        if o.segs.len() > begin {
            o.contours += 1;
        }
        for p in c {
            o.x_min = o.x_min.min(p.x);
            o.y_min = o.y_min.min(p.y);
            o.x_max = o.x_max.max(p.x);
            o.y_max = o.y_max.max(p.y);
        }
    }
    if o.segs.is_empty() {
        o.x_min = 0.0;
        o.y_min = 0.0;
        o.x_max = 0.0;
        o.y_max = 0.0;
    }
    o
}

// ---------------------------------------------------------------------------
// cmap
// ---------------------------------------------------------------------------

fn pick_cmap(d: &[u8], cmap: usize) -> Cmap {
    let n = u16_at(d, cmap + 2).unwrap_or(0) as usize;
    let mut best4 = None;
    let mut best12 = None;
    for i in 0..n {
        let rec = cmap + 4 + i * 8;
        let (Some(platform), Some(encoding), Some(off)) = (u16_at(d, rec), u16_at(d, rec + 2), u32_at(d, rec + 4))
        else {
            break;
        };
        let sub = cmap + off as usize;
        let unicode = platform == 0 || (platform == 3 && (encoding == 1 || encoding == 10));
        if !unicode {
            continue;
        }
        match u16_at(d, sub) {
            Some(4) if best4.is_none() => best4 = Some(sub),
            Some(12) if best12.is_none() => best12 = Some(sub),
            _ => {}
        }
    }
    match (best12, best4) {
        (Some(o), _) => Cmap::Format12(o),
        (None, Some(o)) => Cmap::Format4(o),
        _ => Cmap::None,
    }
}

fn cmap4_lookup(d: &[u8], o: usize, cp: u32) -> Option<u16> {
    if cp > 0xFFFF {
        return None;
    }
    let c = cp as u16;
    let seg_x2 = u16_at(d, o + 6)? as usize;
    let seg_count = seg_x2 / 2;
    let ends = o + 14;
    let starts = ends + seg_x2 + 2;
    let deltas = starts + seg_x2;
    let ranges = deltas + seg_x2;
    // Binary search for the first segment whose endCode >= c.
    let (mut lo, mut hi) = (0usize, seg_count);
    while lo < hi {
        let mid = (lo + hi) / 2;
        if u16_at(d, ends + mid * 2)? < c {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    if lo >= seg_count {
        return None;
    }
    let start = u16_at(d, starts + lo * 2)?;
    if c < start {
        return None;
    }
    let delta = u16_at(d, deltas + lo * 2)?;
    let range_pos = ranges + lo * 2;
    let range = u16_at(d, range_pos)? as usize;
    if range == 0 {
        return Some(c.wrapping_add(delta));
    }
    let addr = range_pos + range + (c - start) as usize * 2;
    let g = u16_at(d, addr)?;
    if g == 0 { Some(0) } else { Some(g.wrapping_add(delta)) }
}

fn cmap12_lookup(d: &[u8], o: usize, cp: u32) -> Option<u16> {
    let n = u32_at(d, o + 12)? as usize;
    let groups = o + 16;
    let (mut lo, mut hi) = (0usize, n);
    while lo < hi {
        let mid = (lo + hi) / 2;
        let g = groups + mid * 12;
        let start = u32_at(d, g)?;
        let end = u32_at(d, g + 4)?;
        if cp < start {
            hi = mid;
        } else if cp > end {
            lo = mid + 1;
        } else {
            let gid = u32_at(d, g + 8)?.checked_add(cp - start)?;
            return u16::try_from(gid).ok();
        }
    }
    None
}

// ---------------------------------------------------------------------------
// Kerning
// ---------------------------------------------------------------------------

fn parse_kern(d: &[u8], off: usize, len: usize) -> HashMap<u32, i16> {
    let mut pairs = HashMap::new();
    // Only the Microsoft layout (version 0) is supported.
    if u16_at(d, off) != Some(0) {
        return pairs;
    }
    let n_tables = u16_at(d, off + 2).unwrap_or(0);
    let end = off + len;
    let mut o = off + 4;
    for _ in 0..n_tables {
        let (Some(sub_len), Some(coverage)) = (u16_at(d, o + 2), u16_at(d, o + 4)) else {
            break;
        };
        let format = coverage >> 8;
        let horizontal = coverage & 1 != 0;
        let minimum_or_cross = coverage & 0b110 != 0;
        if format == 0 && horizontal && !minimum_or_cross {
            let n = u16_at(d, o + 6).unwrap_or(0) as usize;
            for i in 0..n {
                let p = o + 14 + i * 6;
                if p + 6 > end {
                    break;
                }
                if let (Some(l), Some(r), Some(v)) = (u16_at(d, p), u16_at(d, p + 2), i16_at(d, p + 4)) {
                    pairs.insert((l as u32) << 16 | r as u32, v);
                }
            }
        }
        if sub_len == 0 {
            break;
        }
        o += sub_len as usize;
    }
    pairs
}

/// Collects PairPos subtables of every lookup referenced by a `kern` feature.
fn parse_gpos(d: &[u8], gpos: usize) -> Vec<Vec<usize>> {
    let mut lookups = Vec::new();
    let (Some(features), Some(lookup_list)) = (u16_at(d, gpos + 6), u16_at(d, gpos + 8)) else {
        return lookups;
    };
    let features = gpos + features as usize;
    let lookup_list = gpos + lookup_list as usize;

    let mut indices: Vec<u16> = Vec::new();
    let n_features = u16_at(d, features).unwrap_or(0) as usize;
    for i in 0..n_features {
        let rec = features + 2 + i * 6;
        if d.get(rec..rec + 4) != Some(b"kern") {
            continue;
        }
        let Some(ft) = u16_at(d, rec + 4) else { continue };
        let ft = features + ft as usize;
        let n = u16_at(d, ft + 2).unwrap_or(0) as usize;
        for j in 0..n {
            if let Some(idx) = u16_at(d, ft + 4 + j * 2) {
                indices.push(idx);
            }
        }
    }
    indices.sort_unstable();
    indices.dedup();

    let n_lookups = u16_at(d, lookup_list).unwrap_or(0);
    for idx in indices {
        if idx >= n_lookups {
            continue;
        }
        let Some(lo) = u16_at(d, lookup_list + 2 + idx as usize * 2) else { continue };
        let lookup = lookup_list + lo as usize;
        let (Some(kind), Some(n_sub)) = (u16_at(d, lookup), u16_at(d, lookup + 4)) else { continue };
        let mut subs = Vec::new();
        for s in 0..n_sub as usize {
            let Some(so) = u16_at(d, lookup + 6 + s * 2) else { break };
            let mut sub = lookup + so as usize;
            let mut sub_kind = kind;
            if kind == 9 {
                // Extension positioning: unwrap to the real subtable.
                match (u16_at(d, sub + 2), u32_at(d, sub + 4)) {
                    (Some(k), Some(off)) => {
                        sub_kind = k;
                        sub += off as usize;
                    }
                    _ => continue,
                }
            }
            if sub_kind == 2 && matches!(u16_at(d, sub), Some(1 | 2)) {
                subs.push(sub);
            }
        }
        if !subs.is_empty() {
            lookups.push(subs);
        }
    }
    lookups
}

fn coverage_index(d: &[u8], cov: usize, gid: u16) -> Option<usize> {
    match u16_at(d, cov)? {
        1 => {
            let n = u16_at(d, cov + 2)? as usize;
            let (mut lo, mut hi) = (0usize, n);
            while lo < hi {
                let mid = (lo + hi) / 2;
                let g = u16_at(d, cov + 4 + mid * 2)?;
                match g.cmp(&gid) {
                    std::cmp::Ordering::Less => lo = mid + 1,
                    std::cmp::Ordering::Greater => hi = mid,
                    std::cmp::Ordering::Equal => return Some(mid),
                }
            }
            None
        }
        2 => {
            let n = u16_at(d, cov + 2)? as usize;
            let (mut lo, mut hi) = (0usize, n);
            while lo < hi {
                let mid = (lo + hi) / 2;
                let r = cov + 4 + mid * 6;
                let (start, end) = (u16_at(d, r)?, u16_at(d, r + 2)?);
                if gid < start {
                    hi = mid;
                } else if gid > end {
                    lo = mid + 1;
                } else {
                    return Some(u16_at(d, r + 4)? as usize + (gid - start) as usize);
                }
            }
            None
        }
        _ => None,
    }
}

fn class_of(d: &[u8], cd: usize, gid: u16) -> u16 {
    let lookup = || -> Option<u16> {
        match u16_at(d, cd)? {
            1 => {
                let start = u16_at(d, cd + 2)?;
                let n = u16_at(d, cd + 4)?;
                if gid < start || gid - start >= n {
                    return Some(0);
                }
                u16_at(d, cd + 6 + (gid - start) as usize * 2)
            }
            2 => {
                let n = u16_at(d, cd + 2)? as usize;
                let (mut lo, mut hi) = (0usize, n);
                while lo < hi {
                    let mid = (lo + hi) / 2;
                    let r = cd + 4 + mid * 6;
                    let (start, end) = (u16_at(d, r)?, u16_at(d, r + 2)?);
                    if gid < start {
                        hi = mid;
                    } else if gid > end {
                        lo = mid + 1;
                    } else {
                        return u16_at(d, r + 4);
                    }
                }
                Some(0)
            }
            _ => Some(0),
        }
    };
    lookup().unwrap_or(0)
}

fn value_record_size(format: u16) -> usize {
    (format & 0xFF).count_ones() as usize * 2
}

/// XAdvance of the first glyph's value record (the usual kerning encoding).
fn x_advance(d: &[u8], rec: usize, format: u16) -> Option<i16> {
    if format & 0x0004 == 0 {
        return Some(0);
    }
    i16_at(d, rec + (format & 0x0003).count_ones() as usize * 2)
}

fn pair_pos_lookup(d: &[u8], sub: usize, left: u16, right: u16) -> Option<i16> {
    let format = u16_at(d, sub)?;
    let cov = sub + u16_at(d, sub + 2)? as usize;
    let vf1 = u16_at(d, sub + 4)?;
    let vf2 = u16_at(d, sub + 6)?;
    let ci = coverage_index(d, cov, left)?;
    let s1 = value_record_size(vf1);
    let s2 = value_record_size(vf2);
    match format {
        1 => {
            let n_sets = u16_at(d, sub + 8)? as usize;
            if ci >= n_sets {
                return None;
            }
            let set = sub + u16_at(d, sub + 10 + ci * 2)? as usize;
            let n = u16_at(d, set)? as usize;
            let rec_size = 2 + s1 + s2;
            let (mut lo, mut hi) = (0usize, n);
            while lo < hi {
                let mid = (lo + hi) / 2;
                let r = set + 2 + mid * rec_size;
                let g = u16_at(d, r)?;
                match g.cmp(&right) {
                    std::cmp::Ordering::Less => lo = mid + 1,
                    std::cmp::Ordering::Greater => hi = mid,
                    std::cmp::Ordering::Equal => return x_advance(d, r + 2, vf1),
                }
            }
            None
        }
        2 => {
            let cd1 = sub + u16_at(d, sub + 8)? as usize;
            let cd2 = sub + u16_at(d, sub + 10)? as usize;
            let n1 = u16_at(d, sub + 12)? as usize;
            let n2 = u16_at(d, sub + 14)? as usize;
            let c1 = class_of(d, cd1, left) as usize;
            let c2 = class_of(d, cd2, right) as usize;
            if c1 >= n1 || c2 >= n2 {
                return None;
            }
            let rec = sub + 16 + (c1 * n2 + c2) * (s1 + s2);
            x_advance(d, rec, vf1)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn load(name: &str) -> Font {
        let path = format!("{}/../ops/reference-v4/processor/assets/fonts/{name}", env!("CARGO_MANIFEST_DIR"));
        Font::parse(std::fs::read(&path).expect("font file")).expect("parse")
    }

    #[test]
    fn parses_basic_metrics() {
        let f = load("Manrope-Regular.ttf");
        assert!(f.num_glyphs > 100);
        assert!(f.units_per_em >= 1000);
        assert!(f.ascender > 0 && f.descender < 0);
        let a = f.glyph_index('A');
        assert_ne!(a, 0);
        let adv = f.advance(a);
        assert!(adv > f.units_per_em / 3 && adv < f.units_per_em, "advance of A = {adv}");
        // Space has no outline but a positive advance.
        let sp = f.glyph_index(' ');
        assert!(f.outline(sp).is_empty());
        assert!(f.advance(sp) > 0);
    }

    #[test]
    fn all_fonts_parse_and_map_portuguese() {
        for name in [
            "Anton-Regular.ttf",
            "BarlowCondensed-Regular.ttf",
            "BarlowCondensed-Bold.ttf",
            "DMSerifDisplay-Regular.ttf",
            "Manrope-Regular.ttf",
            "Manrope-Bold.ttf",
            "Montserrat-Regular.ttf",
            "Montserrat-Bold.ttf",
            "Poppins-Regular.ttf",
            "Poppins-Bold.ttf",
        ] {
            let f = load(name);
            for c in "Ação, coração, ênfase, já, você".chars().filter(|c| *c != ' ' && *c != ',') {
                let g = f.glyph_index(c);
                assert_ne!(g, 0, "{name}: missing {c}");
                assert!(f.outline(g).contours > 0, "{name}: empty outline for {c}");
            }
        }
    }

    #[test]
    fn composite_accented_glyphs_resolve() {
        let mut found_composite = false;
        for name in ["Manrope-Regular.ttf", "Poppins-Regular.ttf", "Montserrat-Regular.ttf"] {
            let f = load(name);
            for c in ['ã', 'ç', 'ê', 'á'] {
                let g = f.glyph_index(c);
                let (s, _) = f.glyph_range(g).expect("glyph data");
                let is_composite = i16_at(&f.data, s).unwrap() < 0;
                found_composite |= is_composite;
                let o = f.outline(g);
                assert!(o.contours > 0, "{name} {c}: no contours");
                // Accented glyphs have more contours than their base letter.
                let base = f.outline(f.glyph_index(match c {
                    'ã' | 'á' => 'a',
                    'ç' => 'c',
                    _ => 'e',
                }));
                // Diacritics add contours; a cedilla may be merged into the base contour.
                assert!(o.contours >= base.contours, "{name} {c}: {} vs {}", o.contours, base.contours);
                if c != 'ç' {
                    assert!(o.contours > base.contours, "{name} {c}: {} vs {}", o.contours, base.contours);
                }
                // Accent sits above the base letter (diacritic) or below (cedilla).
                if c == 'ç' {
                    assert!(o.y_min < base.y_min);
                } else {
                    assert!(o.y_max > base.y_max);
                }
            }
        }
        assert!(found_composite, "expected at least one composite glyph among the samples");
    }

    #[test]
    fn kerning_pairs_present() {
        // At least one of the bundled fonts must have a non-zero AV / To kern.
        let mut any = false;
        for name in ["Manrope-Regular.ttf", "Poppins-Regular.ttf", "Montserrat-Regular.ttf", "DMSerifDisplay-Regular.ttf"] {
            let f = load(name);
            let k1 = f.kerning(f.glyph_index('A'), f.glyph_index('V'));
            let k2 = f.kerning(f.glyph_index('T'), f.glyph_index('o'));
            assert!(k1 <= 0 && k2 <= 0, "{name}: positive kern {k1} {k2}");
            any |= k1 < 0 || k2 < 0;
        }
        assert!(any);
    }

    #[test]
    fn rejects_garbage_without_panicking() {
        assert!(Font::parse(vec![]).is_err());
        assert!(Font::parse(b"OTTO\0\0\0\0".to_vec()).is_err());
        let mut fake = vec![0u8; 64];
        fake[1] = 1;
        fake[5] = 200; // claims 200 tables
        assert!(Font::parse(fake).is_err());
        // Truncate a real font in many places: must never panic.
        let path = format!("{}/../ops/reference-v4/processor/assets/fonts/Manrope-Regular.ttf", env!("CARGO_MANIFEST_DIR"));
        let data = std::fs::read(path).unwrap();
        for cut in [10, 100, 1000, 5000, 20000, 60000] {
            if let Ok(f) = Font::parse(data[..cut].to_vec()) {
                for c in "Aãç".chars() {
                    let _ = f.outline(f.glyph_index(c));
                }
            }
        }
    }
}
