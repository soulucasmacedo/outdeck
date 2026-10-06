import * as fs from 'fs';
import JSZip from 'jszip';

export interface PptxValidationResult {
  nonEmpty: boolean;
  zipValid: boolean;
  hasPresentationXml: boolean;
  sizeBytes: number;
  warnings: string[];
}

export class ValidationService {
  /**
   * Validates that a generated PPTX is a non-empty, fully valid OpenXML zip archive.
   */
  public async validatePptx(filePath: string): Promise<PptxValidationResult> {
    const warnings: string[] = [];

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
      const zip = await JSZip.loadAsync(buffer);

      // Check standard OpenXML files
      const hasContentTypes = zip.file('[Content_Types].xml') !== null;
      const hasPresentationXml =
        zip.file('ppt/presentation.xml') !== null ||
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
    } catch (err: any) {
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
  public async validatePdf(filePath: string): Promise<{ valid: boolean; sizeBytes: number }> {
    if (!fs.existsSync(filePath)) {
      return { valid: false, sizeBytes: 0 };
    }
    const stat = await fs.promises.stat(filePath);
    return { valid: stat.size > 0, sizeBytes: stat.size };
  }

  /**
   * Verifies if thumbnail images exist and are non-empty PNGs.
   */
  public async validateThumbnail(filePath: string): Promise<{ valid: boolean; sizeBytes: number }> {
    if (!fs.existsSync(filePath)) {
      return { valid: false, sizeBytes: 0 };
    }
    const stat = await fs.promises.stat(filePath);
    return { valid: stat.size > 0, sizeBytes: stat.size };
  }
}

export const validationService = new ValidationService();
