import express from 'express';
import nodemailer from 'nodemailer';
import pool from '../config/database.js';
import { parseCsvLine } from '../utils/csvParser.js';

const router = express.Router();

let customerSchemaEnsured = false;
async function ensureCustomerLoyaltySchema() {
  if (customerSchemaEnsured) return;
  try {
    await pool.query(`
      ALTER TABLE customers
        ADD COLUMN IF NOT EXISTS loyalty_card_number VARCHAR(64),
        ADD COLUMN IF NOT EXISTS card_status VARCHAR(20) DEFAULT 'active',
        ADD COLUMN IF NOT EXISTS birthdate DATE,
        ADD COLUMN IF NOT EXISTS notes TEXT,
        ADD COLUMN IF NOT EXISTS lifetime_points INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS lifetime_spend NUMERIC(12,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS visit_count INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS last_visit_at TIMESTAMP
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS loyalty_transactions (
        id SERIAL PRIMARY KEY,
        company_id UUID,
        customer_id INTEGER NOT NULL,
        order_id INTEGER,
        transaction_type VARCHAR(30) NOT NULL,
        points INTEGER NOT NULL,
        balance_after INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_by VARCHAR(100) DEFAULT 'POS',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    customerSchemaEnsured = true;
  } catch (err) {
    console.warn('Warning ensuring customer loyalty schema:', err.message);
  }
}

const CUSTOMER_FIELDS = `
  id, name, email, phone, address, city, barangay,
  credit_balance, credit_limit, loyalty_points, loyalty_tier, loyalty_discount,
  COALESCE(NULLIF(loyalty_card_number, ''), 'LC-' || LPAD(id::text, 6, '0')) AS loyalty_card_number,
  COALESCE(card_status, 'active') AS card_status,
  birthdate, notes,
  COALESCE(lifetime_points, loyalty_points, 0) AS lifetime_points,
  COALESCE(lifetime_spend, 0) AS lifetime_spend,
  COALESCE(visit_count, 0) AS visit_count,
  last_visit_at,
  created_at
`;

async function computeTierAndDiscount(db, companyId, totalPoints) {
  const settingsRes = await db.query(
    `SELECT key, value FROM system_settings WHERE company_id::text = $1::text AND key LIKE 'loyalty_%'`,
    [String(companyId || '')]
  );
  const settings = {};
  settingsRes.rows.forEach((r) => { settings[r.key] = r.value; });

  const silverThreshold = parseInt(settings.loyalty_silver_threshold, 10) || 100;
  const silverDiscount = parseFloat(settings.loyalty_silver_discount) || 5;
  const goldThreshold = parseInt(settings.loyalty_gold_threshold, 10) || 500;
  const goldDiscount = parseFloat(settings.loyalty_gold_discount) || 10;
  const diamondThreshold = parseInt(settings.loyalty_diamond_threshold, 10) || 1000;
  const diamondDiscount = parseFloat(settings.loyalty_diamond_discount) || 15;

  if (totalPoints >= diamondThreshold) return { tier: 'Diamond', discount: diamondDiscount };
  if (totalPoints >= goldThreshold) return { tier: 'Gold', discount: goldDiscount };
  if (totalPoints >= silverThreshold) return { tier: 'Silver', discount: silverDiscount };
  return { tier: 'Bronze', discount: 0 };
}

// GET all customers (with credit & loyalty card info)
router.get('/', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const { limit = 200, offset = 0, q = '', tier = '' } = req.query;
    const params = [req.company_id];
    let whereExtra = '';

    if (q && q.trim()) {
      params.push(`%${q.trim()}%`);
      whereExtra += ` AND (name ILIKE $${params.length} OR phone ILIKE $${params.length} OR email ILIKE $${params.length} OR COALESCE(NULLIF(loyalty_card_number, ''), 'LC-' || LPAD(id::text, 6, '0')) ILIKE $${params.length})`;
    }
    if (tier && tier.trim() && tier.toLowerCase() !== 'all') {
      params.push(tier.trim());
      whereExtra += ` AND LOWER(COALESCE(loyalty_tier, 'bronze')) = LOWER($${params.length})`;
    }

    params.push(limit, offset);
    const result = await pool.query(
      `SELECT ${CUSTOMER_FIELDS}
       FROM customers 
       WHERE (company_id::text = $1::text OR company_id::text = '562b9f65-608f-455f-8340-ba9a2811b936')
       ${whereExtra}
       ORDER BY name ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ success: true, customers: result.rows });
  } catch (error) {
    console.error('Error fetching customers:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch customers' });
  }
});

