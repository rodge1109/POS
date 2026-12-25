// Read-only, company-scoped data tools for the POS AI Assistant.
// The AI can only call these fixed functions; it never writes SQL.
import pool from '../config/database.js';

const TZ = 'Asia/Manila';
const EXCLUDED = `LOWER(COALESCE(o.order_status,'')) NOT IN ('voided','refunded','cancelled')`;

const PERIODS = {
  today: `DATE(o.created_at AT TIME ZONE '${TZ}') = DATE(NOW() AT TIME ZONE '${TZ}')`,
  yesterday: `DATE(o.created_at AT TIME ZONE '${TZ}') = DATE(NOW() AT TIME ZONE '${TZ}') - 1`,
  this_week: `DATE_TRUNC('week', o.created_at AT TIME ZONE '${TZ}') = DATE_TRUNC('week', NOW() AT TIME ZONE '${TZ}')`,
  last_7_days: `o.created_at >= NOW() - INTERVAL '7 days'`,
  this_month: `DATE_TRUNC('month', o.created_at AT TIME ZONE '${TZ}') = DATE_TRUNC('month', NOW() AT TIME ZONE '${TZ}')`,
  last_30_days: `o.created_at >= NOW() - INTERVAL '30 days'`,
};
const periodSql = (p) => PERIODS[p] || PERIODS.today;
const clampLimit = (n, def = 5, max = 20) => Math.min(Math.max(parseInt(n, 10) || def, 1), max);

// Pages the assistant can point users to (keys match App.jsx currentPage values).
export const POS_PAGES = [
  { page: 'pos', title: 'POS Terminal', desc: 'Take orders and payments' },
  { page: 'dashboard', title: 'Dashboard / Analytics', desc: 'Sales overview, charts, KPIs' },
  { page: 'kitchen', title: 'Kitchen Display', desc: 'Orders being prepared' },
  { page: 'orders-active', title: 'Active Orders', desc: 'Open / in-progress orders' },
  { page: 'orders-history', title: 'Order History', desc: 'Past orders, reprint receipts, voids' },
  { page: 'products', title: 'Products', desc: 'Add/edit products, prices, stock' },
  { page: 'menu-categories', title: 'Menu Categories', desc: 'Manage categories' },
  { page: 'inventory-stock', title: 'Inventory Stock', desc: 'Product stock levels, adjustments' },
  { page: 'inventory-ingredients', title: 'Ingredients', desc: 'Raw materials stock & reorder levels' },
  { page: 'inventory-recipes', title: 'Recipes', desc: 'Ingredient recipes per product' },
  { page: 'accounting', title: 'Accounting / Back Office', desc: 'Expenses, ledgers, financial books' },
  { page: 'reports-sales', title: 'Sales Report', desc: 'Sales summary by date range' },
  { page: 'reports-items', title: 'Sales by Item', desc: 'Per-product sales' },
  { page: 'reports-category', title: 'Sales by Category', desc: 'Per-category sales' },
  { page: 'reports-staff-items', title: 'Staff Item Sales', desc: 'Items sold per staff' },
  { page: 'reports-trends', title: 'Sales Trends', desc: 'Hourly/daily trends' },
  { page: 'reports-profit', title: 'Profit Report', desc: 'Gross profit, cost vs revenue' },
  { page: 'reports-inventory', title: 'Inventory Audit Report', desc: 'Stock movements and audit' },
  { page: 'reports-customers', title: 'Customer Report', desc: 'Top customers, visits' },
  { page: 'reports-promos', title: 'Promos / Discounts Report', desc: 'Discount usage' },
  { page: 'reports-returns', title: 'Returns / Voids Report', desc: 'Refunds and voided items' },
  { page: 'reports-employees', title: 'Employee Report', desc: 'Staff performance, hours' },
  { page: 'reports-channels', title: 'Sales Channels Report', desc: 'Dine-in vs take-out vs delivery vs online' },
  { page: 'reports-logs', title: 'Activity Logs', desc: 'Audit trail of user actions' },
  { page: 'customers', title: 'Customers', desc: 'Customer list, loyalty' },
  { page: 'staff-employees', title: 'Employees', desc: 'Staff accounts, roles, schedules' },
  { page: 'settings-general', title: 'Settings - System Config', desc: 'Store info, tax, checkout, voice announcements' },
  { page: 'settings-printers', title: 'Settings - Printers', desc: 'Receipt / kitchen printers' },
  { page: 'settings-integrations', title: 'Settings - Integrations', desc: 'GCash, SMS, email, Google Sheets' },
];

const PERIOD_ENUM = Object.keys(PERIODS);

export const TOOL_DECLARATIONS = [
  {
    type: 'function',
    name: 'get_sales_summary',
    description: 'Total sales, order count, average order value, and payment method breakdown for a period.',
    parameters: {
      type: 'object',
      properties: { period: { type: 'string', enum: PERIOD_ENUM, description: 'Defaults to today' } },
    },
  },
  {
    type: 'function',
    name: 'get_top_products',
    description: 'Best-selling products by revenue for a period.',
    parameters: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: PERIOD_ENUM },
        limit: { type: 'integer', description: '1-20, default 5' },
      },
    },
  },
  {
    type: 'function',
    name: 'get_low_stock',
    description: 'Products and ingredients at or below their low-stock / reorder level.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'get_active_shift',
    description: 'Currently open cashier shift(s): opening cash, cash sales, expected cash in drawer.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'get_recent_orders',
    description: 'Most recent orders with number, total, status, payment method, service type.',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: '1-20, default 10' },
        status: { type: 'string', description: 'Optional order_status filter, e.g. pending, preparing, completed, paid' },
      },
    },
  },
  {
    type: 'function',
    name: 'find_page',
    description: 'Look up which POS page/report shows something. Returns matching pages with their page keys for navigation.',
    parameters: {
      type: 'object',
      properties: { topic: { type: 'string', description: 'What the user wants to find, e.g. "profit", "voids", "printer"' } },
      required: ['topic'],
    },
  },
];

