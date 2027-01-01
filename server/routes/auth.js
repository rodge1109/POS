 import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import pool from '../config/database.js';
import fs from 'fs';
import path from 'path';

const router = express.Router();

// POST /api/auth/verify-company - Verify company PIN
router.post('/verify-company', async (req, res) => {
  try {
    const { pin } = req.body;
    if (!pin) {
      return res.status(400).json({ success: false, error: 'Company PIN is required' });
    }

    const result = await pool.query(
      'SELECT id, name FROM companies WHERE login_pin::text = $1',
      [pin]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, error: 'Invalid Company PIN' });
    }

    res.json({
      success: true,
      company_id: result.rows[0].id,
      company_name: result.rows[0].name
    });
  } catch (error) {
    console.error('Company verify error:', error);
    res.status(500).json({ success: false, error: 'Verification failed: ' + error.message });
  }
});

// POST /api/auth/login - Employee login via PIN
router.post('/login', async (req, res) => {
  try {
    const { pin, company_id } = req.body;
    console.log('--- DEBUG LOGIN ATTEMPT ---');
    console.log('PIN:', pin, 'Company:', company_id);

    if (!pin) {
      console.log('Missing PIN');
      return res.status(400).json({
        success: false,
        error: 'PIN is required'
      });
    }

    // Find employee by PIN - Scoped by company_id if provided
    let query = `
      SELECT employees.id, employees.username, employees.name, employees.role, employees.active, employees.company_id, employees.permissions, companies.name as company_name 
      FROM employees
      LEFT JOIN companies ON employees.company_id = companies.id
      WHERE employees.pin::text = $1 AND employees.active = true
    `;
    let params = [pin];

    if (company_id) {
      query += ' AND employees.company_id = $2';
      params.push(company_id);
    }

    const result = await pool.query(query, params);

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        error: 'Invalid PIN'
      });
    }

    const employee = result.rows[0];

    // Create JWT token (for stateless auth)
    // We now include company_id in the token
    const token = jwt.sign(
      { 
        id: employee.id, 
        username: employee.username, 
        name: employee.name,
        role: employee.role,
        company_id: employee.company_id, // CRITICAL for multi-tenancy
        permissions: employee.permissions
      },
      process.env.JWT_SECRET || 'your-secret-key-change-in-production',
      { expiresIn: '8h' }
    );

    // Return employee data
    const employeeData = {
      id: employee.id,
      username: employee.username,
      name: employee.name,
      role: employee.role,
      company_id: employee.company_id,
      permissions: employee.permissions
    };

    console.log('Login successful for:', employee.name);

      res.json({
      success: true,
      employee: employeeData,
      token: token
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, error: 'Login failed: ' + error.message });
  }
});

/**
 * POST /api/auth/register-company
 * Atomic registration of a new company and its first admin user.
 */