// POST register new customer
router.post('/register', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const {
      name, phone, pin, email, address, city, barangay,
      loyalty_card_number, birthdate, notes, credit_limit,
      company_id: bodyCompanyId
    } = req.body;
    
    // Determine company context
    const company_id = req.company_id || bodyCompanyId || '00000000-0000-0000-0000-000000000000';

    // Validate required fields
    if (!name || !phone || !pin) {
      return res.status(400).json({ success: false, error: 'Name, phone, and PIN are required' });
    }

    // Validate PIN (4-6 digits)
    if (!/^\d{4,6}$/.test(pin)) {
      return res.status(400).json({ success: false, error: 'PIN must be 4-6 digits' });
    }

    // Check if phone already exists in this company context
    const existing = await pool.query(
      'SELECT id FROM customers WHERE phone = $1 AND (company_id::text = $2::text OR company_id::text = \'562b9f65-608f-455f-8340-ba9a2811b936\')',
      [phone, company_id]
    );

    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, error: 'Phone number already registered' });
    }

    const cleanCard = loyalty_card_number ? loyalty_card_number.trim() : null;
    if (cleanCard) {
      const dupCard = await pool.query(
        'SELECT id FROM customers WHERE loyalty_card_number = $1 AND company_id::text = $2::text',
        [cleanCard, String(company_id)]
      );
      if (dupCard.rows.length > 0) {
        return res.status(400).json({ success: false, error: 'Loyalty card number already assigned to another member' });
      }
    }

    const parsedLimit = credit_limit !== undefined && credit_limit !== '' && !isNaN(Number(credit_limit))
      ? Number(credit_limit)
      : 0;

    const insertRes = await pool.query(
      `INSERT INTO customers (name, phone, pin, email, address, city, barangay, loyalty_card_number, birthdate, notes, credit_limit, loyalty_tier, card_status, company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Bronze', 'active', $12)
       RETURNING id`,
      [
        name.trim(), phone.trim(), pin, email || null, address || null,
        city || null, barangay || null, cleanCard, birthdate || null,
        notes || null, parsedLimit, company_id
      ]
    );

    const newId = insertRes.rows[0].id;
    if (!cleanCard) {
      const generatedCard = `LC-${String(newId).padStart(6, '0')}`;
      await pool.query('UPDATE customers SET loyalty_card_number = $1 WHERE id = $2', [generatedCard, newId]);
    }

    const finalRes = await pool.query(`SELECT ${CUSTOMER_FIELDS}, company_id FROM customers WHERE id = $1`, [newId]);

    res.status(201).json({ success: true, customer: finalRes.rows[0] });
  } catch (error) {
    console.error('Error registering customer:', error);
    res.status(500).json({ success: false, error: 'Failed to register customer: ' + error.message });
  }
});

// POST login customer
router.post('/login', async (req, res) => {
  try {
    const { phone, pin, company_id: bodyCompanyId } = req.body;
    const company_id = req.company_id || bodyCompanyId || '00000000-0000-0000-0000-000000000000';

    if (!phone || !pin) {
      return res.status(400).json({ success: false, error: 'Phone and PIN are required' });
    }

    const result = await pool.query(
      `SELECT id, name, phone, email, address, city, barangay, credit_balance, credit_limit, loyalty_points, loyalty_discount, loyalty_tier
       FROM customers 
       WHERE phone = $1 AND pin = $2 AND (company_id::text = $3::text OR company_id::text = '562b9f65-608f-455f-8340-ba9a2811b936')`,
      [phone, pin, company_id]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, error: 'Invalid phone or PIN' });
    }

    res.json({ success: true, customer: result.rows[0] });
  } catch (error) {
    console.error('Error logging in customer:', error);
    res.status(500).json({ success: false, error: 'Failed to login' });
  }
});

// GET search customers (for POS & Loyalty Card lookup)
router.get('/search', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const { query } = req.query;
    if (!query) return res.json({ success: true, customers: [] });

    const searchQuery = `%${query}%`;
    const result = await pool.query(
      `SELECT ${CUSTOMER_FIELDS}
       FROM customers 
       WHERE (phone ILIKE $1 OR name ILIKE $1 OR COALESCE(NULLIF(loyalty_card_number, ''), 'LC-' || LPAD(id::text, 6, '0')) ILIKE $1)
         AND company_id = $2
       LIMIT 10`,
      [searchQuery, req.company_id]
    );

    res.json({ success: true, customers: result.rows });
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ success: false, error: 'Search failed' });
  }
});

