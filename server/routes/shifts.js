 import express from 'express';
import pool from '../config/database.js';
import jwt from 'jsonwebtoken';
import { verifyToken } from './auth.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

let _expensesTableReady = false;
async function ensureExpensesTable() {
  if (_expensesTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_drawer_expenses (
      id SERIAL PRIMARY KEY,
      company_id UUID NOT NULL,
      shift_id INTEGER,
      employee_id INTEGER,
      employee_name TEXT,
      category TEXT NOT NULL,
      amount NUMERIC(12,2) NOT NULL,
      remarks TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  _expensesTableReady = true;
}

// GET /api/shifts/expenses
router.get('/expenses', verifyToken, async (req, res) => {
  try {
    await ensureExpensesTable();
    const emp = req.user;
    if (!emp) return res.status(401).json({ success: false, error: 'Not logged in' });

    const shiftRes = await pool.query(
      `SELECT id, employee_id, start_time, opening_cash
       FROM shifts
       WHERE company_id = $1 AND status = 'active'
       ORDER BY (employee_id = $2) DESC, start_time DESC
       LIMIT 1`,
      [req.company_id, emp.id]
    );
    const activeShift = shiftRes.rows[0] || null;

    const { scope } = req.query;
    let expRes;
    if (activeShift && scope !== 'all') {
      expRes = await pool.query(
        `SELECT * FROM cash_drawer_expenses
         WHERE company_id = $1 AND shift_id = $2
         ORDER BY created_at DESC`,
        [req.company_id, activeShift.id]
      );
    } else {
      expRes = await pool.query(
        `SELECT * FROM cash_drawer_expenses
         WHERE company_id = $1
         ORDER BY created_at DESC
         LIMIT 100`,
        [req.company_id]
      );
    }

    const totalAmount = expRes.rows.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
    res.json({
      success: true,
      data: {
        active_shift: activeShift,
        expenses: expRes.rows,
        total_amount: Math.round(totalAmount * 100) / 100,
        count: expRes.rows.length
      }
    });
  } catch (error) {
    console.error('Error fetching cash drawer expenses:', error);
    res.status(500).json({ success: false, error: 'Failed to load expenses' });
  }
});

// POST /api/shifts/expenses
router.post('/expenses', verifyToken, async (req, res) => {
  try {
    await ensureExpensesTable();
    const emp = req.user;
    if (!emp) return res.status(401).json({ success: false, error: 'Not logged in' });

    const { category, amount, remarks } = req.body;
    const cleanCat = String(category || '').trim();
    const numAmount = parseFloat(amount);

    if (!cleanCat) {
      return res.status(400).json({ success: false, error: 'Expense category is required' });
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Expense amount must be greater than 0' });
    }

    const shiftRes = await pool.query(
      `SELECT id FROM shifts
       WHERE company_id = $1 AND status = 'active'
       ORDER BY (employee_id = $2) DESC, start_time DESC
       LIMIT 1`,
      [req.company_id, emp.id]
    );
    const shiftId = shiftRes.rows[0]?.id || null;

    const insertRes = await pool.query(
      `INSERT INTO cash_drawer_expenses
        (company_id, shift_id, employee_id, employee_name, category, amount, remarks)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [req.company_id, shiftId, emp.id, emp.name || emp.username || 'Staff', cleanCat, numAmount, String(remarks || '').trim()]
    );

    res.json({ success: true, data: insertRes.rows[0] });
  } catch (error) {
    console.error('Error saving cash drawer expense:', error);
    res.status(500).json({ success: false, error: 'Failed to record expense' });
  }
});

// DELETE /api/shifts/expenses/:id
router.delete('/expenses/:id', verifyToken, async (req, res) => {
  try {
    await ensureExpensesTable();
    const emp = req.user;
    if (!emp) return res.status(401).json({ success: false, error: 'Not logged in' });

    await pool.query(
      'DELETE FROM cash_drawer_expenses WHERE id = $1 AND company_id = $2',
      [req.params.id, req.company_id]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting cash drawer expense:', error);
    res.status(500).json({ success: false, error: 'Failed to delete expense' });
  }
});

// The custom getEmployee function is no longer needed as we use the global verifyToken middleware 
// which populates req.user and req.company_id automatically.


// POST /api/shifts/start
router.post('/start', verifyToken, async (req, res) => {
  try {
    const emp = req.user;
    if (!emp) return res.status(401).json({ success: false, error: 'Not logged in' });
    
    const { opening_cash, notes, forceNew } = req.body;
    const employeeId = emp.id;

    const existingShift = await pool.query(
      'SELECT * FROM shifts WHERE employee_id = $1 AND status = $2 AND company_id = $3',
      [employeeId, 'active', req.company_id]
    );

    // If there's an existing shift and forceNew is not true, return the existing one
    if (existingShift.rows.length > 0 && !forceNew) {
      return res.status(400).json({
        success: false,
        error: 'You already have an active shift',
        existingShift: existingShift.rows[0],
        requiresAction: true
      });
    }

    // If forceNew and there's an existing shift, close it first
    if (existingShift.rows.length > 0 && forceNew) {
      await pool.query(
        'UPDATE shifts SET status = $1 WHERE employee_id = $2 AND status = $3 AND company_id = $4',
        ['closed', employeeId, 'active', req.company_id]
      );
    }

    const result = await pool.query(
      `INSERT INTO shifts (employee_id, opening_cash, notes, company_id)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [employeeId, opening_cash || 0, notes || null, req.company_id]
    );

    res.status(201).json({
      success: true,
      shift: { ...result.rows[0], employee_name: emp.name }
    });
  } catch (error) {
    console.error('Error starting shift:', error);
    console.error('Error details - employee:', req.user, 'company_id:', req.company_id);
    console.error('Error message:', error.message);
    console.error('Error code:', error.code);
    console.error('Error detail:', error.detail);
    res.status(500).json({ success: false, error: 'Failed to start shift: ' + error.message });
  }
});

// POST /api/shifts/end
router.post('/end', verifyToken, async (req, res) => {
  try {
    const emp = req.user;
    if (!emp) return res.status(401).json({ success: false, error: 'Not logged in' });
    
    const { closing_cash, notes, shift_id } = req.body;
    const employeeId = emp.id;

    console.log('End shift: Looking for active shift for employee:', employeeId, 'Shift ID:', shift_id);

    // If shift_id is provided, use it; otherwise find the active shift
    let shiftQuery;
    let shiftParams;
    
    if (shift_id) {
      shiftQuery = 'SELECT * FROM shifts WHERE id = $1 AND status = $2 AND company_id = $3';
      shiftParams = [shift_id, 'active', req.company_id];
    } else {
      shiftQuery = 'SELECT * FROM shifts WHERE employee_id = $1 AND status = $2 AND company_id = $3';
      shiftParams = [employeeId, 'active', req.company_id];
    }

    const shiftResult = await pool.query(shiftQuery, shiftParams);
    
    console.log('Shift query result:', shiftResult.rows.length, 'rows found');

    if (shiftResult.rows.length === 0) {
      // More helpful debugging info
      const allShifts = await pool.query(
        'SELECT id, employee_id, status FROM shifts WHERE employee_id = $1 AND company_id = $2 ORDER BY created_at DESC LIMIT 5',
        [employeeId, req.company_id]
      );
      console.log('Recent shifts for employee:', allShifts.rows);
      
      return res.status(400).json({ 
        success: false, 
        error: 'No active shift found for this employee',
        recentShifts: allShifts.rows
      });
    }

    const shift = shiftResult.rows[0];
    console.log('Found shift:', shift.id, 'Status:', shift.status);

    const salesResult = await pool.query(
      `SELECT
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_amount ELSE 0 END), 0) as cash_sales,
        COALESCE(SUM(total_amount), 0) as total_sales,
        COALESCE(SUM(discount_amount), 0) as total_discounts,
        COALESCE(SUM(tax_amount), 0) as total_tax,
        COALESCE(SUM(subtotal), 0) as total_gross,
        COUNT(*) as order_count
       FROM orders 
       WHERE shift_id = $1 AND company_id = $2
       AND LOWER(COALESCE(order_status, '')) NOT IN ('voided', 'refunded', 'cancelled')`,
      [shift.id, req.company_id]
    );

    const { cash_sales, total_sales, order_count, total_discounts, total_tax, total_gross } = salesResult.rows[0];
    const expectedCash = parseFloat(shift.opening_cash) + parseFloat(cash_sales);
    const cashVariance = parseFloat(closing_cash || 0) - expectedCash;

    const updateResult = await pool.query(
      `UPDATE shifts
       SET end_time = CURRENT_TIMESTAMP,
           closing_cash = $1,
           expected_cash = $2,
           cash_variance = $3,
           status = 'closed',
           notes = COALESCE($4, notes)
       WHERE id = $5 AND company_id = $6 RETURNING *`,
      [closing_cash || 0, expectedCash, cashVariance, notes, shift.id, req.company_id]
    );

    // Automatically clear all tables for this company when shift ends
    try {
      await pool.query(
        "UPDATE tables SET status = 'available', current_order_id = NULL WHERE company_id = $1",
        [req.company_id]
      );
      
      // Update any "open" orders to "pending" so they stay in the system but off the tables
      await pool.query(
        "UPDATE orders SET order_status = 'pending' WHERE company_id = $1 AND order_status = 'open' AND order_type = 'pos'",
        [req.company_id]
      );
    } catch (clearErr) {
      console.error('Error clearing tables on shift end:', clearErr);
      // Non-blocking error, shift is already closed
    }

    const breakdownResult = await pool.query(
      `SELECT payment_method, COUNT(*) as order_count,
        COALESCE(SUM(total_amount), 0) as total
       FROM orders 
       WHERE shift_id = $1 AND company_id = $2
       AND LOWER(COALESCE(order_status, '')) NOT IN ('voided', 'refunded', 'cancelled')
       GROUP BY payment_method`,
      [shift.id, req.company_id]
    );

    const salesBreakdown = {};
    breakdownResult.rows.forEach(row => {
      salesBreakdown[row.payment_method] = {
        count: parseInt(row.order_count),
        total: parseFloat(row.total)
      };
    });

    const staffResult = await pool.query('SELECT name, username FROM employees WHERE id = $1', [shift.employee_id]);
    const staff = staffResult.rows[0] || {};

    const itemizedSalesResult = await pool.query(
      `SELECT oi.product_name, oi.size_name, oi.unit_price,
        SUM(oi.quantity) as total_quantity,
        SUM(oi.subtotal) as total_revenue
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id AND oi.company_id = o.company_id
       WHERE o.shift_id = $1 AND o.company_id = $2
       AND LOWER(COALESCE(o.order_status, '')) NOT IN ('voided', 'refunded', 'cancelled')
       GROUP BY oi.product_name, oi.size_name, oi.unit_price
       ORDER BY oi.product_name ASC`,
      [shift.id, req.company_id]
    );

    const itemized_sales = itemizedSalesResult.rows.map(item => ({
      name: item.product_name + (item.size_name ? ` (${item.size_name})` : ''),
      quantity: parseInt(item.total_quantity),
      price: parseFloat(item.unit_price),
      amount: parseFloat(item.total_revenue)
    }));

    const report = {
      employee_name: staff.name || staff.username || emp.name || emp.username || 'System',
      start_time: shift.start_time,
      end_time: updateResult.rows[0].end_time,
      opening_cash: parseFloat(shift.opening_cash),
      closing_cash: parseFloat(closing_cash || 0),
      expected_cash: expectedCash,
      cash_variance: cashVariance,
      total_sales: parseFloat(total_sales),
      total_discounts: parseFloat(total_discounts),
      total_tax: parseFloat(total_tax),
      total_gross: parseFloat(total_gross),
      order_count: parseInt(order_count),
      sales_by_method: salesBreakdown,
      itemized_sales
    };

    try {
      const fs = await import('fs');
      const path = await import('path');
      const logPath = path.join(process.cwd(), 'import_log.txt');
      fs.appendFileSync(logPath, `${new Date().toISOString()} - [Shift End] Shift ${shift.id} has ${itemized_sales.length} itemized lines\n`);
    } catch (e) {}

    res.json({
      success: true,
      data: {
        shift: updateResult.rows[0],
        report
      }
    });
  } catch (error) {
    console.error('Error ending shift:', error);
    res.status(500).json({ success: false, error: 'Failed to end shift' });
  }
});

// GET /api/shifts/current
router.get('/current', verifyToken, async (req, res) => {
  try {
    const emp = req.user;
    if (!emp) return res.status(401).json({ success: false, error: 'Not logged in' });

    const employeeId = emp.id;

    const result = await pool.query(
      `SELECT s.*, e.name as employee_name
       FROM shifts s
       JOIN employees e ON s.employee_id = e.id AND s.company_id = e.company_id
       WHERE s.employee_id = $1 AND s.status = $2 AND s.company_id = $3`,
      [employeeId, 'active', req.company_id]
    );

    if (result.rows.length === 0) {
      return res.json({ success: true, data: { shift: null } });
    }

    const salesResult = await pool.query(
      `SELECT
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_amount ELSE 0 END), 0) as cash_sales,
        COALESCE(SUM(total_amount), 0) as total_sales,
        COUNT(*) as order_count
       FROM orders WHERE shift_id = $1 AND company_id = $2`,
      [result.rows[0].id, req.company_id]
    );

    res.json({
      success: true,
      data: {
        shift: {
          ...result.rows[0],
          running_total: parseFloat(salesResult.rows[0].total_sales),
          cash_sales: parseFloat(salesResult.rows[0].cash_sales),
          order_count: parseInt(salesResult.rows[0].order_count)
        }
      }
    });
  } catch (error) {
    console.error('Error fetching current shift:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch current shift' });
  }
});

// GET /api/shifts/:id/report
router.get('/:id/report', verifyToken, async (req, res) => {
  try {
    const emp = req.user;
    if (!emp) return res.status(401).json({ success: false, error: 'Not logged in' });

    const { id } = req.params;

    const shiftResult = await pool.query(
      `SELECT s.*, e.name as employee_name
       FROM shifts s
       JOIN employees e ON s.employee_id = e.id AND s.company_id = e.company_id
       WHERE s.id = $1 AND s.company_id = $2`,
      [id, req.company_id]
    );

    if (shiftResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Shift not found' });
    }

    const shift = shiftResult.rows[0];

    // Authorization check removed to allow any authenticated user to view and print shift reports.

    const methodResult = await pool.query(
      `SELECT payment_method, COUNT(*) as order_count,
        COALESCE(SUM(total_amount), 0) as total
       FROM orders 
       WHERE shift_id = $1 AND company_id = $2
       AND LOWER(COALESCE(order_status, '')) NOT IN ('voided', 'refunded', 'cancelled')
       GROUP BY payment_method`,
      [id, req.company_id]
    );

    const serviceResult = await pool.query(
      `SELECT service_type, COUNT(*) as order_count,
        COALESCE(SUM(total_amount), 0) as total
       FROM orders 
       WHERE shift_id = $1 AND company_id = $2
       AND LOWER(COALESCE(order_status, '')) NOT IN ('voided', 'refunded', 'cancelled')
       GROUP BY service_type`,
      [id, req.company_id]
    );

    const itemsResult = await pool.query(
      `SELECT oi.product_name, oi.size_name, oi.unit_price,
        SUM(oi.quantity) as total_quantity,
        SUM(oi.subtotal) as total_revenue
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id AND oi.company_id = o.company_id
       WHERE o.shift_id = $1 AND o.company_id = $2
       AND LOWER(COALESCE(o.order_status, '')) NOT IN ('voided', 'refunded', 'cancelled')
       GROUP BY oi.product_name, oi.size_name, oi.unit_price
       ORDER BY oi.product_name ASC`,
      [id, req.company_id]
    );

    const ordersResult = await pool.query(
      `SELECT id, order_number, total_amount, payment_method, service_type, created_at
       FROM orders 
       WHERE shift_id = $1 AND company_id = $2
       AND LOWER(COALESCE(order_status, '')) NOT IN ('voided', 'refunded', 'cancelled')
       ORDER BY created_at DESC`,
      [id, req.company_id]
    );

    const salesByMethod = {};
    let totalSales = 0;
    let totalOrders = 0;
    methodResult.rows.forEach(row => {
      salesByMethod[row.payment_method] = {
        count: parseInt(row.order_count),
        total: parseFloat(row.total)
      };
      totalSales += parseFloat(row.total);
      totalOrders += parseInt(row.order_count);
    });

    const salesByService = {};
    serviceResult.rows.forEach(row => {
      salesByService[row.service_type || 'dine-in'] = {
        count: parseInt(row.order_count),
        total: parseFloat(row.total)
      };
    });

    res.json({
      success: true,
      data: {
        report: {
          shift: {
            id: shift.id,
            employee_name: shift.employee_name,
            start_time: shift.start_time,
            end_time: shift.end_time,
            status: shift.status
          },
          cash_drawer: {
            opening_cash: parseFloat(shift.opening_cash),
            closing_cash: shift.closing_cash ? parseFloat(shift.closing_cash) : null,
            expected_cash: shift.expected_cash ? parseFloat(shift.expected_cash) : null,
            variance: shift.cash_variance ? parseFloat(shift.cash_variance) : null
          },
          sales: {
            total: totalSales,
            order_count: totalOrders,
            by_payment_method: salesByMethod,
            by_service_type: salesByService
          },
          itemized_sales: itemsResult.rows.map(item => ({
            name: item.product_name + (item.size_name ? ` (${item.size_name})` : ''),
            quantity: parseInt(item.total_quantity),
            price: parseFloat(item.unit_price),
            amount: parseFloat(item.total_revenue)
          })),
          orders: ordersResult.rows
        }
      }
    });
  } catch (error) {
    console.error('Error fetching shift report:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch shift report' });
  }
});

