// One-time (re-runnable) setup of the POS AI Assistant knowledge base using Gemini File Search.
//
//   node server/scripts/setup_assistant_kb.js              -> creates the store + uploads the default guides
//   node server/scripts/setup_assistant_kb.js extra.pdf    -> also uploads extra files (md, txt, pdf, docx...)
//
// If GEMINI_FILE_SEARCH_STORE is already set in .env, files are added to that store instead of creating a new one.
// After creating a store, add the printed name to .env as GEMINI_FILE_SEARCH_STORE=... and restart the server.
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });

if (!process.env.GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY is not set in .env');
  process.exit(1);
}

const DEFAULT_DOCS = ['POS_USER_GUIDE.md', 'INVENTORY_MANAGEMENT_GUIDE.md', 'INVENTORY_QUICK_START.md', 'SIZE_VARIANTS_GUIDE.md'];
const extra = process.argv.slice(2);
const targetPaths = extra.length > 0 ? extra.map(f => path.resolve(f)) : DEFAULT_DOCS.map(f => path.join(root, f));
const files = targetPaths.filter(f => {
  if (fs.existsSync(f)) return true;
  console.warn('Skipping missing file:', f);
  return false;
});

const MIME = { '.md': 'text/markdown', '.txt': 'text/plain', '.pdf': 'application/pdf' };
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

let storeName = process.env.GEMINI_FILE_SEARCH_STORE;
if (storeName) {
  console.log('Adding to existing store:', storeName);
} else {
  const store = await ai.fileSearchStores.create({
    config: { displayName: 'pos-assistant-knowledge-base', embeddingModel: 'models/gemini-embedding-2' },
  });
  storeName = store.name;
  console.log('Created store:', storeName);
}

for (const file of files) {
  const displayName = path.basename(file);
  process.stdout.write(`Uploading ${displayName} ... `);
  let op = await ai.fileSearchStores.uploadToFileSearchStore({
    file,
    fileSearchStoreName: storeName,
    config: { displayName, ...(MIME[path.extname(file).toLowerCase()] ? { mimeType: MIME[path.extname(file).toLowerCase()] } : {}) },
  });
  while (!op.done) {
    await new Promise(r => setTimeout(r, 4000));
    op = await ai.operations.get({ operation: op });
  }
  console.log(op.error ? `FAILED: ${JSON.stringify(op.error)}` : 'done');
}

console.log('\nAdd this line to your .env and restart the server:');
console.log(`GEMINI_FILE_SEARCH_STORE=${storeName}`);