// GET customer by phone (legacy support)
router.get('/phone/:phone', async (req, res) => {
  try {
    const { phone } = req.params;
    const result = await pool.query(
      `SELECT id, name, phone, email, credit_balance, credit_limit, loyalty_points, loyalty_discount, loyalty_tier
       FROM customers WHERE phone = $1 AND company_id = $2`,
      [phone, req.company_id]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Not found' });
    res.json({ success: true, customer: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// GET single customer with order history and ledger
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const customerResult = await pool.query(
      `SELECT id, name, phone, email, address, city, barangay, credit_balance, credit_limit, loyalty_points, loyalty_discount, loyalty_tier, created_at
       FROM customers WHERE id = $1 AND company_id = $2`,
      [id, req.company_id]
    );

    if (customerResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }

    res.json({ success: true, customer: customerResult.rows[0] });
  } catch (error) {
    console.error('Error fetching customer:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch customer' });
  }
});

// GET customer order history
router.get('/:id/orders', async (req, res) => {
  try {
    const { id } = req.params;
    const { limit = 20, offset = 0 } = req.query;

    const ordersResult = await pool.query(
      `SELECT o.*,
              json_agg(json_build_object(
                'product_name', oi.product_name,
                'size_name', oi.size_name,
                'quantity', oi.quantity,
                'unit_price', oi.unit_price,
                'subtotal', oi.subtotal
              )) as items
       FROM orders o
       LEFT JOIN order_items oi ON o.id = oi.order_id AND o.company_id = oi.company_id
       WHERE o.customer_id = $1 AND o.company_id = $2
       GROUP BY o.id
       ORDER BY o.created_at DESC
       LIMIT $3 OFFSET $4`,
      [id, req.company_id, limit, offset]
    );

    res.json({ success: true, orders: ordersResult.rows });
  } catch (error) {
    console.error('Error fetching customer orders:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch orders' });
  }
});

// GET customer ledger (credit transactions)
router.get('/:id/ledger', async (req, res) => {
  try {
    const { id } = req.params;
    const { limit = 50, offset = 0 } = req.query;

    const ledgerResult = await pool.query(
      `SELECT cl.*, o.order_number
       FROM customer_ledger cl
       LEFT JOIN orders o ON cl.order_id = o.id AND cl.company_id = o.company_id
       WHERE cl.customer_id = $1 AND cl.company_id = $2
       ORDER BY cl.created_at DESC
       LIMIT $3 OFFSET $4`,
      [id, req.company_id, limit, offset]
    );

    res.json({ success: true, ledger: ledgerResult.rows });
  } catch (error) {
    console.error('Error fetching customer ledger:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch ledger' });
  }
});

// POST add payment to customer account
router.post('/:id/payment', async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { amount, notes, created_by } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ success: false, error: 'Valid payment amount is required' });
    }

    await client.query('BEGIN');

    // Get current balance
    const customerResult = await client.query(
      'SELECT credit_balance FROM customers WHERE id = $1 FOR UPDATE',
      [id]
    );

    if (customerResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }

    const currentBalance = parseFloat(customerResult.rows[0].credit_balance);
    const newBalance = currentBalance - amount;

    // Update customer balance
    await client.query(
      'UPDATE customers SET credit_balance = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND company_id = $3',
      [newBalance, id, req.company_id]
    );

    // Record in ledger
    await client.query(
      `INSERT INTO customer_ledger (customer_id, transaction_type, amount, balance_after, notes, created_by, company_id)
       VALUES ($1, 'payment', $2, $3, $4, $5, $6)`,
      [id, -amount, newBalance, notes || 'Payment received', created_by || 'POS', req.company_id]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Payment recorded',
      new_balance: newBalance
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error recording payment:', error);
    res.status(500).json({ success: false, error: 'Failed to record payment' });
  } finally {
    client.release();
  }
});