// GET /api/shifts
router.get('/', verifyToken, async (req, res) => {
  try {
    const emp = req.user;
    if (!emp) return res.status(401).json({ success: false, error: 'Not logged in' });

    const { employee_id, status, start_date, end_date, limit = 50 } = req.query;

    let query = `
      SELECT s.*, e.name as employee_name,
        (SELECT COUNT(*) FROM orders WHERE shift_id = s.id AND company_id = s.company_id) as order_count,
        (SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE shift_id = s.id AND company_id = s.company_id) as total_sales
      FROM shifts s
      JOIN employees e ON s.employee_id = e.id AND s.company_id = e.company_id
      WHERE s.company_id = $1
    `;
    const params = [req.company_id];

    if (!['admin', 'manager'].includes(emp.role)) {
      params.push(emp.id);
      query += ` AND s.employee_id = $${params.length}`;
    } else if (employee_id) {
      params.push(employee_id);
      query += ` AND s.employee_id = $${params.length}`;
    }

    if (status) {
      params.push(status);
      query += ` AND s.status = $${params.length}`;
    }
    if (start_date) {
      params.push(start_date);
      query += ` AND s.start_time >= $${params.length}`;
    }
    if (end_date) {
      params.push(end_date);
      query += ` AND s.start_time <= $${params.length}`;
    }

    query += ` ORDER BY s.start_time DESC`;
    params.push(limit);
    query += ` LIMIT $${params.length}`;

    const result = await pool.query(query, params);

    res.json({
      success: true,
      data: {
        shifts: result.rows.map(shift => ({
          ...shift,
          order_count: parseInt(shift.order_count),
          total_sales: parseFloat(shift.total_sales)
        }))
      }
    });
  } catch (error) {
    console.error('Error fetching shifts:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch shifts' });
  }
});

export default router;