"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SafeJobIdSchema = void 0;
exports.validateSafeJobId = validateSafeJobId;
const zod_1 = require("zod");
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/**
 * Validates that a job_id is a safe UUID v4 string without any directory traversal characters.
 */
function validateSafeJobId(jobId) {
    if (!jobId || typeof jobId !== 'string') {
        throw new Error('Invalid job_id: must be a non-empty string');
    }
    const trimmed = jobId.trim();
    // Prevent path traversal characters explicitly
    if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
        throw new Error('Security Violation: job_id contains illegal path traversal characters');
    }
    if (!UUID_REGEX.test(trimmed)) {
        throw new Error(`Invalid job_id format: expected UUID v4, received "${trimmed}"`);
    }
    return trimmed;
}
exports.SafeJobIdSchema = zod_1.z
    .string()
    .uuid({ message: 'job_id must be a valid UUID v4' })
    .refine((val) => !val.includes('..') && !val.includes('/') && !val.includes('\\'), {
    message: 'Illegal characters in job_id',
});
