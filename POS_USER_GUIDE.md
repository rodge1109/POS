# Lumina POS — Operations & Screen-by-Screen User Guide

This guide covers step-by-step instructions for day-to-day operations in the Lumina POS web application.

---

## 1. Store Registration, Company PIN, Staff PIN & Login

### Opening a New Store
1. On the login screen, click **Open a New Store** (`company-register`).
2. Fill in:
   - **Company / Store Name**
   - **Owner Name**
   - **Owner POS PIN (4 digits)** — used for quick POS terminal keypad login.
   - **Company PIN (6 digits, optional)** — leave blank to auto-generate a unique 6-digit store code, or enter your own 6-digit code.
   - **Management Email** and **Portal Password** (minimum 6 characters; stored securely with bcrypt).
3. Click **Launch Store**.
4. On the **Store Created!** confirmation screen, copy and save your **6-Digit Company PIN**. Staff need this 6-digit code to connect any POS device to your store.
5. Click **Continue to Dashboard →** to enter the POS.

### Logging In
- **Staff / Quick POS Login**:
  1. Enter the **6-digit Company PIN** to connect the device to the store.
  2. Enter your **4-digit Employee PIN** on the keypad.
- **Admin Portal Login**:
  1. Click **Admin Login** (`admin-login`).
  2. Sign in using your **Management Email** (or username) and **Portal Password**.
- **Session Duration**: Login tokens remain active for **8 hours**. If your session expires, log out and log back in.

### Viewing Your 6-Digit Company PIN Later
- Logged-in **Admins** can open the **Change Admin Password** modal from the profile/security menu to view and copy their **6-Digit Store / Company PIN** anytime.

### Adding Staff & Managing 4-Digit PINs
1. Go to **Staff Management** (`staff-employees`, Admin only).
2. Click **Add Employee**.
3. Enter **Name**, **Username**, **Role** (`admin`, `manager`, `cashier`, or `waiter`), and a unique **4-digit numeric PIN** for that store.
4. To reset a staff member's PIN, click **Edit** on their row and enter a new 4-digit PIN.
5. To control which screens a staff member can open, click **Permissions** on their row and toggle the allowed modules.

---

## 2. Starting & Ending a Shift

### Starting a Shift
1. Go to the **POS Terminal** (`pos`) or **Shift Management** (`shifts`).
2. If no shift is open, click **Start Shift**.
3. Enter the **Opening Cash** amount in the cash drawer and confirm.
4. Orders placed during the shift are automatically linked to your active shift.

### Ending a Shift & Printing the Shift Report
1. Click **End Shift** from the POS header or **Shift Management** (`shifts`).
2. Count the physical cash in the drawer and enter the **Closing Cash (Actual Count)**.
3. The system automatically calculates **Expected Cash** (`Opening Cash + Cash Sales`) and **Cash Variance** (`Actual - Expected`).
4. Confirm to close the shift. A **Shift Report** modal opens showing Gross Sales, Discounts, Taxes, Total Net Sales, Order Count, Payment Method Breakdown (Cash, GCash, Card, etc.), Cash Drawer Summary, and Itemized Sales.
5. Click **Print** to print the shift report (automatically uses your connected Bluetooth thermal printer when connected).

---

## 3. Taking Orders & Printing Receipts

### Creating an Order on the POS Terminal
1. Open **POS Terminal** (`pos`).
2. Select the service type (**Dine-In**, **Takeout**, or **Delivery**) and choose a table if Dine-In.
3. Tap products (or scan a barcode) to add them to the cart. If a product has **size variants** or **modifiers**, select them in the popup.
4. Apply any discounts or customer details if needed.
5. Select the payment method (**Cash**, **GCash**, **Card**, or **Credit**).
6. For Cash, enter the tendered amount to see the change due.
7. Click **Complete & Print** (or **Complete Order**) to record the sale and deduct inventory automatically.

### Printing Receipts
- **Bluetooth Thermal Printer**:
  1. Go to **Settings → Printers / System Config** (`settings-printers` or POS header printer icon).
  2. Click **Connect Bluetooth Printer** and pair your 58mm/80mm ESC/POS Bluetooth printer.
  3. Once connected, receipts, kitchen tickets, and shift reports print automatically via Bluetooth.
