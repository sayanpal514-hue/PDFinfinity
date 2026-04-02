const fs = require('fs');
const path = require('path');
const axios = require('axios');
const FormData = require('form-data');

async function testCompress() {
  const filePath = path.join(__dirname, 'test-image.pdf');
  if (!fs.existsSync(filePath)) {
    console.error('Test PDF not found');
    return;
  }

  const formData = new FormData();
  formData.append('pdf', fs.createReadStream(filePath));
  formData.append('quality', '50');

  try {
    console.log('Testing PDF Compress...');
    const response = await axios.post('http://localhost:3001/api/pdf/compress', formData, {
      headers: formData.getHeaders()
    });
    console.log('Compress Response:', response.data);
  } catch (err) {
    console.error('Compress Failed:', err.response ? err.response.data : err.message);
  }
}

async function testPdfToWord() {
    const filePath = path.join(__dirname, 'test-image.pdf');
    if (!fs.existsSync(filePath)) {
      console.error('Test PDF not found');
      return;
    }
  
    const formData = new FormData();
    formData.append('pdf', fs.createReadStream(filePath));
  
    try {
      console.log('Testing PDF to Word...');
      const response = await axios.post('http://localhost:3001/api/convert/pdf-to-word', formData, {
        headers: formData.getHeaders()
      });
      console.log('PDF to Word Response:', response.data);
    } catch (err) {
      console.error('PDF to Word Failed:', err.response ? err.response.data : err.message);
    }
}

// Start server first in a separate process or assume it's running
// For this test, I'll just run these functions
// testCompress();
// testPdfToWord();

module.exports = { testCompress, testPdfToWord };