router.post('/register-company', async (req, res) => {
  const client = await pool.connect();
  try {
    const { companyName, ownerName, email, password, pin, loginPin: requestedLoginPin } = req.body;

    if (!companyName || !ownerName || !email || !password || !pin) {
      return res.status(400).json({ success: false, error: 'All required fields must be filled out' });
    }

    const cleanCompanyName = String(companyName).trim();
    const cleanOwnerName = String(ownerName).trim();
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanPin = String(pin).trim();
    const cleanPassword = String(password);

    if (!/^\d{4}$/.test(cleanPin)) {
      return res.status(400).json({ success: false, error: 'Owner POS PIN must be exactly 4 digits' });
    }

    if (cleanPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'Portal password must be at least 6 characters long' });
    }

    let loginPin = requestedLoginPin ? String(requestedLoginPin).trim() : '';
    if (loginPin) {
      if (!/^\d{6}$/.test(loginPin)) {
        return res.status(400).json({ success: false, error: 'Company PIN must be exactly 6 digits' });
      }
      const existingCompanyPin = await client.query(
        'SELECT id FROM companies WHERE login_pin::text = $1',
        [loginPin]
      );
      if (existingCompanyPin.rows.length > 0) {
        return res.status(409).json({ success: false, error: 'This 6-digit Company PIN is already taken. Please choose another or leave blank to auto-generate.' });
      }
    } else {
      // Auto-generate a unique 6-digit Company PIN
      for (let attempt = 0; attempt < 10; attempt++) {
        const candidate = Math.floor(100000 + Math.random() * 900000).toString();
        const check = await client.query('SELECT id FROM companies WHERE login_pin::text = $1', [candidate]);
        if (check.rows.length === 0) {
          loginPin = candidate;
          break;
        }
      }
      if (!loginPin) {
        return res.status(500).json({ success: false, error: 'Unable to generate a unique Company PIN. Please try again.' });
      }
    }

    const hashedPassword = await bcrypt.hash(cleanPassword, 10);

    await client.query('BEGIN');

    // 1. Create Company
    const companyResult = await client.query(
      'INSERT INTO companies (name, login_pin) VALUES ($1, $2) RETURNING id',
      [cleanCompanyName, loginPin]
    );
    const companyId = companyResult.rows[0].id;

    // 2. Create Admin Employee with bcrypt-hashed password
    const employeeResult = await client.query(
      `INSERT INTO employees (username, name, email, role, pin, password_hash, company_id) 
       VALUES ($1, $2, $3, 'admin', $4, $5, $6) RETURNING id`,
      [cleanEmail, cleanOwnerName, cleanEmail, cleanPin, hashedPassword, companyId]
    );

    // 3. Create Default Settings for the company
    const defaultSettings = [
      { key: 'business_name', value: cleanCompanyName },
      { key: 'store_name', value: cleanCompanyName },
      { key: 'owner_name', value: cleanOwnerName },
      { key: 'owner_email', value: cleanEmail },
      { key: 'tax_rate', value: '12' },
      { key: 'currency', value: 'PHP' }
    ];

    for (const setting of defaultSettings) {
      await client.query(
        'INSERT INTO system_settings (key, value, company_id) VALUES ($1, $2, $3)',
        [setting.key, setting.value, companyId]
      );
    }

    await client.query('COMMIT');

    const employee = {
      id: employeeResult.rows[0].id,
      username: cleanEmail,
      name: cleanOwnerName,
      role: 'admin',
      company_id: companyId,
      company_name: cleanCompanyName
    };

    const token = jwt.sign(
      { id: employee.id, username: employee.username, name: employee.name, role: employee.role, company_id: employee.company_id },
      process.env.JWT_SECRET || 'your-secret-key-change-in-production',
      { expiresIn: '8h' }
    );

    res.status(201).json({
      success: true,
      message: 'Company registered successfully',
      company_pin: loginPin,
      company_name: cleanCompanyName,
      employee,
      token
    });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Registration error:', error);
    res.status(500).json({ success: false, error: 'Registration failed: ' + error.message });
  } finally {
    client.release();
  }
});

// POST /api/auth/admin-login - Admin login via email/password
router.post('/admin-login', async (req, res) => {
  try {
    const rawIdentifier = (req.body.email || req.body.username || '').trim();
    const password = (req.body.password || '').trim();

    if (!rawIdentifier || !password) {
      return res.status(400).json({
        success: false,
        error: 'Email/username and password are required'
      });
    }

    // Find admin by email or username (case-insensitive)
    const result = await pool.query(
      `SELECT e.id, e.username, e.name, e.role, e.company_id, e.permissions, e.password_hash, c.name as company_name 
       FROM employees e 
       LEFT JOIN companies c ON e.company_id = c.id
       WHERE (LOWER(e.username) = LOWER($1) OR LOWER(e.email) = LOWER($1)) AND e.role = $2 AND e.active = true`,
      [rawIdentifier, 'admin']
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials or not an administrator'
      });
    }

    const employee = result.rows[0];

    // Verify password (supports bcrypt hash or direct match)
    let isMatch = false;
    if (employee.password_hash) {
      if (employee.password_hash.startsWith('$2a$') || employee.password_hash.startsWith('$2b$')) {
        isMatch = await bcrypt.compare(password, employee.password_hash);
      } else {
        isMatch = (employee.password_hash === password);
      }
    }

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials or not an administrator'
      });
    }

    // Clean sensitive password_hash field before token & output
    delete employee.password_hash;

    // Create JWT token
    const token = jwt.sign(
      { 
        id: employee.id, 
        username: employee.username, 
        name: employee.name,
        role: employee.role,
        company_id: employee.company_id,
        permissions: employee.permissions
      },
      process.env.JWT_SECRET || 'your-secret-key-change-in-production',
      { expiresIn: '8h' }
    );

    res.json({
      success: true,
      employee,
      token: token
    });

  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ success: false, error: 'Admin login failed' });
  }
});

// POST /api/auth/logout - Employee logout
router.post('/logout', (req, res) => {
  res.json({ success: true, message: 'Logged out successfully' });
});

