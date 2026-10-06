import * as fs from 'fs';
import * as path from 'path';
import { validateSafeJobId } from '../utils/safe-job-id';

export class StorageService {
  private dataRoot: string;

  constructor() {
    this.dataRoot = process.env.DATA_ROOT
      ? path.resolve(process.env.DATA_ROOT)
      : path.resolve(process.cwd(), 'data');
    this.ensureBaseDirectories();
  }

  public getDataRoot(): string {
    return this.dataRoot;
  }

  private ensureBaseDirectories(): void {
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
  public resolveStorageKey(storageKey: string): string {
    if (!storageKey || storageKey.includes('..')) {
      throw new Error(`Invalid storage_key: directory traversal forbidden: ${storageKey}`);
    }

    const resolved = path.resolve(this.dataRoot, storageKey);
    if (!resolved.startsWith(this.dataRoot)) {
      throw new Error(`Security Exception: path ${resolved} is outside of data root ${this.dataRoot}`);
    }

    return resolved;
  }

  public getScratchDir(jobId: string): string {
    const safeId = validateSafeJobId(jobId);
    return path.join(this.dataRoot, 'scratch', safeId);
  }

  public getGeneratedDir(jobId: string): string {
    const safeId = validateSafeJobId(jobId);
    return path.join(this.dataRoot, 'generated', safeId);
  }

  /**
   * Initializes clean directories for the given job.
   */
  public async prepareJobWorkspace(jobId: string): Promise<{ scratchDir: string; generatedDir: string }> {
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
  public async publishArtifact(sourcePath: string, destinationKey: string): Promise<string> {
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
  public async cleanScratch(jobId: string): Promise<void> {
    try {
      const scratchDir = this.getScratchDir(jobId);
      if (fs.existsSync(scratchDir)) {
        await fs.promises.rm(scratchDir, { recursive: true, force: true });
      }
    } catch (err) {
      console.warn(`[StorageService] Warning: Failed to clean scratch for job ${jobId}:`, err);
    }
  }

  /**
   * Verifies if the data root directory is writable (for /ready probe).
   */
  public async isWritable(): Promise<boolean> {
    try {
      const testFile = path.join(this.dataRoot, `.probe_${Date.now()}`);
      await fs.promises.writeFile(testFile, 'ok');
      await fs.promises.unlink(testFile);
      return true;
    } catch {
      return false;
    }
  }
}

export const storageService = new StorageService();
