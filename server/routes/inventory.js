import express from 'express';
import pool from '../config/database.js';
import { parseCsvLine } from '../utils/csvParser.js';

const router = express.Router();
const toNum = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

// ============== INGREDIENTS MANAGEMENT ==============

// GET all ingredients
router.get('/ingredients', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM ingredients
      WHERE company_id::uuid = $1::uuid
      ORDER BY name ASC
    `, [req.company_id]);
    res.json({ success: true, ingredients: result.rows });
  } catch (error) {
    console.error('Error fetching ingredients:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch ingredients' });
  }
});

// GET ingredients with low stock
router.get('/ingredients/low-stock', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM ingredients
      WHERE current_stock <= reorder_level AND company_id::uuid = $1::uuid
      ORDER BY current_stock ASC
    `, [req.company_id]);
    res.json({ success: true, ingredients: result.rows, count: result.rows.length });
  } catch (error) {
    console.error('Error fetching low stock ingredients:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch low stock items' });
  }
});

// GET single ingredient
router.get('/ingredients/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM ingredients WHERE id = $1 AND company_id::uuid = $2::uuid',
      [id, req.company_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Ingredient not found' });
    }
    res.json({ success: true, ingredient: result.rows[0] });
  } catch (error) {
    console.error('Error fetching ingredient:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch ingredient' });
  }
});

// POST create ingredient
router.post('/ingredients', async (req, res) => {
  try {
    const { name, unit, current_stock = 0, reorder_level = 0, supplier, cost_per_unit = 0 } = req.body;

    if (!name || !unit) {
      return res.status(400).json({ success: false, error: 'Name and unit are required' });
    }

    const result = await pool.query(
      `INSERT INTO ingredients (name, unit, current_stock, reorder_level, supplier, cost_per_unit, company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [name, unit, current_stock, reorder_level, supplier || null, cost_per_unit, req.company_id]
    );

    res.json({ success: true, ingredient: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') { // Unique constraint violation
      return res.status(400).json({ success: false, error: 'Ingredient with this name already exists' });
    }
    console.error('Error creating ingredient:', error);
    res.status(500).json({ success: false, error: 'Failed to create ingredient' });
  }
});

// POST create packaged item (ingredient + recipe link)
router.post('/packaged', async (req, res) => {
  const client = await pool.connect();
  try {
    const { product_id, name, unit = 'pc', current_stock, reorder_level, cost_per_unit, quantity_required = 1 } = req.body;

    if (!product_id || !name) {
      return res.status(400).json({ success: false, error: 'product_id and name are required' });
    }

    await client.query('BEGIN');

    const ingResult = await client.query(
      `INSERT INTO ingredients (name, unit, current_stock, reorder_level, supplier, cost_per_unit, company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, unit, current_stock, reorder_level, cost_per_unit`,
      [name, unit, parseFloat(current_stock) || 0, parseFloat(reorder_level) || 0, null, parseFloat(cost_per_unit) || 0, req.company_id]
    );
    const ingredient = ingResult.rows[0];

    // Link to recipe: packaged item consumes itself as a single ingredient unit
    await client.query(
      `INSERT INTO product_composition (product_id, ingredient_id, quantity_required, company_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [product_id, ingredient.id, quantity_required, req.company_id]
    );

    await client.query('COMMIT');
    res.status(201).json({ success: true, ingredient });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error creating packaged item:', error);
    res.status(500).json({ success: false, error: 'Failed to create packaged item' });
  } finally {
    client.release();
  }
});

// DELETE ingredient
router.delete('/ingredients/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'DELETE FROM ingredients WHERE id = $1 AND company_id = $2 RETURNING id',
      [id, req.company_id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Ingredient not found' });
    }

    res.json({ success: true, message: 'Ingredient deleted successfully' });
  } catch (error) {
    if (error.code === '23503') {
      return res.status(400).json({ success: false, error: 'Cannot delete: this ingredient is used in recipes or transactions.' });
    }
    console.error('Error deleting ingredient:', error);
    res.status(500).json({ success: false, error: 'Failed to delete ingredient' });
  }
});

// GET CSV template for bulk ingredients
router.get('/ingredients/template', (req, res) => {
  const template = 'name,unit,current_stock,reorder_level,cost_per_unit,supplier\nSample Ingredient,pc,0,0,0,Supplier Name\n';
  res.header('Content-Type', 'text/csv');
  res.attachment('ingredients_template.csv');
  res.send(template);
});

