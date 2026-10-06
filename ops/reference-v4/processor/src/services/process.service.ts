import { exec } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';

const execAsync = promisify(exec);

export class ProcessService {
  /**
   * Checks if LibreOffice (soffice) is available in PATH.
   */
  public async isSofficeAvailable(): Promise<boolean> {
    try {
      await execAsync('soffice --version');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Checks if pdftoppm (poppler-utils) is available in PATH.
   */
  public async isPdftoppmAvailable(): Promise<boolean> {
    try {
      await execAsync('pdftoppm -v');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Converts a PPTX file to PDF using headless LibreOffice.
   */
  public async convertPptxToPdf(pptxPath: string, outputDir: string): Promise<string | null> {
    try {
      const command = `soffice --headless --convert-to pdf --outdir "${outputDir}" "${pptxPath}"`;
      await execAsync(command, { timeout: 180000 });

      const baseName = path.basename(pptxPath, path.extname(pptxPath));
      const expectedPdfPath = path.join(outputDir, `${baseName}.pdf`);

      if (fs.existsSync(expectedPdfPath)) {
        return expectedPdfPath;
      }
      return null;
    } catch (err: any) {
      console.warn('[ProcessService] Warning: LibreOffice PDF conversion failed or not installed:', err.message);
      return null;
    }
  }

  /**
   * Generates slide thumbnail PNGs from a PDF file using pdftoppm.
   * Outputs files named slide_0.png, slide_1.png, etc.
   */
  public async generateThumbnailsFromPdf(pdfPath: string, outputDir: string): Promise<string[]> {
    try {
      const outputPrefix = path.join(outputDir, 'page');
      // -png for PNG output, -r 150 for 150 DPI crisp quality
      const command = `pdftoppm -png -r 150 "${pdfPath}" "${outputPrefix}"`;
      await execAsync(command, { timeout: 180000 });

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
    } catch (err: any) {
      console.warn('[ProcessService] Warning: pdftoppm thumbnail generation failed or not installed:', err.message);
      return [];
    }
  }
}

export const processService = new ProcessService();