// POST send digital loyalty card via email (uses store SMTP settings)
router.post('/:id/send-card', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const { id } = req.params;
    const { email: overrideEmail, cardDataUrl } = req.body;

    const custRes = await pool.query(
      `SELECT ${CUSTOMER_FIELDS} FROM customers WHERE id = $1 AND company_id = $2`,
      [id, req.company_id]
    );
    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }
    const cust = custRes.rows[0];
    const targetEmail = (overrideEmail || cust.email || '').trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      return res.status(400).json({ success: false, error: 'Please provide a valid recipient email address.' });
    }

    // Save email to customer record if they didn't have one yet
    if (!cust.email && targetEmail) {
      await pool.query('UPDATE customers SET email = $1 WHERE id = $2', [targetEmail, id]).catch(() => {});
    }

    const settingsRes = await pool.query(
      'SELECT key, value FROM system_settings WHERE company_id = $1',
      [req.company_id]
    );
    const s = {};
    settingsRes.rows.forEach((r) => { s[r.key] = r.value; });

    if (!s.smtp_host || !s.smtp_user || !s.smtp_pass) {
      return res.status(400).json({
        success: false,
        error: 'SMTP email is not configured. Please set SMTP Host, User, and Password in Settings → System Config.'
      });
    }

    const transporter = nodemailer.createTransport({
      host: s.smtp_host,
      port: parseInt(s.smtp_port, 10) || 587,
      secure: parseInt(s.smtp_port, 10) === 465,
      auth: { user: s.smtp_user, pass: s.smtp_pass },
    });

    const storeName = s.business_name || s.store_name || 'Our Store';
    const cardNo = cust.loyalty_card_number || `LC-${String(cust.id).padStart(6, '0')}`;
    const attachments = [];
    if (cardDataUrl && typeof cardDataUrl === 'string' && cardDataUrl.startsWith('data:image/png;base64,')) {
      const base64Data = cardDataUrl.replace(/^data:image\/png;base64,/, '');
      attachments.push({
        filename: `loyalty-card-${cardNo}.png`,
        content: Buffer.from(base64Data, 'base64'),
        cid: 'loyaltycard'
      });
    }

    await transporter.sendMail({
      from: s.smtp_from || s.smtp_user,
      to: targetEmail,
      subject: `${storeName} — Your Digital Loyalty Card (${cardNo})`,
      html: `
        <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a">
          <h2 style="margin:0 0 8px">${storeName} Membership</h2>
          <p style="margin:0 0 16px;color:#475569;font-size:14px">Hi <strong>${cust.name}</strong>, here is your official Digital Loyalty Card. Present the QR code or Card # at the counter to earn points and member perks.</p>
          ${attachments.length ? `<div style="margin:16px 0"><img src="cid:loyaltycard" alt="Digital Loyalty Card" style="width:100%;max-width:440px;border-radius:14px;display:block" /></div>` : ''}
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;font-size:13px">
            <div><strong>Card Number:</strong> <span style="font-family:monospace">${cardNo}</span></div>
            <div><strong>Tier:</strong> ${cust.loyalty_tier || 'Bronze'}</div>
            <div><strong>Current Points:</strong> ${cust.loyalty_points || 0} pts</div>
          </div>
        </div>
      `,
      attachments
    });

    res.json({ success: true, message: `Loyalty card sent to ${targetEmail}` });
  } catch (error) {
    console.error('Error sending loyalty card email:', error);
    res.status(500).json({ success: false, error: 'Failed to send email: ' + error.message });
  }
});

// POST add credit adjustment
router.post('/:id/adjustment', async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { amount, notes, created_by } = req.body;

    if (amount === undefined || amount === null) {
      return res.status(400).json({ success: false, error: 'Amount is required' });
    }

    await client.query('BEGIN');

    // Get current balance
    const customerResult = await client.query(
      'SELECT credit_balance FROM customers WHERE id = $1 AND company_id = $2 FOR UPDATE',
      [id, req.company_id]
    );

    if (customerResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }

    const currentBalance = parseFloat(customerResult.rows[0].credit_balance);
    const newBalance = currentBalance + parseFloat(amount);

    await client.query(
      'UPDATE customers SET credit_balance = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND company_id = $3',
      [newBalance, id, req.company_id]
    );

    // Record in ledger
    await client.query(
      `INSERT INTO customer_ledger (customer_id, transaction_type, amount, balance_after, notes, created_by, company_id)
       VALUES ($1, 'adjustment', $2, $3, $4, $5, $6)`,
      [id, amount, newBalance, notes || 'Balance adjustment', created_by || 'Admin', req.company_id]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Adjustment recorded',
      new_balance: newBalance
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error recording adjustment:', error);
    res.status(500).json({ success: false, error: 'Failed to record adjustment' });
  } finally {
    client.release();
  }
});

