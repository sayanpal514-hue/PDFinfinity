/**
 * Conversion Routes
 * Handles: Word→PDF, PPT→PDF, PDF→Word, PDF→PPT, Images→PDF
 *
 * NOTE: Word/PPT conversions ideally use LibreOffice (unoconv) for accuracy.
 * This implementation provides:
 *  - Image→PDF via pdf-lib (fully functional)
 *  - Word/PPT stubs that return informative responses when LibreOffice
 *    is not available, making the architecture ready for production deployment.
 */

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs-extra');
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
const { v4: uuidv4 } = require('uuid');
const { execFile } = require('child_process');
const { promisify } = require('util');
const sharp = require('sharp');

const execFileAsync = promisify(execFile);

const { uploadPDF, uploadWord, uploadPPT, uploadImages } = require('../middleware/upload');

const OUTPUT_DIR = path.join(__dirname, '..', 'outputs');
fs.ensureDirSync(OUTPUT_DIR);

const cleanupFile = async (filePath) => {
  try { await fs.remove(filePath); } catch (e) { /* ignore */ }
};

/**
 * Check if LibreOffice is available on the system
 */
async function isLibreOfficeAvailable() {
  const commands = ['libreoffice', 'soffice', 'soffice.exe'];
  for (const cmd of commands) {
    try {
      await execFileAsync(cmd, ['--version'], { timeout: 2000 });
      return true;
    } catch {
      continue;
    }
  }
  return false;
}

/**
 * Convert a document to PDF using LibreOffice headless mode
 */
async function convertWithLibreOffice(inputPath, outputDir) {
  const binary = process.env.LIBREOFFICE_PATH || 'libreoffice';
  await execFileAsync(binary, [
    '--headless',
    '--convert-to', 'pdf',
    '--outdir', outputDir,
    inputPath
  ], { timeout: 60000 }); // 60s timeout

  const baseName = path.basename(inputPath, path.extname(inputPath));
  const outputPath = path.join(outputDir, `${baseName}.pdf`);

  if (!(await fs.pathExists(outputPath))) {
    throw new Error('LibreOffice conversion failed: output file not found.');
  }
  return outputPath;
}

// ─── POST /api/convert/word-to-pdf ─────────────────────────────────────────
router.post('/word-to-pdf', uploadWord, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No Word document uploaded.' });

  const inputPath = req.file.path;

  try {
    const libreAvailable = await isLibreOfficeAvailable();

    if (libreAvailable) {
      // Full conversion using LibreOffice
      const tempDir = path.join(OUTPUT_DIR, `temp_${uuidv4()}`);
      await fs.ensureDir(tempDir);

      const convertedPath = await convertWithLibreOffice(inputPath, tempDir);
      const outputFile = `word_to_pdf_${uuidv4()}.pdf`;
      const outputPath = path.join(OUTPUT_DIR, outputFile);
      await fs.move(convertedPath, outputPath);
      await fs.remove(tempDir);

      res.json({
        success: true,
        message: 'Word document converted to PDF successfully.',
        downloadUrl: `/outputs/${outputFile}`,
        filename: `${path.basename(req.file.originalname, path.extname(req.file.originalname))}.pdf`
      });
    } else {
      // LibreOffice not installed — return a placeholder PDF with instructions
      const pdfDoc = await PDFDocument.create();
      const page = pdfDoc.addPage([595, 842]); // A4
      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const bodyFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

      page.drawText('PDFinfinity – Word to PDF', { x: 50, y: 780, size: 22, font, color: rgb(0, 0.26, 0.58) });
      page.drawText('Conversion service requires LibreOffice on the server.', { x: 50, y: 740, size: 12, font: bodyFont, color: rgb(0.2, 0.2, 0.2) });
      page.drawText('Install LibreOffice and restart the backend to enable this feature.', { x: 50, y: 715, size: 12, font: bodyFont, color: rgb(0.2, 0.2, 0.2) });
      page.drawText(`Uploaded file: ${req.file.originalname}`, { x: 50, y: 680, size: 11, font: bodyFont, color: rgb(0.4, 0.4, 0.4) });

      const pdfBytes = await pdfDoc.save();
      const outputFile = `word_preview_${uuidv4()}.pdf`;
      await fs.writeFile(path.join(OUTPUT_DIR, outputFile), pdfBytes);

      res.json({
        success: false,
        message: 'LibreOffice is required for Word/PPT-to-PDF conversion on the server.',
        downloadUrl: `/outputs/${outputFile}`,
        filename: 'setup_instructions.pdf',
        requiresSetup: true,
        setupInstructions: process.platform === 'win32' 
          ? 'Install LibreOffice and ensure "soffice" is in your system PATH.' 
          : 'Install LibreOffice: sudo apt-get install libreoffice'
      });
    }
  } catch (err) {
    next(err);
  } finally {
    await cleanupFile(inputPath);
  }
});

