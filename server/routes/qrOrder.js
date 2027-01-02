import express from 'express';
import pool from '../config/database.js';
import { verifyToken } from './auth.js';

const router = express.Router();

let qrTableEnsured = false;
async function ensureQrOrdersTable() {
  if (qrTableEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS qr_self_orders (
      id SERIAL PRIMARY KEY,
      company_id UUID NOT NULL,
      queue_number VARCHAR(20) NOT NULL,
      customer_name VARCHAR(150),
      customer_note TEXT,
      items JSONB NOT NULL DEFAULT '[]'::jsonb,
      subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
      total NUMERIC(12,2) NOT NULL DEFAULT 0,
      status VARCHAR(30) NOT NULL DEFAULT 'held',
      pos_order_id INTEGER,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_qr_self_orders_company_status
    ON qr_self_orders (company_id, status, created_at)
  `);
  qrTableEnsured = true;
}

// PUBLIC: GET /api/qr-order/menu?cid=<company_id>
router.get('/menu', async (req, res) => {
  try {
    await ensureQrOrdersTable();
    let companyId = (req.query.cid || '').trim();

    if (!companyId) {
      const firstCo = await pool.query('SELECT id FROM companies ORDER BY created_at ASC LIMIT 1');
      if (firstCo.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Store not found' });
      }
      companyId = firstCo.rows[0].id;
    }

    const companyRes = await pool.query('SELECT id, name FROM companies WHERE id = $1', [companyId]);
    if (companyRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Store not found' });
    }

    const settingsRes = await pool.query(
      "SELECT key, value FROM system_settings WHERE company_id = $1 AND key IN ('business_name', 'store_name', 'currency')",
      [companyId]
    );
    const settingsMap = {};
    for (const row of settingsRes.rows) settingsMap[row.key] = row.value;

    const productsRes = await pool.query(
      `SELECT id, name, category, price, image_url, description, barcode
       FROM products
       WHERE company_id = $1 AND active = true
       ORDER BY category, name`,
      [companyId]
    );

    const sizesRes = await pool.query(
      'SELECT id, product_id, size_name, price FROM product_sizes WHERE company_id = $1 ORDER BY price',
      [companyId]
    );
    const sizesMap = {};
    for (const s of sizesRes.rows) {
      if (!sizesMap[s.product_id]) sizesMap[s.product_id] = [];
      sizesMap[s.product_id].push({
        id: s.id,
        name: s.size_name,
        price: parseFloat(s.price)
      });
    }

    const products = productsRes.rows.map((p) => ({
      ...p,
      price: parseFloat(p.price || 0),
      sizes: sizesMap[p.id] || []
    }));

    res.json({
      success: true,
      store: {
        company_id: companyId,
        name: settingsMap.business_name || settingsMap.store_name || companyRes.rows[0].name || 'Store',
        currency: settingsMap.currency || 'PHP'
      },
      products
    });
  } catch (error) {
    console.error('QR menu error:', error);
    res.status(500).json({ success: false, error: 'Failed to load store menu' });
  }
});

// PUBLIC: POST /api/qr-order - Customer submits self-service order -> goes to POS Hold/Recall
router.post('/', async (req, res) => {
  try {
    await ensureQrOrdersTable();
    const { company_id, customer_name, customer_note, items } = req.body;

    if (!company_id) {
      return res.status(400).json({ success: false, error: 'Missing store ID (company_id)' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Cart is empty' });
    }

    const normalizedItems = items.map((item) => {
      const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
      const price = Math.max(0, parseFloat(item.price) || 0);
      return {
        id: item.id,
        name: item.name || 'Item',
        displayName: item.displayName || item.name || 'Item',
        category: item.category || '',
        selectedSize: item.selectedSize || null,
        size_id: item.size_id || null,
        price,
        quantity: qty
      };
    });

    const subtotal = Math.round(
      normalizedItems.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100
    ) / 100;

    // Daily sequential queue number per company
    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS cnt
       FROM qr_self_orders
       WHERE company_id = $1 AND created_at::date = CURRENT_DATE`,
      [company_id]
    );
    const nextNum = (countRes.rows[0]?.cnt || 0) + 1;
    const queueNumber = `Q-${String(nextNum).padStart(3, '0')}`;

    const insertRes = await pool.query(
      `INSERT INTO qr_self_orders
         (company_id, queue_number, customer_name, customer_note, items, subtotal, total, status)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6, 'held')
       RETURNING *`,
      [
        company_id,
        queueNumber,
        (customer_name || '').trim() || 'Walk-in Guest',
        (customer_note || '').trim() || null,
        JSON.stringify(normalizedItems),
        subtotal
      ]
    );

    res.status(201).json({ success: true, order: insertRes.rows[0] });
  } catch (error) {
    console.error('QR submit order error:', error);
    res.status(500).json({ success: false, error: 'Failed to submit order' });
  }
});

// PUBLIC: GET /api/qr-order/track/:id - Customer live order status
router.get('/track/:id', async (req, res) => {
  try {
    await ensureQrOrdersTable();
    const { id } = req.params;
    const { cid } = req.query;

    const params = [id];
    let query = `
      SELECT id, company_id, queue_number, customer_name, customer_note,
             items, subtotal, total, status, created_at, updated_at
      FROM qr_self_orders
      WHERE id = $1
    `;
    if (cid) {
      query += ' AND company_id = $2';
      params.push(cid);
    }

    const result = await pool.query(query, params);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }

    res.json({ success: true, order: result.rows[0] });
  } catch (error) {
    console.error('QR track error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch order status' });
  }
});

// PROTECTED (POS): GET /api/qr-order/held - Active QR orders for POS Hold/Recall & Ringing
router.get('/held', verifyToken, async (req, res) => {
  try {
    await ensureQrOrdersTable();
    const result = await pool.query(
      `SELECT id, company_id, queue_number, customer_name, customer_note,
              items, subtotal, total, status, pos_order_id, created_at, updated_at
       FROM qr_self_orders
       WHERE company_id = $1 AND status IN ('held', 'recalled', 'preparing', 'ready')
       ORDER BY created_at ASC`,
      [req.company_id]
    );
    res.json({ success: true, orders: result.rows });
  } catch (error) {
    console.error('QR held list error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch QR held orders' });
  }
});

// PROTECTED (POS): PATCH /api/qr-order/:id/status - Recall / Preparing / Ready (Ring) / Completed / Cancelled
router.patch('/:id/status', verifyToken, async (req, res) => {
  try {
    await ensureQrOrdersTable();
    const { id } = req.params;
    const { status, pos_order_id } = req.body;
    const allowed = ['held', 'recalled', 'preparing', 'ready', 'completed', 'cancelled'];

    if (!allowed.includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status' });
    }

    const result = await pool.query(
      `UPDATE qr_self_orders
       SET status = $1,
           pos_order_id = COALESCE($2, pos_order_id),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3 AND company_id = $4
       RETURNING *`,
      [status, pos_order_id || null, id, req.company_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'QR order not found' });
    }

    res.json({ success: true, order: result.rows[0] });
  } catch (error) {
    console.error('QR status update error:', error);
    res.status(500).json({ success: false, error: 'Failed to update QR order status' });
  }
});

export default router;