const num = (v) => Number(v || 0);

const tools = {
  async get_sales_summary(companyId, { period = 'today' } = {}) {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS orders,
              COALESCE(SUM(o.total_amount),0)::float AS revenue,
              COALESCE(SUM(o.discount_amount),0)::float AS discounts,
              COALESCE(SUM(CASE WHEN LOWER(o.payment_method)='cash' THEN o.total_amount END),0)::float AS cash,
              COALESCE(SUM(CASE WHEN LOWER(o.payment_method)='gcash' THEN o.total_amount END),0)::float AS gcash,
              COALESCE(SUM(CASE WHEN LOWER(o.payment_method)='card' THEN o.total_amount END),0)::float AS card
         FROM orders o
        WHERE o.company_id::text = $1::text AND ${EXCLUDED} AND ${periodSql(period)}`,
      [companyId]
    );
    const r = rows[0] || {};
    return { period, ...r, average_order: r.orders ? +(num(r.revenue) / r.orders).toFixed(2) : 0, currency: 'PHP' };
  },

  async get_top_products(companyId, { period = 'today', limit } = {}) {
    const { rows } = await pool.query(
      `SELECT COALESCE(oi.product_name, p.name, 'Unknown') AS name,
              SUM(COALESCE(oi.quantity,0))::float AS quantity,
              SUM(COALESCE(oi.subtotal,0))::float AS revenue
         FROM order_items oi
         JOIN orders o ON o.id::text = oi.order_id::text
         LEFT JOIN products p ON p.id::text = oi.product_id::text
        WHERE o.company_id::text = $1::text AND ${EXCLUDED} AND ${periodSql(period)}
        GROUP BY 1 ORDER BY revenue DESC LIMIT $2`,
      [companyId, clampLimit(limit)]
    );
    return { period, products: rows };
  },

  async get_low_stock(companyId) {
    const [products, ingredients] = await Promise.all([
      pool.query(
        `SELECT name, category, stock_quantity, low_stock_threshold FROM products
          WHERE company_id::text = $1::text AND active = true
            AND stock_quantity IS NOT NULL AND low_stock_threshold IS NOT NULL
            AND stock_quantity <= low_stock_threshold
          ORDER BY stock_quantity ASC LIMIT 50`,
        [companyId]
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT name, unit, current_stock, reorder_level FROM ingredients
          WHERE company_id::text = $1::text AND current_stock <= reorder_level
          ORDER BY current_stock ASC LIMIT 50`,
        [companyId]
      ).catch(() => ({ rows: [] })),
    ]);
    return { products: products.rows, ingredients: ingredients.rows };
  },

  async get_active_shift(companyId) {
    const { rows: shifts } = await pool.query(
      `SELECT s.id, s.start_time, s.opening_cash, e.name AS employee
         FROM shifts s LEFT JOIN employees e ON e.id::text = s.employee_id::text
        WHERE s.company_id::text = $1::text AND LOWER(COALESCE(s.status,'')) IN ('open','active')
        ORDER BY s.start_time DESC LIMIT 5`,
      [companyId]
    ).catch(async () => pool.query(
      `SELECT id, start_time, opening_cash FROM shifts
        WHERE company_id::text = $1::text AND end_time IS NULL ORDER BY start_time DESC LIMIT 5`,
      [companyId]
    ));
    const result = [];
    for (const s of shifts) {
      const { rows } = await pool.query(
        `SELECT COALESCE(SUM(CASE WHEN LOWER(o.payment_method)='cash' THEN o.total_amount END),0)::float AS cash_sales,
                COALESCE(SUM(o.total_amount),0)::float AS total_sales, COUNT(*)::int AS order_count
           FROM orders o WHERE o.shift_id::text = $1::text AND o.company_id::text = $2::text AND ${EXCLUDED}`,
        [s.id, companyId]
      );
      const t = rows[0];
      result.push({ ...s, ...t, expected_cash: num(s.opening_cash) + num(t.cash_sales) });
    }
    return { open_shifts: result };
  },

  async get_recent_orders(companyId, { limit, status } = {}) {
    const params = [companyId, clampLimit(limit, 10)];
    let statusSql = '';
    if (status) { params.push(String(status).toLowerCase()); statusSql = `AND LOWER(o.order_status) = $3`; }
    const { rows } = await pool.query(
      `SELECT o.order_number, o.total_amount::float AS total_amount, o.order_status, o.payment_method, o.service_type,
              c.name AS customer_name, o.created_at
         FROM orders o LEFT JOIN customers c ON o.customer_id = c.id
        WHERE o.company_id::text = $1::text ${statusSql}
        ORDER BY o.created_at DESC LIMIT $2`,
      params
    );
    return { orders: rows };
  },

  async find_page(_companyId, { topic = '' } = {}) {
    const words = String(topic).toLowerCase().split(/\W+/).filter(w => w.length > 2);
    const scored = POS_PAGES.map(p => {
      const hay = `${p.page} ${p.title} ${p.desc}`.toLowerCase();
      return { ...p, score: words.reduce((s, w) => s + (hay.includes(w) ? 1 : 0), 0) };
    }).filter(p => p.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
    return { matches: scored.length ? scored : POS_PAGES };
  },
};

export async function runTool(name, args, companyId) {
  const fn = tools[name];
  if (!fn) return { error: `Unknown tool ${name}` };
  try {
    return await fn(companyId, args || {});
  } catch (err) {
    console.error(`[assistant] tool ${name} failed:`, err.message);
    return { error: 'Data lookup failed' };
  }
}
