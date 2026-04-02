# PDFinfinity 🗜️∞

**All-in-One PDF & File Toolkit** — Compress, merge, split, and convert PDFs and images.

Built with Node.js (Express) + vanilla HTML/CSS/JS. Designed to be deployed on **Vercel** (frontend) + **Render/Railway** (backend).

---

## ✨ Features

| Tool | Status |
|------|--------|
| 🗜️ Compress PDF | ✅ Enhanced (Downsampling + Optimization) |
| 📎 Merge PDFs | ✅ Fully functional |
| ✂️ Split PDF | ✅ Fully functional |
| 🖼️ Compress Image (JPG/PNG/WebP) | ✅ Fully functional |
| 📄 Word → PDF | ✅ Requires LibreOffice |
| 📊 PPT → PDF | ✅ Requires LibreOffice |
| 📝 PDF → Word | ✅ Fully functional (via pdf2docx) |
| 🗂️ Images → PDF | ✅ Fully functional |

---

## 🗂 Folder Structure

```
pdfinfinity/
├── frontend/
│   ├── index.html         # Single-page app (SPA)
│   └── vercel.json        # Vercel deploy config
│
└── backend/
    ├── server.js           # Express entry point
    ├── package.json
    ├── .env.example
    ├── middleware/
    │   └── upload.js       # Multer + file validation
    └── routes/
        ├── pdf.js          # compress / merge / split
        ├── images.js       # image compression
        └── convert.js      # Word/PPT/PDF conversions
```

---

## 🚀 Quick Start (Local)

### Backend

```bash
cd backend

# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env — set PORT, FRONTEND_URL

# Start development server
npm run dev

# Or production
npm start
```

Backend runs at **http://localhost:3001**

### Frontend

Open `frontend/index.html` directly in a browser, or serve it:

```bash
cd frontend
npx serve .
# → http://localhost:3000
```

Update `API_BASE` in `index.html` to point to your backend:
```js
const API_BASE = 'http://localhost:3001'; // local
// const API_BASE = 'https://your-backend.onrender.com'; // production
```

---

## 🌐 Deployment

### Frontend → Vercel

```bash
cd frontend
npx vercel deploy --prod
```

Or connect your GitHub repo to Vercel and set root directory to `frontend/`.

### Backend → Render

1. Create a new **Web Service** on [render.com](https://render.com)
2. Connect your repo, set root to `backend/`
3. Build command: `npm install`
4. Start command: `node server.js`
5. Set environment variables:
   - `PORT=10000`
   - `NODE_ENV=production`
   - `FRONTEND_URL=https://your-app.vercel.app`

### Backend → Railway

```bash
cd backend
railway init
railway up
```

---

## 📦 Dependencies

### Backend
- `express` — HTTP server
- `multer` — File upload handling
- `pdf-lib` — PDF manipulation (compress, merge, split)
- `sharp` — Image compression (JPEG/PNG/WebP)
- `archiver` — ZIP archive generation
- `helmet` — Security headers
- `express-rate-limit` — Rate limiting
- `cors` — CORS handling
- `uuid` — Unique filenames

### Frontend
- Tailwind CSS (CDN)
- Google Fonts: Manrope + Inter
- Vanilla JavaScript (no framework required)

---

## 🔧 Optional: LibreOffice (for Word/PPT conversion)

Install on Ubuntu/Debian:
```bash
sudo apt-get update && sudo apt-get install -y libreoffice
```

On macOS:
```bash
brew install --cask libreoffice
```

Then set the path in `.env` if needed:
```
LIBREOFFICE_PATH=/usr/bin/libreoffice
```

---

## 🐍 Optional: pdf2docx (for PDF → Word)

```bash
pip install pdf2docx
```

---

## 🔒 Security Features

- **File type validation** — MIME type + extension double-check
- **File size limit** — 50MB max
- **Rate limiting** — 100 req/15min globally, 10 uploads/min
- **Helmet** — Security HTTP headers
- **Auto-cleanup** — Files deleted from server after 1 hour
- **UUID filenames** — Prevents path traversal attacks
- **CORS** — Restricted to allowed origins

---

## 📡 API Reference

### PDF

```
POST /api/pdf/compress    { file: PDF }
POST /api/pdf/merge       { files: PDF[] }
POST /api/pdf/split       { file: PDF, mode: 'all'|'range', pages?: '1,3,5-7' }
POST /api/pdf/info        { file: PDF }
```

### Image

```
POST /api/image/compress  { file: IMG, quality?: 1-100, format?: 'jpeg'|'png'|'webp' }
POST /api/image/compress-batch { files: IMG[], quality?: 1-100 }
```

### Convert

```
POST /api/convert/word-to-pdf    { file: DOC }
POST /api/convert/ppt-to-pdf     { file: PPT }
POST /api/convert/pdf-to-word    { file: PDF }
POST /api/convert/images-to-pdf  { files: IMG[] }
```

### System

```
GET /api/health
```

All endpoints return:
```json
{
  "success": true,
  "message": "...",
  "downloadUrl": "/outputs/filename.pdf",
  "filename": "output.pdf"
}
```

---

## 📄 License

MIT — Free to use, modify, and distribute.