// GET /api/auth/me - Get current logged in employee (requires token)
router.get('/me', (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: 'Not authenticated' });
    }

    const token = authHeader.substring(7);
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key-change-in-production');

    res.json({
      success: true,
      employee: decoded
    });
  } catch (error) {
    res.status(401).json({ success: false, error: 'Invalid or expired token' });
  }
});

// Middleware to verify JWT token
export const verifyToken = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    
    // Quick log to see if request even arrives
    try {
      const logPath = path.join(process.cwd(), 'import_log.txt');
      fs.appendFileSync(logPath, `${new Date().toISOString()} - [AUTH] ${req.method} ${req.originalUrl}\n`);
    } catch (e) {}

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, error: 'No token provided' });
    }

    const token = authHeader.substring(7);
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key-change-in-production');

    req.user = decoded;
    req.company_id = decoded.company_id; // Inject company context into the request object!
    next();
  } catch (error) {
    console.error('Token verification error:', error);
    res.status(401).json({ success: false, error: 'Invalid or expired token' });
  }
};

// GET /api/auth/company-info - Get current store name & 6-digit Company PIN (admin only)
router.get('/company-info', verifyToken, async (req, res) => {
  try {
    const normalizedRole = String(req.user?.role || '').toLowerCase().replace(/[\s_-]+/g, '');
    if (!['admin', 'superadmin'].includes(normalizedRole)) {
      return res.status(403).json({ success: false, error: 'Admin or Super Admin access required' });
    }
    const result = await pool.query(
      'SELECT id, name, login_pin FROM companies WHERE id = $1',
      [req.company_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Company not found' });
    }
    res.json({ success: true, company: result.rows[0] });
  } catch (error) {
    console.error('Error fetching company info:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch company info' });
  }
});

// POST /api/auth/change-password - Change PIN (requires token)
router.post('/change-password', verifyToken, async (req, res) => {
  try {
    const { currentPin, newPin } = req.body;

    if (!currentPin || !newPin) {
      return res.status(400).json({ success: false, error: 'Current and new PIN are required' });
    }

    if (newPin.length !== 4 || !/^\d+$/.test(newPin)) {
      return res.status(400).json({ success: false, error: 'New PIN must be 4 digits' });
    }

    // Get current employee
    const result = await pool.query(
      'SELECT * FROM employees WHERE id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const employee = result.rows[0];

    // Verify current PIN
    if (String(employee.pin) !== currentPin) {
      return res.status(401).json({ success: false, error: 'Current PIN is incorrect' });
    }

    // Update PIN
    await pool.query(
      'UPDATE employees SET pin = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [newPin, req.user.id]
    );

    res.json({ success: true, message: 'PIN changed successfully' });
  } catch (error) {
    console.error('Change PIN error:', error);
    res.status(500).json({ success: false, error: 'Failed to change PIN' });
  }
});

// POST /api/auth/change-admin-password - Change Admin Password (requires token)
router.post('/change-admin-password', verifyToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'Current password and new password are required' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters long' });
    }

    if (req.user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Only administrators can change admin passwords' });
    }

    // Get current employee
    const result = await pool.query(
      'SELECT * FROM employees WHERE id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const employee = result.rows[0];

    // Verify current password
    let isMatch = false;
    if (employee.password_hash) {
      if (employee.password_hash.startsWith('$2a$') || employee.password_hash.startsWith('$2b$')) {
        isMatch = await bcrypt.compare(currentPassword, employee.password_hash);
      } else {
        isMatch = (employee.password_hash === currentPassword);
      }
    }

    if (!isMatch) {
      return res.status(401).json({ success: false, error: 'Current password is incorrect' });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update password in database
    await pool.query(
      'UPDATE employees SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [hashedPassword, req.user.id]
    );

    res.json({ success: true, message: 'Admin password updated successfully' });
  } catch (error) {
    console.error('Change admin password error:', error);
    res.status(500).json({ success: false, error: 'Failed to change admin password: ' + error.message });
  }
});