// ─── POST /api/convert/ppt-to-pdf ──────────────────────────────────────────
router.post('/ppt-to-pdf', uploadPPT, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No PowerPoint file uploaded.' });

  const inputPath = req.file.path;

  try {
    const libreAvailable = await isLibreOfficeAvailable();

    if (libreAvailable) {
      const tempDir = path.join(OUTPUT_DIR, `temp_${uuidv4()}`);
      await fs.ensureDir(tempDir);

      const convertedPath = await convertWithLibreOffice(inputPath, tempDir);
      const outputFile = `ppt_to_pdf_${uuidv4()}.pdf`;
      const outputPath = path.join(OUTPUT_DIR, outputFile);
      await fs.move(convertedPath, outputPath);
      await fs.remove(tempDir);

      res.json({
        success: true,
        message: 'PowerPoint converted to PDF successfully.',
        downloadUrl: `/outputs/${outputFile}`,
        filename: `${path.basename(req.file.originalname, path.extname(req.file.originalname))}.pdf`
      });
    } else {
      res.json({
        success: false,
        message: 'LibreOffice required for PPT-to-PDF conversion.',
        requiresSetup: true,
        setupInstructions: 'Install LibreOffice (soffice) to enable PPT/Word conversion on the server.'
      });
    }
  } catch (err) {
    next(err);
  } finally {
    await cleanupFile(inputPath);
  }
});

// ─── POST /api/convert/pdf-to-word ─────────────────────────────────────────
/**
 * PDF to Word conversion.
 * Now leverages pdf2docx (Python) if available.
 */
router.post('/pdf-to-word', uploadPDF, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded.' });

  const inputPath = req.file.path;
  const outputFile = `pdf_to_word_${uuidv4()}.docx`;
  const outputPath = path.join(OUTPUT_DIR, outputFile);

  try {
    // Attempt Python pdf2docx
    const pythonCmds = ['python3', 'python'];
    let success = false;
    let errorMsg = '';

    for (const cmd of pythonCmds) {
      try {
        console.log(`[Convert] Attempting PDF to Word via ${cmd}...`);
        await execFileAsync(cmd, [
          '-c',
          `from pdf2docx import Converter; cv = Converter(r'${inputPath}'); cv.convert(r'${outputPath}'); cv.close()`
        ], { timeout: 120000 }); // Increase timeout to 120s
        success = true;
        break;
      } catch (e) {
        errorMsg = e.message;
        continue;
      }
    }

    if (success && (await fs.pathExists(outputPath))) {
      return res.json({
        success: true,
        message: 'PDF converted to Word successfully!',
        downloadUrl: `/outputs/${outputFile}`,
        filename: `${path.basename(req.file.originalname, '.pdf')}.docx`
      });
    }

    // If we reach here, it failed (likely missing library)
    res.json({
      success: false,
      message: 'PDF-to-Word conversion failed. Make sure "pdf2docx" is installed (pip install pdf2docx).',
      requiresSetup: true,
      setupInstructions: 'pip install pdf2docx',
      debug: errorMsg
    });
  } catch (err) {
    console.error('[PDF-to-Word Error]', err);
    next(err);
  } finally {
    await cleanupFile(inputPath);
  }
});

// ─── POST /api/convert/pdf-to-ppt ──────────────────────────────────────────
router.post('/pdf-to-ppt', uploadPDF, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded.' });

  const inputPath = req.file.path;
  await cleanupFile(inputPath);

  res.json({
    success: false,
    message: 'PDF-to-PPT conversion requires a specialized service (e.g., Aspose, GroupDocs). This endpoint is ready for integration.',
    requiresSetup: true,
    setupInstructions: 'Integrate a PDF-to-PPT API (Aspose.Slides, GroupDocs, or Adobe PDF Services)'
  });
});

// ─── POST /api/convert/images-to-pdf ───────────────────────────────────────
/**
 * Convert one or more images (JPG, PNG) to a PDF document.
 * Each image becomes one page.
 */
router.post('/images-to-pdf', uploadImages, async (req, res, next) => {
  const files = req.files;
  if (!files || files.length === 0) {
    return res.status(400).json({ error: 'No image files uploaded.' });
  }

  try {
    const pdfDoc = await PDFDocument.create();

    for (const file of files) {
      const ext = path.extname(file.originalname).toLowerCase();
      
      // Resize to a reasonable max dimension (e.g. 1600px) to prevent massive PDFs
      const imageBytes = await sharp(file.path)
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .toBuffer();

      let image;
      if (ext === '.png') {
        // Keep as PNG if the original was PNG to preserve quality/transparency if possible
        // though pdf-lib doesn't support transparency well, it's better than nothing.
        try {
          image = await pdfDoc.embedPng(imageBytes);
        } catch {
          const jpegBuf = await sharp(imageBytes).jpeg({ quality: 90 }).toBuffer();
          image = await pdfDoc.embedJpg(jpegBuf);
        }
      } else {
        const jpegBuf = await sharp(imageBytes).jpeg({ quality: 90 }).toBuffer();
        image = await pdfDoc.embedJpg(jpegBuf);
      }

      const { width, height } = image.scale(1);
      const page = pdfDoc.addPage([width, height]);
      page.drawImage(image, { x: 0, y: 0, width, height });
    }

    const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
    const outputFile = `images_to_pdf_${uuidv4()}.pdf`;
    const outputPath = path.join(OUTPUT_DIR, outputFile);
    await fs.writeFile(outputPath, pdfBytes);

    res.json({
      success: true,
      message: `${files.length} image(s) converted to PDF successfully.`,
      downloadUrl: `/outputs/${outputFile}`,
      filename: 'images_converted.pdf',
      pageCount: files.length
    });
  } catch (err) {
    next(err);
  } finally {
    await Promise.all(files.map(f => cleanupFile(f.path)));
  }
});

module.exports = router;
