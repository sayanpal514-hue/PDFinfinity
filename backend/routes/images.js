/**
 * Image Routes
 * Handles: compress JPG/PNG images using sharp
 */

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs-extra');
const sharp = require('sharp');
const { v4: uuidv4 } = require('uuid');
const archiver = require('archiver');

const { uploadImage, uploadImages } = require('../middleware/upload');

const OUTPUT_DIR = path.join(__dirname, '..', 'outputs');
fs.ensureDirSync(OUTPUT_DIR);

const cleanupFile = async (filePath) => {
  try { await fs.remove(filePath); } catch (e) { /* ignore */ }
};

// ─── POST /api/image/compress ───────────────────────────────────────────────
/**
 * Compress a single image.
 * Body params:
 *   - quality: 1-100 (default: 80)
 *   - format: 'original' | 'jpeg' | 'png' | 'webp' (default: 'original')
 *   - maxWidth: optional max width in pixels
 *   - maxHeight: optional max height in pixels
 */
router.post('/compress', uploadImage, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No image file uploaded.' });

  const inputPath = req.file.path;
  const quality  = Math.min(100, Math.max(1, parseInt(req.body.quality) || 80));
  const maxWidth  = parseInt(req.body.maxWidth) || null;
  const maxHeight = parseInt(req.body.maxHeight) || null;

  // Determine output format
  const inputExt = path.extname(req.file.originalname).toLowerCase();
  let outputFormat = (req.body.format === 'original' || !req.body.format)
    ? (inputExt === '.png' ? 'png' : inputExt === '.webp' ? 'webp' : 'jpeg')
    : req.body.format;

  if (!['jpeg', 'png', 'webp'].includes(outputFormat)) outputFormat = 'jpeg';

  const outputExt = outputFormat === 'jpeg' ? '.jpg' : `.${outputFormat}`;
  const outputFile = `compressed_${uuidv4()}${outputExt}`;
  const outputPath = path.join(OUTPUT_DIR, outputFile);

  try {
    let pipeline = sharp(inputPath);

    // Get original metadata
    const meta = await pipeline.metadata();

    // Resize if needed (maintain aspect ratio)
    if (maxWidth || maxHeight) {
      pipeline = pipeline.resize({
        width: maxWidth || undefined,
        height: maxHeight || undefined,
        fit: 'inside',
        withoutEnlargement: true
      });
    }

    // Apply format-specific compression
    if (outputFormat === 'jpeg') {
      pipeline = pipeline.jpeg({ quality, mozjpeg: true, progressive: true });
    } else if (outputFormat === 'png') {
      // PNG quality maps to compressionLevel (0-9, inverted from quality 1-100)
      const compressionLevel = Math.round(9 - (quality / 100) * 9);
      pipeline = pipeline.png({ compressionLevel, progressive: true });
    } else if (outputFormat === 'webp') {
      pipeline = pipeline.webp({ quality });
    }

    await pipeline.toFile(outputPath);

    const originalSize    = req.file.size;
    const compressedSize  = (await fs.stat(outputPath)).size;
    const savings = Math.max(0, Math.round((1 - compressedSize / originalSize) * 100));

    res.json({
      success: true,
      message: `Image compressed successfully. ${savings}% size reduction.`,
      downloadUrl: `/outputs/${outputFile}`,
      filename: `compressed_${path.basename(req.file.originalname, inputExt)}${outputExt}`,
      originalSize,
      compressedSize,
      savings: `${savings}%`,
      dimensions: { width: meta.width, height: meta.height },
      format: outputFormat
    });
  } catch (err) {
    next(err);
  } finally {
    await cleanupFile(inputPath);
  }
});

// ─── POST /api/image/compress-batch ────────────────────────────────────────
/**
 * Compress multiple images at once, returns a zip
 */
router.post('/compress-batch', uploadImages, async (req, res, next) => {
  const files = req.files;
  if (!files || files.length === 0) {
    return res.status(400).json({ error: 'No image files uploaded.' });
  }

  const quality  = Math.min(100, Math.max(1, parseInt(req.body.quality) || 80));

  const zipFile = `compressed_images_${uuidv4()}.zip`;
  const zipPath = path.join(OUTPUT_DIR, zipFile);

  try {
    const archive = archiver('zip', { zlib: { level: 6 } });
    const output = fs.createWriteStream(zipPath);

    await new Promise((resolve, reject) => {
      archive.on('error', reject);
      output.on('close', resolve);
      archive.pipe(output);

      (async () => {
        for (const file of files) {
          const inputExt = path.extname(file.originalname).toLowerCase();
          const isJpeg = ['.jpg', '.jpeg'].includes(inputExt);
          const isPng  = inputExt === '.png';
          const isWebp = inputExt === '.webp';

          let pipeline = sharp(file.path);
          
          if (isJpeg) {
            pipeline = pipeline.jpeg({ quality, mozjpeg: true });
          } else if (isPng) {
            const compressionLevel = Math.round(9 - (quality / 100) * 9);
            pipeline = pipeline.png({ compressionLevel, progressive: true });
          } else if (isWebp) {
            pipeline = pipeline.webp({ quality });
          } else {
            // Default to JPEG for other formats if they passed the filter
            pipeline = pipeline.jpeg({ quality });
          }

          const compressedBuffer = await pipeline.toBuffer();
          const outputExt = isPng ? '.png' : isWebp ? '.webp' : '.jpg';
          const name = `compressed_${path.basename(file.originalname, inputExt)}${outputExt}`;
          archive.append(compressedBuffer, { name });
        }
        archive.finalize();
      })().catch(reject);
    });

    res.json({
      success: true,
      message: `${files.length} image(s) compressed successfully.`,
      downloadUrl: `/outputs/${zipFile}`,
      filename: 'compressed_images.zip',
      fileCount: files.length
    });
  } catch (err) {
    next(err);
  } finally {
    await Promise.all(files.map(f => cleanupFile(f.path)));
  }
});

module.exports = router;