let employeeColumnsEnsured = false;
async function ensureEmployeeColumns() {
  if (employeeColumnsEnsured) return;
  try {
    await pool.query(`
      ALTER TABLE employees
        ADD COLUMN IF NOT EXISTS email VARCHAR(255),
        ADD COLUMN IF NOT EXISTS phone VARCHAR(50),
        ADD COLUMN IF NOT EXISTS employee_code VARCHAR(50),
        ADD COLUMN IF NOT EXISTS department VARCHAR(100),
        ADD COLUMN IF NOT EXISTS employment_type VARCHAR(50) DEFAULT 'full_time',
        ADD COLUMN IF NOT EXISTS hire_date DATE,
        ADD COLUMN IF NOT EXISTS hourly_rate NUMERIC(10,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(150),
        ADD COLUMN IF NOT EXISTS emergency_contact_phone VARCHAR(50),
        ADD COLUMN IF NOT EXISTS address TEXT,
        ADD COLUMN IF NOT EXISTS notes TEXT
    `);
    employeeColumnsEnsured = true;
  } catch (err) {
    console.warn('Warning ensuring employee columns:', err.message);
  }
}

const EMPLOYEE_SELECT_FIELDS = `
  id, username, name, role, active, permissions, created_at,
  email, phone, employee_code, department, employment_type,
  hire_date, hourly_rate, emergency_contact_name, emergency_contact_phone,
  address, notes
`;

// GET /api/auth/employees - Get all employees (admin only)
router.get('/employees', verifyToken, async (req, res) => {
  try {
    const normalizedRole = String(req.user?.role || '').toLowerCase().replace(/[\s_-]+/g, '');
    if (!['admin', 'superadmin'].includes(normalizedRole)) {
      return res.status(403).json({ success: false, error: 'Admin or Super Admin access required' });
    }

    await ensureEmployeeColumns();

    const result = await pool.query(
      `SELECT ${EMPLOYEE_SELECT_FIELDS} FROM employees WHERE company_id = $1 ORDER BY name`,
      [req.company_id]
    );

    res.json({ success: true, employees: result.rows });
  } catch (error) {
    console.error('Error fetching employees:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch employees' });
  }
});

// POST /api/auth/employees - Create new employee (admin only)
router.post('/employees', verifyToken, async (req, res) => {
  try {
    const normalizedRole = String(req.user?.role || '').toLowerCase().replace(/[\s_-]+/g, '');
    if (!['admin', 'superadmin'].includes(normalizedRole)) {
      return res.status(403).json({ success: false, error: 'Admin or Super Admin access required' });
    }

    await ensureEmployeeColumns();

    const {
      username, pin, name, role,
      email, phone, employee_code, department, employment_type,
      hire_date, hourly_rate, emergency_contact_name, emergency_contact_phone,
      address, notes
    } = req.body;

    if (!username || !pin || !name || !role) {
      return res.status(400).json({ success: false, error: 'Full name, username, role, and 4-digit PIN are required' });
    }

    if (pin.length !== 4 || !/^\d+$/.test(pin)) {
      return res.status(400).json({ success: false, error: 'PIN must be 4 digits' });
    }

    if (!['admin', 'manager', 'cashier', 'waiter'].includes(role)) {
      return res.status(400).json({ success: false, error: 'Invalid role' });
    }

    // Check if username exists (case-insensitive)
    const existingUser = await pool.query(
      'SELECT id FROM employees WHERE LOWER(username) = LOWER($1) AND company_id = $2',
      [(username || '').trim(), req.company_id]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({ success: false, error: 'Username already exists in this company' });
    }

    // Check if PIN exists
    const existingPin = await pool.query(
      'SELECT id FROM employees WHERE pin::text = $1 AND company_id = $2',
      [pin, req.company_id]
    );

    if (existingPin.rows.length > 0) {
      return res.status(400).json({ success: false, error: 'PIN already in use by another employee' });
    }

    const parsedRate = hourly_rate !== undefined && hourly_rate !== '' && !isNaN(Number(hourly_rate))
      ? Number(hourly_rate)
      : 0;

    const result = await pool.query(
      `INSERT INTO employees (
         username, pin, name, role, company_id, password_hash, permissions,
         email, phone, employee_code, department, employment_type,
         hire_date, hourly_rate, emergency_contact_name, emergency_contact_phone,
         address, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, '{}', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING ${EMPLOYEE_SELECT_FIELDS}`,
      [
        username.toLowerCase().trim(),
        pin,
        name.trim(),
        role,
        req.company_id,
        pin,
        email ? email.trim() : null,
        phone ? phone.trim() : null,
        employee_code ? employee_code.trim() : null,
        department ? department.trim() : null,
        employment_type || 'full_time',
        hire_date || null,
        parsedRate,
        emergency_contact_name ? emergency_contact_name.trim() : null,
        emergency_contact_phone ? emergency_contact_phone.trim() : null,
        address ? address.trim() : null,
        notes ? notes.trim() : null
      ]
    );

    res.status(201).json({ success: true, employee: result.rows[0] });
  } catch (error) {
    console.error('Error creating employee:', error);
    res.status(500).json({ success: false, error: 'Failed to create employee' });
  }
});

