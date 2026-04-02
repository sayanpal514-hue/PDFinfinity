const { PDFDocument } = require('pdf-lib');
const fs = require('fs');
const sharp = require('sharp');
const path = require('path');

async function createTestPdfWithImage() {
  const imageBuffer = await sharp({
    create: {
      width: 2000,
      height: 2000,
      channels: 3,
      background: { r: 128, g: 128, b: 128 }
    }
  }).noise('gaussian', 100).png().toBuffer();

  const pdfDoc = await PDFDocument.create();
  const image = await pdfDoc.embedPng(imageBuffer);
  const page = pdfDoc.addPage([600, 600]);
  page.drawImage(image, { x: 50, y: 50, width: 500, height: 500 });
  
  const pdfBytes = await pdfDoc.save();
  const outputPath = path.join(__dirname, 'test-image.pdf');
  fs.writeFileSync(outputPath, pdfBytes);
  console.log(`Created ${outputPath}`);
}

createTestPdfWithImage().catch(console.error);
