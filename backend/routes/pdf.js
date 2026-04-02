/**
 * PDF Routes
 * Handles: compress, merge, split
 */

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs-extra');
const { PDFDocument, PDFName, PDFDict, PDFRawStream } = require('pdf-lib');
const { v4: uuidv4 } = require('uuid');
const archiver = require('archiver');
const sharp = require('sharp');

const { uploadPDF, uploadPDFs } = require('../middleware/upload');

const OUTPUT_DIR = path.join(__dirname, '..', 'outputs');
fs.ensureDirSync(OUTPUT_DIR);

// ─── Utility: cleanup uploaded file(s) ────────────────────────────────────
const cleanupFile = async (filePath) => {
  try { await fs.remove(filePath); } catch (e) { /* ignore */ }
};

// ─── POST /api/pdf/compress ─────────────────────────────────────────────────
/**
 * Compress a PDF by re-sampling images and optimizing structure.
 */
router.post('/compress', uploadPDF, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded.' });

  const inputPath = req.file.path;
  const quality = Math.min(100, Math.max(1, parseInt(req.body.quality) || 75));

  try {
    const pdfBytes = await fs.readFile(inputPath);
    const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });

    // Determine max dimension based on quality (simple heuristic)
    // 100% -> no resize, 50% -> 1200px max, 10% -> 600px max
    const maxDim = quality >= 100 ? null : Math.max(400, Math.round(1200 * (quality / 80)));

    const processXObjects = async (xObjects, depth = 0) => {
      if (!(xObjects instanceof PDFDict) || depth > 8) return;
      
      const names = xObjects.keys();
      for (const name of names) {
        const xObject = xObjects.get(name);
        if (xObject instanceof PDFRawStream) {
          const subtype = xObject.dict.get(PDFName.of('Subtype'));
          
          if (subtype === PDFName.of('Image')) {
            try {
              const imageBytes = xObject.getContents();
              let sharpImg = sharp(imageBytes);
              const meta = await sharpImg.metadata();

              // Only process if it's large or if we want lower quality
              if (meta.width > (maxDim || 0) || meta.height > (maxDim || 0) || quality < 90) {
                let pipeline = sharpImg;
                if (maxDim && (meta.width > maxDim || meta.height > maxDim)) {
                  pipeline = pipeline.resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true });
                }

                const compressedBuffer = await pipeline
                  .jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:2:0' })
                  .toBuffer();
                
                if (compressedBuffer.length < imageBytes.length) {
                  xObject.setContent(compressedBuffer);
                  xObject.dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
                  xObject.dict.delete(PDFName.of('ColorSpace')); // Let the viewer infer
                }
              }
            } catch (imgErr) {
              // Skip images that sharp can't process
            }
          } else if (subtype === PDFName.of('Form')) {
            const formResources = xObject.dict.get(PDFName.of('Resources'));
            if (formResources instanceof PDFDict) {
              const nestedXObjects = formResources.get(PDFName.of('XObject'));
              await processXObjects(nestedXObjects, depth + 1);
            }
          }
        }
      }
    };

    const pages = pdfDoc.getPages();
    for (const page of pages) {
      const resources = page.node.get(PDFName.of('Resources'));
      if (resources instanceof PDFDict) {
        const xObjects = resources.get(PDFName.of('XObject'));
        if (xObjects) await processXObjects(xObjects);
      }
    }

    // Strip metadata for better compression
    pdfDoc.setTitle('');
    pdfDoc.setAuthor('');
    pdfDoc.setSubject('');
    pdfDoc.setKeywords([]);
    pdfDoc.setProducer('PDFinfinity');
    pdfDoc.setCreator('PDFinfinity');

    const compressedBytes = await pdfDoc.save({
      useObjectStreams: true,
      addDefaultPage: false,
      updateMetadata: true
    });

    const outputFile = `compressed_${uuidv4()}.pdf`;
    const outputPath = path.join(OUTPUT_DIR, outputFile);
    await fs.writeFile(outputPath, compressedBytes);

    const originalSize = req.file.size;
    const compressedSize = compressedBytes.length;
    const savings = Math.max(0, Math.ceil((1 - (compressedSize / originalSize)) * 100));

    res.json({
      success: true,
      message: `PDF compressed successfully! ${savings}% smaller.`,
      downloadUrl: `/outputs/${outputFile}`,
      filename: `compressed_${req.file.originalname}`,
      originalSize,
      compressedSize,
      savings: `${savings}%`
    });
  } catch (err) {
    console.error('[Compress Error]', err);
    next(err);
  } finally {
    await cleanupFile(inputPath);
  }
});

// ─── POST /api/pdf/merge ────────────────────────────────────────────────────
/**
 * Merge multiple PDFs into one, in upload order.
 */