// POST send digital loyalty card via email (uses store SMTP settings)
router.post('/:id/send-card', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const { id } = req.params;
    const { email: overrideEmail, cardDataUrl } = req.body;

    const custRes = await pool.query(
      `SELECT ${CUSTOMER_FIELDS} FROM customers WHERE id = $1 AND company_id = $2`,
      [id, req.company_id]
    );
    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }
    const cust = custRes.rows[0];
    const targetEmail = (overrideEmail || cust.email || '').trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      return res.status(400).json({ success: false, error: 'Please provide a valid recipient email address.' });
    }

    // Save email to customer record if they didn't have one yet
    if (!cust.email && targetEmail) {
      await pool.query('UPDATE customers SET email = $1 WHERE id = $2', [targetEmail, id]).catch(() => {});
    }

    const settingsRes = await pool.query(
      'SELECT key, value FROM system_settings WHERE company_id = $1',
      [req.company_id]
    );
    const s = {};
    settingsRes.rows.forEach((r) => { s[r.key] = r.value; });

    if (!s.smtp_host || !s.smtp_user || !s.smtp_pass) {
      return res.status(400).json({
        success: false,
        error: 'SMTP email is not configured. Please set SMTP Host, User, and Password in Settings → System Config.'
      });
    }

    const transporter = nodemailer.createTransport({
      host: s.smtp_host,
      port: parseInt(s.smtp_port, 10) || 587,
      secure: parseInt(s.smtp_port, 10) === 465,
      auth: { user: s.smtp_user, pass: s.smtp_pass },
    });

    const storeName = s.business_name || s.store_name || 'Our Store';
    const cardNo = cust.loyalty_card_number || `LC-${String(cust.id).padStart(6, '0')}`;
    const attachments = [];
    if (cardDataUrl && typeof cardDataUrl === 'string' && cardDataUrl.startsWith('data:image/png;base64,')) {
      const base64Data = cardDataUrl.replace(/^data:image\/png;base64,/, '');
      attachments.push({
        filename: `loyalty-card-${cardNo}.png`,
        content: Buffer.from(base64Data, 'base64'),
        cid: 'loyaltycard'
      });
    }

    await transporter.sendMail({
      from: s.smtp_from || s.smtp_user,
      to: targetEmail,
      subject: `${storeName} — Your Digital Loyalty Card (${cardNo})`,
      html: `
        <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a">
          <h2 style="margin:0 0 8px">${storeName} Membership</h2>
          <p style="margin:0 0 16px;color:#475569;font-size:14px">Hi <strong>${cust.name}</strong>, here is your official Digital Loyalty Card. Present the QR code or Card # at the counter to earn points and member perks.</p>
          ${attachments.length ? `<div style="margin:16px 0"><img src="cid:loyaltycard" alt="Digital Loyalty Card" style="width:100%;max-width:440px;border-radius:14px;display:block" /></div>` : ''}
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;font-size:13px">
            <div><strong>Card Number:</strong> <span style="font-family:monospace">${cardNo}</span></div>
            <div><strong>Tier:</strong> ${cust.loyalty_tier || 'Bronze'}</div>
            <div><strong>Current Points:</strong> ${cust.loyalty_points || 0} pts</div>
          </div>
        </div>
      `,
      attachments
    });

    res.json({ success: true, message: `Loyalty card sent to ${targetEmail}` });
  } catch (error) {
    console.error('Error sending loyalty card email:', error);
    res.status(500).json({ success: false, error: 'Failed to send email: ' + error.message });
  }
});

// POST create customer (legacy, now uses register)
router.post('/', async (req, res) => {
  try {
    const { name, email, phone, pin, address, city, barangay, player_id } = req.body;

    // Check if customer already exists by phone
    if (phone) {
      const existing = await pool.query(
        'SELECT * FROM customers WHERE phone = $1 AND company_id = $2',
        [phone, req.company_id]
      );

      if (existing.rows.length > 0) {
        // Update existing customer
        const result = await pool.query(
          `UPDATE customers SET name = $1, email = $2, address = $3, city = $4, barangay = $5,
           player_id = $6, updated_at = CURRENT_TIMESTAMP
           WHERE phone = $7 AND company_id = $8 RETURNING id, name, phone, email, credit_balance, credit_limit, loyalty_points, loyalty_discount, loyalty_tier`,
          [name, email, address, city, barangay, player_id, phone, req.company_id]
        );
        return res.json({ success: true, customer: result.rows[0], updated: true });
      }
    }

    const result = await pool.query(
      `INSERT INTO customers (name, email, phone, pin, address, city, barangay, player_id, company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, name, phone, email, credit_balance, credit_limit, loyalty_points, loyalty_discount, loyalty_tier`,
      [name, email, phone, pin || '0000', address, city, barangay, player_id, req.company_id]
    );

    res.status(201).json({ success: true, customer: result.rows[0] });
  } catch (error) {
    console.error('Error creating customer:', error);
    res.status(500).json({ success: false, error: 'Failed to create customer' });
  }
});

// PUT update customer
router.put('/:id', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const { id } = req.params;
    const {
      name, email, phone, address, city, barangay, credit_limit, player_id,
      loyalty_points, loyalty_discount, loyalty_tier,
      loyalty_card_number, card_status, birthdate, notes
    } = req.body;

    const cleanCard = loyalty_card_number ? loyalty_card_number.trim() : null;
    if (cleanCard) {
      const dupCard = await pool.query(
        'SELECT id FROM customers WHERE loyalty_card_number = $1 AND id != $2 AND company_id::text = $3::text',
        [cleanCard, id, String(req.company_id)]
      );
      if (dupCard.rows.length > 0) {
        return res.status(400).json({ success: false, error: 'Loyalty card number already assigned to another member' });
      }
    }

    const result = await pool.query(
      `UPDATE customers SET name = $1, email = $2, phone = $3, address = $4, city = $5,
       barangay = $6, credit_limit = COALESCE($7, credit_limit), player_id = $8,
       loyalty_points = COALESCE($9, loyalty_points),
       loyalty_discount = COALESCE($10, loyalty_discount),
       loyalty_tier = COALESCE($11, loyalty_tier),
       loyalty_card_number = COALESCE($12, loyalty_card_number),
       card_status = COALESCE($13, card_status),
       birthdate = COALESCE($14, birthdate),
       notes = COALESCE($15, notes),
       updated_at = CURRENT_TIMESTAMP
       WHERE id = $16 AND company_id = $17 RETURNING ${CUSTOMER_FIELDS}`,
      [
        name, email, phone, address, city, barangay, credit_limit, player_id,
        loyalty_points, loyalty_discount, loyalty_tier,
        cleanCard, card_status || null, birthdate || null, notes ?? null,
        id, req.company_id
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }

    res.json({ success: true, customer: result.rows[0] });
  } catch (error) {
    console.error('Error updating customer:', error);
    res.status(500).json({ success: false, error: 'Failed to update customer' });
  }
});

