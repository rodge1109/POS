import express from 'express';
import jwt from 'jsonwebtoken';
import cors from 'cors';
import session from 'express-session';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import compression from 'compression';
import productsRoutes from './routes/products.js';
import ordersRoutes from './routes/orders.js';
import customersRoutes from './routes/customers.js';
import combosRoutes from './routes/combos.js';
import authRoutes from './routes/auth.js';
import shiftsRoutes from './routes/shifts.js';
import tablesRoutes from './routes/tables.js';
import settingsRoutes from './routes/settings.js';
import inventoryRoutes from './routes/inventory.js';
import modifiersRoutes from './routes/modifiers.js';
import categoriesRoutes from './routes/categories.js';
import uploadRoutes from './routes/upload.js';
import reportsRoutes from './routes/reports.js';
import schedulesRoutes from './routes/schedules.js';
import accountingRoutes from './routes/accounting.js';
import agentRoutes from './routes/agent.js';
import assistantRoutes from './routes/assistant.js';
import qrOrderRoutes from './routes/qrOrder.js';
import { verifyToken } from './routes/auth.js'; // Import the protection middleware!
import { startScheduler } from './services/scheduler.js' 
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();

// Enable Gzip compression middleware
app.use(compression());

// Required for Cloudflare/Render to handle headers correctly
app.set('trust proxy', 1);

const isRender = Boolean(process.env.RENDER || process.env.RENDER_EXTERNAL_URL);
// Standardize on 10000 for Render if no PORT is provided
const PORT = process.env.PORT || 10000;

// Middleware
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Session middleware
app.use(session({
  name: 'pos_session',
  secret: process.env.SESSION_SECRET || 'restaurant-pos-secret-key-change-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: isRender,
    httpOnly: true,
    sameSite: isRender ? 'none' : 'lax',
    maxAge: 8 * 60 * 60 * 1000 
  }
}));

// Serve built frontend with 7-day caching for hashed assets, no-cache for index.html and sw.js
const staticOptions = {
  maxAge: '7d',
  etag: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
  }
};
const distCandidates = [path.resolve(process.cwd(), 'dist'), path.resolve(__dirname, '../dist')];
let staticPath = null;
for (const p of distCandidates) { if (fs.existsSync(p)) { staticPath = p; break; } }
if (staticPath) { app.use(express.static(staticPath, staticOptions)); }

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (fs.existsSync(uploadsDir)) { app.use('/uploads', express.static(uploadsDir, staticOptions)); }

// Public Routes
app.use('/api/auth', authRoutes);
app.use('/api/qr-order', qrOrderRoutes);
app.use('/api/settings', (req, res, next) => {
  if (req.path === '/public' || req.path === '/public/') return next();
  return verifyToken(req, res, next);
}, settingsRoutes);

// Protected Routes
app.use('/api/products', verifyToken, productsRoutes);
app.use('/api/combos', verifyToken, combosRoutes);
app.use('/api/categories', verifyToken, categoriesRoutes);
app.use('/api/tables', verifyToken, tablesRoutes);
app.use('/api/orders', verifyToken, ordersRoutes);
app.use('/api/shifts', verifyToken, shiftsRoutes);
app.use('/api/customers', (req, res, next) => {
  const optionalTokenRoutes = ['/api/customers/login', '/api/customers/register'];
  if (optionalTokenRoutes.includes(req.originalUrl)) return next();
  return verifyToken(req, res, next);
}, customersRoutes);
app.use('/api/inventory', verifyToken, inventoryRoutes);
app.use('/api/modifiers', verifyToken, modifiersRoutes);
app.use('/api/upload', verifyToken, uploadRoutes);
app.use('/api/reports', verifyToken, reportsRoutes);
app.use('/api/schedules', verifyToken, schedulesRoutes);
app.use('/api/accounting', verifyToken, accountingRoutes);
app.use('/api/agent', verifyToken, agentRoutes);
app.use('/api/assistant', verifyToken, assistantRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date(), env: isRender ? 'render' : 'local' });
});

// Final Catch-all Middleware (Replaces app.get('/*'))
// This handles React routing and missing static files without Express 5 syntax errors
app.use((req, res, next) => {
  // If it's an API route that wasn't handled, pass to 404/error handler
  if (req.path.startsWith('/api')) return next();
  
  // Try to serve index.html for React routing
  if (staticPath && fs.existsSync(path.join(staticPath, 'index.html'))) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.sendFile(path.join(staticPath, 'index.html'));
  }
  
  // Fallback if no static files exist at all
  res.status(200).send('POS Server Live');
});


// Error handling
app.use((err, req, res, next) => {
  console.error('[Error]', err.stack);
  res.status(500).json({ success: false, error: 'Internal Server Error' });
});

const server = app.listen(PORT, () => {
  console.log(`\n🚀 SERVER STARTUP SUCCESS`);
  console.log(`📡 Listening on Port: ${PORT}`);
  console.log(`🌍 Mode: ${isRender ? 'Render' : 'Local'}`);
  console.log(`✅ ITEM-REPORT-FIX-V3: ACTIVE`);
  
  try { startScheduler(); } catch (err) { console.error('[Scheduler] Error:', err.message); }
});

// Cloudflare/Proxy connection hardening
server.keepAliveTimeout = 65000; // Ensure it's slightly higher than Cloudflare's 60s
server.headersTimeout = 66000;