router.post('/merge', uploadPDFs, async (req, res, next) => {
  const files = req.files;
  if (!files || files.length < 2) {
    // Cleanup any uploaded files
    if (files) await Promise.all(files.map(f => cleanupFile(f.path)));
    return res.status(400).json({ error: 'Please upload at least 2 PDF files to merge.' });
  }

  try {
    const mergedDoc = await PDFDocument.create();

    for (const file of files) {
      const pdfBytes = await fs.readFile(file.path);
      const pdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
      const pageIndices = pdf.getPageIndices();
      const copiedPages = await mergedDoc.copyPages(pdf, pageIndices);
      copiedPages.forEach(page => mergedDoc.addPage(page));
    }

    const mergedBytes = await mergedDoc.save({ useObjectStreams: true });
    const outputFile = `merged_${uuidv4()}.pdf`;
    const outputPath = path.join(OUTPUT_DIR, outputFile);
    await fs.writeFile(outputPath, mergedBytes);

    res.json({
      success: true,
      message: `${files.length} PDFs merged successfully.`,
      downloadUrl: `/outputs/${outputFile}`,
      filename: 'merged_document.pdf',
      pageCount: mergedDoc.getPageCount()
    });
  } catch (err) {
    next(err);
  } finally {
    await Promise.all(files.map(f => cleanupFile(f.path)));
  }
});

// ─── POST /api/pdf/split ────────────────────────────────────────────────────
/**
 * Split a PDF into individual pages or a page range.
 * Body params:
 *   - mode: 'all' (each page) | 'range' (specific pages)
 *   - pages: comma-separated page numbers e.g. "1,3,5-7" (only for range mode)
 */
router.post('/split', uploadPDF, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded.' });

  const inputPath = req.file.path;
  const { mode = 'all', pages = '' } = req.body;

  try {
    const pdfBytes = await fs.readFile(inputPath);
    const srcPdf = await PDFDocument.load(pdfBytes);
    const totalPages = srcPdf.getPageCount();

    // Parse requested page indices (0-based)
    let pageIndices = [];
    if (mode === 'range' && pages) {
      const ranges = pages.split(',').map(s => s.trim());
      for (const range of ranges) {
        if (range.includes('-')) {
          const [start, end] = range.split('-').map(n => parseInt(n) - 1);
          for (let i = start; i <= Math.min(end, totalPages - 1); i++) {
            if (i >= 0) pageIndices.push(i);
          }
        } else {
          const idx = parseInt(range) - 1;
          if (idx >= 0 && idx < totalPages) pageIndices.push(idx);
        }
      }
      // Deduplicate and sort
      pageIndices = [...new Set(pageIndices)].sort((a, b) => a - b);
    } else {
      // All pages
      pageIndices = Array.from({ length: totalPages }, (_, i) => i);
    }

    if (pageIndices.length === 0) {
      return res.status(400).json({ error: 'No valid pages specified.' });
    }

    // Create a zip archive with all split pages
    const zipFile = `split_${uuidv4()}.zip`;
    const zipPath = path.join(OUTPUT_DIR, zipFile);
    const archive = archiver('zip', { zlib: { level: 6 } });
    const output = fs.createWriteStream(zipPath);

    await new Promise((resolve, reject) => {
      archive.on('error', reject);
      output.on('close', resolve);
      archive.pipe(output);

      // Process pages sequentially inside Promise
      (async () => {
        for (const idx of pageIndices) {
          const singlePageDoc = await PDFDocument.create();
          const [page] = await singlePageDoc.copyPages(srcPdf, [idx]);
          singlePageDoc.addPage(page);
          const singleBytes = await singlePageDoc.save();
          archive.append(Buffer.from(singleBytes), { name: `page_${idx + 1}.pdf` });
        }
        archive.finalize();
      })().catch(reject);
    });

    res.json({
      success: true,
      message: `PDF split into ${pageIndices.length} page(s).`,
      downloadUrl: `/outputs/${zipFile}`,
      filename: 'split_pages.zip',
      pageCount: pageIndices.length,
      totalPages
    });
  } catch (err) {
    next(err);
  } finally {
    await cleanupFile(inputPath);
  }
});

// ─── GET /api/pdf/info ──────────────────────────────────────────────────────
/**
 * Get metadata of an uploaded PDF (page count, size, title, etc.)
 */
router.post('/info', uploadPDF, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded.' });

  const inputPath = req.file.path;
  try {
    const pdfBytes = await fs.readFile(inputPath);
    const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });

    res.json({
      success: true,
      info: {
        pageCount: pdfDoc.getPageCount(),
        title: pdfDoc.getTitle() || null,
        author: pdfDoc.getAuthor() || null,
        subject: pdfDoc.getSubject() || null,
        creationDate: pdfDoc.getCreationDate() || null,
        fileSize: req.file.size,
        filename: req.file.originalname
      }
    });
  } catch (err) {
    next(err);
  } finally {
    await cleanupFile(inputPath);
  }
});

module.exports = router;
