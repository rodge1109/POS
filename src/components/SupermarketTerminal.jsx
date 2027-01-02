import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Barcode,
  Search,
  Trash2,
  CreditCard,
  LayoutGrid,
  Percent,
  Inbox,
  Edit3,
  X,
  Camera,
  CheckCircle,
  AlertTriangle,
  Plus,
  Minus,
  PauseCircle,
  Tag,
  Printer,
  Bell,
} from 'lucide-react';

export default function SupermarketTerminal({
  menuData = [],
  cartItems = [],
  addToCart,
  openItemPicker,
  updateQuantity,
  removeFromCart,
  clearCart,
  replaceCart,
  subtotal = 0,
  discountAmount = 0,
  tax = 0,
  taxRate = 0,
  total = 0,
  discountType,
  setDiscountType,
  customDiscountPercent,
  setCustomDiscountPercent,
  customDiscountAmount,
  setCustomDiscountAmount,
  resetDiscount,
  formatMoney,
  currentShift,
  onStartShift,
  onEndShift,
  onOpenPayment,
  onOpenCashDrawer,
  lastOrderData,
  onReprintLastReceipt,
  startCameraScanner,
  onSwitchToStandard,
  isOnline,
  isCheckoutModalOpen = false,
  apiUrl,
  fetchWithAuth,
}) {
  const [scanInput, setScanInput] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [toast, setToast] = useState(null); // { type: 'ok' | 'warn' | 'err', text: string }

  // Held / Parked orders (persisted in localStorage)
  const [heldOrders, setHeldOrders] = useState(() => {
    try {
      const raw = localStorage.getItem('pos_held_orders');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const saveHeldOrders = (next) => {
    setHeldOrders(next);
    try { localStorage.setItem('pos_held_orders', JSON.stringify(next)); } catch { /* ignore */ }
  };

  useEffect(() => {
    const syncHeld = () => {
      try {
        const raw = localStorage.getItem('pos_held_orders');
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) setHeldOrders(parsed);
      } catch { /* ignore */ }
    };
    window.addEventListener('pos-held-orders-updated', syncHeld);
    window.addEventListener('storage', syncHeld);
    return () => {
      window.removeEventListener('pos-held-orders-updated', syncHeld);
      window.removeEventListener('storage', syncHeld);
    };
  }, []);

  // QR Self-Orders (server-held queue)
  const [qrHeldOrders, setQrHeldOrders] = useState([]);
  const prevQrHeldCountRef = useRef(0);

  const playQrArrivalChime = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [784, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(gain);
        gain.connect(ctx.destination);
        const t = ctx.currentTime + i * 0.14;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        osc.start(t);
        osc.stop(t + 0.27);
      });
    } catch { /* ignore */ }
  };

  const fetchQrHeldOrders = async () => {
    if (!apiUrl || !fetchWithAuth) return;
    try {
      const res = await fetchWithAuth(`${apiUrl}/qr-order/held`);
      const data = await res.json();
      if (data.success && Array.isArray(data.orders)) {
        const newHeldCount = data.orders.filter((o) => o.status === 'held').length;
        if (newHeldCount > prevQrHeldCountRef.current) {
          playQrArrivalChime();
          const newest = data.orders.filter((o) => o.status === 'held').slice(-1)[0];
          if (newest) {
            showToast(`New QR order ${newest.queue_number} (${newest.customer_name}) — Press F5 to recall.`, 'ok');
          }
        }
        prevQrHeldCountRef.current = newHeldCount;
        setQrHeldOrders(data.orders);
      }
    } catch { /* ignore offline/transient errors */ }
  };

  useEffect(() => {
    if (!apiUrl || !fetchWithAuth) return;
    fetchQrHeldOrders();
    const timer = setInterval(fetchQrHeldOrders, 5000);
    return () => clearInterval(timer);
  }, [apiUrl, fetchWithAuth]);

  const updateQrOrderStatus = async (qrOrderId, status) => {
    if (!apiUrl || !fetchWithAuth) return;
    try {
      const res = await fetchWithAuth(`${apiUrl}/qr-order/${qrOrderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (data.success) {
        fetchQrHeldOrders();
      }
    } catch {
      showToast('Failed to update QR order status.', 'err');
    }
  };

  const handleRecallQrOrder = async (qrOrder) => {
    if (cartItems.length > 0 && !window.confirm('Replace current cart with this QR self-order?')) {
      return;
    }
    const items = Array.isArray(qrOrder.items) ? qrOrder.items : [];
    if (typeof replaceCart === 'function') {
      replaceCart(items);
    } else {
      clearCart();
      items.forEach((item) => addToCart(item, item.selectedSize ? { name: item.selectedSize, price: item.price } : null, item.quantity || 1));
    }
    await updateQrOrderStatus(qrOrder.id, 'recalled');
    try { localStorage.setItem('pos_active_qr_order_id', String(qrOrder.id)); } catch { /* ignore */ }
    setShowHoldModal(false);
    showToast(`Recalled QR order ${qrOrder.queue_number} (${qrOrder.customer_name}).`, 'ok');
  };

  // Modals
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);

  const [showQtyModal, setShowQtyModal] = useState(false);
  const [qtyValue, setQtyValue] = useState('1');

  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [showHoldModal, setShowHoldModal] = useState(false);
  const [showPriceCheckModal, setShowPriceCheckModal] = useState(false);
  const [priceCheckInput, setPriceCheckInput] = useState('');
  const [priceCheckItem, setPriceCheckItem] = useState(null);

  const [sizePickerState, setSizePickerState] = useState(null); // { product, qty } | null
  const [sizeCursor, setSizeCursor] = useState(0);

  const barcodeRef = useRef(null);
  const searchInputRef = useRef(null);
  const qtyInputRef = useRef(null);
  const priceCheckInputRef = useRef(null);
  const toastTimerRef = useRef(null);

  const showToast = (text, type = 'ok') => {
    setToast({ text, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  };

  const focusBarcode = () => {
    setTimeout(() => {
      barcodeRef.current?.focus();
    }, 30);
  };

  // Keep barcode input focused on mount and whenever all sub-modals or checkout modals close
  useEffect(() => {
    if (!isCheckoutModalOpen && !showSearchModal && !showQtyModal && !showDiscountModal && !showHoldModal && !showPriceCheckModal && !sizePickerState) {
      focusBarcode();
    }
  }, [isCheckoutModalOpen, showSearchModal, showQtyModal, showDiscountModal, showHoldModal, showPriceCheckModal, sizePickerState]);

  // Keep selectedIndex within bounds
  useEffect(() => {
    if (cartItems.length === 0) {
      setSelectedIndex(0);
    } else if (selectedIndex >= cartItems.length) {
      setSelectedIndex(cartItems.length - 1);
    }
  }, [cartItems.length, selectedIndex]);

  // Focus modal inputs when opened
  useEffect(() => {
    if (showSearchModal) {
      setSearchCursor(0);
      setTimeout(() => searchInputRef.current?.focus(), 30);
    }
  }, [showSearchModal]);

  useEffect(() => {
    if (showQtyModal) {
      setTimeout(() => {
        qtyInputRef.current?.focus();
        qtyInputRef.current?.select();
      }, 30);
    }
  }, [showQtyModal]);

  useEffect(() => {
    if (showPriceCheckModal) {
      setTimeout(() => {
        priceCheckInputRef.current?.focus();
        priceCheckInputRef.current?.select();
      }, 30);
    }
  }, [showPriceCheckModal]);

  // Filtered products for F1 text-only search grid
  const activeProducts = useMemo(
    () => (Array.isArray(menuData) ? menuData.filter((p) => p.active !== false) : []),
    [menuData]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeProducts.slice(0, 80);
    return activeProducts
      .filter(
        (p) =>
          (p.name && p.name.toLowerCase().includes(q)) ||
          (p.barcode && String(p.barcode).toLowerCase().includes(q)) ||
          (p.sku && String(p.sku).toLowerCase().includes(q)) ||
          (p.category && p.category.toLowerCase().includes(q))
      )
      .slice(0, 80);
  }, [activeProducts, searchQuery]);

  // Confirm size selection from Supermarket Mode size picker
  const handleSelectSize = (product, sizeObj, qty = 1) => {
    const sizeName = sizeObj.name || sizeObj.size_name || 'Standard';
    const sizePrice = Number(sizeObj.price ?? product.price ?? 0);
    const { sizes: _sizes, ...itemBase } = product;
    const cartEntry = {
      ...itemBase,
      price: sizePrice,
      selectedSize: sizeName,
      size_id: sizeObj.id || null,
    };

    const existingIdx = cartItems.findIndex(
      (c) => String(c.id) === String(product.id) && (c.selectedSize || null) === sizeName
    );
    addToCart(cartEntry, null, qty);
    if (existingIdx >= 0) {
      setSelectedIndex(existingIdx);
    } else {
      setSelectedIndex(cartItems.length);
    }
    setSizePickerState(null);
    showToast(`Added ${product.name} (${sizeName}) × ${qty}`, 'ok');
    focusBarcode();
  };

  // Add item (optionally with multiplier qty). Returns true if added immediately, false if waiting for size selection.
  const addItemWithQty = (product, qty = 1) => {
    const hasSizes = Array.isArray(product.sizes) && product.sizes.length > 0;
    if (hasSizes) {
      barcodeRef.current?.blur();
      setSizeCursor(0);
      setSizePickerState({ product, qty });
      return false;
    }

    const existingIdx = cartItems.findIndex(
      (c) => String(c.id) === String(product.id) && !c.selectedSize
    );
    addToCart(product, null, qty);
    if (existingIdx >= 0) {
      setSelectedIndex(existingIdx);
    } else {
      setSelectedIndex(cartItems.length);
    }
    showToast(`Added ${product.name} × ${qty}`, 'ok');
    return true;
  };

  // Handle Barcode / Quick Entry submit (supports "5*barcode" or "5*name")
  const handleScanSubmit = (e) => {
    e.preventDefault();
    const raw = scanInput.trim();
    if (!raw) return;

    let qty = 1;
    let code = raw;
    const multMatch = raw.match(/^(\d+)\s*[*xX]\s*(.+)$/);
    if (multMatch) {
      qty = Math.max(1, parseInt(multMatch[1], 10) || 1);
      code = multMatch[2].trim();
    }

    const lower = code.toLowerCase();

    // 1. Exact barcode or SKU match
    const exact = activeProducts.find(
      (p) =>
        (p.barcode && String(p.barcode).trim().toLowerCase() === lower) ||
        (p.sku && String(p.sku).trim().toLowerCase() === lower)
    );
    if (exact) {
      const added = addItemWithQty(exact, qty);
      setScanInput('');
      if (added) focusBarcode();
      return;
    }

    // 2. Exact name match
    const exactName = activeProducts.find(
      (p) => p.name && p.name.trim().toLowerCase() === lower
    );
    if (exactName) {
      const added = addItemWithQty(exactName, qty);
      setScanInput('');
      if (added) focusBarcode();
      return;
    }

    // 3. Partial match
    const matches = activeProducts.filter(
      (p) =>
        (p.name && p.name.toLowerCase().includes(lower)) ||
        (p.barcode && String(p.barcode).toLowerCase().includes(lower)) ||
        (p.sku && String(p.sku).toLowerCase().includes(lower))
    );

    if (matches.length === 1) {
      const added = addItemWithQty(matches[0], qty);
      setScanInput('');
      if (added) focusBarcode();
    } else if (matches.length > 1) {
      setSearchQuery(code);
      setShowSearchModal(true);
      setScanInput('');
    } else {
      showToast(`Not found: "${code}"`, 'err');
      setScanInput('');
      focusBarcode();
    }
  };

  const openEditQtyForSelected = () => {
    if (cartItems.length === 0) {
      showToast('No items in order to edit.', 'warn');
      return;
    }
    const item = cartItems[selectedIndex] || cartItems[cartItems.length - 1];
    if (!item) return;
    setQtyValue(String(item.quantity || 1));
    setShowQtyModal(true);
  };

  const confirmEditQty = (e) => {
    e.preventDefault();
    const item = cartItems[selectedIndex];
    if (!item) {
      setShowQtyModal(false);
      return;
    }
    const parsed = parseInt(qtyValue, 10);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      updateQuantity(item.id, parsed, item.selectedSize);
      showToast(
        parsed === 0 ? `Removed ${item.name}` : `Updated ${item.name} qty to ${parsed}`,
        'ok'
      );
    }
    setShowQtyModal(false);
    focusBarcode();
  };

  const handleVoidSelected = () => {
    if (cartItems.length === 0) {
      showToast('No item selected to remove.', 'warn');
      return;
    }
    const item = cartItems[selectedIndex];
    if (!item) return;
    removeFromCart(item.id, item.selectedSize);
    showToast(`Removed ${item.name}`, 'warn');
    focusBarcode();
  };

  const handleClearOrder = () => {
    if (cartItems.length === 0) return;
    if (window.confirm(`Clear all ${cartItems.length} item(s) from the current order?`)) {
      clearCart();
      resetDiscount?.();
      showToast('Order cleared', 'warn');
      focusBarcode();
    }
  };

  const handleOpenDrawer = async () => {
    if (!onOpenCashDrawer) {
      showToast('Cash drawer trigger is not available.', 'warn');
      return;
    }
    const res = await onOpenCashDrawer();
    if (res?.ok) {
      showToast(res.message || 'Cash drawer opened', 'ok');
    } else {
      showToast(res?.message || 'Connect Bluetooth thermal printer to open drawer', 'warn');
    }
    focusBarcode();
  };

  const handleCharge = () => {
    if (cartItems.length === 0) {
      showToast('Scan or add an item before charging.', 'warn');
      return;
    }
    onOpenPayment();
  };

  const handleHoldCurrentOrder = () => {
    if (cartItems.length === 0) {
      showToast('No items to hold.', 'warn');
      return;
    }
    const entry = {
      id: Date.now(),
      heldAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      items: cartItems.map((i) => ({ ...i })),
      total,
      itemCount: cartItems.reduce((s, i) => s + (Number(i.quantity) || 1), 0),
      discountType,
      customDiscountPercent,
      customDiscountAmount,
    };
    saveHeldOrders([entry, ...heldOrders]);
    clearCart();
    resetDiscount?.();
    setShowHoldModal(false);
    showToast(`Order parked (${entry.itemCount} items). Press F5 anytime to recall.`, 'ok');
    focusBarcode();
  };

  const handleRecallOrder = (held) => {
    if (cartItems.length > 0 && !window.confirm('Replace current cart with this held order?')) {
      return;
    }
    resetDiscount?.();
    if (typeof replaceCart === 'function') {
      replaceCart(held.items);
    } else {
      clearCart();
      held.items.forEach((item) => {
        const qty = Number(item.quantity) || 1;
        addToCart(item, item.selectedSize ? { name: item.selectedSize, id: item.size_id, price: item.price } : null);
        if (qty > 1) {
          updateQuantity(item.id, qty, item.selectedSize || null);
        }
      });
    }
    if (held.discountType) {
      setDiscountType(held.discountType);
      if (held.customDiscountPercent) setCustomDiscountPercent(held.customDiscountPercent);
      if (held.customDiscountAmount) setCustomDiscountAmount(held.customDiscountAmount);
    }
    saveHeldOrders(heldOrders.filter((h) => h.id !== held.id));
    setShowHoldModal(false);
    showToast(`Recalled held order (${held.itemCount} items).`, 'ok');
    focusBarcode();
  };

  const handleDeleteHeldOrder = (id) => {
    saveHeldOrders(heldOrders.filter((h) => h.id !== id));
  };

  const handlePriceCheckSubmit = (e) => {
    e.preventDefault();
    const q = priceCheckInput.trim().toLowerCase();
    if (!q) return;
    const match =
      activeProducts.find(
        (p) =>
          (p.barcode && String(p.barcode).trim().toLowerCase() === q) ||
          (p.sku && String(p.sku).trim().toLowerCase() === q)
      ) ||
      activeProducts.find((p) => p.name && p.name.toLowerCase().includes(q));
    if (match) {
      setPriceCheckItem(match);
    } else {
      setPriceCheckItem({ notFound: true, query: priceCheckInput.trim() });
    }
    setPriceCheckInput('');
    setTimeout(() => priceCheckInputRef.current?.focus(), 30);
  };

  const handleReprint = () => {
    if (!onReprintLastReceipt) {
      showToast('Reprint is not configured.', 'warn');
      return;
    }
    const res = onReprintLastReceipt();
    if (res?.ok) {
      showToast(res.message || 'Reprinting last receipt...', 'ok');
    } else {
      showToast(res?.message || 'No recent receipt available to reprint.', 'warn');
    }
    focusBarcode();
  };

  const closeAllModals = () => {
    setShowSearchModal(false);
    setShowQtyModal(false);
    setShowDiscountModal(false);
    setShowHoldModal(false);
    setShowPriceCheckModal(false);
    setSizePickerState(null);
  };

  // Global keyboard shortcuts (Industry Standard F1-F10 + F12 alias)
  useEffect(() => {
    const onKeyDown = (e) => {
      // Ignore Supermarket shortcuts when checkout/payment/success overlay is open
      if (isCheckoutModalOpen) return;

      if (e.key === 'F1') {
        e.preventDefault();
        closeAllModals();
        setShowSearchModal(true);
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        closeAllModals();
        openEditQtyForSelected();
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        if (!showSearchModal && !showQtyModal && !showDiscountModal && !showHoldModal && !showPriceCheckModal) {
          handleVoidSelected();
        }
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        const next = !showDiscountModal;
        closeAllModals();
        setShowDiscountModal(next);
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        const next = !showHoldModal;
        closeAllModals();
        setShowHoldModal(next);
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        handleOpenDrawer();
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        const next = !showPriceCheckModal;
        closeAllModals();
        setPriceCheckItem(null);
        setPriceCheckInput('');
        setShowPriceCheckModal(next);
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        handleClearOrder();
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        handleReprint();
        return;
      }
      if (e.key === 'F10' || e.key === 'F12') {
        e.preventDefault();
        closeAllModals();
        handleCharge();
        return;
      }
      if (e.key === 'Escape') {
        if (showSearchModal || showQtyModal || showDiscountModal || showHoldModal || showPriceCheckModal || sizePickerState) {
          e.preventDefault();
          closeAllModals();
          focusBarcode();
        }
        return;
      }

      // Keyboard selection inside Size Picker modal (1-9, ↑/↓, Enter)
      if (sizePickerState) {
        const sizes = sizePickerState.product.sizes || [];
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSizeCursor((c) => Math.min(sizes.length - 1, c + 1));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSizeCursor((c) => Math.max(0, c - 1));
          return;
        }
        if (e.key === 'Enter' && sizes[sizeCursor]) {
          e.preventDefault();
          handleSelectSize(sizePickerState.product, sizes[sizeCursor], sizePickerState.qty);
          return;
        }
        if (/^[1-9]$/.test(e.key)) {
          const idx = parseInt(e.key, 10) - 1;
          if (sizes[idx]) {
            e.preventDefault();
            handleSelectSize(sizePickerState.product, sizes[idx], sizePickerState.qty);
          }
          return;
        }
        return;
      }

      // Navigation inside main cart grid when no modal is open
      if (!showSearchModal && !showQtyModal && !showDiscountModal && !showHoldModal && !showPriceCheckModal && !sizePickerState) {
        if (e.key === 'ArrowDown' && cartItems.length > 0) {
          e.preventDefault();
          setSelectedIndex((prev) => Math.min(cartItems.length - 1, prev + 1));
        } else if (e.key === 'ArrowUp' && cartItems.length > 0) {
          e.preventDefault();
          setSelectedIndex((prev) => Math.max(0, prev - 1));
        } else if ((e.key === '+' || e.key === '=') && document.activeElement !== barcodeRef.current && cartItems[selectedIndex]) {
          e.preventDefault();
          const item = cartItems[selectedIndex];
          updateQuantity(item.id, (item.quantity || 1) + 1, item.selectedSize);
        } else if (e.key === '-' && document.activeElement !== barcodeRef.current && cartItems[selectedIndex]) {
          e.preventDefault();
          const item = cartItems[selectedIndex];
          updateQuantity(item.id, (item.quantity || 1) - 1, item.selectedSize);
        } else if (
          e.key.length === 1 &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey &&
          e.key !== '+' &&
          e.key !== '=' &&
          e.key !== '-' &&
          !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
        ) {
          // If focus drifted away from the barcode box (e.g. after clicking a button), redirect keystrokes to it
          barcodeRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const totalUnits = cartItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

  const shortcuts = [
    { key: 'F1', label: 'Search', icon: Search, onClick: () => { closeAllModals(); setShowSearchModal(true); }, accent: 'bg-cyan-600/20 text-cyan-200 border-cyan-500/60 hover:bg-cyan-600/35' },
    { key: 'F2', label: 'Edit Qty', icon: Edit3, onClick: () => { closeAllModals(); openEditQtyForSelected(); }, accent: 'bg-[#162032] text-slate-100 border-slate-700 hover:border-cyan-500 hover:bg-[#1C2940]' },
    { key: 'F3', label: 'Void Line', icon: Trash2, onClick: handleVoidSelected, accent: 'bg-[#162032] text-red-300 border-red-500/40 hover:border-red-400 hover:bg-red-950/50' },
    { key: 'F4', label: 'Discount', icon: Percent, onClick: () => { closeAllModals(); setShowDiscountModal(true); }, accent: 'bg-[#162032] text-amber-300 border-amber-500/40 hover:border-amber-400 hover:bg-amber-950/40' },
    { key: 'F5', label: (heldOrders.length + qrHeldOrders.length) > 0 ? `Hold (${heldOrders.length + qrHeldOrders.length})` : 'Hold/Recall', icon: PauseCircle, onClick: () => { closeAllModals(); fetchQrHeldOrders(); setShowHoldModal(true); }, accent: (heldOrders.length + qrHeldOrders.length) > 0 ? 'bg-amber-500/20 text-amber-200 border-amber-400 hover:bg-amber-500/30' : 'bg-[#162032] text-slate-100 border-slate-700 hover:border-cyan-500 hover:bg-[#1C2940]' },
    { key: 'F6', label: 'Drawer', icon: Inbox, onClick: handleOpenDrawer, accent: 'bg-[#162032] text-sky-300 border-sky-500/40 hover:border-sky-400 hover:bg-sky-950/40' },
    { key: 'F7', label: 'Price Check', icon: Tag, onClick: () => { closeAllModals(); setPriceCheckItem(null); setPriceCheckInput(''); setShowPriceCheckModal(true); }, accent: 'bg-[#162032] text-cyan-200 border-slate-700 hover:border-cyan-500 hover:bg-[#1C2940]' },
    { key: 'F8', label: 'Clear All', icon: X, onClick: handleClearOrder, accent: 'bg-[#162032] text-slate-300 border-slate-700 hover:border-red-400 hover:text-red-300' },
    { key: 'F9', label: 'Reprint', icon: Printer, onClick: handleReprint, accent: 'bg-[#162032] text-slate-100 border-slate-700 hover:border-cyan-500 hover:bg-[#1C2940]' },
    { key: 'F10', label: 'Pay / Charge', icon: CreditCard, onClick: handleCharge, accent: 'bg-cyan-600 text-white border-cyan-400 hover:bg-cyan-500' },
  ];

  return (
    <div className="relative h-full flex flex-col bg-[#0B1220] text-slate-100 overflow-hidden select-none">
      {/* Top Scanner Bar (KDS Dark Header Style) */}
      <div className="bg-[#111827] border-b border-slate-800 px-3 py-2.5 flex flex-wrap items-center gap-2">
        <div className="hidden md:flex items-center gap-2 pr-2 border-r border-slate-700/80">
          <span className="text-sm font-black tracking-wider text-white">POS</span>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-400">
            <span className="w-2 h-2 rounded-full bg-cyan-400" />
            SUPERMARKET MODE
          </span>
        </div>

        <form onSubmit={handleScanSubmit} className="flex-1 min-w-[260px] flex items-center gap-2">
          <div className="relative flex-1">
            <Barcode className="w-5 h-5 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={barcodeRef}
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scan barcode, type SKU/name, or qty*code (e.g. 5*4800123) + Enter..."
              autoComplete="off"
              className="w-full pl-10 pr-4 py-2 bg-[#0B1220] border-2 border-cyan-500/80 rounded-lg text-sm md:text-base font-mono font-semibold text-white placeholder-slate-400 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/30"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-sm rounded-lg transition-colors"
          >
            Enter
          </button>
          <button
            type="button"
            onClick={startCameraScanner}
            className="p-2 bg-[#162032] hover:bg-[#1F2D45] text-cyan-300 border border-slate-700 rounded-lg transition-colors"
            title="Scan with Camera"
          >
            <Camera className="w-5 h-5" />
          </button>
        </form>

        {/* Right Controls: Start/End Shift + Online + Mode Toggle */}
        <div className="flex items-center gap-2">
          {!currentShift && onStartShift && (
            <button
              type="button"
              onClick={onStartShift}
              className="px-3 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black rounded-lg transition-colors whitespace-nowrap"
            >
              Start Shift
            </button>
          )}
          {currentShift && onEndShift && (
            <button
              type="button"
              onClick={onEndShift}
              className="px-3 py-2 bg-red-600/90 hover:bg-red-500 text-white border border-red-400/50 text-xs font-black rounded-lg transition-colors whitespace-nowrap"
            >
              End Shift
            </button>
          )}
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
              isOnline
                ? 'bg-cyan-950/60 text-cyan-300 border-cyan-500/40'
                : 'bg-red-950/70 text-red-300 border-red-500/50'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-cyan-400' : 'bg-red-400'}`} />
            {isOnline ? 'ONLINE' : 'OFFLINE'}
          </span>
          <button
            type="button"
            onClick={onSwitchToStandard}
            className="px-3 py-2 bg-[#162032] hover:bg-[#1F2D45] text-slate-100 border border-slate-600 hover:border-cyan-400 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors"
            title="Switch back to Standard Visual Grid UI"
          >
            <LayoutGrid className="w-4 h-4 text-cyan-400" />
            <span>Standard UI</span>
          </button>
        </div>
      </div>

      {/* Floating Feedback Toast (zero layout shift so grid stays locked in place) */}
      {toast && (
        <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-[110]">
          <div
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border shadow-xl ${
              toast.type === 'err'
                ? 'bg-red-700 text-white border-red-500'
                : toast.type === 'warn'
                ? 'bg-amber-600 text-white border-amber-400'
                : 'bg-cyan-600 text-white border-cyan-400'
            }`}
          >
            {toast.type === 'err' || toast.type === 'warn' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      {/* Center Split: KDS-Styled Scanned Cart Grid-List (Left) + Dark Summary Panel (Right) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-3 overflow-hidden">
        {/* Left: Scanned Items Grid-List (KDS Card with Cyan Header Bar) */}
        <div className="flex-1 min-w-0 min-h-0 bg-[#131C2B] border border-cyan-500/50 rounded-lg flex flex-col overflow-hidden shadow-lg">
          <div className="px-4 py-2 bg-cyan-600 text-white flex items-center justify-between text-xs font-black tracking-wide">
            <span>SCANNED ITEMS ({cartItems.length} LINES · {totalUnits} UNITS)</span>
            <span className="hidden sm:inline text-[11px] font-semibold text-cyan-100">
              ↑/↓ Select · F2 Qty · F3 Void · F1 Search
            </span>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full text-sm font-data-table border-collapse">
              <thead className="bg-[#0F172A] border-b border-slate-700/80 sticky top-0 z-10 text-[11px] font-bold uppercase text-cyan-300">
                <tr>
                  <th className="px-3 py-2.5 text-center w-10">#</th>
                  <th className="px-3 py-2.5 text-left w-36">Barcode / SKU</th>
                  <th className="px-3 py-2.5 text-left">Item Description</th>
                  <th className="px-3 py-2.5 text-right w-28">Unit Price</th>
                  <th className="px-3 py-2.5 text-center w-32">Qty</th>
                  <th className="px-3 py-2.5 text-right w-32">Subtotal</th>
                  <th className="px-2 py-2.5 text-center w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/90">
                {cartItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-20 text-center text-slate-400">
                      <Barcode className="w-12 h-12 mx-auto mb-3 text-cyan-500/40" />
                      <p className="text-base font-bold text-slate-200">Ready to Scan</p>
                      <p className="text-xs mt-1 text-slate-400">
                        Scan a barcode, type a SKU/name above, or press <kbd className="px-1.5 py-0.5 bg-[#0B1220] border border-cyan-500/50 rounded font-mono text-cyan-300">F1</kbd> to search products
                      </p>
                    </td>
                  </tr>
                ) : (
                  cartItems.map((item, idx) => {
                    const isSelected = idx === selectedIndex;
                    const unitPrice = Number(item.price || 0);
                    const qty = Number(item.quantity || 1);
                    const lineTotal = unitPrice * qty;
                    return (
                      <tr
                        key={`${item.id}-${item.selectedSize || 'base'}-${idx}`}
                        onClick={() => setSelectedIndex(idx)}
                        onDoubleClick={() => {
                          setSelectedIndex(idx);
                          setQtyValue(String(qty));
                          setShowQtyModal(true);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-cyan-500/20'
                            : idx % 2 === 1
                            ? 'bg-[#162032] hover:bg-[#1B2840]'
                            : 'bg-[#131C2B] hover:bg-[#1B2840]'
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center text-xs font-mono text-slate-400 font-bold">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-400">
                          {item.barcode || item.sku || '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-white">
                            {item.name}
                            {item.selectedSize && (
                              <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold bg-cyan-600/30 text-cyan-200 border border-cyan-500/40 rounded">
                                {item.selectedSize}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-200">
                          {formatMoney(unitPrice)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateQuantity(item.id, qty - 1, item.selectedSize);
                              }}
                              className="w-7 h-7 rounded bg-[#0B1220] hover:bg-cyan-600 border border-slate-700 hover:border-cyan-400 flex items-center justify-center text-slate-200 hover:text-white transition-colors"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedIndex(idx);
                                setQtyValue(String(qty));
                                setShowQtyModal(true);
                              }}
                              className="min-w-[40px] px-2 py-1 rounded bg-[#0B1220] border border-cyan-500/50 font-mono font-bold text-center text-cyan-300 hover:border-cyan-400"
                              title="Click or press F2 to edit quantity"
                            >
                              {qty}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateQuantity(item.id, qty + 1, item.selectedSize);
                              }}
                              className="w-7 h-7 rounded bg-[#0B1220] hover:bg-cyan-600 border border-slate-700 hover:border-cyan-400 flex items-center justify-center text-slate-200 hover:text-white transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-cyan-300">
                          {formatMoney(lineTotal)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeFromCart(item.id, item.selectedSize);
                            }}
                            className="p-1.5 text-slate-500 hover:text-red-400 rounded hover:bg-red-950/50"
                            title="Remove item (F3)"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: KDS-Styled Total & Checkout Panel */}
        <div className="w-full lg:w-80 xl:w-96 flex flex-col justify-between gap-3 shrink-0">
          {/* Amount Due Card (KDS Cyan Header + Dark Slate Body) */}
          <div className="bg-[#131C2B] border border-cyan-500/60 rounded-lg overflow-hidden shadow-lg">
            <div className="px-4 py-2 bg-cyan-600 text-white flex items-center justify-between text-xs font-black uppercase tracking-wider">
              <span>Amount Due</span>
              <span>{totalUnits} {totalUnits === 1 ? 'Unit' : 'Units'}</span>
            </div>
            <div className="p-5 text-right">
              <div className="text-4xl xl:text-5xl font-black font-mono tracking-tight text-cyan-300">
                {formatMoney(total)}
              </div>
            </div>
          </div>

          {/* Breakdown Card */}
          <div className="bg-[#131C2B] rounded-lg border border-slate-700/80 p-4 space-y-2.5 text-sm flex-1">
            <div className="flex justify-between text-slate-400">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-slate-100">{formatMoney(subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span className="flex items-center gap-1.5">
                Discount
                {discountType && (
                  <span className="px-1.5 py-0.5 text-[10px] uppercase font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded">
                    {discountType}
                  </span>
                )}
              </span>
              <span className="font-mono font-semibold text-amber-300">
                {discountAmount > 0 ? `-${formatMoney(discountAmount)}` : formatMoney(0)}
              </span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Tax ({taxRate || 0}%)</span>
              <span className="font-mono font-semibold text-slate-100">{formatMoney(tax)}</span>
            </div>
            <div className="border-t border-slate-700/80 pt-2.5 flex justify-between text-base font-black text-white">
              <span>TOTAL</span>
              <span className="font-mono text-cyan-300">{formatMoney(total)}</span>
            </div>

            {cartItems[selectedIndex] && (
              <div className="mt-4 pt-3 border-t border-slate-800 text-xs">
                <p className="font-bold uppercase text-[10px] text-cyan-400 mb-1">Selected Line</p>
                <p className="font-bold text-white truncate">{cartItems[selectedIndex].name}</p>
                <p className="font-mono text-slate-400 mt-0.5">
                  {cartItems[selectedIndex].quantity} × {formatMoney(cartItems[selectedIndex].price)}
                </p>
              </div>
            )}
          </div>

          {/* Primary Pay Button */}
          <button
            type="button"
            onClick={handleCharge}
            disabled={cartItems.length === 0}
            className="w-full py-4 bg-cyan-600 hover:bg-cyan-500 text-white font-black text-lg rounded-lg border border-cyan-400 shadow-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            <CreditCard className="w-5 h-5" />
            <span>CHARGE {formatMoney(total)}</span>
            <kbd className="ml-1 px-1.5 py-0.5 text-[11px] bg-cyan-800/80 rounded font-mono">F10</kbd>
          </button>
        </div>
      </div>

      {/* Bottom Function Key Shortcut Bar (F1-F10, KDS Dark Grey + Cyan Highlights) */}
      <div className="bg-[#111827] border-t border-slate-800 px-2.5 py-2 grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1.5 shrink-0">
        {shortcuts.map((sc) => {
          const Icon = sc.icon;
          return (
            <button
              key={sc.key}
              type="button"
              onClick={sc.onClick}
              className={`px-2 py-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${sc.accent}`}
            >
              <kbd className="px-1 py-0.5 rounded bg-black/30 font-mono text-[10px] font-black shrink-0">
                {sc.key}
              </kbd>
              <Icon className="w-3.5 h-3.5 shrink-0 hidden xl:inline" />
              <span className="truncate">{sc.label}</span>
            </button>
          );
        })}
      </div>

      {/* F1: Text-Only Product Search Grid Modal (KDS Dark) */}
      {showSearchModal && (
        <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#131C2B] rounded-xl shadow-2xl border border-cyan-500/60 w-full max-w-3xl h-[80vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 bg-cyan-600 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-cyan-800 text-white rounded text-xs font-mono font-bold">F1</kbd>
                <h3 className="text-sm font-black uppercase tracking-wide">Product Lookup (Grid List)</h3>
              </div>
              <button
                type="button"
                onClick={() => { setShowSearchModal(false); focusBarcode(); }}
                className="p-1 text-cyan-100 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-800 bg-[#0F172A]">
              <div className="relative">
                <Search className="w-4 h-4 text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchCursor(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSearchCursor((c) => Math.min(searchResults.length - 1, c + 1));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSearchCursor((c) => Math.max(0, c - 1));
                    } else if (e.key === 'Enter' && searchResults[searchCursor]) {
                      e.preventDefault();
                      const added = addItemWithQty(searchResults[searchCursor], 1);
                      setShowSearchModal(false);
                      setSearchQuery('');
                      if (added) focusBarcode();
                    }
                  }}
                  placeholder="Type product name, barcode, SKU, or category... (↑/↓ + Enter to add)"
                  className="w-full pl-10 pr-4 py-2.5 bg-[#0B1220] border border-cyan-500/60 rounded-lg text-sm text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-xs md:text-sm font-data-table border-collapse">
                <thead className="bg-[#0F172A] border-b border-slate-700/80 sticky top-0 text-[11px] uppercase text-cyan-300">
                  <tr>
                    <th className="px-3 py-2 text-left">Barcode / SKU</th>
                    <th className="px-3 py-2 text-left">Product Name</th>
                    <th className="px-3 py-2 text-left">Category</th>
                    <th className="px-3 py-2 text-right">Stock</th>
                    <th className="px-3 py-2 text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {searchResults.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">
                        No matching products found.
                      </td>
                    </tr>
                  ) : (
                    searchResults.map((p, i) => {
                      const active = i === searchCursor;
                      const stockNum = Number(p.stock_quantity ?? 0);
                      const isLow = (p.ingredient_count || 0) === 0 && stockNum <= Number(p.low_stock_threshold ?? 10);
                      return (
                        <tr
                          key={p.id}
                          onMouseEnter={() => setSearchCursor(i)}
                          onClick={() => {
                            const added = addItemWithQty(p, 1);
                            setShowSearchModal(false);
                            setSearchQuery('');
                            if (added) focusBarcode();
                          }}
                          className={`cursor-pointer ${active ? 'bg-cyan-500/25 text-white' : 'hover:bg-[#1B2840]'}`}
                        >
                          <td className="px-3 py-2 font-mono text-xs text-slate-400">{p.barcode || p.sku || '—'}</td>
                          <td className="px-3 py-2 font-bold text-white">{p.name}</td>
                          <td className="px-3 py-2 text-slate-400">{p.category || '—'}</td>
                          <td className={`px-3 py-2 text-right font-mono font-semibold ${isLow ? 'text-red-400' : 'text-slate-200'}`}>
                            {(p.ingredient_count || 0) > 0 ? 'Recipe' : stockNum}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-cyan-300">
                            {Array.isArray(p.sizes) && p.sizes.length > 0
                              ? `${formatMoney(Math.min(...p.sizes.map((s) => Number(s.price) || 0)))}+`
                              : formatMoney(p.price)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-2.5 bg-[#0F172A] border-t border-slate-800 flex justify-between items-center text-xs text-slate-400">
              <span>Showing {searchResults.length} item(s)</span>
              <span>Press <kbd className="px-1.5 py-0.5 bg-[#162032] border border-slate-700 rounded font-mono text-cyan-300">Enter</kbd> to add · <kbd className="px-1.5 py-0.5 bg-[#162032] border border-slate-700 rounded font-mono text-cyan-300">Esc</kbd> to close</span>
            </div>
          </div>
        </div>
      )}

      {/* F2: Quick Edit Quantity Modal (KDS Dark) */}
      {showQtyModal && cartItems[selectedIndex] && (
        <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={confirmEditQty} className="bg-[#131C2B] rounded-xl shadow-2xl border border-cyan-500/60 w-full max-w-sm overflow-hidden">
            <div className="px-5 py-3 bg-cyan-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-cyan-800 text-white rounded text-xs font-mono font-bold">F2</kbd>
                <h3 className="text-sm font-black uppercase tracking-wide">Edit Quantity</h3>
              </div>
              <button type="button" onClick={() => setShowQtyModal(false)} className="text-cyan-100 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm font-bold text-white truncate">{cartItems[selectedIndex].name}</p>
              <input
                ref={qtyInputRef}
                type="number"
                min="0"
                step="1"
                value={qtyValue}
                onChange={(e) => setQtyValue(e.target.value)}
                className="w-full px-4 py-3 text-center text-2xl font-mono font-black bg-[#0B1220] text-cyan-300 border-2 border-cyan-500 rounded-lg focus:outline-none"
              />
              <p className="text-[11px] text-slate-400 text-center">Enter 0 to remove the item from the order</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowQtyModal(false)}
                  className="flex-1 py-2.5 bg-[#162032] hover:bg-[#1F2D45] border border-slate-700 text-slate-200 font-bold text-sm rounded-lg"
                >
                  Cancel (Esc)
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-sm rounded-lg"
                >
                  Apply (Enter)
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* F4: Quick Discount Modal (KDS Dark) */}
      {showDiscountModal && (
        <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#131C2B] rounded-xl shadow-2xl border border-cyan-500/60 w-full max-w-md overflow-hidden">
            <div className="px-5 py-3 bg-cyan-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-cyan-800 text-white rounded text-xs font-mono font-bold">F4</kbd>
                <h3 className="text-sm font-black uppercase tracking-wide">Apply Discount</h3>
              </div>
              <button type="button" onClick={() => setShowDiscountModal(false)} className="text-cyan-100 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: null, label: 'No Discount' },
                  { id: 'senior', label: 'Senior Citizen (20%)' },
                  { id: 'pwd', label: 'PWD (20%)' },
                  { id: 'custom', label: 'Custom Discount' },
                ].map((opt) => (
                  <button
                    key={String(opt.id)}
                    type="button"
                    onClick={() => {
                      if (opt.id === null) {
                        resetDiscount?.();
                      } else {
                        setDiscountType(opt.id);
                      }
                    }}
                    className={`py-2.5 px-3 rounded-lg border text-xs font-bold transition-colors ${
                      discountType === opt.id
                        ? 'bg-cyan-600 text-white border-cyan-400'
                        : 'bg-[#162032] text-slate-200 border-slate-700 hover:border-cyan-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {discountType === 'custom' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 mb-1">Percent (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={customDiscountPercent}
                      onChange={(e) => {
                        setCustomDiscountPercent(e.target.value);
                        if (e.target.value) setCustomDiscountAmount('');
                      }}
                      placeholder="e.g. 10"
                      className="w-full px-3 py-2 bg-[#0B1220] border border-slate-700 focus:border-cyan-400 text-white rounded-lg text-sm font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 mb-1">Fixed Amount</label>
                    <input
                      type="number"
                      min="0"
                      value={customDiscountAmount}
                      onChange={(e) => {
                        setCustomDiscountAmount(e.target.value);
                        if (e.target.value) setCustomDiscountPercent('');
                      }}
                      placeholder="e.g. 50"
                      className="w-full px-3 py-2 bg-[#0B1220] border border-slate-700 focus:border-cyan-400 text-white rounded-lg text-sm font-mono focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowDiscountModal(false);
                  focusBarcode();
                }}
                className="w-full py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-sm rounded-lg"
              >
                Done (Esc)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* F5: Hold / Recall Order Modal (KDS Dark) */}
      {showHoldModal && (
        <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#131C2B] rounded-xl shadow-2xl border border-cyan-500/60 w-full max-w-lg max-h-[80vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 bg-cyan-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-cyan-800 text-white rounded text-xs font-mono font-bold">F5</kbd>
                <h3 className="text-sm font-black uppercase tracking-wide">Hold / Recall Order</h3>
              </div>
              <button type="button" onClick={() => setShowHoldModal(false)} className="text-cyan-100 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-auto">
              <button
                type="button"
                onClick={handleHoldCurrentOrder}
                disabled={cartItems.length === 0}
                className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm rounded-lg flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <PauseCircle className="w-4 h-4" />
                Hold Current Order ({cartItems.length} lines · {formatMoney(total)})
              </button>

              {qrHeldOrders.length > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase text-emerald-400 mb-2 flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5" />
                    QR Self-Orders ({qrHeldOrders.length})
                  </p>
                  <div className="space-y-2">
                    {qrHeldOrders.map((q) => (
                      <div key={q.id} className="p-3 bg-[#0B1220] border border-emerald-500/40 rounded-lg flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded bg-cyan-600 text-white font-mono text-xs">{q.queue_number}</span>
                            <span>{q.customer_name || 'Guest'}</span>
                            <span className="font-mono text-cyan-300">{formatMoney(q.total)}</span>
                            <span className={`px-1.5 py-0.5 text-[10px] font-bold uppercase rounded ${
                              q.status === 'ready'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                                : q.status === 'recalled'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                                : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                            }`}>
                              {q.status}
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">
                            {(q.items || []).map((i) => `${i.displayName || i.name} ×${i.quantity}`).join(', ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRecallQrOrder(q)}
                            className="px-2.5 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold rounded-lg"
                          >
                            Recall
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              updateQrOrderStatus(q.id, 'ready');
                              showToast(`Ringing ${q.queue_number} (${q.customer_name})!`, 'ok');
                            }}
                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg flex items-center gap-1"
                            title="Ring customer phone"
                          >
                            <Bell className="w-3.5 h-3.5" />
                            Ring
                          </button>
                          <button
                            type="button"
                            onClick={() => updateQrOrderStatus(q.id, 'completed')}
                            className="px-2 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-bold rounded-lg"
                            title="Mark pickup completed"
                          >
                            Done
                          </button>
                          <button
                            type="button"
                            onClick={() => updateQrOrderStatus(q.id, 'cancelled')}
                            className="p-1.5 text-slate-400 hover:text-red-400 rounded-lg hover:bg-red-950/50"
                            title="Cancel QR order"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-bold uppercase text-cyan-400 mb-2">
                  Parked Orders ({heldOrders.length})
                </p>
                {heldOrders.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-700 rounded-lg">
                    No held orders right now.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {heldOrders.map((h) => (
                      <div key={h.id} className="p-3 bg-[#162032] border border-slate-700 rounded-lg flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white">
                            {h.itemCount} item(s) · <span className="font-mono text-cyan-300">{formatMoney(h.total)}</span>
                            {h.customerName ? <span className="text-xs font-semibold text-slate-300"> · {h.customerName}</span> : null}
                            {h.source && (
                              <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                                {h.source}
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            Held at {h.heldAt} — {h.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRecallOrder(h)}
                            className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold rounded-lg"
                          >
                            Recall
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteHeldOrder(h.id)}
                            className="p-1.5 text-slate-400 hover:text-red-400 rounded-lg hover:bg-red-950/50"
                            title="Discard held order"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* F7: Price Check Modal (KDS Dark) */}
      {showPriceCheckModal && (
        <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#131C2B] rounded-xl shadow-2xl border border-cyan-500/60 w-full max-w-md overflow-hidden">
            <div className="px-5 py-3 bg-cyan-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-cyan-800 text-white rounded text-xs font-mono font-bold">F7</kbd>
                <h3 className="text-sm font-black uppercase tracking-wide">Price Check</h3>
              </div>
              <button type="button" onClick={() => setShowPriceCheckModal(false)} className="text-cyan-100 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <form onSubmit={handlePriceCheckSubmit} className="flex gap-2">
                <input
                  ref={priceCheckInputRef}
                  type="text"
                  value={priceCheckInput}
                  onChange={(e) => setPriceCheckInput(e.target.value)}
                  placeholder="Scan barcode or type item name + Enter..."
                  className="flex-1 px-3.5 py-2.5 bg-[#0B1220] border-2 border-cyan-500 rounded-lg text-sm font-mono text-white placeholder-slate-400 focus:outline-none"
                />
                <button type="submit" className="px-4 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold rounded-lg">
                  Check
                </button>
              </form>

              {priceCheckItem ? (
                priceCheckItem.notFound ? (
                  <div className="p-4 bg-red-950/60 border border-red-500/50 rounded-lg text-center text-sm font-semibold text-red-300">
                    Item not found: "{priceCheckItem.query}"
                  </div>
                ) : (
                  <div className="p-5 bg-[#0B1220] border border-cyan-500/50 text-white rounded-lg space-y-2">
                    <p className="text-xs text-slate-400 font-mono">{priceCheckItem.barcode || priceCheckItem.sku || 'No barcode'} · {priceCheckItem.category || 'General'}</p>
                    <p className="text-lg font-bold">{priceCheckItem.name}</p>
                    {Array.isArray(priceCheckItem.sizes) && priceCheckItem.sizes.length > 0 ? (
                      <div className="space-y-1 pt-1">
                        {priceCheckItem.sizes.map((s) => (
                          <div key={s.name || s.size_name} className="flex justify-between text-sm">
                            <span className="text-slate-300">{s.name || s.size_name}</span>
                            <span className="font-mono font-bold text-cyan-300">{formatMoney(s.price)}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-3xl font-black font-mono text-cyan-300">{formatMoney(priceCheckItem.price)}</p>
                    )}
                    <p className="text-xs text-slate-400 pt-1">
                      Stock: <span className="font-bold text-white">{(priceCheckItem.ingredient_count || 0) > 0 ? 'Composite / Recipe' : Number(priceCheckItem.stock_quantity ?? 0)}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        addItemWithQty(priceCheckItem, 1);
                        setShowPriceCheckModal(false);
                        focusBarcode();
                      }}
                      className="mt-2 w-full py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold rounded-lg"
                    >
                      + Add to Current Order
                    </button>
                  </div>
                )
              ) : (
                <p className="text-xs text-slate-400 text-center py-4">
                  Scan an item to check its price and stock without adding it to the cart.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Size Variant Picker Modal (KDS Dark, keyboard 1-9 / ↑↓ + Enter) */}
      {sizePickerState && (
        <div className="fixed inset-0 z-[125] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#131C2B] rounded-xl shadow-2xl border border-cyan-500/70 w-full max-w-md overflow-hidden">
            <div className="px-5 py-3 bg-cyan-600 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black uppercase tracking-wide">Select Size / Variant</h3>
                <p className="text-[11px] text-cyan-100 truncate">
                  {sizePickerState.product.name}
                  {sizePickerState.qty > 1 ? ` × ${sizePickerState.qty}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setSizePickerState(null); focusBarcode(); }}
                className="text-cyan-100 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-2">
              {(sizePickerState.product.sizes || []).map((sz, i) => {
                const label = sz.name || sz.size_name || `Option ${i + 1}`;
                const active = i === sizeCursor;
                return (
                  <button
                    key={sz.id || label || i}
                    type="button"
                    onMouseEnter={() => setSizeCursor(i)}
                    onClick={() => handleSelectSize(sizePickerState.product, sz, sizePickerState.qty)}
                    className={`w-full px-4 py-3 rounded-lg border flex items-center justify-between transition-colors ${
                      active
                        ? 'bg-cyan-500/25 border-cyan-400 text-white'
                        : 'bg-[#162032] border-slate-700 text-slate-200 hover:border-cyan-500'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 font-bold text-sm">
                      <kbd className="px-1.5 py-0.5 rounded bg-[#0B1220] border border-cyan-500/50 font-mono text-xs text-cyan-300">
                        {i + 1}
                      </kbd>
                      <span>{label}</span>
                    </span>
                    <span className="font-mono font-black text-base text-cyan-300">
                      {formatMoney(sz.price)}
                    </span>
                  </button>
                );
              })}
              <p className="text-[11px] text-slate-400 text-center pt-2">
                Press <kbd className="px-1 py-0.5 bg-[#0B1220] border border-slate-700 rounded font-mono text-cyan-300">1-{Math.min(9, (sizePickerState.product.sizes || []).length)}</kbd> or <kbd className="px-1 py-0.5 bg-[#0B1220] border border-slate-700 rounded font-mono text-cyan-300">↑/↓ + Enter</kbd> · <kbd className="px-1 py-0.5 bg-[#0B1220] border border-slate-700 rounded font-mono text-cyan-300">Esc</kbd> to cancel
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Keyboard-first, KDS dark-mode fast checkout modal for Supermarket Mode.
 * Auto-focuses Cash Tendered (selected), supports Enter to complete & print, Esc to cancel.
 */
export function SupermarketCheckoutModal({
  total = 0,
  itemCount = 0,
  paymentMethod,
  setPaymentMethod,
  amountReceived,
  setAmountReceived,
  paymentReference,
  setPaymentReference,
  selectedCustomer,
  setSelectedCustomer,
  customersList = [],
  isProcessingPayment,
  formatMoney,
  onConfirm,
  onClose,
}) {
  const cashInputRef = useRef(null);
  const splitInput1Ref = useRef(null);
  const [custQuery, setCustQuery] = useState('');
  const [splitMethod1, setSplitMethod1] = useState('cash');
  const [splitAmount1, setSplitAmount1] = useState('');
  const [splitMethod2, setSplitMethod2] = useState('gcash');
  const [splitAmount2, setSplitAmount2] = useState('');
  const [splitRef, setSplitRef] = useState('');
  const hasActiveQrOrder = (() => {
    try { return Boolean(localStorage.getItem('pos_active_qr_order_id')); } catch { return false; }
  })();
  const [qrCompleteNow, setQrCompleteNow] = useState(true);

  // Auto-select exact amount and focus tendered input on open
  useEffect(() => {
    setAmountReceived(Number(total || 0).toFixed(2));
    setTimeout(() => {
      cashInputRef.current?.focus();
      cashInputRef.current?.select();
    }, 30);
  }, []);

  // Re-focus cash or split input when switching payment method
  useEffect(() => {
    if (paymentMethod === 'cash') {
      setTimeout(() => {
        cashInputRef.current?.focus();
        cashInputRef.current?.select();
      }, 20);
    } else if (paymentMethod === 'split') {
      setTimeout(() => {
        splitInput1Ref.current?.focus();
        splitInput1Ref.current?.select();
      }, 20);
    }
  }, [paymentMethod]);

  const splitA1 = parseFloat(splitAmount1) || 0;
  const splitA2 = parseFloat(splitAmount2) || 0;
  const splitTotal = Math.round((splitA1 + splitA2) * 100) / 100;

  const receivedNum = paymentMethod === 'split' ? splitTotal : (parseFloat(amountReceived) || 0);
  const changeDue = Math.max(0, Math.round((receivedNum - total) * 100) / 100);
  const isCashShort = paymentMethod === 'cash' && receivedNum < total;
  const isSplitShort =
    paymentMethod === 'split' && (splitTotal < total - 0.005 || splitA1 <= 0 || splitA2 <= 0);
  const isShort = isCashShort || (paymentMethod === 'split' && splitTotal < total - 0.005);

  const canSubmit =
    !isProcessingPayment &&
    !isCashShort &&
    !isSplitShort &&
    (paymentMethod !== 'credit' || Boolean(selectedCustomer));

  // Keyboard shortcuts inside checkout: Enter = Complete & Print, Esc = Cancel
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (paymentMethod === 'split') {
      const mLabel = (m) => (m === 'gcash' ? 'GCash' : m === 'card' ? 'Card' : 'Cash');
      const refSuffix = splitRef.trim() ? ` (Ref: ${splitRef.trim()})` : '';
      const breakdown = `${mLabel(splitMethod1)}: ${splitA1.toFixed(2)} + ${mLabel(splitMethod2)}: ${splitA2.toFixed(2)}${refSuffix}`;
      onConfirm({
        amountReceivedOverride: splitTotal,
        paymentReferenceOverride: breakdown,
        qrCompleteNow,
      });
      return;
    }
    onConfirm({ qrCompleteNow });
  };

  const quickBills = [50, 100, 200, 500, 1000, 2000];
  const filteredCust = customersList.filter((c) => {
    const q = custQuery.trim().toLowerCase();
    if (!q) return true;
    const cardNo = (c.loyalty_card_number || `LC-${String(c.id).padStart(6, '0')}`).toLowerCase();
    return (
      (c.name && c.name.toLowerCase().includes(q)) ||
      (c.phone && String(c.phone).toLowerCase().includes(q)) ||
      cardNo.includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-[#131C2B] border border-cyan-500/70 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden text-slate-100"
      >
        {/* KDS Cyan Header */}
        <div className="px-5 py-3.5 bg-cyan-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5" />
            <div>
              <h2 className="text-sm font-black uppercase tracking-wide">Fast Checkout</h2>
              <p className="text-[11px] text-cyan-100">{itemCount} item(s) · Press Enter to Complete & Print</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-cyan-100 hover:text-white rounded"
            title="Cancel (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Amount Due vs Change Due */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#0B1220] border border-slate-700 rounded-lg p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Amount Due</p>
              <p className="text-2xl sm:text-3xl font-black font-mono text-white mt-1">
                {formatMoney(total)}
              </p>
            </div>
            <div
              className={`rounded-lg p-3.5 border ${
                isShort
                  ? 'bg-red-950/50 border-red-500/60'
                  : 'bg-cyan-950/50 border-cyan-500/60'
              }`}
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                {isShort ? 'Short By' : 'Change Due'}
              </p>
              <p
                className={`text-2xl sm:text-3xl font-black font-mono mt-1 ${
                  isShort ? 'text-red-400' : 'text-cyan-300'
                }`}
              >
                {isShort
                  ? formatMoney(Math.round((total - receivedNum) * 100) / 100)
                  : formatMoney(changeDue)}
              </p>
            </div>
          </div>

          {/* Payment Method Row */}
          <div className="grid grid-cols-5 gap-2">
            {[
              { id: 'cash', label: 'Cash' },
              { id: 'gcash', label: 'GCash' },
              { id: 'card', label: 'Card' },
              { id: 'credit', label: 'Credit' },
              { id: 'split', label: 'Split' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setPaymentMethod(m.id);
                  if (m.id === 'split') {
                    setSplitAmount1('');
                    setSplitAmount2(Number(total || 0).toFixed(2));
                    setAmountReceived(Number(total || 0).toFixed(2));
                  } else if (m.id !== 'cash') {
                    setAmountReceived(Number(total || 0).toFixed(2));
                  }
                }}
                className={`py-2.5 rounded-lg border text-xs font-black uppercase tracking-wide transition-colors ${
                  paymentMethod === m.id
                    ? 'bg-cyan-600 text-white border-cyan-400'
                    : 'bg-[#162032] text-slate-300 border-slate-700 hover:border-cyan-500'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Cash Tendered + Quick Bills */}
          {paymentMethod === 'cash' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wide text-slate-400">
                  Cash Tendered
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setAmountReceived('');
                    cashInputRef.current?.focus();
                  }}
                  className="text-[11px] font-bold text-cyan-400 hover:text-cyan-300"
                >
                  Clear
                </button>
              </div>
              <input
                ref={cashInputRef}
                type="number"
                step="0.01"
                min="0"
                value={amountReceived}
                onChange={(e) => setAmountReceived(e.target.value)}
                placeholder="0.00"
                className="payment-amount-input w-full px-4 py-3 bg-[#0B1220] border-2 border-cyan-500 rounded-lg text-2xl sm:text-3xl font-mono font-black text-right text-cyan-300 focus:outline-none focus:border-cyan-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAmountReceived(Number(total || 0).toFixed(2));
                    cashInputRef.current?.focus();
                  }}
                  className="py-2 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-500/60 text-cyan-200 text-xs font-black"
                >
                  EXACT
                </button>
                {quickBills.map((bill) => (
                  <button
                    key={bill}
                    type="button"
                    onClick={() => {
                      setAmountReceived(String(bill));
                      cashInputRef.current?.focus();
                    }}
                    className="py-2 rounded-lg bg-[#162032] hover:bg-[#1F2D45] border border-slate-700 hover:border-cyan-400 text-slate-200 text-xs font-mono font-bold"
                  >
                    ₱{bill}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Split Payment */}
          {paymentMethod === 'split' && (
            <div className="space-y-3 bg-[#0B1220] border border-slate-800 rounded-lg p-3.5">
              <div className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5">
                  <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">
                    Payment 1
                  </label>
                  <select
                    value={splitMethod1}
                    onChange={(e) => setSplitMethod1(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#162032] border border-slate-700 rounded-lg text-xs font-bold uppercase text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value="cash">Cash</option>
                    <option value="gcash">GCash</option>
                    <option value="card">Card</option>
                  </select>
                </div>
                <div className="col-span-7">
                  <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">
                    Amount 1
                  </label>
                  <input
                    ref={splitInput1Ref}
                    type="number"
                    step="0.01"
                    min="0"
                    value={splitAmount1}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSplitAmount1(val);
                      const v1 = parseFloat(val) || 0;
                      const rem = Math.max(0, Math.round((total - v1) * 100) / 100);
                      setSplitAmount2(rem > 0 ? rem.toFixed(2) : '0.00');
                    }}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-[#111827] border border-cyan-500/70 rounded-lg text-right text-lg font-mono font-black text-white focus:outline-none focus:border-cyan-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5">
                  <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">
                    Payment 2
                  </label>
                  <select
                    value={splitMethod2}
                    onChange={(e) => setSplitMethod2(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#162032] border border-slate-700 rounded-lg text-xs font-bold uppercase text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value="gcash">GCash</option>
                    <option value="card">Card</option>
                    <option value="cash">Cash</option>
                  </select>
                </div>
                <div className="col-span-7">
                  <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">
                    Amount 2
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={splitAmount2}
                    onChange={(e) => setSplitAmount2(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-[#111827] border border-slate-700 rounded-lg text-right text-lg font-mono font-black text-white focus:outline-none focus:border-cyan-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">
                  Reference / Approval # (Optional)
                </label>
                <input
                  type="text"
                  value={splitRef}
                  onChange={(e) => setSplitRef(e.target.value)}
                  placeholder="GCash / Card reference number..."
                  className="w-full px-3 py-2 bg-[#111827] border border-slate-700 rounded-lg text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800">
                <span className="text-slate-400 font-bold uppercase">Total Tendered</span>
                <span className="font-mono font-black text-cyan-300">{formatMoney(splitTotal)}</span>
              </div>
            </div>
          )}

          {/* GCash / Card Reference */}
          {(paymentMethod === 'gcash' || paymentMethod === 'card') && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-slate-400 mb-1.5">
                Reference / Approval # (Optional)
              </label>
              <input
                type="text"
                autoFocus
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="Enter reference number..."
                className="w-full px-3.5 py-2.5 bg-[#0B1220] border border-cyan-500/60 rounded-lg text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
          )}

          {/* Loyalty Member / Credit Customer Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-400">
                {paymentMethod === 'credit' ? 'Select Customer (Required for Credit)' : 'Loyalty Member / Card # (Optional)'}
              </label>
              {selectedCustomer && (
                <button
                  type="button"
                  onClick={() => setSelectedCustomer(null)}
                  className="text-[11px] font-bold text-cyan-400 hover:text-cyan-300"
                >
                  Clear ({selectedCustomer.name})
                </button>
              )}
            </div>
            {(paymentMethod === 'credit' || !selectedCustomer) && (
              <>
                <input
                  type="text"
                  autoFocus={paymentMethod === 'credit'}
                  value={custQuery}
                  onChange={(e) => setCustQuery(e.target.value)}
                  placeholder="Scan Loyalty Card # or search name / phone..."
                  className="w-full px-3.5 py-2 bg-[#0B1220] border border-cyan-500/50 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none"
                />
                {(paymentMethod === 'credit' || custQuery.trim().length > 0) && (
                  <div className="max-h-28 overflow-auto space-y-1 bg-[#0B1220] border border-slate-800 rounded-lg p-1.5">
                    {filteredCust.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-2">No members found.</p>
                    ) : (
                      filteredCust.slice(0, 10).map((c) => {
                        const active = selectedCustomer?.id === c.id;
                        const cardNo = c.loyalty_card_number || `LC-${String(c.id).padStart(6, '0')}`;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => { setSelectedCustomer(c); setCustQuery(''); }}
                            className={`w-full text-left px-3 py-1.5 rounded text-xs flex justify-between items-center ${
                              active
                                ? 'bg-cyan-600 text-white font-bold'
                                : 'text-slate-300 hover:bg-[#162032]'
                            }`}
                          >
                            <span>{c.name} <span className="font-mono text-[10px] opacity-75">({cardNo})</span></span>
                            <span className="font-mono text-[11px] opacity-80">{c.loyalty_points || 0} pts</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* QR Self-Order Pickup Option */}
          {hasActiveQrOrder && (
            <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0B1220] border border-emerald-500/40 cursor-pointer select-none">
              <div>
                <p className="text-xs font-bold text-emerald-300">QR Order: Ready at Counter Now</p>
                <p className="text-[11px] text-slate-400">
                  {qrCompleteNow
                    ? 'Marks QR order Completed & removes from F5 queue on payment.'
                    : 'Sends to Kitchen (Preparing) — rings customer when Kitchen marks Ready.'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={qrCompleteNow}
                onChange={(e) => setQrCompleteNow(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded cursor-pointer shrink-0"
              />
            </label>
          )}

          {/* Action Buttons */}
          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-3.5 bg-[#162032] hover:bg-[#1F2D45] border border-slate-700 text-slate-300 font-bold text-xs uppercase rounded-lg"
            >
              Cancel (Esc)
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex-1 py-3.5 bg-cyan-600 hover:bg-cyan-500 text-white font-black text-base uppercase tracking-wide rounded-lg border border-cyan-400 shadow-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <span>{isProcessingPayment ? 'PROCESSING...' : 'COMPLETE & PRINT'}</span>
              {!isProcessingPayment && (
                <kbd className="px-1.5 py-0.5 text-[11px] bg-cyan-800 rounded font-mono">Enter</kbd>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

