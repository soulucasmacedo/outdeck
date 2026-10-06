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
exports.renderService = exports.RenderService = void 0;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const storage_service_1 = require("./storage.service");
const validation_service_1 = require("./validation.service");
const process_service_1 = require("./process.service");
const create_deck_1 = require("../pptx/create-deck");
const checksum_1 = require("../utils/checksum");
class RenderService {
    /**
     * Executes the end-to-end rendering pipeline for a single presentation job.
     */
    async renderDeck(request) {
        const jobId = request.job_id;
        // 0. Idempotency Check: if manifest.json and pptx already exist, return existing manifest
        const manifestPath = path.join(storage_service_1.storageService.getGeneratedDir(jobId), 'manifest.json');
        if (fs.existsSync(manifestPath)) {
            try {
                const rawCached = await fs.promises.readFile(manifestPath, 'utf-8');
                const cachedManifest = JSON.parse(rawCached);
                if (cachedManifest.job_id === jobId && cachedManifest.status === 'completed') {
                    const pptxPath = storage_service_1.storageService.resolveStorageKey(cachedManifest.artifacts.pptx.storage_key);
                    if (fs.existsSync(pptxPath) && fs.statSync(pptxPath).size > 0) {
                        console.log(`[RenderService] Idempotency: Returning existing cached manifest for job ${jobId}`);
                        return cachedManifest;
                    }
                }
            }
            catch {
                // If manifest was corrupted, proceed with clean regeneration
            }
        }
        const warnings = [];
        // 1. Prepare isolated workspace in scratch and generated dirs
        const { scratchDir } = await storage_service_1.storageService.prepareJobWorkspace(jobId);
        const scratchPptxPath = path.join(scratchDir, 'presentation.pptx');
        try {
            // 2. Generate native PowerPoint .pptx file
            await (0, create_deck_1.createPresentationDeck)(request, scratchPptxPath);
            // 3. Validate PPTX file integrity
            const pptxValidation = await validation_service_1.validationService.validatePptx(scratchPptxPath);
            if (!pptxValidation.nonEmpty || !pptxValidation.zipValid) {
                throw new Error(`PPTX Integrity Validation Failed: ${pptxValidation.warnings.join(', ') || 'Corrupted file'}`);
            }
            warnings.push(...pptxValidation.warnings);
            // 4. Publish PPTX artifact to final destination
            const pptxStorageKey = `generated/${jobId}/presentation.pptx`;
            const finalPptxPath = await storage_service_1.storageService.publishArtifact(scratchPptxPath, pptxStorageKey);
            const pptxSha256 = await (0, checksum_1.calculateFileSha256)(finalPptxPath);
            const pptxStat = await fs.promises.stat(finalPptxPath);
            // 5. Convert PPTX to PDF via LibreOffice (if available)
            let pdfArtifactMeta;
            const scratchPdfPath = await process_service_1.processService.convertPptxToPdf(scratchPptxPath, scratchDir);
            const thumbnailsMeta = [];
            if (scratchPdfPath && fs.existsSync(scratchPdfPath)) {
                const pdfValidation = await validation_service_1.validationService.validatePdf(scratchPdfPath);
                if (pdfValidation.valid) {
                    const pdfStorageKey = `generated/${jobId}/presentation.pdf`;
                    const finalPdfPath = await storage_service_1.storageService.publishArtifact(scratchPdfPath, pdfStorageKey);
                    const pdfSha256 = await (0, checksum_1.calculateFileSha256)(finalPdfPath);
                    pdfArtifactMeta = {
                        storage_key: pdfStorageKey,
                        size_bytes: pdfValidation.sizeBytes,
                        sha256: pdfSha256,
                    };
                    // 6. Generate thumbnail PNGs from PDF via pdftoppm
                    const scratchThumbnailPaths = await process_service_1.processService.generateThumbnailsFromPdf(scratchPdfPath, scratchDir);
                    for (let i = 0; i < scratchThumbnailPaths.length; i++) {
                        const scratchThumb = scratchThumbnailPaths[i];
                        const thumbKey = `generated/${jobId}/preview_slide_${i}.png`;
                        const finalThumbPath = await storage_service_1.storageService.publishArtifact(scratchThumb, thumbKey);
                        const thumbStat = await fs.promises.stat(finalThumbPath);
                        const thumbSha256 = await (0, checksum_1.calculateFileSha256)(finalThumbPath);
                        thumbnailsMeta.push({
                            slide_index: i,
                            storage_key: thumbKey,
                            size_bytes: thumbStat.size,
                            sha256: thumbSha256,
                        });
                    }
                }
                else {
                    warnings.push('PDF generated by LibreOffice was empty');
                }
            }
            else {
                warnings.push('LibreOffice PDF conversion was skipped or unavailable on host');
            }
            // 7. Assemble Manifest
            const response = {
                job_id: jobId,
                status: 'completed',
                artifacts: {
                    pptx: {
                        storage_key: pptxStorageKey,
                        size_bytes: pptxStat.size,
                        sha256: pptxSha256,
                    },
                    pdf: pdfArtifactMeta,
                    thumbnails: thumbnailsMeta,
                },
                validation: {
                    pptx_non_empty: pptxValidation.nonEmpty,
                    pptx_zip_valid: pptxValidation.zipValid,
                    pdf_generated: !!pdfArtifactMeta,
                    thumbnails_generated: thumbnailsMeta.length > 0,
                    warnings,
                },
            };
            // 8. Write manifest.json to generated folder for persistent reference
            const manifestPath = path.join(storage_service_1.storageService.getGeneratedDir(jobId), 'manifest.json');
            await fs.promises.writeFile(manifestPath, JSON.stringify(response, null, 2), 'utf-8');
            return response;
        }
        finally {
            // 9. Guarantee scratch directory cleanup on both success and failure
            await storage_service_1.storageService.cleanScratch(jobId);
        }
    }
}
exports.RenderService = RenderService;
exports.renderService = new RenderService();
