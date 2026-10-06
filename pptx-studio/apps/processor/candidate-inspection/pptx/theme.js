"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeTheme = normalizeTheme;
const palettes = {
    editorial_minimal: {
        primaryColor: '141A26',
        secondaryColor: '4353FF',
        accentColor: 'B8F24A',
        backgroundColor: 'F6F5F0',
        textColor: '141A26',
        mutedColor: '667085',
        surfaceColor: 'FFFFFF',
        borderColor: 'E4E3DC',
        isDark: false,
    },
    executive_dark: {
        primaryColor: '0C1222',
        secondaryColor: '67DCC2',
        accentColor: 'F0B35B',
        backgroundColor: '0C1222',
        textColor: 'F6F7FB',
        mutedColor: 'A7B0C0',
        surfaceColor: '151E31',
        borderColor: '28344B',
        isDark: true,
    },
    bold_future: {
        primaryColor: '11101A',
        secondaryColor: 'F05B52',
        accentColor: 'C8F75A',
        backgroundColor: 'F2EFE7',
        textColor: '11101A',
        mutedColor: '5E5B67',
        surfaceColor: 'FFFFFF',
        borderColor: 'D9D5CA',
        isDark: false,
    },
};
function cleanHex(color, defaultColor) {
    if (!color)
        return defaultColor;
    const cleaned = color.replace(/^#/, '').trim();
    return /^[0-9A-Fa-f]{6}$/.test(cleaned) ? cleaned.toUpperCase() : defaultColor;
}
function normalizeTheme(config) {
    const visualStyle = config?.visual_style || 'editorial_minimal';
    const palette = palettes[visualStyle];
    const aspectRatio = config?.aspect_ratio === '4:3' ? '4:3' : '16:9';
    return {
        ...palette,
        primaryColor: cleanHex(config?.primary_color || palette.primaryColor, palette.primaryColor),
        secondaryColor: cleanHex(config?.secondary_color || palette.secondaryColor, palette.secondaryColor),
        accentColor: cleanHex(config?.accent_color || palette.accentColor, palette.accentColor),
        backgroundColor: cleanHex(config?.background_color || palette.backgroundColor, palette.backgroundColor),
        fontHeader: config?.font_header || 'Arial',
        fontBody: config?.font_body || 'Arial',
        aspectRatio,
        visualStyle,
        width: aspectRatio === '4:3' ? 10 : 13.333,
        height: 7.5,
    };
}
