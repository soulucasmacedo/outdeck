"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.healthRouter = void 0;
const express_1 = require("express");
const storage_service_1 = require("../services/storage.service");
const process_service_1 = require("../services/process.service");
exports.healthRouter = (0, express_1.Router)();
/**
 * Liveness Probe: Checks if the HTTP server process is running.
 */
exports.healthRouter.get('/health', (_req, res) => {
    res.status(200).json({
        status: 'ok',
        uptime_seconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
    });
});
/**
 * Readiness Probe: Checks if critical runtime dependencies and storage are ready.
 */
exports.healthRouter.get('/ready', async (_req, res) => {
    const [isStorageWritable, isSofficeReady, isPdftoppmReady] = await Promise.all([
        storage_service_1.storageService.isWritable(),
        process_service_1.processService.isSofficeAvailable(),
        process_service_1.processService.isPdftoppmAvailable(),
    ]);
    const ready = isStorageWritable && isSofficeReady && isPdftoppmReady;
    const statusResponse = {
        status: ready ? 'ready' : 'not_ready',
        timestamp: new Date().toISOString(),
        checks: {
            storage_writable: isStorageWritable,
            soffice_available: isSofficeReady,
            pdftoppm_available: isPdftoppmReady,
            data_root: storage_service_1.storageService.getDataRoot(),
        },
    };
    return res.status(ready ? 200 : 503).json(statusResponse);
});