// PUT /api/auth/employees/:id - Update employee (admin only)
router.put('/employees/:id', verifyToken, async (req, res) => {
  try {
    const normalizedRole = String(req.user?.role || '').toLowerCase().replace(/[\s_-]+/g, '');
    if (!['admin', 'superadmin'].includes(normalizedRole)) {
      return res.status(403).json({ success: false, error: 'Admin or Super Admin access required' });
    }

    await ensureEmployeeColumns();

    const { id } = req.params;
    const {
      name, role, active, pin,
      email, phone, employee_code, department, employment_type,
      hire_date, hourly_rate, emergency_contact_name, emergency_contact_phone,
      address, notes
    } = req.body;

    const parsedRate = hourly_rate !== undefined && hourly_rate !== '' && !isNaN(Number(hourly_rate))
      ? Number(hourly_rate)
      : 0;

    let query = `UPDATE employees SET
      name = $1, role = $2, active = $3,
      email = $4, phone = $5, employee_code = $6, department = $7,
      employment_type = $8, hire_date = $9, hourly_rate = $10,
      emergency_contact_name = $11, emergency_contact_phone = $12,
      address = $13, notes = $14,
      updated_at = CURRENT_TIMESTAMP`;
    let params = [
      name, role, active,
      email ? email.trim() : null,
      phone ? phone.trim() : null,
      employee_code ? employee_code.trim() : null,
      department ? department.trim() : null,
      employment_type || 'full_time',
      hire_date || null,
      parsedRate,
      emergency_contact_name ? emergency_contact_name.trim() : null,
      emergency_contact_phone ? emergency_contact_phone.trim() : null,
      address ? address.trim() : null,
      notes ? notes.trim() : null
    ];
    let paramCount = 15;

    // If PIN provided, update it too
    if (pin) {
      if (pin.length !== 4 || !/^\d+$/.test(pin)) {
        return res.status(400).json({ success: false, error: 'PIN must be 4 digits' });
      }

      // Check if PIN is already in use by another employee in this company
      const existingPin = await pool.query(
        'SELECT id FROM employees WHERE pin::text = $1 AND id != $2 AND company_id = $3',
        [pin, id, req.company_id]
      );

      if (existingPin.rows.length > 0) {
        return res.status(400).json({ success: false, error: 'PIN already in use' });
      }

      query += `, pin = $${paramCount}`;
      params.push(pin);
      paramCount++;
    }

    query += ` WHERE id = $${paramCount} AND company_id = $${paramCount + 1} RETURNING ${EMPLOYEE_SELECT_FIELDS}`;
    params.push(id, req.company_id);

    const result = await pool.query(query, params);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    res.json({ success: true, employee: result.rows[0] });
  } catch (error) {
    console.error('Error updating employee:', error);
    res.status(500).json({ success: false, error: 'Failed to update employee' });
  }
});

// PUT /api/auth/employees/:id/permissions - Update employee permissions (admin only)
router.put('/employees/:id/permissions', verifyToken, async (req, res) => {
  try {
    const normalizedRole = String(req.user?.role || '').toLowerCase().replace(/[\s_-]+/g, '');
    if (!['admin', 'superadmin'].includes(normalizedRole)) {
      return res.status(403).json({ success: false, error: 'Admin or Super Admin access required' });
    }

    const { id } = req.params;
    const { permissions } = req.body;

    if (!Array.isArray(permissions)) {
      return res.status(400).json({ success: false, error: 'Permissions must be an array' });
    }

    try {
      const result = await pool.query(
        'UPDATE employees SET permissions = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2::integer AND company_id = $3::uuid RETURNING id, permissions',
        [permissions, id, req.company_id]
      );

      if (result.rows.length === 0) {
        console.log(`Employee update failed: No match for ID ${id} in company ${req.company_id}`);
        return res.status(404).json({ success: false, error: 'Employee not found' });
      }

      res.json({ success: true, permissions: result.rows[0].permissions });
    } catch (dbError) {
      console.error('Database error updating permissions:', dbError);
      throw dbError; // Caught by the outer catch block
    }
  } catch (error) {
    console.error('Error updating employee permissions:', error);
    res.status(500).json({ success: false, error: 'Failed to update permissions: ' + error.message });
  }
});

export default router;