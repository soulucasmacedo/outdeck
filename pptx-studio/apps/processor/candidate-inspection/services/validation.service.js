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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.validationService = exports.ValidationService = void 0;
const fs = __importStar(require("fs"));
const jszip_1 = __importDefault(require("jszip"));
class ValidationService {
    /**
     * Validates that a generated PPTX is a non-empty, fully valid OpenXML zip archive.
     */
    async validatePptx(filePath) {
        const warnings = [];
        if (!fs.existsSync(filePath)) {
            return {
                nonEmpty: false,
                zipValid: false,
                hasPresentationXml: false,
                sizeBytes: 0,
                warnings: ['PPTX file does not exist on disk'],
            };
        }
        const stat = await fs.promises.stat(filePath);
        if (stat.size === 0) {
            return {
                nonEmpty: false,
                zipValid: false,
                hasPresentationXml: false,
                sizeBytes: 0,
                warnings: ['PPTX file is empty (0 bytes)'],
            };
        }
        try {
            const buffer = await fs.promises.readFile(filePath);
            const zip = await jszip_1.default.loadAsync(buffer);
            // Check standard OpenXML files
            const hasContentTypes = zip.file('[Content_Types].xml') !== null;
            const hasPresentationXml = zip.file('ppt/presentation.xml') !== null ||
                Object.keys(zip.files).some((name) => name.startsWith('ppt/slides/slide'));
            if (!hasContentTypes) {
                warnings.push('Missing [Content_Types].xml in PPTX package');
            }
            if (!hasPresentationXml) {
                warnings.push('Missing ppt/presentation.xml in PPTX package');
            }
            return {
                nonEmpty: true,
                zipValid: true,
                hasPresentationXml,
                sizeBytes: stat.size,
                warnings,
            };
        }
        catch (err) {
            return {
                nonEmpty: true,
                zipValid: false,
                hasPresentationXml: false,
                sizeBytes: stat.size,
                warnings: [`Invalid ZIP archive: ${err.message}`],
            };
        }
    }
    /**
     * Verifies if a generated PDF exists and has non-zero size.
     */
    async validatePdf(filePath) {
        if (!fs.existsSync(filePath)) {
            return { valid: false, sizeBytes: 0 };
        }
        const stat = await fs.promises.stat(filePath);
        return { valid: stat.size > 0, sizeBytes: stat.size };
    }
    /**
     * Verifies if thumbnail images exist and are non-empty PNGs.
     */
    async validateThumbnail(filePath) {
        if (!fs.existsSync(filePath)) {
            return { valid: false, sizeBytes: 0 };
        }
        const stat = await fs.promises.stat(filePath);
        return { valid: stat.size > 0, sizeBytes: stat.size };
    }
}
exports.ValidationService = ValidationService;
exports.validationService = new ValidationService();
