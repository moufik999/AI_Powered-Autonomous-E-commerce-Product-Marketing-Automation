/**
 * Point fontconfig (used by sharp/librsvg to render SVG text) at the fonts bundled in
 * backend/fonts. Serverless hosts like Vercel ship no system fonts, so without this every
 * letter on a photocard (Bangla and English) renders as an empty box.
 * Must be required before the first SVG text render.
 */
const path = require('path');

if (!process.env.FONTCONFIG_FILE) {
  process.env.FONTCONFIG_PATH = path.join(__dirname, '..', 'fonts');
  process.env.FONTCONFIG_FILE = path.join(__dirname, '..', 'fonts', 'fonts.conf');
}

module.exports = process.env.FONTCONFIG_FILE;
