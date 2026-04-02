/**
 * PDFinfinity Backend Server
 * Express API for PDF and file processing
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs-extra');

// Import route handlers
const pdfRoutes = require('./routes/pdf');
const imageRoutes = require('./routes/images');
const convertRoutes = require('./routes/convert');

const app = express();
const PORT = process.env.PORT || 3001;

// ─── Security Middleware ────────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://cdn.tailwindcss.com"],
      'script-src-attr': ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: [],
    },
  },
}));

// CORS - allow frontend origins
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://127.0.0.1:3001',
  process.env.FRONTEND_URL
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('CORS policy: origin not allowed'));
    }
  },
  methods: ['GET', 'POST', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
}));

// ─── Rate Limiting ──────────────────────────────────────────────────────────
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,                   // limit each IP to 100 requests per window
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again in 15 minutes.' }
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10,              // 10 uploads per minute
  message: { error: 'Upload limit reached. Please wait before uploading more files.' }
});

app.use('/api/', apiLimiter);
app.use('/api/*/process', uploadLimiter);

// ─── Body Parsing ───────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ─── Static File Serving (Processed Files) ─────────────────────────────────
const outputDir = path.join(__dirname, 'outputs');
fs.ensureDirSync(outputDir);

// Serve output files with Content-Disposition header
app.use('/outputs', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  next();
}, express.static(outputDir, {
  setHeaders: (res, filePath) => {
    // Force download for processed files
    const ext = path.extname(filePath).toLowerCase();
    if (['.pdf', '.docx', '.pptx', '.jpg', '.jpeg', '.png', '.zip'].includes(ext)) {
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
    }
  }
}));

// ─── API Routes ─────────────────────────────────────────────────────────────
app.use('/api/pdf', pdfRoutes);
app.use('/api/image', imageRoutes);
app.use('/api/convert', convertRoutes);

// ─── Frontend Static Files ──────────────────────────────────────────────────
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir));

// ─── Health Check ───────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'operational',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    services: {
      pdf: 'online',
      image: 'online',
      convert: 'online'
    }
  });
});

// ─── Auto-Cleanup: Delete processed files older than 1 hour ─────────────────
const CLEANUP_INTERVAL = 30 * 60 * 1000; // 30 minutes
const FILE_TTL = 60 * 60 * 1000;          // 1 hour

setInterval(async () => {
  try {
    const files = await fs.readdir(outputDir);
    const now = Date.now();

    for (const file of files) {
      const filePath = path.join(outputDir, file);
      const stats = await fs.stat(filePath);
      if (now - stats.mtimeMs > FILE_TTL) {
        await fs.remove(filePath);
        console.log(`[Cleanup] Deleted expired file: ${file}`);
      }
    }
  } catch (err) {
    console.error('[Cleanup] Error during file cleanup:', err.message);
  }
}, CLEANUP_INTERVAL);

// ─── Global Error Handler ───────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[Error]', err.stack);

  // Multer errors (file upload issues)
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File too large. Maximum size is 50MB.' });
  }
  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Unexpected file field.' });
  }

  const status = err.status || 500;
  res.status(status).json({
    error: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// ─── 404 Handler ────────────────────────────────────────────────────────────
app.use('*', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ─── Start Server ────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 PDFinfinity Backend running on http://localhost:${PORT}`);
  console.log(`📁 Output directory: ${outputDir}`);
  console.log(`🛡️  Security: Helmet + Rate Limiting enabled`);
  console.log(`🌐 CORS: ${allowedOrigins.join(', ')}\n`);
});

module.exports = app;
