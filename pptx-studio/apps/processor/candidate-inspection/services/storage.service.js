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
exports.storageService = exports.StorageService = void 0;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const safe_job_id_1 = require("../utils/safe-job-id");
class StorageService {
    dataRoot;
    constructor() {
        this.dataRoot = process.env.DATA_ROOT
            ? path.resolve(process.env.DATA_ROOT)
            : path.resolve(process.cwd(), 'data');
        this.ensureBaseDirectories();
    }
    getDataRoot() {
        return this.dataRoot;
    }
    ensureBaseDirectories() {
        const dirs = [
            this.dataRoot,
            path.join(this.dataRoot, 'assets'),
            path.join(this.dataRoot, 'scratch'),
            path.join(this.dataRoot, 'generated'),
        ];
        for (const dir of dirs) {
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
        }
    }
    /**
     * Safe storage key resolution ensuring path does not escape DATA_ROOT.
     */
    resolveStorageKey(storageKey) {
        if (!storageKey || storageKey.includes('..')) {
            throw new Error(`Invalid storage_key: directory traversal forbidden: ${storageKey}`);
        }
        const resolved = path.resolve(this.dataRoot, storageKey);
        if (!resolved.startsWith(this.dataRoot)) {
            throw new Error(`Security Exception: path ${resolved} is outside of data root ${this.dataRoot}`);
        }
        return resolved;
    }
    getScratchDir(jobId) {
        const safeId = (0, safe_job_id_1.validateSafeJobId)(jobId);
        return path.join(this.dataRoot, 'scratch', safeId);
    }
    getGeneratedDir(jobId) {
        const safeId = (0, safe_job_id_1.validateSafeJobId)(jobId);
        return path.join(this.dataRoot, 'generated', safeId);
    }
    /**
     * Initializes clean directories for the given job.
     */
    async prepareJobWorkspace(jobId) {
        const scratchDir = this.getScratchDir(jobId);
        const generatedDir = this.getGeneratedDir(jobId);
        // Clean scratch if it previously existed
        if (fs.existsSync(scratchDir)) {
            await fs.promises.rm(scratchDir, { recursive: true, force: true });
        }
        await fs.promises.mkdir(scratchDir, { recursive: true });
        await fs.promises.mkdir(generatedDir, { recursive: true });
        return { scratchDir, generatedDir };
    }
    /**
     * Moves generated files from scratch to the final public generated directory.
     */
    async publishArtifact(sourcePath, destinationKey) {
        const destinationPath = this.resolveStorageKey(destinationKey);
        const destinationDir = path.dirname(destinationPath);
        if (!fs.existsSync(destinationDir)) {
            await fs.promises.mkdir(destinationDir, { recursive: true });
        }
        // Copy and remove to handle cross-device/volume renames gracefully
        await fs.promises.copyFile(sourcePath, destinationPath);
        return destinationPath;
    }
    /**
     * Cleans up temporary scratch directory after job completion or failure.
     */
    async cleanScratch(jobId) {
        try {
            const scratchDir = this.getScratchDir(jobId);
            if (fs.existsSync(scratchDir)) {
                await fs.promises.rm(scratchDir, { recursive: true, force: true });
            }
        }
        catch (err) {
            console.warn(`[StorageService] Warning: Failed to clean scratch for job ${jobId}:`, err);
        }
    }
    /**
     * Verifies if the data root directory is writable (for /ready probe).
     */
    async isWritable() {
        try {
            const testFile = path.join(this.dataRoot, `.probe_${Date.now()}`);
            await fs.promises.writeFile(testFile, 'ok');
            await fs.promises.unlink(testFile);
            return true;
        }
        catch {
            return false;
        }
    }
}
exports.StorageService = StorageService;
exports.storageService = new StorageService();
