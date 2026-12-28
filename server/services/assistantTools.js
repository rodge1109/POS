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

    throw new Error(`Unsupported action type: ${type}`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