// GET loyalty points transaction history
router.get('/:id/loyalty-history', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const { id } = req.params;
    const result = await pool.query(
      `SELECT id, transaction_type, points, balance_after, notes, created_by, created_at
       FROM loyalty_transactions
       WHERE customer_id = $1 AND (company_id IS NULL OR company_id::text = $2::text)
       ORDER BY created_at DESC
       LIMIT 50`,
      [id, String(req.company_id)]
    );
    res.json({ success: true, transactions: result.rows });
  } catch (error) {
    console.error('Error fetching loyalty history:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch loyalty history' });
  }
});

// POST earn / redeem / bonus / adjust loyalty points
router.post('/:id/loyalty', async (req, res) => {
  const client = await pool.connect();
  try {
    await ensureCustomerLoyaltySchema();
    const { id } = req.params;
    const { type = 'adjust', points, notes = '' } = req.body;
    const pts = parseInt(points, 10);

    if (isNaN(pts) || pts === 0) {
      return res.status(400).json({ success: false, error: 'Valid non-zero points required' });
    }

    await client.query('BEGIN');
    const custRes = await client.query(
      'SELECT id, loyalty_points, lifetime_points FROM customers WHERE id = $1 AND company_id = $2 FOR UPDATE',
      [id, req.company_id]
    );
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }

    const currentPts = Number(custRes.rows[0].loyalty_points || 0);
    const delta = type === 'redeem' ? -Math.abs(pts) : (type === 'earn' || type === 'bonus' ? Math.abs(pts) : pts);
    const nextPts = currentPts + delta;

    if (nextPts < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'Insufficient loyalty points balance' });
    }

    const lifetimeBase = Number(custRes.rows[0].lifetime_points || currentPts);
    const nextLifetime = delta > 0 ? lifetimeBase + delta : lifetimeBase;
    const { tier, discount } = await computeTierAndDiscount(client, req.company_id, nextLifetime);

    const updatedRes = await client.query(
      `UPDATE customers
       SET loyalty_points = $1,
           lifetime_points = $2,
           loyalty_tier = $3,
           loyalty_discount = $4,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5 AND company_id = $6
       RETURNING ${CUSTOMER_FIELDS}`,
      [nextPts, nextLifetime, tier, discount, id, req.company_id]
    );

    await client.query(
      `INSERT INTO loyalty_transactions (company_id, customer_id, transaction_type, points, balance_after, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        req.company_id, id, type, delta, nextPts,
        notes.trim() || `${type.toUpperCase()} ${Math.abs(delta)} pts`,
        req.user?.name || 'Admin'
      ]
    );

    await client.query('COMMIT');
    res.json({ success: true, customer: updatedRes.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error updating loyalty points:', error);
    res.status(500).json({ success: false, error: 'Failed to update loyalty points' });
  } finally {
    client.release();
  }
});

// POST send digital loyalty card via email (uses store SMTP settings)
router.post('/:id/send-card', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const { id } = req.params;
    const { email: overrideEmail, cardDataUrl } = req.body;

    const custRes = await pool.query(
      `SELECT ${CUSTOMER_FIELDS} FROM customers WHERE id = $1 AND company_id = $2`,
      [id, req.company_id]
    );
    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }
    const cust = custRes.rows[0];
    const targetEmail = (overrideEmail || cust.email || '').trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      return res.status(400).json({ success: false, error: 'Please provide a valid recipient email address.' });
    }

    // Save email to customer record if they didn't have one yet
    if (!cust.email && targetEmail) {
      await pool.query('UPDATE customers SET email = $1 WHERE id = $2', [targetEmail, id]).catch(() => {});
    }

    const settingsRes = await pool.query(
      'SELECT key, value FROM system_settings WHERE company_id = $1',
      [req.company_id]
    );
    const s = {};
    settingsRes.rows.forEach((r) => { s[r.key] = r.value; });

    if (!s.smtp_host || !s.smtp_user || !s.smtp_pass) {
      return res.status(400).json({
        success: false,
        error: 'SMTP email is not configured. Please set SMTP Host, User, and Password in Settings → System Config.'
      });
    }

    const transporter = nodemailer.createTransport({
      host: s.smtp_host,
      port: parseInt(s.smtp_port, 10) || 587,
      secure: parseInt(s.smtp_port, 10) === 465,
      auth: { user: s.smtp_user, pass: s.smtp_pass },
    });

    const storeName = s.business_name || s.store_name || 'Our Store';
    const cardNo = cust.loyalty_card_number || `LC-${String(cust.id).padStart(6, '0')}`;
    const attachments = [];
    if (cardDataUrl && typeof cardDataUrl === 'string' && cardDataUrl.startsWith('data:image/png;base64,')) {
      const base64Data = cardDataUrl.replace(/^data:image\/png;base64,/, '');
      attachments.push({
        filename: `loyalty-card-${cardNo}.png`,
        content: Buffer.from(base64Data, 'base64'),
        cid: 'loyaltycard'
      });
    }

    await transporter.sendMail({
      from: s.smtp_from || s.smtp_user,
      to: targetEmail,
      subject: `${storeName} — Your Digital Loyalty Card (${cardNo})`,
      html: `
        <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a">
          <h2 style="margin:0 0 8px">${storeName} Membership</h2>
          <p style="margin:0 0 16px;color:#475569;font-size:14px">Hi <strong>${cust.name}</strong>, here is your official Digital Loyalty Card. Present the QR code or Card # at the counter to earn points and member perks.</p>
          ${attachments.length ? `<div style="margin:16px 0"><img src="cid:loyaltycard" alt="Digital Loyalty Card" style="width:100%;max-width:440px;border-radius:14px;display:block" /></div>` : ''}
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;font-size:13px">
            <div><strong>Card Number:</strong> <span style="font-family:monospace">${cardNo}</span></div>
            <div><strong>Tier:</strong> ${cust.loyalty_tier || 'Bronze'}</div>
            <div><strong>Current Points:</strong> ${cust.loyalty_points || 0} pts</div>
          </div>
        </div>
      `,
      attachments
    });

    res.json({ success: true, message: `Loyalty card sent to ${targetEmail}` });
  } catch (error) {
    console.error('Error sending loyalty card email:', error);
    res.status(500).json({ success: false, error: 'Failed to send email: ' + error.message });
  }
});

// PUT update customer PIN
router.put('/:id/pin', async (req, res) => {
  try {
    const { id } = req.params;
    const { old_pin, new_pin } = req.body;

    if (!/^\d{4,6}$/.test(new_pin)) {
      return res.status(400).json({ success: false, error: 'PIN must be 4-6 digits' });
    }

    // Verify old PIN
    const customer = await pool.query(
      'SELECT pin FROM customers WHERE id = $1 AND company_id = $2',
      [id, req.company_id]
    );

    if (customer.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }

    if (customer.rows[0].pin !== old_pin) {
      return res.status(401).json({ success: false, error: 'Incorrect current PIN' });
    }

    await pool.query(
      'UPDATE customers SET pin = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND company_id = $3',
      [new_pin, id, req.company_id]
    );

    res.json({ success: true, message: 'PIN updated successfully' });
  } catch (error) {
    console.error('Error updating PIN:', error);
    res.status(500).json({ success: false, error: 'Failed to update PIN' });
  }
});

// POST bulk import customers via CSV (Migration Tools)
router.post('/bulk', async (req, res) => {
  const client = await pool.connect();
  try {
    const { csv } = req.body;
    if (!csv || typeof csv !== 'string') {
      return res.status(400).json({ success: false, error: 'CSV content is required' });
    }

    const lines = csv.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length <= 1) {
      return res.status(400).json({ success: false, error: 'No data rows found in CSV' });
    }

    const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase().trim().replace(/^\uFEFF/, ''));
    const nameIdx = headers.findIndex(h => h === 'name' || h === 'customer name' || h === 'full name');
    const phoneIdx = headers.findIndex(h => h === 'phone' || h === 'mobile' || h === 'contact');
    const emailIdx = headers.findIndex(h => h === 'email' || h === 'email address');
    const addressIdx = headers.findIndex(h => h === 'address');

    if (nameIdx === -1) {
      return res.status(400).json({ success: false, error: 'CSV must contain a "Name" header' });
    }

    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const parts = parseCsvLine(lines[i]);
      const name = (parts[nameIdx] || '').trim();
      if (!name) continue;
      rows.push({
        name,
        phone: phoneIdx !== -1 ? ((parts[phoneIdx] || '').trim() || null) : null,
        email: emailIdx !== -1 ? ((parts[emailIdx] || '').trim() || null) : null,
        address: addressIdx !== -1 ? ((parts[addressIdx] || '').trim() || null) : null,
      });
    }

    if (rows.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid customer rows found in CSV' });
    }

    await client.query('BEGIN');
    let imported = 0;
    for (const r of rows) {
      let existing = null;
      if (r.phone) {
        const q = await client.query(
          'SELECT id FROM customers WHERE phone = $1 AND company_id::text = $2::text LIMIT 1',
          [r.phone, req.company_id]
        );
        if (q.rows.length > 0) existing = q.rows[0].id;
      }
      if (!existing) {
        const q = await client.query(
          'SELECT id FROM customers WHERE LOWER(name) = LOWER($1) AND company_id::text = $2::text LIMIT 1',
          [r.name, req.company_id]
        );
        if (q.rows.length > 0) existing = q.rows[0].id;
      }

      if (existing) {
        await client.query(
          `UPDATE customers
           SET name = $1, phone = COALESCE($2, phone), email = COALESCE($3, email), address = COALESCE($4, address)
           WHERE id = $5 AND company_id::text = $6::text`,
          [r.name, r.phone, r.email, r.address, existing, req.company_id]
        );
      } else {
        await client.query(
          `INSERT INTO customers (name, phone, email, address, company_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [r.name, r.phone, r.email, r.address, req.company_id]
        );
      }
      imported += 1;
    }

    await client.query('COMMIT');
    res.json({ success: true, imported, message: `Imported ${imported} customer(s).` });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error bulk importing customers:', error);
    res.status(500).json({ success: false, error: 'Failed to import customers: ' + error.message });
  } finally {
    client.release();
  }
});