// POST bulk upload ingredients via CSV
router.post('/ingredients/bulk', async (req, res) => {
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

    // CSV parsing helper
    const parseCsvLine = (line) => {
      const out = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          out.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    };

    // Parse headers to be more flexible
    const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase().trim().replace(/^\uFEFF/, ''));
    const nameIdx = headers.indexOf('name');
    const unitIdx = headers.indexOf('unit');
    const stockIdx = headers.indexOf('current_stock');
    const reorderIdx = headers.indexOf('reorder_level');
    const costIdx = headers.indexOf('cost_per_unit');
    const supplierIdx = headers.indexOf('supplier');

    if (nameIdx === -1 || unitIdx === -1) {
      return res.status(400).json({ success: false, error: 'CSV must contain "name" and "unit" headers' });
    }

    const parseSafeFloat = (val, defaultVal = 0) => {
      if (!val) return defaultVal;
      const clean = String(val).replace(/[^\d.-]/g, '');
      const n = parseFloat(clean);
      return isFinite(n) ? n : defaultVal;
    };

    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const parts = parseCsvLine(lines[i]);
      if (parts.length < 2) continue;

      const name = parts[nameIdx];
      const unit = parts[unitIdx];
      if (!name || !unit) continue;

      rows.push({
        name,
        unit,
        current_stock: stockIdx !== -1 ? parseSafeFloat(parts[stockIdx]) : 0,
        reorder_level: reorderIdx !== -1 ? parseSafeFloat(parts[reorderIdx]) : 0,
        cost_per_unit: costIdx !== -1 ? parseSafeFloat(parts[costIdx]) : 0,
        supplier: supplierIdx !== -1 ? (parts[supplierIdx] || null) : null
      });
    }

    if (rows.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid rows to import' });
    }

    // Safety: Deduplicate rows by name (keeping the last one)
    const uniqueRowsMap = new Map();
    for (const row of rows) {
      uniqueRowsMap.set(row.name, row);
    }
    const finalRows = Array.from(uniqueRowsMap.values());

    await client.query('BEGIN');
    try {
      const insertedIngredients = [];
      for (const r of finalRows) {
        const existing = await client.query(
          'SELECT id FROM ingredients WHERE LOWER(name) = LOWER($1) AND company_id::text = $2::text LIMIT 1',
          [r.name, req.company_id]
        );
        let rowRes;
        if (existing.rows.length > 0) {
          rowRes = await client.query(
            `UPDATE ingredients
             SET unit = $1,
                 current_stock = $2,
                 reorder_level = $3,
                 cost_per_unit = $4,
                 supplier = $5,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $6
             RETURNING id, name, current_stock`,
            [r.unit, r.current_stock, r.reorder_level, r.cost_per_unit, r.supplier, existing.rows[0].id]
          );
        } else {
          rowRes = await client.query(
            `INSERT INTO ingredients (name, unit, current_stock, reorder_level, cost_per_unit, supplier, company_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id, name, current_stock`,
            [r.name, r.unit, r.current_stock, r.reorder_level, r.cost_per_unit, r.supplier, req.company_id]
          );
        }
        insertedIngredients.push(rowRes.rows[0]);
      }

      // Batch insert ledger entries for ALL ingredients
      if (insertedIngredients.length > 0) {
        const iIds = insertedIngredients.map(i => i.id);
        const iStocks = insertedIngredients.map(i => i.current_stock);
        const iTypes = insertedIngredients.map(() => 'manual_adjustment');
        const iChanges = insertedIngredients.map(() => 0);
        const iNotes = insertedIngredients.map(() => 'Bulk CSV Import/Update');
        const iActors = insertedIngredients.map(() => 'admin');
        const iCompanies = insertedIngredients.map(() => req.company_id);

        await client.query(`
          INSERT INTO inventory_transactions (ingredient_id, transaction_type, quantity_change, quantity_after, notes, created_by, company_id)
          SELECT * FROM UNNEST($1::int[], $2::text[], $3::numeric[], $4::numeric[], $5::text[], $6::text[], $7::uuid[])
        `, [iIds, iTypes, iChanges, iStocks, iNotes, iActors, iCompanies]);
      }

      await client.query('COMMIT');
      res.json({ success: true, imported: insertedIngredients.length, ingredients: insertedIngredients });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Error during ingredients bulk transaction:', err);
      throw err;
    }
  } catch (error) {
    console.error('Error bulk uploading ingredients:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to import ingredients',
      detail: error.detail || null,
      code: error.code || null
    });
  } finally {
    client.release();
  }
});

// PUT update ingredient
router.put('/ingredients/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, unit, reorder_level, supplier, cost_per_unit } = req.body;

    const result = await pool.query(
      `UPDATE ingredients
       SET name = COALESCE($1, name),
           unit = COALESCE($2, unit),
           reorder_level = COALESCE($3, reorder_level),
           supplier = COALESCE($4, supplier),
           cost_per_unit = COALESCE($5, cost_per_unit),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6 AND company_id = $7 RETURNING *`,
      [name, unit, reorder_level, supplier, cost_per_unit, id, req.company_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Ingredient not found' });
    }

    res.json({ success: true, ingredient: result.rows[0] });

    // Auto-update product costs in background
    updateProductCosts(req.company_id).catch(err => console.error('Background cost update error:', err));
  } catch (error) {
    console.error('Error updating ingredient:', error);
    res.status(500).json({ success: false, error: 'Failed to update ingredient' });
  }
});

/**
 * Recalculate all product costs based on their current ingredient weighted averages.
 */
export async function updateProductCosts(company_id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Update Costs for Products without sizes (Base Items)
    await client.query(`
      UPDATE products p
      SET cost = COALESCE((
        SELECT SUM(pc.quantity_required * i.cost_per_unit)
        FROM product_composition pc
        JOIN ingredients i ON pc.ingredient_id = i.id
        WHERE pc.product_id = p.id 
        AND pc.size_id IS NULL
        AND pc.company_id = p.company_id
      ), 0),
      updated_at = CURRENT_TIMESTAMP
      WHERE p.company_id = $1::uuid
    `, [company_id]);

    // 2. Update Costs for Product Sizes
    await client.query(`
      UPDATE product_sizes ps
      SET cost = COALESCE((
        SELECT SUM(pc.quantity_required * i.cost_per_unit)
        FROM product_composition pc
        JOIN ingredients i ON pc.ingredient_id = i.id
        WHERE pc.product_id = ps.product_id 
        AND pc.size_id = ps.id
        AND pc.company_id = ps.company_id
      ), 0)
      WHERE ps.company_id = $1::uuid
    `, [company_id]);

    await client.query('COMMIT');
    console.log(`Product costs recalculated for company ${company_id}`);
    return true;
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    console.error('Error updating product costs:', error);
    return false;
  } finally {
    client.release();
  }
}

