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
    name: 'search_products',
    description: 'Search the live product catalog and ingredients by name, category, SKU, or barcode. Use this whenever the user asks if a specific product/item is available, its price, cost, sizes, or current stock level.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Product/ingredient name, category, SKU, or barcode (partial match supported, e.g. "Cerelac", "Burger", "Coke")' },
        include_inactive: { type: 'boolean', description: 'Include inactive/archived products (default false)' },
        limit: { type: 'integer', description: '1-25, default 10' },
      },
      required: ['query'],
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
  {
    type: 'function',
    name: 'propose_stock_adjustment',
    description: 'Prepare a stock adjustment (add, deduct, or set exact stock) for a product or raw-material ingredient. Does NOT modify the database yet — returns a confirmation card for the user to approve.',
    parameters: {
      type: 'object',
      properties: {
        item_type: { type: 'string', enum: ['product', 'ingredient'], description: 'Defaults to product unless user specifies an ingredient/raw material' },
        item_name: { type: 'string', description: 'Product or ingredient name (or barcode/SKU)' },
        mode: { type: 'string', enum: ['add', 'deduct', 'set'], description: '"add" to receive/increase stock, "deduct" to remove/reduce stock, "set" to set exact stock count' },
        quantity: { type: 'number', description: 'Positive quantity to add/deduct, or target stock count when mode is "set"' },
        notes: { type: 'string', description: 'Optional reason, e.g. "Restock delivery", "Damaged", "Physical count"' },
      },
      required: ['item_name', 'mode', 'quantity'],
    },
  },
  {
    type: 'function',
    name: 'propose_add_product',
    description: 'Prepare adding a new product to the catalog. Returns a confirmation card for the user to approve before saving.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Product name' },
        category: { type: 'string', description: 'Category name (e.g. Drinks, Medicines, Consumers)' },
        price: { type: 'number', description: 'Selling price in PHP' },
        cost: { type: 'number', description: 'Optional unit cost in PHP (default 0)' },
        stock_quantity: { type: 'number', description: 'Initial stock count (default 0)' },
        low_stock_threshold: { type: 'number', description: 'Reorder / low-stock alert level (default 10)' },
        barcode: { type: 'string', description: 'Optional barcode' },
        sku: { type: 'string', description: 'Optional SKU' },
      },
      required: ['name', 'price'],
    },
  },
  {
    type: 'function',
    name: 'propose_update_product',
    description: 'Prepare updating a product price, cost, reorder threshold, category, or barcode. Returns a confirmation card for the user to approve.',
    parameters: {
      type: 'object',
      properties: {
        item_name: { type: 'string', description: 'Existing product name (or barcode/SKU)' },
        price: { type: 'number', description: 'New selling price (optional)' },
        cost: { type: 'number', description: 'New unit cost (optional)' },
        low_stock_threshold: { type: 'number', description: 'New reorder / low-stock level (optional)' },
        category: { type: 'string', description: 'New category (optional)' },
        barcode: { type: 'string', description: 'New barcode (optional)' },
      },
      required: ['item_name'],
    },
  },
  {
    type: 'function',
    name: 'propose_delete_product',
    description: 'Prepare soft-deleting (deactivating) a product so it is removed from active POS/catalog without breaking past order history. Returns a confirmation card for the user to approve.',
    parameters: {
      type: 'object',
      properties: {
        item_name: { type: 'string', description: 'Product name (or barcode/SKU) to deactivate/delete' },
        reason: { type: 'string', description: 'Optional reason for deleting/deactivating' },
      },
      required: ['item_name'],
    },
  },
  {
    type: 'function',
    name: 'get_expiring_items',
    description: 'List products, ingredients, or stock batches that are already expired or expiring within N days (default 30).',
    parameters: {
      type: 'object',
      properties: {
        days: { type: 'integer', description: 'Lookahead days (1-365, default 30)' },
      },
    },
  },
  {
    type: 'function',
    name: 'get_reorder_forecast',
    description: 'Forecast days-of-stock-left based on recent daily sales velocity and recommend reorder quantities for fast-moving low-stock products.',
    parameters: {
      type: 'object',
      properties: {
        lookback_days: { type: 'integer', description: 'Sales window in days (7-60, default 14)' },
        limit: { type: 'integer', description: '1-25, default 15' },
      },
    },
  },
  {
    type: 'function',
    name: 'get_margin_alerts',
    description: 'Find active products selling below cost, at zero/negative margin, or below a minimum margin percentage.',
    parameters: {
      type: 'object',
      properties: {
        min_margin_pct: { type: 'number', description: 'Flag products with margin below this % (default 10)' },
        limit: { type: 'integer', description: '1-30, default 20' },
      },
    },
  },
  {
    type: 'function',
    name: 'get_shift_reconciliation',
    description: 'Detailed cash reconciliation for the active or latest shift: opening cash, cash/gcash/card sales, cash drawer expenses, refunds/voids, and expected drawer cash.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'propose_batch_restock',
    description: 'Prepare a multi-item stock receive/restock batch (e.g. from a delivery invoice photo or restocking multiple low-stock items at once). Returns a single confirmation card for the user to approve.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: 'List of items to restock',
          items: {
            type: 'object',
            properties: {
              item_name: { type: 'string', description: 'Product or ingredient name (or barcode/SKU)' },
              item_type: { type: 'string', enum: ['product', 'ingredient'], description: 'Defaults to product' },
              quantity: { type: 'number', description: 'Positive quantity to add' },
              cost: { type: 'number', description: 'Optional updated unit cost in PHP' },
              expiry_date: { type: 'string', description: 'Optional expiry date YYYY-MM-DD' },
            },
            required: ['item_name', 'quantity'],
          },
        },
        supplier: { type: 'string', description: 'Optional supplier name' },
        notes: { type: 'string', description: 'Optional invoice # or delivery notes' },
      },
      required: ['items'],
    },
  },
  {
    type: 'function',
    name: 'propose_record_expense',
    description: 'Prepare recording a cash drawer expense (e.g. supplies, delivery, utilities). Returns a confirmation card for the user to approve.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Expense category, e.g. Supplies & Packaging, Transportation / Delivery, Utilities, Miscellaneous' },
        amount: { type: 'number', description: 'Amount in PHP (> 0)' },
        remarks: { type: 'string', description: 'Reason or details' },
      },
      required: ['category', 'amount'],
    },
  },
  {
    type: 'function',
    name: 'propose_bulk_price_update',
    description: 'Prepare a bulk price adjustment for all active products in a category (or All). Returns a confirmation card with preview before applying.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Category name or "All"' },
        adjust_type: { type: 'string', enum: ['percent', 'fixed'], description: '"percent" for % change (e.g. 5 or -10), "fixed" for PHP amount (e.g. 5 or -5)' },
        value: { type: 'number', description: 'Percentage or PHP amount to add/subtract' },
      },
      required: ['category', 'adjust_type', 'value'],
    },
  },
  {
    type: 'function',
    name: 'list_employees',
    description: 'List staff/employees (name, username, role, active status). Never exposes PINs.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'propose_add_employee',
    description: 'Prepare adding a new staff member / cashier / waiter / manager / admin. Only call this AFTER you have all 4 required fields: name, username, 4-digit pin, and role. Returns a confirmation card for the admin to approve.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Full name (e.g. Maria Santos)' },
        username: { type: 'string', description: 'Short login username, lowercase, no spaces (e.g. maria)' },
        pin: { type: 'string', description: 'Exactly 4 numeric digits (e.g. 2468)' },
        role: { type: 'string', enum: ['cashier', 'waiter', 'manager', 'admin'], description: 'Staff role' },
      },
      required: ['name', 'username', 'pin', 'role'],
    },
  },
  {
    type: 'function',
    name: 'propose_update_employee',
    description: 'Prepare updating an existing staff member (name, role, 4-digit PIN, or active status). Returns a confirmation card for the admin to approve.',
    parameters: {
      type: 'object',
      properties: {
        name_or_username: { type: 'string', description: 'Existing employee name or username' },
        name: { type: 'string', description: 'New full name (optional)' },
        role: { type: 'string', enum: ['cashier', 'waiter', 'manager', 'admin'], description: 'New role (optional)' },
        pin: { type: 'string', description: 'New 4-digit PIN (optional)' },
        active: { type: 'boolean', description: 'true to activate, false to deactivate (optional)' },
      },
      required: ['name_or_username'],
    },
  },
  {
    type: 'function',
    name: 'propose_park_order',
    description: 'Act as a cashier taking a customer order and prepare it to be parked/held in the POS Hold/Recall (F5) list. Only call this AFTER confirming items, quantities, sizes (if any), and optional customer name/service type. Returns a confirmation card that parks the order in POS.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: 'Ordered items',
          items: {
            type: 'object',
            properties: {
              item_name: { type: 'string', description: 'Product name, SKU, or barcode' },
              quantity: { type: 'number', description: 'Quantity ordered (> 0)' },
              size_name: { type: 'string', description: 'Size variant name if product has sizes (e.g. Small, Medium, Large)' },
              notes: { type: 'string', description: 'Optional item notes (e.g. less ice)' },
            },
            required: ['item_name', 'quantity'],
          },
        },
        customer_name: { type: 'string', description: 'Optional customer name or table label' },
        service_type: { type: 'string', enum: ['dine-in', 'takeout', 'delivery'], description: 'Defaults to takeout' },
      },
      required: ['items'],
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

  async search_products(companyId, { query = '', include_inactive = false, limit } = {}) {
    const q = String(query || '').trim();
    if (!q) return { error: 'Search query is required' };
    const pattern = `%${q}%`;
    const maxRows = clampLimit(limit, 10, 25);

    const activeSql = include_inactive ? '' : 'AND COALESCE(p.active, true) = true';
    const [prodRes, ingRes] = await Promise.all([
      pool.query(
        `SELECT p.id, p.name, p.category, p.price::float AS price, COALESCE(p.cost, 0)::float AS cost,
                p.stock_quantity::float AS stock_quantity, p.low_stock_threshold::float AS low_stock_threshold,
                p.sku, p.barcode, COALESCE(p.active, true) AS active
           FROM products p
          WHERE p.company_id::text = $1::text ${activeSql}
            AND (p.name ILIKE $2 OR COALESCE(p.category,'') ILIKE $2 OR COALESCE(p.sku,'') ILIKE $2 OR COALESCE(p.barcode,'') ILIKE $2)
          ORDER BY CASE WHEN LOWER(p.name) = LOWER($3) THEN 0 WHEN LOWER(p.name) LIKE LOWER($3) || '%' THEN 1 ELSE 2 END, p.name ASC
          LIMIT $4`,
        [companyId, pattern, q, maxRows]
      ),
      pool.query(
        `SELECT id, name, unit, current_stock::float AS current_stock, reorder_level::float AS reorder_level,
                COALESCE(cost_per_unit, 0)::float AS cost_per_unit, supplier
           FROM ingredients
          WHERE company_id::text = $1::text AND name ILIKE $2
          ORDER BY name ASC LIMIT $3`,
        [companyId, pattern, maxRows]
      ).catch(() => ({ rows: [] })),
    ]);

    const products = prodRes.rows;
    if (products.length > 0) {
      const ids = products.map(p => String(p.id));
      const sizesRes = await pool.query(
        `SELECT product_id, size_name, price::float AS price, COALESCE(cost, 0)::float AS cost
           FROM product_sizes
          WHERE company_id::text = $1::text AND product_id::text = ANY($2::text[])
          ORDER BY price ASC`,
        [companyId, ids]
      ).catch(() => ({ rows: [] }));

      const sizesByProd = new Map();
      for (const s of sizesRes.rows) {
        const key = String(s.product_id);
        if (!sizesByProd.has(key)) sizesByProd.set(key, []);
        sizesByProd.get(key).push({ size_name: s.size_name, price: s.price, cost: s.cost });
      }
      for (const p of products) {
        const sz = sizesByProd.get(String(p.id));
        if (sz && sz.length > 0) p.sizes = sz;
      }
    }

    return {
      query: q,
      products,
      ingredients: ingRes.rows,
      total_matches: products.length + ingRes.rows.length,
      currency: 'PHP',
    };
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

  async propose_stock_adjustment(companyId, { item_type = 'product', item_name = '', mode = 'add', quantity, notes = '' } = {}) {
    const q = String(item_name || '').trim();
    const qtyNum = Number(quantity);
    if (!q) return { error: 'Item name is required.' };
    if (!Number.isFinite(qtyNum) || qtyNum < 0) return { error: 'Quantity must be a valid non-negative number.' };
    if ((mode === 'add' || mode === 'deduct') && qtyNum <= 0) return { error: 'Quantity to add or deduct must be greater than 0.' };

    const isIngredient = item_type === 'ingredient';
    const pattern = `%${q}%`;
    const rows = isIngredient
      ? (await pool.query(
          `SELECT id, name, unit, current_stock::float AS current_stock, reorder_level::float AS reorder_level
             FROM ingredients
            WHERE company_id::text = $1::text AND name ILIKE $2
            ORDER BY CASE WHEN LOWER(name) = LOWER($3) THEN 0 WHEN LOWER(name) LIKE LOWER($3) || '%' THEN 1 ELSE 2 END, name ASC
            LIMIT 5`,
          [companyId, pattern, q]
        )).rows
      : (await pool.query(
          `SELECT id, name, category, stock_quantity::float AS current_stock, low_stock_threshold::float AS reorder_level
             FROM products
            WHERE company_id::text = $1::text AND COALESCE(active, true) = true
              AND (name ILIKE $2 OR COALESCE(barcode,'') ILIKE $2 OR COALESCE(sku,'') ILIKE $2)
            ORDER BY CASE WHEN LOWER(name) = LOWER($3) THEN 0 WHEN LOWER(name) LIKE LOWER($3) || '%' THEN 1 ELSE 2 END, name ASC
            LIMIT 5`,
          [companyId, pattern, q]
        )).rows;

    if (rows.length === 0) {
      return { error: `Could not find any active ${isIngredient ? 'ingredient' : 'product'} matching "${q}".` };
    }
    // If multiple matches and first isn't an exact match, ask user to pick
    if (rows.length > 1 && rows[0].name.toLowerCase() !== q.toLowerCase()) {
      return {
        ambiguous: true,
        message: `Multiple items match "${q}". Ask the user which exact item they mean.`,
        candidates: rows.map(r => ({ id: r.id, name: r.name, current_stock: r.current_stock })),
      };
    }

    const item = rows[0];
    const currentStock = Number(item.current_stock || 0);
    const qtyChange =
      mode === 'add' ? qtyNum : mode === 'deduct' ? -qtyNum : Math.round((qtyNum - currentStock) * 100) / 100;
    const newStock = Math.round((currentStock + qtyChange) * 100) / 100;

    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'adjust_stock',
        title: mode === 'add' ? `Add Stock (+${qtyNum})` : mode === 'deduct' ? `Deduct Stock (-${qtyNum})` : `Set Stock to ${qtyNum}`,
        itemName: item.name,
        itemType: isIngredient ? 'ingredient' : 'product',
        summary: `${item.name}: ${currentStock} → ${newStock} (${qtyChange >= 0 ? '+' : ''}${qtyChange})`,
        details: [
          { label: 'Item', value: `${item.name} (${isIngredient ? 'Ingredient' : 'Product'})` },
          { label: 'Current Stock', value: String(currentStock) },
          { label: 'Change', value: `${qtyChange >= 0 ? '+' : ''}${qtyChange}` },
          { label: 'New Stock', value: String(newStock) },
          ...(notes ? [{ label: 'Reason', value: String(notes) }] : []),
        ],
        payload: {
          item_type: isIngredient ? 'ingredient' : 'product',
          item_id: item.id,
          item_name: item.name,
          quantity_change: qtyChange,
          notes: notes ? String(notes).trim() : `AI Assistant (${mode})`,
        },
      },
    };
  },

  async propose_add_product(companyId, { name = '', category = 'General', price, cost = 0, stock_quantity = 0, low_stock_threshold = 10, barcode = '', sku = '' } = {}) {
    const cleanName = String(name || '').trim();
    const priceNum = Number(price);
    if (!cleanName) return { error: 'Product name is required.' };
    if (!Number.isFinite(priceNum) || priceNum < 0) return { error: 'Valid selling price is required.' };

    const dupName = await pool.query(
      'SELECT id, name FROM products WHERE LOWER(name) = LOWER($1) AND company_id::text = $2::text AND COALESCE(active, true) = true LIMIT 1',
      [cleanName, companyId]
    );
    if (dupName.rows.length > 0) {
      return { error: `A product named "${dupName.rows[0].name}" already exists.` };
    }

    const cleanBarcode = String(barcode || '').trim() || null;
    if (cleanBarcode) {
      const dupBc = await pool.query(
        'SELECT id, name FROM products WHERE barcode = $1 AND company_id::text = $2::text LIMIT 1',
        [cleanBarcode, companyId]
      );
      if (dupBc.rows.length > 0) {
        return { error: `Barcode "${cleanBarcode}" is already assigned to "${dupBc.rows[0].name}".` };
      }
    }

    const cleanCategory = String(category || 'General').trim() || 'General';
    const costNum = Number.isFinite(Number(cost)) ? Number(cost) : 0;
    const stockNum = Number.isFinite(Number(stock_quantity)) ? Number(stock_quantity) : 0;
    const thresholdNum = Number.isFinite(Number(low_stock_threshold)) ? Number(low_stock_threshold) : 10;

    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'add_product',
        title: 'Add New Product',
        itemName: cleanName,
        itemType: 'product',
        summary: `Add "${cleanName}" (${cleanCategory}) at ₱${priceNum.toFixed(2)}, initial stock: ${stockNum}`,
        details: [
          { label: 'Product Name', value: cleanName },
          { label: 'Category', value: cleanCategory },
          { label: 'Selling Price', value: `₱${priceNum.toFixed(2)}` },
          { label: 'Unit Cost', value: `₱${costNum.toFixed(2)}` },
          { label: 'Initial Stock', value: String(stockNum) },
          { label: 'Low Stock Alert', value: String(thresholdNum) },
          ...(cleanBarcode ? [{ label: 'Barcode', value: cleanBarcode }] : []),
        ],
        payload: {
          name: cleanName,
          category: cleanCategory,
          price: priceNum,
          cost: costNum,
          stock_quantity: stockNum,
          low_stock_threshold: thresholdNum,
          barcode: cleanBarcode,
          sku: String(sku || '').trim() || null,
        },
      },
    };
  },

  async propose_update_product(companyId, { item_name = '', price, cost, low_stock_threshold, category, barcode } = {}) {
    const q = String(item_name || '').trim();
    if (!q) return { error: 'Product name is required.' };
    const pattern = `%${q}%`;
    const { rows } = await pool.query(
      `SELECT id, name, category, price::float AS price, COALESCE(cost,0)::float AS cost,
              low_stock_threshold::float AS low_stock_threshold, barcode
         FROM products
        WHERE company_id::text = $1::text AND COALESCE(active, true) = true
          AND (name ILIKE $2 OR COALESCE(barcode,'') ILIKE $2 OR COALESCE(sku,'') ILIKE $2)
        ORDER BY CASE WHEN LOWER(name) = LOWER($3) THEN 0 WHEN LOWER(name) LIKE LOWER($3) || '%' THEN 1 ELSE 2 END, name ASC
        LIMIT 5`,
      [companyId, pattern, q]
    );
    if (rows.length === 0) return { error: `No active product found matching "${q}".` };
    if (rows.length > 1 && rows[0].name.toLowerCase() !== q.toLowerCase()) {
      return { ambiguous: true, message: `Multiple products match "${q}".`, candidates: rows.map(r => ({ id: r.id, name: r.name, price: r.price })) };
    }

    const p = rows[0];
    const updates = {};
    const details = [{ label: 'Product', value: p.name }];
    if (price !== undefined && Number.isFinite(Number(price))) {
      updates.price = Number(price);
      details.push({ label: 'Price', value: `₱${Number(p.price || 0).toFixed(2)} → ₱${Number(price).toFixed(2)}` });
    }
    if (cost !== undefined && Number.isFinite(Number(cost))) {
      updates.cost = Number(cost);
      details.push({ label: 'Cost', value: `₱${Number(p.cost || 0).toFixed(2)} → ₱${Number(cost).toFixed(2)}` });
    }
    if (low_stock_threshold !== undefined && Number.isFinite(Number(low_stock_threshold))) {
      updates.low_stock_threshold = Number(low_stock_threshold);
      details.push({ label: 'Reorder Level', value: `${p.low_stock_threshold} → ${Number(low_stock_threshold)}` });
    }
    if (category !== undefined && String(category).trim()) {
      updates.category = String(category).trim();
      details.push({ label: 'Category', value: `${p.category || '—'} → ${updates.category}` });
    }
    if (barcode !== undefined) {
      updates.barcode = String(barcode).trim() || null;
      details.push({ label: 'Barcode', value: `${p.barcode || '—'} → ${updates.barcode || '—'}` });
    }
    if (Object.keys(updates).length === 0) return { error: 'Specify at least one field to update (price, cost, low_stock_threshold, category, or barcode).' };

    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'update_product',
        title: 'Update Product',
        itemName: p.name,
        itemType: 'product',
        summary: `Update ${p.name}`,
        details,
        payload: { item_id: p.id, item_name: p.name, updates },
      },
    };
  },

  async propose_delete_product(companyId, { item_name = '', reason = '' } = {}) {
    const q = String(item_name || '').trim();
    if (!q) return { error: 'Product name is required.' };
    const pattern = `%${q}%`;
    const { rows } = await pool.query(
      `SELECT id, name, category, price::float AS price, stock_quantity::float AS stock_quantity
         FROM products
        WHERE company_id::text = $1::text AND COALESCE(active, true) = true
          AND (name ILIKE $2 OR COALESCE(barcode,'') ILIKE $2 OR COALESCE(sku,'') ILIKE $2)
        ORDER BY CASE WHEN LOWER(name) = LOWER($3) THEN 0 WHEN LOWER(name) LIKE LOWER($3) || '%' THEN 1 ELSE 2 END, name ASC
        LIMIT 5`,
      [companyId, pattern, q]
    );
    if (rows.length === 0) return { error: `No active product found matching "${q}".` };
    if (rows.length > 1 && rows[0].name.toLowerCase() !== q.toLowerCase()) {
      return { ambiguous: true, message: `Multiple products match "${q}".`, candidates: rows.map(r => ({ id: r.id, name: r.name })) };
    }

    const p = rows[0];
    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'delete_product',
        title: 'Deactivate / Delete Product',
        destructive: true,
        itemName: p.name,
        itemType: 'product',
        summary: `Remove "${p.name}" from active catalog (soft-delete; past sales preserved)`,
        details: [
          { label: 'Product', value: `${p.name} (${p.category || 'General'})` },
          { label: 'Current Price', value: `₱${Number(p.price || 0).toFixed(2)}` },
          { label: 'Current Stock', value: String(p.stock_quantity ?? 0) },
          ...(reason ? [{ label: 'Reason', value: String(reason) }] : []),
        ],
        payload: { item_id: p.id, item_name: p.name, reason: String(reason || '').trim() },
      },
    };
  },

  async get_expiring_items(companyId, { days = 30 } = {}) {
    const lookahead = Math.min(Math.max(parseInt(days, 10) || 30, 1), 365);
    const [prodRes, ingRes] = await Promise.all([
      pool.query(
        `SELECT id, name, category, stock_quantity::float AS stock_quantity, last_expiry_date::date AS expiry_date,
                (last_expiry_date::date - CURRENT_DATE)::int AS days_left
           FROM products
          WHERE company_id::text = $1::text AND COALESCE(active, true) = true
            AND last_expiry_date IS NOT NULL
            AND last_expiry_date::date <= CURRENT_DATE + ($2 * INTERVAL '1 day')
          ORDER BY last_expiry_date ASC LIMIT 25`,
        [companyId, lookahead]
      ),
      pool.query(
        `SELECT id, name, unit, current_stock::float AS current_stock, last_expiry_date::date AS expiry_date,
                (last_expiry_date::date - CURRENT_DATE)::int AS days_left
           FROM ingredients
          WHERE company_id::text = $1::text
            AND last_expiry_date IS NOT NULL
            AND last_expiry_date::date <= CURRENT_DATE + ($2 * INTERVAL '1 day')
          ORDER BY last_expiry_date ASC LIMIT 25`,
        [companyId, lookahead]
      ),
    ]);
    return {
      lookahead_days: lookahead,
      expiring_products: prodRes.rows,
      expiring_ingredients: ingRes.rows,
    };
  },

  async get_reorder_forecast(companyId, { lookback_days = 14, limit = 15 } = {}) {
    const days = Math.min(Math.max(parseInt(lookback_days, 10) || 14, 7), 60);
    const maxRows = clampLimit(limit, 15, 25);
    const { rows } = await pool.query(
      `WITH vel AS (
         SELECT oi.product_id::text AS pid,
                SUM(COALESCE(oi.quantity, 0))::float AS sold_qty
           FROM order_items oi
           JOIN orders o ON o.id::text = oi.order_id::text
          WHERE o.company_id::text = $1::text AND ${EXCLUDED}
            AND o.created_at >= NOW() - ($2 * INTERVAL '1 day')
          GROUP BY 1
       )
       SELECT p.id, p.name, p.category,
              COALESCE(p.stock_quantity, 0)::float AS stock,
              COALESCE(p.low_stock_threshold, 10)::float AS reorder_level,
              COALESCE(v.sold_qty, 0)::float AS sold_in_window,
              ROUND((COALESCE(v.sold_qty, 0) / $2.0)::numeric, 2)::float AS daily_velocity,
              CASE
                WHEN COALESCE(v.sold_qty, 0) > 0 THEN ROUND((COALESCE(p.stock_quantity, 0) / (v.sold_qty / $2.0))::numeric, 1)::float
                ELSE NULL
              END AS days_of_stock_left,
              GREATEST(0, CEIL((COALESCE(v.sold_qty, 0) / $2.0) * 14 - COALESCE(p.stock_quantity, 0)))::int AS suggested_14d_reorder
         FROM products p
         LEFT JOIN vel v ON v.pid = p.id::text
        WHERE p.company_id::text = $1::text AND COALESCE(p.active, true) = true
          AND (COALESCE(p.stock_quantity, 0) <= COALESCE(p.low_stock_threshold, 10) OR COALESCE(v.sold_qty, 0) > 0)
        ORDER BY
          CASE WHEN COALESCE(p.stock_quantity, 0) <= 0 THEN 0 ELSE 1 END,
          CASE WHEN COALESCE(v.sold_qty, 0) > 0 THEN COALESCE(p.stock_quantity, 0) / (v.sold_qty / $2.0) ELSE 9999 END ASC,
          p.stock_quantity ASC
        LIMIT $3`,
      [companyId, days, maxRows]
    );
    return { lookback_days: days, forecast: rows };
  },

  async get_margin_alerts(companyId, { min_margin_pct = 10, limit = 20 } = {}) {
    const minPct = Number.isFinite(Number(min_margin_pct)) ? Number(min_margin_pct) : 10;
    const maxRows = clampLimit(limit, 20, 30);
    const { rows } = await pool.query(
      `SELECT id, name, category,
              COALESCE(price, 0)::float AS price,
              COALESCE(cost, 0)::float AS cost,
              ROUND((COALESCE(price, 0) - COALESCE(cost, 0))::numeric, 2)::float AS profit_per_unit,
              CASE WHEN COALESCE(price, 0) > 0
                THEN ROUND((((COALESCE(price, 0) - COALESCE(cost, 0)) / price) * 100)::numeric, 1)::float
                ELSE 0 END AS margin_pct
         FROM products
        WHERE company_id::text = $1::text AND COALESCE(active, true) = true
          AND COALESCE(cost, 0) > 0
          AND (
            COALESCE(price, 0) <= COALESCE(cost, 0)
            OR (COALESCE(price, 0) > 0 AND ((COALESCE(price, 0) - COALESCE(cost, 0)) / price) * 100 < $2)
          )
        ORDER BY margin_pct ASC, name ASC
        LIMIT $3`,
      [companyId, minPct, maxRows]
    );
    return { min_margin_pct: minPct, flagged_products: rows };
  },

  async get_shift_reconciliation(companyId) {
    const shiftRes = await pool.query(
      `SELECT s.*, e.name AS employee_name
         FROM shifts s
         LEFT JOIN employees e ON e.id = s.employee_id
        WHERE s.company_id::text = $1::text
        ORDER BY (s.status = 'active') DESC, s.start_time DESC
        LIMIT 1`,
      [companyId]
    );
    if (shiftRes.rows.length === 0) return { message: 'No shifts found.' };
    const shift = shiftRes.rows[0];

    const [salesRes, expRes, voidRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS orders,
                COALESCE(SUM(CASE WHEN LOWER(payment_method)='cash' THEN total_amount END),0)::float AS cash_sales,
                COALESCE(SUM(CASE WHEN LOWER(payment_method)='gcash' THEN total_amount END),0)::float AS gcash_sales,
                COALESCE(SUM(CASE WHEN LOWER(payment_method)='card' THEN total_amount END),0)::float AS card_sales,
                COALESCE(SUM(total_amount),0)::float AS total_sales
           FROM orders o
          WHERE o.company_id::text = $1::text AND ${EXCLUDED}
            AND (o.shift_id = $2 OR (o.shift_id IS NULL AND o.created_at >= $3))`,
        [companyId, shift.id, shift.start_time]
      ),
      pool.query(
        `SELECT COALESCE(SUM(amount), 0)::float AS total_expenses, COUNT(*)::int AS expense_count
           FROM cash_drawer_expenses
          WHERE company_id::text = $1::text AND shift_id = $2`,
        [companyId, shift.id]
      ).catch(() => ({ rows: [{ total_expenses: 0, expense_count: 0 }] })),
      pool.query(
        `SELECT COUNT(*)::int AS voided_count, COALESCE(SUM(total_amount), 0)::float AS voided_amount
           FROM orders
          WHERE company_id::text = $1::text
            AND LOWER(COALESCE(order_status,'')) IN ('voided','refunded')
            AND (shift_id = $2 OR (shift_id IS NULL AND created_at >= $3))`,
        [companyId, shift.id, shift.start_time]
      ),
    ]);

    const s = salesRes.rows[0] || {};
    const ex = expRes.rows[0] || { total_expenses: 0, expense_count: 0 };
    const vd = voidRes.rows[0] || { voided_count: 0, voided_amount: 0 };
    const opening = num(shift.opening_cash);
    const expectedDrawer = +(opening + num(s.cash_sales) - num(ex.total_expenses)).toFixed(2);

    return {
      shift_id: shift.id,
      status: shift.status,
      cashier: shift.employee_name || 'Staff',
      start_time: shift.start_time,
      opening_cash: opening,
      cash_sales: num(s.cash_sales),
      gcash_sales: num(s.gcash_sales),
      card_sales: num(s.card_sales),
      total_sales: num(s.total_sales),
      orders: s.orders || 0,
      cash_expenses: num(ex.total_expenses),
      expense_count: ex.expense_count || 0,
      voided_orders: vd.voided_count || 0,
      voided_amount: num(vd.voided_amount),
      expected_drawer_cash: expectedDrawer,
    };
  },

  async propose_batch_restock(companyId, { items = [], supplier = '', notes = '' } = {}) {
    if (!Array.isArray(items) || items.length === 0) {
      return { error: 'At least one item with quantity is required.' };
    }

    const matched = [];
    const unmatched = [];
    for (const raw of items.slice(0, 30)) {
      const q = String(raw.item_name || '').trim();
      const qty = Number(raw.quantity);
      if (!q || !Number.isFinite(qty) || qty <= 0) continue;

      const isIng = raw.item_type === 'ingredient';
      const pattern = `%${q}%`;
      if (isIng) {
        const { rows } = await pool.query(
          `SELECT id, name, current_stock::float AS cur, unit
             FROM ingredients
            WHERE company_id::text = $1::text AND name ILIKE $2
            ORDER BY CASE WHEN LOWER(name) = LOWER($3) THEN 0 ELSE 1 END, LENGTH(name) ASC
            LIMIT 1`,
          [companyId, pattern, q]
        );
        if (rows.length > 0) {
          matched.push({
            item_type: 'ingredient',
            item_id: rows[0].id,
            name: rows[0].name,
            current_stock: rows[0].cur,
            quantity: qty,
            cost: raw.cost !== undefined && Number.isFinite(Number(raw.cost)) ? Number(raw.cost) : null,
            expiry_date: raw.expiry_date || null,
          });
        } else {
          unmatched.push(q);
        }
      } else {
        const { rows } = await pool.query(
          `SELECT id, name, COALESCE(stock_quantity, 0)::float AS cur
             FROM products
            WHERE company_id::text = $1::text AND COALESCE(active, true) = true
              AND (name ILIKE $2 OR COALESCE(barcode,'') ILIKE $2 OR COALESCE(sku,'') ILIKE $2)
            ORDER BY CASE WHEN LOWER(name) = LOWER($3) THEN 0 WHEN LOWER(name) LIKE LOWER($3) || '%' THEN 1 ELSE 2 END, LENGTH(name) ASC
            LIMIT 1`,
          [companyId, pattern, q]
        );
        if (rows.length > 0) {
          matched.push({
            item_type: 'product',
            item_id: rows[0].id,
            name: rows[0].name,
            current_stock: rows[0].cur,
            quantity: qty,
            cost: raw.cost !== undefined && Number.isFinite(Number(raw.cost)) ? Number(raw.cost) : null,
            expiry_date: raw.expiry_date || null,
          });
        } else {
          unmatched.push(q);
        }
      }
    }

    if (matched.length === 0) {
      return { error: `Could not match any of those items in your catalog (${unmatched.join(', ')}).` };
    }

    const totalUnits = matched.reduce((s, m) => s + m.quantity, 0);
    const details = matched.slice(0, 12).map((m) => ({
      label: m.name,
      value: `${m.current_stock} → ${+(m.current_stock + m.quantity).toFixed(2)} (+${m.quantity})${m.expiry_date ? ` · exp ${m.expiry_date}` : ''}`,
    }));
    if (matched.length > 12) {
      details.push({ label: 'More items', value: `+${matched.length - 12} more` });
    }
    if (supplier) details.push({ label: 'Supplier', value: String(supplier) });
    if (unmatched.length > 0) details.push({ label: 'Unmatched (skipped)', value: unmatched.join(', ') });

    return {
      ready_for_confirmation: true,
      unmatched,
      pending_action: {
        type: 'batch_restock',
        title: `Batch Restock (${matched.length} items)`,
        summary: `Receive +${totalUnits} total units across ${matched.length} item(s)`,
        details,
        payload: {
          items: matched,
          notes: `Received${supplier ? ` from ${supplier}` : ''}${notes ? ` — ${notes}` : ''} (AI Batch)`,
        },
      },
    };
  },

  async propose_record_expense(companyId, { category = '', amount, remarks = '' } = {}) {
    const cleanCat = String(category || '').trim() || 'Miscellaneous';
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      return { error: 'Expense amount must be greater than 0.' };
    }

    const shiftRes = await pool.query(
      `SELECT id FROM shifts WHERE company_id::text = $1::text AND status = 'active' ORDER BY start_time DESC LIMIT 1`,
      [companyId]
    );
    const shiftId = shiftRes.rows[0]?.id || null;

    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'record_expense',
        title: 'Record Cash Drawer Expense',
        summary: `Record ₱${numAmt.toFixed(2)} under ${cleanCat}`,
        details: [
          { label: 'Category', value: cleanCat },
          { label: 'Amount', value: `₱${numAmt.toFixed(2)}` },
          { label: 'Shift', value: shiftId ? `Shift #${shiftId}` : 'General (No Active Shift)' },
          ...(remarks ? [{ label: 'Remarks', value: String(remarks).trim() }] : []),
        ],
        payload: {
          category: cleanCat,
          amount: numAmt,
          remarks: String(remarks || '').trim(),
          shift_id: shiftId,
        },
      },
    };
  },

  async propose_bulk_price_update(companyId, { category = 'All', adjust_type = 'percent', value } = {}) {
    const val = Number(value);
    if (!Number.isFinite(val) || val === 0) {
      return { error: 'Provide a non-zero price adjustment value.' };
    }
    const cat = String(category || 'All').trim();
    const isAll = cat.toLowerCase() === 'all';
    const { rows } = await pool.query(
      `SELECT id, name, category, COALESCE(price, 0)::float AS price
         FROM products
        WHERE company_id::text = $1::text AND COALESCE(active, true) = true
          ${isAll ? '' : 'AND LOWER(COALESCE(category, \'\')) = LOWER($2)'}
        ORDER BY name ASC`,
      isAll ? [companyId] : [companyId, cat]
    );
    if (rows.length === 0) {
      return { error: `No active products found in category "${cat}".` };
    }

    const preview = rows.slice(0, 6).map((p) => {
      const next = adjust_type === 'percent'
        ? Math.max(0, Math.round(p.price * (1 + val / 100) * 100) / 100)
        : Math.max(0, Math.round((p.price + val) * 100) / 100);
      return { label: p.name, value: `₱${p.price.toFixed(2)} → ₱${next.toFixed(2)}` };
    });
    if (rows.length > 6) {
      preview.push({ label: 'Total Affected', value: `${rows.length} products` });
    }

    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'bulk_price_update',
        title: `Bulk Price Update (${rows.length} products)`,
        summary: `${adjust_type === 'percent' ? `${val > 0 ? '+' : ''}${val}%` : `${val > 0 ? '+' : ''}₱${val.toFixed(2)}`} on ${cat}`,
        details: [
          { label: 'Category', value: cat },
          { label: 'Adjustment', value: adjust_type === 'percent' ? `${val > 0 ? '+' : ''}${val}%` : `${val > 0 ? '+' : ''}₱${val.toFixed(2)}` },
          ...preview,
        ],
        payload: { category: cat, adjust_type, value: val },
      },
    };
  },

  async list_employees(companyId) {
    const { rows } = await pool.query(
      `SELECT id, username, name, role, COALESCE(active, true) AS active
         FROM employees
        WHERE company_id::text = $1::text
        ORDER BY name ASC`,
      [companyId]
    );
    return { employees: rows, count: rows.length };
  },

  async propose_add_employee(companyId, { name = '', username = '', pin = '', role = 'cashier' } = {}) {
    const cleanName = String(name || '').trim();
    const cleanUser = String(username || '').trim().toLowerCase().replace(/\s+/g, '');
    const cleanPin = String(pin || '').trim();
    const cleanRole = String(role || 'cashier').trim().toLowerCase();

    if (!cleanName) return { error: 'Full name is required.' };
    if (!cleanUser) return { error: 'Username is required.' };
    if (!/^\d{4}$/.test(cleanPin)) return { error: 'PIN must be exactly 4 numeric digits.' };
    if (!['cashier', 'waiter', 'manager', 'admin'].includes(cleanRole)) {
      return { error: 'Role must be one of: cashier, waiter, manager, admin.' };
    }

    const [dupUser, dupPin] = await Promise.all([
      pool.query(
        'SELECT id FROM employees WHERE LOWER(username) = LOWER($1) AND company_id::text = $2::text',
        [cleanUser, companyId]
      ),
      pool.query(
        'SELECT id FROM employees WHERE pin::text = $1 AND company_id::text = $2::text',
        [cleanPin, companyId]
      ),
    ]);
    if (dupUser.rows.length > 0) return { error: `Username "${cleanUser}" is already taken in this store.` };
    if (dupPin.rows.length > 0) return { error: `PIN "${cleanPin}" is already in use by another staff member. Ask for a different 4-digit PIN.` };

    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'add_employee',
        title: 'Add Staff / Employee',
        summary: `Add ${cleanName} (${cleanRole})`,
        details: [
          { label: 'Full Name', value: cleanName },
          { label: 'Username', value: cleanUser },
          { label: 'Role', value: cleanRole.toUpperCase() },
          { label: '4-Digit POS PIN', value: cleanPin },
        ],
        payload: { name: cleanName, username: cleanUser, pin: cleanPin, role: cleanRole },
      },
    };
  },

  async propose_update_employee(companyId, { name_or_username = '', name, role, pin, active } = {}) {
    const q = String(name_or_username || '').trim();
    if (!q) return { error: 'Employee name or username is required.' };
    const pattern = `%${q}%`;
    const { rows } = await pool.query(
      `SELECT id, username, name, role, COALESCE(active, true) AS active
         FROM employees
        WHERE company_id::text = $1::text
          AND (name ILIKE $2 OR username ILIKE $2)
        ORDER BY CASE WHEN LOWER(username) = LOWER($3) OR LOWER(name) = LOWER($3) THEN 0 ELSE 1 END, name ASC
        LIMIT 5`,
      [companyId, pattern, q]
    );
    if (rows.length === 0) return { error: `No employee found matching "${q}".` };
    if (rows.length > 1 && rows[0].name.toLowerCase() !== q.toLowerCase() && rows[0].username.toLowerCase() !== q.toLowerCase()) {
      return { ambiguous: true, message: `Multiple staff match "${q}".`, candidates: rows.map(r => ({ name: r.name, username: r.username, role: r.role })) };
    }

    const emp = rows[0];
    const updates = {};
    const details = [{ label: 'Staff', value: `${emp.name} (@${emp.username})` }];
    if (name !== undefined && String(name).trim()) {
      updates.name = String(name).trim();
      details.push({ label: 'Name', value: `${emp.name} → ${updates.name}` });
    }
    if (role !== undefined && String(role).trim()) {
      const r = String(role).trim().toLowerCase();
      if (!['cashier', 'waiter', 'manager', 'admin'].includes(r)) {
        return { error: 'Role must be one of: cashier, waiter, manager, admin.' };
      }
      updates.role = r;
      details.push({ label: 'Role', value: `${emp.role} → ${r.toUpperCase()}` });
    }
    if (pin !== undefined && String(pin).trim()) {
      const p = String(pin).trim();
      if (!/^\d{4}$/.test(p)) return { error: 'PIN must be exactly 4 numeric digits.' };
      const dupPin = await pool.query(
        'SELECT id FROM employees WHERE pin::text = $1 AND id != $2 AND company_id::text = $3::text',
        [p, emp.id, companyId]
      );
      if (dupPin.rows.length > 0) return { error: `PIN "${p}" is already in use by another employee.` };
      updates.pin = p;
      details.push({ label: 'POS PIN', value: `•••• → ${p}` });
    }
    if (active !== undefined) {
      updates.active = Boolean(active);
      details.push({ label: 'Status', value: `${emp.active ? 'Active' : 'Inactive'} → ${updates.active ? 'Active' : 'Inactive'}` });
    }
    if (Object.keys(updates).length === 0) {
      return { error: 'Specify at least one field to update (name, role, pin, or active).' };
    }

    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'update_employee',
        title: 'Update Staff Member',
        summary: `Update ${emp.name}`,
        details,
        payload: { employee_id: emp.id, current_name: emp.name, updates },
      },
    };
  },

  async propose_park_order(companyId, { items = [], customer_name = '', service_type = 'takeout' } = {}) {
    if (!Array.isArray(items) || items.length === 0) {
      return { error: 'At least one item with quantity is required.' };
    }

    const cartItems = [];
    const needsSize = [];
    const notFound = [];

    for (const raw of items.slice(0, 30)) {
      const q = String(raw.item_name || '').trim();
      const qty = Math.max(1, Number(raw.quantity) || 1);
      if (!q) continue;
      const pattern = `%${q}%`;

      const { rows } = await pool.query(
        `SELECT id, name, category, COALESCE(price, 0)::float AS price,
                COALESCE(stock_quantity, 0)::float AS stock_quantity, barcode, sku
           FROM products
          WHERE company_id::text = $1::text AND COALESCE(active, true) = true
            AND (name ILIKE $2 OR COALESCE(barcode,'') ILIKE $2 OR COALESCE(sku,'') ILIKE $2)
          ORDER BY CASE WHEN LOWER(name) = LOWER($3) THEN 0 WHEN LOWER(name) LIKE LOWER($3) || '%' THEN 1 ELSE 2 END, LENGTH(name) ASC
          LIMIT 1`,
        [companyId, pattern, q]
      );
      if (rows.length === 0) {
        notFound.push(q);
        continue;
      }

      const p = rows[0];
      const sizeRes = await pool.query(
        'SELECT id, size_name, price::float AS price FROM product_sizes WHERE product_id = $1 AND company_id::text = $2::text ORDER BY price ASC',
        [p.id, companyId]
      );

      let chosenPrice = p.price;
      let selectedSize = null;
      let sizeId = null;

      if (sizeRes.rows.length > 0) {
        const reqSize = String(raw.size_name || '').trim().toLowerCase();
        const matchSize = reqSize
          ? sizeRes.rows.find(s => s.size_name.toLowerCase() === reqSize || s.size_name.toLowerCase().includes(reqSize))
          : null;
        if (!matchSize) {
          needsSize.push({
            item_name: p.name,
            available_sizes: sizeRes.rows.map(s => `${s.size_name} (₱${Number(s.price).toFixed(2)})`),
          });
          continue;
        }
        chosenPrice = Number(matchSize.price);
        selectedSize = matchSize.size_name;
        sizeId = matchSize.id;
      }

      cartItems.push({
        id: p.id,
        name: p.name,
        category: p.category || 'General',
        price: chosenPrice,
        quantity: qty,
        barcode: p.barcode || '',
        sku: p.sku || '',
        selectedSize,
        size_id: sizeId,
        notes: String(raw.notes || '').trim(),
        displayName: selectedSize ? `${p.name} (${selectedSize})` : p.name,
      });
    }

    if (needsSize.length > 0) {
      return {
        needs_clarification: true,
        message: 'Some items have size options. Ask the customer which size they want.',
        needs_size: needsSize,
        not_found: notFound,
      };
    }
    if (cartItems.length === 0) {
      return { error: `Could not find any matching products (${notFound.join(', ')}).` };
    }

    const total = Math.round(cartItems.reduce((s, i) => s + i.price * i.quantity, 0) * 100) / 100;
    const itemCount = cartItems.reduce((s, i) => s + i.quantity, 0);
    const cleanCustomer = String(customer_name || '').trim();
    const cleanService = ['dine-in', 'takeout', 'delivery'].includes(String(service_type).toLowerCase())
      ? String(service_type).toLowerCase()
      : 'takeout';

    const details = cartItems.map(i => ({
      label: `${i.quantity}× ${i.displayName}`,
      value: `₱${(i.price * i.quantity).toFixed(2)}`,
    }));
    if (cleanCustomer) details.push({ label: 'Customer', value: cleanCustomer });
    details.push({ label: 'Service Type', value: cleanService.toUpperCase() });
    details.push({ label: 'Total', value: `₱${total.toFixed(2)}` });
    if (notFound.length > 0) details.push({ label: 'Not Found (skipped)', value: notFound.join(', ') });

    return {
      ready_for_confirmation: true,
      pending_action: {
        type: 'park_order',
        localOnly: true,
        title: `Park Order (${itemCount} items)`,
        summary: `Park ${itemCount} item(s) totaling ₱${total.toFixed(2)} into POS Hold/Recall`,
        details,
        payload: {
          items: cartItems,
          total,
          itemCount,
          customerName: cleanCustomer,
          serviceType: cleanService,
        },
      },
    };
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

/**
 * Executes a user-confirmed action from the POS AI Assistant inside a DB transaction.
 * Always scoped by companyId and logs stock changes into inventory_transactions.
 */
export async function executeAssistantAction(action, companyId, actorName = 'AI Assistant') {
  if (!action || !action.type || !action.payload) {
    throw new Error('Invalid action payload.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { type, payload } = action;

    if (type === 'adjust_stock') {
      const isIngredient = payload.item_type === 'ingredient';
      const qtyChange = Number(payload.quantity_change);
      if (!Number.isFinite(qtyChange)) throw new Error('Invalid quantity change.');

      if (isIngredient) {
        const curRes = await client.query(
          'SELECT id, name, current_stock FROM ingredients WHERE id::text = $1::text AND company_id::text = $2::text',
          [payload.item_id, companyId]
        );
        if (curRes.rows.length === 0) throw new Error('Ingredient not found.');
        const cur = Number(curRes.rows[0].current_stock || 0);
        const nextStock = Math.round((cur + qtyChange) * 100) / 100;
        await client.query(
          'UPDATE ingredients SET current_stock = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND company_id::text = $3::text',
          [nextStock, curRes.rows[0].id, companyId]
        );
        await client.query(
          `INSERT INTO inventory_transactions (ingredient_id, product_id, transaction_type, quantity_change, quantity_after, notes, created_by, company_id)
           VALUES ($1, NULL, $2, $3, $4, $5, $6, $7)`,
          [curRes.rows[0].id, qtyChange > 0 ? 'receive' : 'adjustment', qtyChange, nextStock, payload.notes || 'AI Assistant', actorName, companyId]
        );
        await client.query('COMMIT');
        return { message: `Updated ${curRes.rows[0].name} stock: ${cur} → ${nextStock} (${qtyChange >= 0 ? '+' : ''}${qtyChange}).` };
      } else {
        const curRes = await client.query(
          'SELECT id, name, stock_quantity FROM products WHERE id::text = $1::text AND company_id::text = $2::text',
          [payload.item_id, companyId]
        );
        if (curRes.rows.length === 0) throw new Error('Product not found.');
        const cur = Number(curRes.rows[0].stock_quantity || 0);
        const nextStock = Math.round((cur + qtyChange) * 100) / 100;
        await client.query(
          'UPDATE products SET stock_quantity = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND company_id::text = $3::text',
          [nextStock, curRes.rows[0].id, companyId]
        );
        await client.query(
          `INSERT INTO inventory_transactions (ingredient_id, product_id, transaction_type, quantity_change, quantity_after, notes, created_by, company_id)
           VALUES (NULL, $1, $2, $3, $4, $5, $6, $7)`,
          [curRes.rows[0].id, qtyChange > 0 ? 'receive' : 'adjustment', qtyChange, nextStock, payload.notes || 'AI Assistant', actorName, companyId]
        );
        await client.query('COMMIT');
        return { message: `Updated ${curRes.rows[0].name} stock: ${cur} → ${nextStock} (${qtyChange >= 0 ? '+' : ''}${qtyChange}).` };
      }
    }

    if (type === 'add_product') {
      const { name, category = 'General', price = 0, cost = 0, stock_quantity = 0, low_stock_threshold = 10, barcode = null, sku = null } = payload;
      const ins = await client.query(
        `INSERT INTO products (name, category, price, cost, stock_quantity, low_stock_threshold, barcode, sku, active, company_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, $9)
         RETURNING id, name, price, stock_quantity`,
        [name, category, price, cost, stock_quantity, low_stock_threshold, barcode, sku, companyId]
      );
      const created = ins.rows[0];
      if (Number(stock_quantity) > 0) {
        await client.query(
          `INSERT INTO inventory_transactions (ingredient_id, product_id, transaction_type, quantity_change, quantity_after, notes, created_by, company_id)
           VALUES (NULL, $1, 'receive', $2, $2, 'Initial stock via AI Assistant', $3, $4)`,
          [created.id, Number(stock_quantity), actorName, companyId]
        );
      }
      await client.query('COMMIT');
      return { message: `Added "${created.name}" at ₱${Number(created.price || 0).toFixed(2)} with stock ${created.stock_quantity}.`, product: created };
    }

    if (type === 'update_product') {
      const { item_id, updates = {} } = payload;
      const allowed = ['price', 'cost', 'low_stock_threshold', 'category', 'barcode'];
      const sets = [];
      const params = [];
      let idx = 1;
      for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(updates, key)) {
          sets.push(`${key} = $${idx++}`);
          params.push(updates[key]);
        }
      }
      if (sets.length === 0) throw new Error('No valid fields to update.');
      params.push(item_id, companyId);
      const upd = await client.query(
        `UPDATE products SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
          WHERE id::text = $${idx++}::text AND company_id::text = $${idx}::text
          RETURNING id, name`,
        params
      );
      if (upd.rows.length === 0) throw new Error('Product not found.');
      await client.query('COMMIT');
      return { message: `Updated "${upd.rows[0].name}" successfully.` };
    }

    if (type === 'delete_product') {
      const upd = await client.query(
        `UPDATE products SET active = false, updated_at = CURRENT_TIMESTAMP
          WHERE id::text = $1::text AND company_id::text = $2::text
          RETURNING id, name`,
        [payload.item_id, companyId]
      );
      if (upd.rows.length === 0) throw new Error('Product not found.');
      await client.query('COMMIT');
      return { message: `Deactivated "${upd.rows[0].name}" (removed from active catalog; sales history preserved).` };
    }

    if (type === 'batch_restock') {
      const list = Array.isArray(payload.items) ? payload.items : [];
      if (list.length === 0) throw new Error('No items in batch restock.');
      let updatedCount = 0;
      for (const item of list) {
        const qty = Number(item.quantity);
        if (!Number.isFinite(qty) || qty <= 0) continue;
        if (item.item_type === 'ingredient') {
          const curRes = await client.query(
            'SELECT id, current_stock, cost_per_unit FROM ingredients WHERE id::text = $1::text AND company_id::text = $2::text',
            [item.item_id, companyId]
          );
          if (curRes.rows.length === 0) continue;
          const next = Math.round((Number(curRes.rows[0].current_stock || 0) + qty) * 100) / 100;
          const nextCost = item.cost !== null && item.cost !== undefined ? item.cost : curRes.rows[0].cost_per_unit;
          await client.query(
            'UPDATE ingredients SET current_stock = $1, cost_per_unit = $2, last_expiry_date = COALESCE($3, last_expiry_date), updated_at = CURRENT_TIMESTAMP WHERE id = $4 AND company_id::text = $5::text',
            [next, nextCost, item.expiry_date || null, curRes.rows[0].id, companyId]
          );
          await client.query(
            `INSERT INTO inventory_transactions (ingredient_id, product_id, transaction_type, quantity_change, quantity_after, notes, created_by, expiry_date, company_id)
             VALUES ($1, NULL, 'receive', $2, $3, $4, $5, $6, $7)`,
            [curRes.rows[0].id, qty, next, payload.notes || 'AI Batch Restock', actorName, item.expiry_date || null, companyId]
          );
          updatedCount += 1;
        } else {
          const curRes = await client.query(
            'SELECT id, stock_quantity, cost FROM products WHERE id::text = $1::text AND company_id::text = $2::text',
            [item.item_id, companyId]
          );
          if (curRes.rows.length === 0) continue;
          const next = Math.round((Number(curRes.rows[0].stock_quantity || 0) + qty) * 100) / 100;
          const nextCost = item.cost !== null && item.cost !== undefined ? item.cost : curRes.rows[0].cost;
          await client.query(
            'UPDATE products SET stock_quantity = $1, cost = $2, last_expiry_date = COALESCE($3, last_expiry_date), updated_at = CURRENT_TIMESTAMP WHERE id = $4 AND company_id::text = $5::text',
            [next, nextCost, item.expiry_date || null, curRes.rows[0].id, companyId]
          );
          await client.query(
            `INSERT INTO inventory_transactions (ingredient_id, product_id, transaction_type, quantity_change, quantity_after, notes, created_by, expiry_date, company_id)
             VALUES (NULL, $1, 'receive', $2, $3, $4, $5, $6, $7)`,
            [curRes.rows[0].id, qty, next, payload.notes || 'AI Batch Restock', actorName, item.expiry_date || null, companyId]
          );
          updatedCount += 1;
        }
      }
      await client.query('COMMIT');
      return { message: `Restocked ${updatedCount} item(s) successfully.` };
    }

    if (type === 'record_expense') {
      await client.query(`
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
      await client.query(
        `INSERT INTO cash_drawer_expenses (company_id, shift_id, employee_name, category, amount, remarks)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [companyId, payload.shift_id || null, actorName, payload.category, payload.amount, payload.remarks || '']
      );
      await client.query('COMMIT');
      return { message: `Recorded ₱${Number(payload.amount).toFixed(2)} expense under "${payload.category}".` };
    }

    if (type === 'bulk_price_update') {
      const { category = 'All', adjust_type = 'percent', value } = payload;
      const val = Number(value);
      const isAll = String(category).toLowerCase() === 'all';
      const upd = adjust_type === 'percent'
        ? await client.query(
            `UPDATE products
                SET price = GREATEST(0, ROUND((COALESCE(price, 0) * (1 + $1 / 100.0))::numeric, 2)),
                    updated_at = CURRENT_TIMESTAMP
              WHERE company_id::text = $2::text AND COALESCE(active, true) = true
                ${isAll ? '' : 'AND LOWER(COALESCE(category, \'\')) = LOWER($3)'}
              RETURNING id`,
            isAll ? [val, companyId] : [val, companyId, category]
          )
        : await client.query(
            `UPDATE products
                SET price = GREATEST(0, ROUND((COALESCE(price, 0) + $1)::numeric, 2)),
                    updated_at = CURRENT_TIMESTAMP
              WHERE company_id::text = $2::text AND COALESCE(active, true) = true
                ${isAll ? '' : 'AND LOWER(COALESCE(category, \'\')) = LOWER($3)'}
              RETURNING id`,
            isAll ? [val, companyId] : [val, companyId, category]
          );
      await client.query('COMMIT');
      return { message: `Updated prices on ${upd.rows.length} product(s) in "${category}".` };
    }

    if (type === 'add_employee') {
      const { name, username, pin, role = 'cashier' } = payload;
      const ins = await client.query(
        `INSERT INTO employees (username, pin, name, role, company_id, password_hash, permissions)
         VALUES ($1, $2, $3, $4, $5, $6, '{}')
         RETURNING id, username, name, role`,
        [username.toLowerCase().trim(), pin, name, role, companyId, pin]
      );
      await client.query('COMMIT');
      const created = ins.rows[0];
      return { message: `Added ${created.name} (@${created.username}) as ${created.role.toUpperCase()} with PIN ${pin}.` };
    }

    if (type === 'update_employee') {
      const { employee_id, updates = {} } = payload;
      const allowed = ['name', 'role', 'pin', 'active'];
      const sets = [];
      const params = [];
      let idx = 1;
      for (const k of allowed) {
        if (Object.prototype.hasOwnProperty.call(updates, k)) {
          sets.push(`${k} = $${idx++}`);
          params.push(updates[k]);
        }
      }
      if (sets.length === 0) throw new Error('No employee fields to update.');
      params.push(employee_id, companyId);
      const upd = await client.query(
        `UPDATE employees SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
          WHERE id = $${idx++} AND company_id::text = $${idx}::text
          RETURNING id, name, role, active`,
        params
      );
      if (upd.rows.length === 0) throw new Error('Employee not found.');
      await client.query('COMMIT');
      return { message: `Updated staff member "${upd.rows[0].name}" successfully.` };
    }

    throw new Error(`Unsupported action type: ${type}`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