// POST send digital loyalty card via email (uses store SMTP settings)
router.post('/:id/send-card', async (req, res) => {
  try {
    await ensureCustomerLoyaltySchema();
    const { id } = req.params;
    const { email: overrideEmail, cardDataUrl } = req.body;

    const custRes = await pool.query(
      `SELECT ${CUSTOMER_FIELDS} FROM customers WHERE id = $1 AND company_id = $2`,
      [id, req.company_id]
    );
    if (custRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }
    const cust = custRes.rows[0];
    const targetEmail = (overrideEmail || cust.email || '').trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      return res.status(400).json({ success: false, error: 'Please provide a valid recipient email address.' });
    }

    // Save email to customer record if they didn't have one yet
    if (!cust.email && targetEmail) {
      await pool.query('UPDATE customers SET email = $1 WHERE id = $2', [targetEmail, id]).catch(() => {});
    }

    const settingsRes = await pool.query(
      'SELECT key, value FROM system_settings WHERE company_id = $1',
      [req.company_id]
    );
    const s = {};
    settingsRes.rows.forEach((r) => { s[r.key] = r.value; });

    if (!s.smtp_host || !s.smtp_user || !s.smtp_pass) {
      return res.status(400).json({
        success: false,
        error: 'SMTP email is not configured. Please set SMTP Host, User, and Password in Settings → System Config.'
      });
    }

    const transporter = nodemailer.createTransport({
      host: s.smtp_host,
      port: parseInt(s.smtp_port, 10) || 587,
      secure: parseInt(s.smtp_port, 10) === 465,
      auth: { user: s.smtp_user, pass: s.smtp_pass },
    });

    const storeName = s.business_name || s.store_name || 'Our Store';
    const cardNo = cust.loyalty_card_number || `LC-${String(cust.id).padStart(6, '0')}`;
    const attachments = [];
    if (cardDataUrl && typeof cardDataUrl === 'string' && cardDataUrl.startsWith('data:image/png;base64,')) {
      const base64Data = cardDataUrl.replace(/^data:image\/png;base64,/, '');
      attachments.push({
        filename: `loyalty-card-${cardNo}.png`,
        content: Buffer.from(base64Data, 'base64'),
        cid: 'loyaltycard'
      });
    }

    await transporter.sendMail({
      from: s.smtp_from || s.smtp_user,
      to: targetEmail,
      subject: `${storeName} — Your Digital Loyalty Card (${cardNo})`,
      html: `
        <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a">
          <h2 style="margin:0 0 8px">${storeName} Membership</h2>
          <p style="margin:0 0 16px;color:#475569;font-size:14px">Hi <strong>${cust.name}</strong>, here is your official Digital Loyalty Card. Present the QR code or Card # at the counter to earn points and member perks.</p>
          ${attachments.length ? `<div style="margin:16px 0"><img src="cid:loyaltycard" alt="Digital Loyalty Card" style="width:100%;max-width:440px;border-radius:14px;display:block" /></div>` : ''}
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;font-size:13px">
            <div><strong>Card Number:</strong> <span style="font-family:monospace">${cardNo}</span></div>
            <div><strong>Tier:</strong> ${cust.loyalty_tier || 'Bronze'}</div>
            <div><strong>Current Points:</strong> ${cust.loyalty_points || 0} pts</div>
          </div>
        </div>
      `,
      attachments
    });

    res.json({ success: true, message: `Loyalty card sent to ${targetEmail}` });
  } catch (error) {
    console.error('Error sending loyalty card email:', error);
    res.status(500).json({ success: false, error: 'Failed to send email: ' + error.message });
  }
});

export default router;
