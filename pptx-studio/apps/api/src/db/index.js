"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPool = getPool;
exports.connect = connect;
exports.query = query;
exports.getClient = getClient;
exports.checkDbHealth = checkDbHealth;
exports.closePool = closePool;
const pg_1 = __importDefault(require("pg"));
const { Pool } = pg_1.default;
let pool = null;
function getPool() {
    if (!pool) {
        const connectionString = process.env.DATABASE_URL;
        if (!connectionString) {
            throw new Error('DATABASE_URL environment variable is not defined.');
        }
        pool = new Pool({
            connectionString,
            max: parseInt(process.env.PG_MAX_CONNECTIONS || '20', 10),
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 5000,
        });
        pool.on('error', (err) => {
            console.error('[DB] Unexpected error on idle PostgreSQL client:', err);
        });
    }
    return pool;
}
async function connect() {
    const currentPool = getPool();
    const client = await currentPool.connect();
    try {
        await client.query('SELECT 1');
        return true;
    }
    finally {
        client.release();
    }
}
async function query(text, params) {
    const currentPool = getPool();
    return currentPool.query(text, params);
}
async function getClient() {
    const currentPool = getPool();
    return currentPool.connect();
}
async function checkDbHealth() {
    try {
        await connect();
        return { status: 'ok' };
    }
    catch (err) {
        return { status: 'error', error: err.message };
    }
}
async function closePool() {
    if (pool) {
        await pool.end();
        pool = null;
    }
}
//# sourceMappingURL=index.js.map