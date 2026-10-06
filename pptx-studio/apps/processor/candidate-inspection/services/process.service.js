"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.processService = exports.ProcessService = void 0;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const util_1 = require("util");
const execAsync = (0, util_1.promisify)(child_process_1.exec);
class ProcessService {
    /**
     * Checks if LibreOffice (soffice) is available in PATH.
     */
    async isSofficeAvailable() {
        try {
            await execAsync('soffice --version');
            return true;
        }
        catch {
            return false;
        }
    }
    /**
     * Checks if pdftoppm (poppler-utils) is available in PATH.
     */
    async isPdftoppmAvailable() {
        try {
            await execAsync('pdftoppm -v');
            return true;
        }
        catch {
            return false;
        }
    }
    /**
     * Converts a PPTX file to PDF using headless LibreOffice.
     */
    async convertPptxToPdf(pptxPath, outputDir) {
        try {
            const command = `soffice --headless --convert-to pdf --outdir "${outputDir}" "${pptxPath}"`;
            await execAsync(command, { timeout: 30000 });
            const baseName = path.basename(pptxPath, path.extname(pptxPath));
            const expectedPdfPath = path.join(outputDir, `${baseName}.pdf`);
            if (fs.existsSync(expectedPdfPath)) {
                return expectedPdfPath;
            }
            return null;
        }
        catch (err) {
            console.warn('[ProcessService] Warning: LibreOffice PDF conversion failed or not installed:', err.message);
            return null;
        }
    }
    /**
     * Generates slide thumbnail PNGs from a PDF file using pdftoppm.
     * Outputs files named slide_0.png, slide_1.png, etc.
     */
    async generateThumbnailsFromPdf(pdfPath, outputDir) {
        try {
            const outputPrefix = path.join(outputDir, 'page');
            // -png for PNG output, -r 150 for 150 DPI crisp quality
            const command = `pdftoppm -png -r 150 "${pdfPath}" "${outputPrefix}"`;
            await execAsync(command, { timeout: 30000 });
            // pdftoppm generates page-1.png, page-2.png etc.
            const files = await fs.promises.readdir(outputDir);
            const generatedPngs = files
                .filter((f) => f.startsWith('page-') && f.endsWith('.png'))
                .sort((a, b) => {
                const numA = parseInt(a.replace('page-', '').replace('.png', ''), 10);
                const numB = parseInt(b.replace('page-', '').replace('.png', ''), 10);
                return numA - numB;
            })
                .map((f) => path.join(outputDir, f));
            return generatedPngs;
        }
        catch (err) {
            console.warn('[ProcessService] Warning: pdftoppm thumbnail generation failed or not installed:', err.message);
            return [];
        }
    }
}
exports.ProcessService = ProcessService;
exports.processService = new ProcessService();
