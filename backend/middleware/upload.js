/**
 * Multer Upload Middleware
 * Handles secure file uploads with type & size validation
 */

const multer = require('multer');
const path = require('path');
const fs = require('fs-extra');
const { v4: uuidv4 } = require('uuid');

// ─── Upload Directory Setup ─────────────────────────────────────────────────
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
fs.ensureDirSync(UPLOAD_DIR);

// Max file size: 50MB
const MAX_FILE_SIZE = 50 * 1024 * 1024;

// Allowed MIME types per category
const ALLOWED_MIMES = {
  pdf:   ['application/pdf'],
  image: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/tiff'],
  word:  ['application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ppt:   ['application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  any:   null // null = accept all
};

// Map allowed extensions per category (double-check against extension spoofing)
const ALLOWED_EXTENSIONS = {
  pdf:   ['.pdf'],
  image: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.tiff', '.tif'],
  word:  ['.doc', '.docx'],
  ppt:   ['.ppt', '.pptx'],
  any:   null
};

/**
 * Create storage engine with unique filenames
 */
const createStorage = () => multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    // UUID prefix prevents filename collisions and path traversal attacks
    const uniqueName = `${uuidv4()}${path.extname(file.originalname).toLowerCase()}`;
    cb(null, uniqueName);
  }
});

/**
 * Create file filter for a given category
 * @param {string} category - one of: pdf, image, word, ppt, any
 */
const createFileFilter = (category) => (req, file, cb) => {
  const allowedMimes = ALLOWED_MIMES[category];
  const allowedExts  = ALLOWED_EXTENSIONS[category];

  // If category is 'any', accept all
  if (!allowedMimes) return cb(null, true);

  const ext = path.extname(file.originalname).toLowerCase();
  const mimeOk = allowedMimes.includes(file.mimetype);
  const extOk  = allowedExts.includes(ext);

  if (mimeOk && extOk) {
    cb(null, true);
  } else {
    const err = new Error(
      `Invalid file type. Allowed: ${allowedExts.join(', ')}`
    );
    err.status = 400;
    cb(err, false);
  }
};

/**
 * Factory: create an uploader for a specific file type
 * @param {string} category - pdf | image | word | ppt | any
 * @param {string} fieldName - form field name (default: 'file')
 * @param {number} maxCount  - max files (default: 1)
 */
const createUploader = (category, fieldName = 'file', maxCount = 1) =>
  multer({
    storage: createStorage(),
    limits: { fileSize: MAX_FILE_SIZE },
    fileFilter: createFileFilter(category)
  })[maxCount === 1 ? 'single' : 'array'](fieldName, maxCount);

// ─── Exported Uploaders ─────────────────────────────────────────────────────
module.exports = {
  /** Single PDF upload */
  uploadPDF: createUploader('pdf', 'file', 1),

  /** Multiple PDF uploads (for merge) */
  uploadPDFs: createUploader('pdf', 'files', 20),

  /** Single image upload */
  uploadImage: createUploader('image', 'file', 1),

  /** Multiple images */
  uploadImages: createUploader('image', 'files', 20),

  /** Word document upload */
  uploadWord: createUploader('word', 'file', 1),

  /** PowerPoint upload */
  uploadPPT: createUploader('ppt', 'file', 1),

  /** Upload directory path (exported for cleanup) */
  UPLOAD_DIR,

  /** Max file size constant */
  MAX_FILE_SIZE
};