// POST manual trigger to recalculate all product costs
router.post('/recalculate-costs', async (req, res) => {
  try {
    const success = await updateProductCosts(req.company_id);
    if (success) {
      res.json({ success: true, message: 'Product costs recalculated successfully based on current ingredient rates.' });
    } else {
      res.status(500).json({ success: false, error: 'Failed to recalculate costs' });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============== INVENTORY TRANSACTIONS ==============

// POST add inventory transaction (manual adjustment)
router.post('/adjust', async (req, res) => {
  const client = await pool.connect();
  try {
    const { ingredient_id, product_id, quantity_change, notes, created_by = 'manual', invoice_cost, expiry_date } = req.body;

    if ((!ingredient_id && !product_id) || quantity_change === undefined) {
      return res.status(400).json({ success: false, error: 'Item ID and quantity change are required' });
    }

    await client.query('BEGIN');

    let currentStock, currentCost, tableName, idCol;
    if (ingredient_id) {
      tableName = 'ingredients';
      idCol = 'id';
      const result = await client.query('SELECT current_stock, cost_per_unit FROM ingredients WHERE id = $1 AND company_id = $2', [ingredient_id, req.company_id]);
      if (result.rows.length === 0) throw new Error('Ingredient not found');
      currentStock = parseFloat(result.rows[0].current_stock || 0);
      currentCost = parseFloat(result.rows[0].cost_per_unit || 0);
    } else {
      tableName = 'products';
      idCol = 'id';
      const result = await client.query('SELECT stock_quantity, cost FROM products WHERE id = $1 AND company_id = $2', [product_id, req.company_id]);
      if (result.rows.length === 0) throw new Error('Product not found');
      currentStock = parseFloat(result.rows[0].stock_quantity || 0);
      currentCost = parseFloat(result.rows[0].cost || 0);
    }

    const qtyChange = parseFloat(quantity_change);
    const newStock = Math.round((currentStock + qtyChange) * 100) / 100;

    if (newStock < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'Insufficient stock' });
    }

    let newCostPerUnit = currentCost;
    if (qtyChange > 0 && invoice_cost !== undefined && invoice_cost !== null) {
      const invCost = parseFloat(invoice_cost);
      if (invCost >= 0) {
        const currentTotalValue = currentStock * currentCost;
        const newReceivedValue = qtyChange * invCost;
        newCostPerUnit = newStock > 0 ? Math.round(((currentTotalValue + newReceivedValue) / newStock) * 100) / 100 : invCost;
      }
    }

    // Update stock, cost, and last expiry date
    const updateQuery = ingredient_id
      ? `UPDATE ingredients SET current_stock = $1, cost_per_unit = $2, last_expiry_date = COALESCE($3, last_expiry_date), updated_at = CURRENT_TIMESTAMP WHERE id = $4 AND company_id = $5`
      : `UPDATE products SET stock_quantity = $1, cost = $2, last_expiry_date = COALESCE($3, last_expiry_date), updated_at = CURRENT_TIMESTAMP WHERE id = $4 AND company_id = $5`;

    await client.query(updateQuery, [newStock, newCostPerUnit, expiry_date || null, ingredient_id || product_id, req.company_id]);

    // Record transaction with expiry date
    const transactionResult = await client.query(
      `INSERT INTO inventory_transactions (ingredient_id, product_id, transaction_type, quantity_change, quantity_after, notes, created_by, expiry_date, company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [ingredient_id || null, product_id || null, qtyChange > 0 ? 'receive' : 'adjustment', quantity_change, newStock, notes || null, created_by, expiry_date || null, req.company_id]
    );

    await client.query('COMMIT');
    res.json({ success: true, transaction: transactionResult.rows[0] });

    // Auto-update product costs in background if an ingredient was adjusted
    if (ingredient_id) {
      updateProductCosts(req.company_id).catch(err => console.error('Background cost update error:', err));
    }
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (e) { /* ignore */ }
    }
    console.error('Error adjusting inventory:', error);
    res.status(500).json({ success: false, error: 'Failed to adjust inventory: ' + error.message });
  } finally {
    if (client) client.release();
  }
});

// GET inventory transactions for an ingredient OR product
router.get('/transactions/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { type = 'ingredient', limit = 100, offset = 0 } = req.query;
    const column = type === 'product' ? 'product_id' : 'ingredient_id';

    const result = await pool.query(
      `SELECT 
        it.*, 
        p.name as product_name, 
        ps.size_name as size_name
       FROM inventory_transactions it
       LEFT JOIN products p ON it.product_id = p.id AND it.company_id = p.company_id
       LEFT JOIN product_sizes ps ON it.size_id = ps.id AND it.company_id = ps.company_id
       WHERE it.${column} = $1 AND it.company_id = $2
       ORDER BY it.created_at DESC, it.id DESC
       LIMIT $3 OFFSET $4`,
      [id, req.company_id, parseInt(limit), parseInt(offset)]
    );

    const countResult = await pool.query(
      `SELECT COUNT(*) as total FROM inventory_transactions WHERE ${column} = $1 AND company_id = $2`,
      [id, req.company_id]
    );



    res.json({
      success: true,
      transactions: result.rows,
      total: parseInt(countResult.rows[0].total)
    });
  } catch (error) {
    console.error('Error fetching inventory transactions:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch transactions' });
  }
});

// ============== PRODUCT COMPOSITION (RECIPES) ==============

// GET product recipe (ingredients needed)
router.get('/recipes/:productId', async (req, res) => {
  try {
    const { productId } = req.params;
    const result = await pool.query(`
      SELECT pc.id, pc.product_id, pc.ingredient_id, pc.quantity_required, pc.size_id,
             i.name as ingredient_name, i.unit, i.current_stock, i.cost_per_unit,
             s.size_name as size_name
      FROM product_composition pc
      LEFT JOIN ingredients i ON pc.ingredient_id = i.id
      LEFT JOIN product_sizes s ON pc.size_id = s.id
      WHERE pc.product_id::text = $1::text AND pc.company_id::uuid = $2::uuid
    `, [productId, req.company_id]);
    res.json({ success: true, recipe: result.rows });
  } catch (error) {
    console.error('Error fetching recipe:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch recipe' });
  }
});

// POST auto-link products and ingredients with matching names
router.post('/recipes/auto-link', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Find products and ingredients with identical names that aren't already linked
    const matches = await client.query(`
      SELECT p.id as product_id, i.id as ingredient_id, p.name
      FROM products p
      JOIN ingredients i ON LOWER(TRIM(p.name)) = LOWER(TRIM(i.name)) AND p.company_id = i.company_id
      LEFT JOIN product_composition pc ON p.id = pc.product_id AND i.id = pc.ingredient_id AND p.company_id = pc.company_id
      WHERE p.company_id = $1 AND pc.id IS NULL
    `, [req.company_id]);

    if (matches.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.json({ success: true, message: 'No new matching products and ingredients found.', linked_count: 0 });
    }

    const linkedItems = [];
    for (const match of matches.rows) {
      const result = await client.query(
        `INSERT INTO product_composition (product_id, ingredient_id, quantity_required, company_id)
         VALUES ($1, $2, 1, $3)
         RETURNING *`,
        [match.product_id, match.ingredient_id, req.company_id]
      );
      linkedItems.push({ name: match.name, ...result.rows[0] });
    }

    await client.query('COMMIT');
    res.json({ success: true, message: `Successfully auto-linked ${linkedItems.length} matching items.`, linked_count: linkedItems.length, items: linkedItems });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error auto-linking recipes:', error);
    res.status(500).json({ success: false, error: 'Failed to auto-link matching items' });
  } finally {
    client.release();
  }
});

// GET all products with their recipes
router.get('/recipes', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT DISTINCT p.id, p.name, p.category, p.price,
        (SELECT COUNT(*) FROM product_composition WHERE product_id = p.id AND company_id = $1) as ingredient_count
      FROM products p
      LEFT JOIN product_composition pc ON p.id = pc.product_id AND p.company_id = pc.company_id
      WHERE p.company_id = $1
      ORDER BY p.name
    `, [req.company_id]);

    res.json({ success: true, products: result.rows });
  } catch (error) {
    console.error('Error fetching recipes:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch recipes' });
  }
});

// GET specific product recipe
router.get('/recipes/:productId', async (req, res) => {
  try {
    const { productId } = req.params;
    const result = await pool.query(`
      SELECT 
        pc.id as composition_id,
        pc.ingredient_id,
        pc.quantity_required,
        pc.size_id,
        ps.size_name as size_name,
        i.name as ingredient_name,
        i.unit,
        i.current_stock,
        i.cost_per_unit
      FROM product_composition pc
      JOIN ingredients i ON pc.ingredient_id = i.id
      LEFT JOIN product_sizes ps ON pc.size_id = ps.id
      WHERE pc.product_id = $1 AND pc.company_id = $2
    `, [productId, req.company_id]);
    res.json({ success: true, recipe: result.rows });
  } catch (error) {
    console.error('Error fetching product recipe:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// POST add ingredient to recipe
router.post('/recipes/:productId/ingredients', async (req, res) => {
  try {
    const { productId } = req.params;
    const { ingredient_id, quantity_required, size_id } = req.body;

    if (!ingredient_id || !quantity_required) {
      return res.status(400).json({ success: false, error: 'Ingredient ID and quantity are required' });
    }

    const productResult = await pool.query('SELECT id FROM products WHERE id = $1 AND company_id = $2', [productId, req.company_id]);
    if (productResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }

    // Check if link already exists for this size
    const existing = await pool.query(
      'SELECT id FROM product_composition WHERE product_id = $1 AND ingredient_id = $2 AND (size_id = $3 OR (size_id IS NULL AND $3 IS NULL)) AND company_id = $4',
      [productId, ingredient_id, size_id || null, req.company_id]
    );

    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, error: 'This ingredient is already linked to this product size' });
    }

    const result = await pool.query(
      `INSERT INTO product_composition (product_id, ingredient_id, quantity_required, size_id, company_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [productId, ingredient_id, quantity_required, size_id || null, req.company_id]
    );
    res.json({ success: true, composition: result.rows[0] });

    // Auto-update product costs
    updateProductCosts(req.company_id).catch(err => console.error('Background cost update error:', err));
  } catch (error) {
    console.error('Error adding recipe ingredient:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// PUT update recipe ingredient
router.put('/recipes/:productId/ingredients/:ingredientId', async (req, res) => {
  try {
    const { productId, ingredientId } = req.params;
    const { quantity_required, size_id } = req.body;

    const result = await pool.query(
      `UPDATE product_composition 
       SET quantity_required = $1, updated_at = CURRENT_TIMESTAMP
       WHERE product_id = $2 AND ingredient_id = $3 AND (size_id = $4 OR (size_id IS NULL AND $4 IS NULL)) AND company_id = $5
       RETURNING *`,
      [quantity_required, productId, ingredientId, size_id || null, req.company_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Recipe item not found' });
    }
    res.json({ success: true, composition: result.rows[0] });

    // Auto-update product costs
    updateProductCosts(req.company_id).catch(err => console.error('Background cost update error:', err));
  } catch (error) {
    console.error('Error updating recipe ingredient:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// DELETE recipe ingredient
router.delete('/recipes/:productId/ingredients/:ingredientId', async (req, res) => {
  try {
    const { productId, ingredientId } = req.params;
    const { size_id } = req.query; // Optional size filter

    let query = 'DELETE FROM product_composition WHERE product_id = $1 AND ingredient_id = $2 AND company_id = $3';
    let params = [productId, ingredientId, req.company_id];

    if (size_id) {
      query += ' AND (size_id = $4 OR (size_id IS NULL AND $4 IS NULL))';
      params.push(size_id);
    } else {
      query += ' AND size_id IS NULL';
    }

    const result = await pool.query(query, params);
    res.json({ success: true, message: 'Ingredient removed from recipe' });

    // Auto-update product costs
    updateProductCosts(req.company_id).catch(err => console.error('Background cost update error:', err));
  } catch (error) {
    console.error('Error deleting recipe ingredient:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// ============== INVENTORY STATUS ==============

// GET all batches with expiry dates
router.get('/expiring-batches', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        it.id,
        it.ingredient_id,
        it.product_id,
        it.quantity_change,
        it.expiry_date,
        it.created_at,
        i.name as ingredient_name,
        i.unit,
        p.name as product_name
      FROM inventory_transactions it
      LEFT JOIN ingredients i ON it.ingredient_id = i.id AND it.company_id = i.company_id
      LEFT JOIN products p ON it.product_id = p.id AND it.company_id = p.company_id
      WHERE it.expiry_date IS NOT NULL 
      AND it.company_id = $1
      AND it.quantity_change > 0
      ORDER BY it.expiry_date ASC
    `, [req.company_id]);

    res.json({ success: true, batches: result.rows });
  } catch (error) {
    console.error('Error fetching expiring batches:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// GET inventory status (all ingredients with stock levels)
router.get('/status', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        *,
        CASE 
          WHEN current_stock <= reorder_level THEN 'low'
          WHEN current_stock > (reorder_level * 2) THEN 'high'
          ELSE 'normal'
        END as stock_status,
        (current_stock * cost_per_unit) as stock_value
      FROM ingredients
      WHERE company_id = $1
      ORDER BY stock_status DESC, name ASC
    `, [req.company_id]);

    const lowStockCount = result.rows.filter(i => i.stock_status === 'low').length;
    const totalValue = result.rows.reduce((sum, i) => sum + toNum(i.stock_value), 0);

    res.json({
      success: true,
      inventory: result.rows,
      summary: {
        total_items: result.rows.length,
        low_stock_count: lowStockCount,
        total_inventory_value: parseFloat(totalValue.toFixed(2))
      }
    });
  } catch (error) {
    console.error('Error fetching inventory status:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch inventory status' });
  }
});

// GET inventory analytics
router.get('/analytics', async (req, res) => {
  try {
    const topUsed = await pool.query(`
      SELECT i.name, i.unit, COUNT(it.id) as usage_count
      FROM ingredients i
      LEFT JOIN inventory_transactions it ON i.id = it.ingredient_id AND i.company_id = it.company_id
      WHERE it.transaction_type = 'order_deduction' AND i.company_id = $1
      GROUP BY i.id, i.name, i.unit
      ORDER BY usage_count DESC
      LIMIT 10
    `, [req.company_id]);

    const costDistribution = await pool.query(`
      SELECT name, (current_stock * cost_per_unit) as stock_value
      FROM ingredients
      WHERE current_stock > 0 AND company_id = $1
      ORDER BY stock_value DESC
      LIMIT 10
    `, [req.company_id]);

    res.json({
      success: true,
      topUsedIngredients: topUsed.rows,
      costDistribution: costDistribution.rows
    });
  } catch (error) {
    console.error('Error fetching inventory analytics:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch analytics' });
  }
});

// ============== INVENTORY REPORTS ==============

// GET Stock Status Report
router.get('/reports/stock-status', async (req, res) => {
  try {
    const { type = 'ingredient' } = req.query;
    let query;
    let params = [req.company_id];

    if (type === 'product') {
      query = `
        SELECT 
          id::text as id, name, category as unit, stock_quantity as current_stock, low_stock_threshold as reorder_level, 
          'Retail' as supplier, COALESCE(cost, 0) as cost_per_unit,
          (stock_quantity * COALESCE(cost, 0)) as stock_value,
          CASE 
            WHEN stock_quantity <= low_stock_threshold THEN 'Critical'
            WHEN stock_quantity <= (low_stock_threshold * 1.5) THEN 'Low'
            WHEN stock_quantity > (low_stock_threshold * 3) THEN 'High'
            ELSE 'Normal'
          END as status,
          ROUND(((stock_quantity - low_stock_threshold) / GREATEST(low_stock_threshold, 1) * 100)::numeric, 2) as stock_level_percentage,
          CASE
            WHEN stock_quantity <= low_stock_threshold THEN (low_stock_threshold * 2 - stock_quantity)
            ELSE 0
          END as suggested_reorder_qty,
          created_at, updated_at
        FROM products
        WHERE company_id = $1
        ORDER BY category ASC, name ASC`;
    } else {
      query = `
        SELECT 
          id::text as id, name, unit, current_stock, reorder_level, supplier, cost_per_unit,
          (current_stock * cost_per_unit) as stock_value,
          CASE 
            WHEN current_stock <= reorder_level THEN 'Critical'
            WHEN current_stock <= (reorder_level * 1.5) THEN 'Low'
            WHEN current_stock > (reorder_level * 3) THEN 'High'
            ELSE 'Normal'
          END as status,
          ROUND(((current_stock - reorder_level) / GREATEST(reorder_level, 1) * 100)::numeric, 2) as stock_level_percentage,
          CASE
            WHEN current_stock <= reorder_level THEN (reorder_level * 2 - current_stock)
            ELSE 0
          END as suggested_reorder_qty,
          created_at, updated_at
        FROM ingredients
        WHERE company_id = $1
        ORDER BY name ASC`;
    }

    const result = await pool.query(query, params);
    const totalValue = result.rows.reduce((sum, item) => sum + toNum(item.stock_value), 0);
    const criticalCount = result.rows.filter(i => i.status === 'Critical').length;
    const lowCount = result.rows.filter(i => i.status === 'Low').length;

    res.json({
      success: true,
      report: {
        title: `${type === 'product' ? 'Product' : 'Ingredient'} Stock Status Report`,
        generated_at: new Date().toISOString(),
        summary: {
          total_items: result.rows.length,
          critical_items: criticalCount,
          low_stock_items: lowCount,
          total_inventory_value: parseFloat(totalValue.toFixed(2)),
          average_item_value: result.rows.length > 0 ? parseFloat((totalValue / result.rows.length).toFixed(2)) : 0
        },
        data: result.rows
      }
    });
  } catch (error) {
    console.error('Error fetching stock status report:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch stock status report' });
  }
});

// GET Inventory Movement Report
router.get('/reports/movement', async (req, res) => {
  try {
    const { days = 30, type = 'ingredient' } = req.query;
    let query;
    const params = [req.company_id, parseInt(days)];

    if (type === 'product') {
      query = `
        SELECT 
          p.name, p.category as unit,
          SUM(CASE WHEN t.quantity_change > 0 THEN t.quantity_change ELSE 0 END) as inward,
          ABS(SUM(CASE WHEN t.quantity_change < 0 THEN t.quantity_change ELSE 0 END)) as outward,
          p.stock_quantity as current_stock,
          ABS(SUM(CASE WHEN t.transaction_type = 'product_deduction' THEN t.quantity_change ELSE 0 END)) as sales_deduction,
          SUM(CASE WHEN t.transaction_type = 'manual_adjustment' AND t.quantity_change > 0 THEN t.quantity_change ELSE 0 END) as manual_additions
        FROM products p
        LEFT JOIN inventory_transactions t ON p.id = t.product_id 
          AND t.created_at >= CURRENT_DATE - ($2 || ' days')::interval
          AND t.company_id = $1
        WHERE p.company_id = $1
        GROUP BY p.id, p.name, p.category, p.stock_quantity
        ORDER BY outward DESC`;
    } else {
      query = `
        SELECT 
          i.name, i.unit,
          SUM(CASE WHEN t.quantity_change > 0 THEN t.quantity_change ELSE 0 END) as inward,
          ABS(SUM(CASE WHEN t.quantity_change < 0 THEN t.quantity_change ELSE 0 END)) as outward,
          i.current_stock,
          ABS(SUM(CASE WHEN t.transaction_type = 'order_deduction' THEN t.quantity_change ELSE 0 END)) as order_usage,
          SUM(CASE WHEN t.transaction_type = 'adjustment' AND t.quantity_change > 0 THEN t.quantity_change ELSE 0 END) as manuals_received
        FROM ingredients i
        LEFT JOIN inventory_transactions t ON i.id = t.ingredient_id 
          AND t.created_at >= CURRENT_DATE - ($2 || ' days')::interval
          AND t.company_id = $1
        WHERE i.company_id = $1
        GROUP BY i.id, i.name, i.unit, i.current_stock
        ORDER BY outward DESC`;
    }

    const result = await pool.query(query, params);

    const totalInward = result.rows.reduce((sum, item) => sum + toNum(item.inward), 0);
    const totalOutward = result.rows.reduce((sum, item) => sum + toNum(item.outward), 0);

    res.json({
      success: true,
      report: {
        title: `${type === 'product' ? 'Product' : 'Ingredient'} Movement Report (Last ${days} days)`,
        generated_at: new Date().toISOString(),
        summary: {
          period_days: parseInt(days),
          total_items_moved: result.rows.length,
          total_inward_volume: totalInward,
          total_outward_volume: totalOutward,
          net_movement: totalInward - totalOutward
        },
        data: result.rows
      }
    });
  } catch (error) {
    console.error('Error fetching inventory movement report:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch inventory movement report' });
  }
});

// GET Stock Valuation Report
router.get('/reports/valuation', async (req, res) => {
  try {
    const { type = 'ingredient' } = req.query;
    let query;
    if (type === 'product') {
      query = `SELECT name, stock_quantity as current_stock, cost as cost_per_unit, (stock_quantity * COALESCE(cost,0)) as stock_value,
               ROUND((stock_quantity * COALESCE(cost,0) / NULLIF(SUM(stock_quantity * COALESCE(cost,0)) OVER (), 0) * 100)::numeric, 2) as percentage_of_total
               FROM products WHERE stock_quantity > 0 AND company_id = $1 ORDER BY stock_value DESC`;
    } else {
      query = `SELECT name, current_stock, cost_per_unit, (current_stock * cost_per_unit) as stock_value,
               ROUND((current_stock * cost_per_unit / NULLIF(SUM(current_stock * cost_per_unit) OVER (), 0) * 100)::numeric, 2) as percentage_of_total
               FROM ingredients WHERE current_stock > 0 AND company_id = $1 ORDER BY stock_value DESC`;
    }
    const result = await pool.query(query, [req.company_id]);
    const totalValue = result.rows.reduce((sum, item) => sum + toNum(item.stock_value), 0);
    res.json({
      success: true,
      report: {
        title: `${type === 'product' ? 'Product' : 'Ingredient'} Stock Valuation Report`,
        generated_at: new Date().toISOString(),
        summary: { total_items: result.rows.length, total_inventory_value: parseFloat(totalValue.toFixed(2)) },
        data: result.rows
      }
    });
  } catch (error) {
    console.error('Error fetching valuation report:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch valuation report' });
  }
});

// GET ABC Analysis Report
router.get('/reports/abc-analysis', async (req, res) => {
  try {
    const { type = 'ingredient' } = req.query;
    let query;
    if (type === 'product') {
      query = `
        SELECT 
          p.name, p.category as unit, p.stock_quantity as current_stock, COALESCE(p.cost, 0) as cost_per_unit,
          (p.stock_quantity * COALESCE(p.cost, 0)) as stock_value,
          COUNT(it.id) as usage_frequency
        FROM products p
        LEFT JOIN inventory_transactions it ON p.id = it.product_id AND p.company_id = it.company_id AND it.transaction_type = 'product_deduction'
        WHERE p.company_id = $1
        GROUP BY p.id, p.name, p.category, p.stock_quantity, p.price, p.cost
        ORDER BY stock_value DESC`;
    } else {
      query = `
        SELECT 
          name, unit, current_stock, cost_per_unit,
          (current_stock * cost_per_unit) as stock_value,
          COUNT(it.id) as usage_frequency
        FROM ingredients i
        LEFT JOIN inventory_transactions it ON i.id = it.ingredient_id AND i.company_id = it.company_id AND it.transaction_type = 'order_deduction'
        WHERE i.company_id = $1
        GROUP BY i.id, i.name, i.unit, i.current_stock, i.cost_per_unit
        ORDER BY stock_value DESC`;
    }
    const result = await pool.query(query, [req.company_id]);

    const totalValue = result.rows.reduce((sum, item) => sum + toNum(item.stock_value), 0);
    let cumulativeValue = 0;

    const classified = result.rows.map((item) => {
      cumulativeValue += toNum(item.stock_value);
      const percentage = totalValue > 0 ? (cumulativeValue / totalValue) * 100 : 0;

      let classification = 'C';
      if (percentage <= 80 && item.usage_frequency > 0) classification = 'A';
      else if (percentage <= 95 && item.usage_frequency > 0) classification = 'B';

      return {
        ...item,
        cumulative_percentage: parseFloat(percentage.toFixed(2)),
        classification,
        value_percentage: totalValue > 0 ? parseFloat(((toNum(item.stock_value) / totalValue) * 100).toFixed(2)) : 0
      };
    });

    res.json({
      success: true,
      report: {
        title: `ABC Analysis (${type === 'product' ? 'Products' : 'Ingredients'}) Report`,
        generated_at: new Date().toISOString(),
        summary: {
          total_items: result.rows.length,
          total_value: parseFloat(totalValue.toFixed(2))
        },
        data: classified
      }
    });
  } catch (error) {
    console.error('Error fetching ABC analysis:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch ABC analysis' });
  }
});

// GET Turnover Report
router.get('/reports/turnover', async (req, res) => {
  try {
    const { days = 30, type = 'ingredient' } = req.query;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(days));
    let query;

    if (type === 'product') {
      query = `
        SELECT 
          p.id::text as id, p.name, p.category as unit, p.stock_quantity as current_stock, COALESCE(p.cost, 0) as cost_per_unit,
          (p.stock_quantity * COALESCE(p.cost, 0)) as current_value,
          SUM(CASE WHEN it.transaction_type = 'product_deduction' THEN ABS(it.quantity_change) ELSE 0 END) as total_used,
          COUNT(CASE WHEN it.transaction_type = 'product_deduction' THEN 1 END) as usage_count,
          CASE
            WHEN p.stock_quantity > 0 THEN ROUND((SUM(CASE WHEN it.transaction_type = 'product_deduction' THEN ABS(it.quantity_change) ELSE 0 END) / p.stock_quantity)::numeric, 2)
            ELSE 0
          END as turnover_ratio,
          CASE
            WHEN p.stock_quantity > 0 AND SUM(CASE WHEN it.transaction_type = 'product_deduction' THEN ABS(it.quantity_change) ELSE 0 END) > 0 
            THEN ROUND((p.stock_quantity / (SUM(CASE WHEN it.transaction_type = 'product_deduction' THEN ABS(it.quantity_change) ELSE 0 END) / $2))::numeric, 2)
            ELSE NULL
          END as days_on_hand
        FROM products p
        LEFT JOIN inventory_transactions it ON p.id = it.product_id AND p.company_id = it.company_id AND it.created_at >= $1
        WHERE p.company_id = $3
        GROUP BY p.id, p.name, p.category, p.stock_quantity, p.price, p.cost
        ORDER BY total_used DESC NULLS LAST`;
    } else {
      query = `
        SELECT 
          i.id::text as id, i.name, i.unit, i.current_stock, i.cost_per_unit,
          (i.current_stock * i.cost_per_unit) as current_value,
          SUM(CASE WHEN it.transaction_type = 'order_deduction' THEN ABS(it.quantity_change) ELSE 0 END) as total_used,
          COUNT(CASE WHEN it.transaction_type = 'order_deduction' THEN 1 END) as usage_count,
          CASE
            WHEN i.current_stock > 0 THEN ROUND((SUM(CASE WHEN it.transaction_type = 'order_deduction' THEN ABS(it.quantity_change) ELSE 0 END) / i.current_stock)::numeric, 2)
            ELSE 0
          END as turnover_ratio,
          CASE
            WHEN i.current_stock > 0 AND SUM(CASE WHEN it.transaction_type = 'order_deduction' THEN ABS(it.quantity_change) ELSE 0 END) > 0 
            THEN ROUND((i.current_stock / (SUM(CASE WHEN it.transaction_type = 'order_deduction' THEN ABS(it.quantity_change) ELSE 0 END) / $2))::numeric, 2)
            ELSE NULL
          END as days_on_hand
        FROM ingredients i
        LEFT JOIN inventory_transactions it ON i.id = it.ingredient_id AND i.company_id = it.company_id AND it.created_at >= $1
        WHERE i.company_id = $3
        GROUP BY i.id, i.name, i.unit, i.current_stock, i.cost_per_unit
        ORDER BY total_used DESC NULLS LAST`;
    }

    const result = await pool.query(query, [startDate, parseInt(days), req.company_id]);

    res.json({
      success: true,
      report: {
        title: `${type === 'product' ? 'Product' : 'Ingredient'} Turnover Report`,
        period_days: parseInt(days),
        generated_at: new Date().toISOString(),
        data: result.rows
      }
    });
  } catch (error) {
    console.error('Error fetching turnover report:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch turnover report' });
  }
});

// GET receive history
router.get('/receive/history', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT it.id, it.quantity_change, it.notes, it.created_at,
             COALESCE(p.name, i.name, 'Unknown Item') as ingredient_name,
             COALESCE(i.unit, 'pc') as unit,
             CASE WHEN it.product_id IS NOT NULL THEN 'Product' ELSE 'Ingredient' END as item_type
      FROM inventory_transactions it
      LEFT JOIN ingredients i ON it.ingredient_id = i.id AND it.company_id = i.company_id
      LEFT JOIN products p ON it.product_id = p.id AND it.company_id = p.company_id
      WHERE it.quantity_change > 0 AND it.company_id = $1
      ORDER BY it.created_at DESC
      LIMIT 50
    `, [req.company_id]);
    res.json({ success: true, history: result.rows });
  } catch (error) {
    console.error('Error fetching receive history:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch history' });
  }
});

// POST bulk import suppliers/vendors via CSV (Migration Tools)
router.post('/suppliers/bulk', async (req, res) => {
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
    const nameIdx = headers.findIndex(h => h === 'company name' || h === 'name' || h === 'supplier' || h === 'vendor');
    const contactIdx = headers.findIndex(h => h === 'contact person' || h === 'contact' || h === 'contact_person');
    const phoneIdx = headers.findIndex(h => h === 'phone' || h === 'mobile');
    const emailIdx = headers.findIndex(h => h === 'email' || h === 'email address');
    const addressIdx = headers.findIndex(h => h === 'address');

    if (nameIdx === -1) {
      return res.status(400).json({ success: false, error: 'CSV must contain a "Company Name" or "Name" header' });
    }

    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const parts = parseCsvLine(lines[i]);
      const name = (parts[nameIdx] || '').trim();
      if (!name) continue;
      rows.push({
        name,
        contact_person: contactIdx !== -1 ? ((parts[contactIdx] || '').trim() || null) : null,
        phone: phoneIdx !== -1 ? ((parts[phoneIdx] || '').trim() || null) : null,
        email: emailIdx !== -1 ? ((parts[emailIdx] || '').trim() || null) : null,
        address: addressIdx !== -1 ? ((parts[addressIdx] || '').trim() || null) : null,
      });
    }

    if (rows.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid supplier rows found in CSV' });
    }

    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS vendors (
        id SERIAL PRIMARY KEY,
        company_id UUID NOT NULL,
        name TEXT NOT NULL,
        contact_person TEXT,
        email TEXT,
        phone TEXT,
        address TEXT,
        tin TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `);

    let imported = 0;
    for (const r of rows) {
      const existing = await client.query(
        'SELECT id FROM vendors WHERE LOWER(name) = LOWER($1) AND company_id::text = $2::text LIMIT 1',
        [r.name, req.company_id]
      );
      if (existing.rows.length > 0) {
        await client.query(
          `UPDATE vendors
           SET contact_person = COALESCE($1, contact_person),
               phone = COALESCE($2, phone),
               email = COALESCE($3, email),
               address = COALESCE($4, address),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $5`,
          [r.contact_person, r.phone, r.email, r.address, existing.rows[0].id]
        );
      } else {
        await client.query(
          `INSERT INTO vendors (company_id, name, contact_person, phone, email, address)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [req.company_id, r.name, r.contact_person, r.phone, r.email, r.address]
        );
      }
      imported += 1;
    }

    await client.query('COMMIT');
    res.json({ success: true, imported, message: `Imported ${imported} supplier(s).` });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error bulk importing suppliers:', error);
    res.status(500).json({ success: false, error: 'Failed to import suppliers: ' + error.message });
  } finally {
    client.release();
  }
});

export default router;