- **Reprinting a Past Receipt**:
  1. Go to **Orders** (`orders`).
  2. Find the order and open its details modal, then click **Print Receipt**.

---

## 4. Voiding Items & Full Order Refunds

### Voiding a Line Item or Refunding a Full Order
1. Go to **Orders** (`orders`) and open the order you want to void or refund.
2. **Line-Item Void**: Click **Void** next to the specific item, enter an **Audit Reason**, choose whether to **Restock Inventory** (toggle ON to return deducted stock), and confirm.
3. **Full Order Refund / Void**: Click **Refund / Void Order**, enter the **Audit Reason**, choose whether to **Restock Inventory**, and confirm.
4. Voided and refunded orders are automatically excluded from net sales totals and dashboard revenue, and are logged in **Reports → Activity Logs** (`reports-logs`).

---

## 5. Adding & Managing Products (Product Management)

### Adding a Single Product
1. Go to **Product Management** (`products`).
2. Click **+ Add Product**.
3. Enter **Product Name**, **Category**, **Price**, **Cost**, optional **SKU** and **Barcode** (you can also click the barcode scanner icon to scan with your device camera), **Stock Quantity**, and **Low Stock Alert Threshold**.
4. **Size Variants**: Toggle/add sizes in the product modal to set different prices and costs per size (e.g., Small, Medium, Large).
5. **Modifiers**: Select which add-ons or options apply to the product.
6. Click **Save**.

### Bulk Importing Products via CSV
1. In **Product Management** (`products`), click **Download CSV Template**.
2. Fill in the columns: `name,category,price,sku,cost,stock_quantity,low_stock_threshold`.
3. Click **Upload CSV** and select your `.csv` file.

### Sorting & Filtering Products
- **Sort any column**: Click **Product**, **Category**, **Price**, **Barcode**, **Stock**, or **Status** in the table header to sort ascending or descending across all pages.
- **Quick Low-Stock Badges**: Click the red **`⚠️ X Low Stock`** badge or amber **`⏳ X Nearing Reorder`** badge at the top of Product Management to filter immediately.
- **Stock Level Dropdown**: Use the dropdown next to Category to filter by `All Stock Levels`, `Low Stock (≤ Reorder)`, `Nearing Reorder (≤ 1.5×)`, `Low & Nearing Reorder`, `Out of Stock (≤ 0)`, or `Healthy Stock`.

---

## 6. Checking Inventory, Low Stock & Reports

### Business Dashboard — Live Inventory Status
- Open **Business Dashboard** (`dashboard`).
- Right below the 4 sales KPI cards, the **📦 Inventory Status** panel shows live counts across **Products** and **Raw Materials**:
  - **Low / Critical** (`stock <= reorder_level`)
  - **Nearing Reorder** (`reorder_level < stock <= reorder_level * 1.5`)
  - **Out of Stock** (`stock <= 0`)
  - **Total Inventory Value**
- Click any of the 3 alert cards to preview the top urgent items, or use the quick buttons to jump to **Restock List**, **Stock Status Report**, or **Manage Products**.

### Inventory Control Pages
- **Stock Pulse** (`inventory-stock`) & **Raw Materials** (`inventory-ingredients`): View live stock, adjust/receive stock, and expand any row to see its **Stock Movement Journal** (audit trail & running balance).
- **Low Stock Replenishment List** (`inventory-reorder`): Combines both raw materials and retail products at or below reorder level, with a **GAP** column and a one-click **Restock Now** button.
- **Expiring Soon** (`inventory-expiring`): Tracks received batches with expiry dates.
- **Composite Recipes** (`inventory-recipes`): Link products (and size variants) to raw material ingredients so every sale automatically deducts ingredient stock and updates product cost.

### Inventory Audit Reports
1. Go to **Reports → Inventory Audit** (`reports-inventory`).
2. Toggle between **Ingredients** and **Simple Stocks (Products)**.
3. Switch between 5 reports: **Stock Status**, **Movement**, **Valuation**, **ABC Analysis**, and **Turnover**.
4. Click any column header (such as **STATUS**, **CURRENT STOCK**, or **SUGGESTED REORDER QTY**) to sort the table.
5. Click **Print Report** to print.

