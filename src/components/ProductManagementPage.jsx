import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Plus, Search, Trash2, Upload, X, UtensilsCrossed, Camera, Maximize } from 'lucide-react';
import { fetchWithAuth } from '../App';
import { API_URL } from '../utils/apiConfig';

// Product Management Page
function ProductManagementPage({ menuData, refreshProducts, currentView, categories }) {
  const [activeTab, setActiveTab] = useState('products'); // products | combos | categories | modifiers | pricing
  const [showModal, setShowModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [formData, setFormData] = useState({
    name: '',
    category: 'Pizza',
    price: '',
    description: '',
    image: '',
    popular: false,
    sku: '',
    barcode: '',
    sizes: [],
    active: true,
    stock_quantity: 0,
    low_stock_threshold: 10,
    send_to_kitchen: true,
    cost: ''
  });
  const [lowStockCount, setLowStockCount] = useState(0);
  const [hasSizes, setHasSizes] = useState(false);
  const [selectedModifierIds, setSelectedModifierIds] = useState([]);
  const productModalRef = useRef(null);
  const productModalDragRef = useRef({ offsetX: 0, offsetY: 0 });
  const csvInputRef = useRef(null);
  const [productModalPos, setProductModalPos] = useState({ x: 24, y: 24 });
  const [isDraggingProductModal, setIsDraggingProductModal] = useState(false);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvStatus, setCsvStatus] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [renameFrom, setRenameFrom] = useState('');
  const [renameTo, setRenameTo] = useState('');
  const [categorySaving, setCategorySaving] = useState(false);
  const [modifiers, setModifiers] = useState([]);
  const [modifierForm, setModifierForm] = useState({ name: '', type: 'addon', price: '', active: true });
  const [pricingCategory, setPricingCategory] = useState('All');
  const [priceAdjustType, setPriceAdjustType] = useState('percent');
  const [priceAdjustValue, setPriceAdjustValue] = useState('');
  const [pricingSaving, setPricingSaving] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [productSaving, setProductSaving] = useState(false);
  const [selectedProductIds, setSelectedProductIds] = useState([]);
  const [bulkDeleteState, setBulkDeleteState] = useState({ running: false, total: 0, done: 0, current: '' });

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 50;

  // Barcode Scanner Local State
  const [isScanningBarcode, setIsScanningBarcode] = useState(false);
  const html5ScannerRef = useRef(null);

  const startBarcodeScanner = async () => {
    setIsScanningBarcode(true);
    // Give state time to render the container
    setTimeout(async () => {
      try {
        const mod = await import('html5-qrcode');
        const Html5Class = mod.Html5Qrcode || (mod.default && mod.default.Html5Qrcode);
        const html5 = new Html5Class('product-barcode-scanner');
        html5ScannerRef.current = html5;

        await html5.start(
          { facingMode: 'environment' },
          { fps: 30, qrbox: { width: 250, height: 150 }, aspectRatio: 1.0 },
          (text) => {
            setFormData(prev => ({ ...prev, barcode: text }));
            stopBarcodeScanner();
          },
          () => {} // error callback
        );
      } catch (err) {
        console.error('Scanner start failed:', err);
        alert('Could not start camera scanner. Please check permissions.');
        setIsScanningBarcode(false);
      }
    }, 100);
  };

  const stopBarcodeScanner = () => {
    if (html5ScannerRef.current) {
      try { html5ScannerRef.current.stop(); } catch (e) {}
      html5ScannerRef.current = null;
    }
    setIsScanningBarcode(false);
  };

  const compressImage = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target.result;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 1200;
          const MAX_HEIGHT = 1200;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height *= MAX_WIDTH / width;
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width *= MAX_HEIGHT / height;
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          
          // Compress to JPEG at 0.7 quality
          const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
          resolve(dataUrl);
        };
        img.onerror = (err) => reject(err);
      };
      reader.onerror = (err) => reject(err);
    });
  };

  const handlePhotoUpload = async (file, type = 'product') => {
    if (!file) return;
    
    // Check if it's an image
    if (!file.type.startsWith('image/')) {
      alert('Please upload an image file.');
      return;
    }

    setImageUploading(true);
    try {
      // 🚀 COMPRESS IMAGE BEFORE UPLOAD
      // This solves the 5MB limit and mobile memory pressure issues
      const compressedBase64 = await compressImage(file);
      
      const response = await fetchWithAuth(`${API_URL}/upload`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name.replace(/\.[^/.]+$/, "") + ".jpg", // Force .jpg extension
          fileData: compressedBase64,
          contentType: 'image/jpeg'
        })
      });

      const result = await response.json();
      if (result.success) {
        if (type === 'combo') {
          setComboFormData(prev => ({ ...prev, image: result.url }));
        } else {
          setFormData(prev => ({ ...prev, image: result.url }));
        }
      } else {
        alert('Upload failed: ' + result.error);
      }
    } catch (error) {
      console.error('Photo upload error:', error);
      alert('Failed to upload image. Try a smaller file or pick from gallery.');
    } finally {
      setImageUploading(false);
    }
  };


  // Combo states
  const [combos, setCombos] = useState([]);
  const [showComboModal, setShowComboModal] = useState(false);
  const [editingCombo, setEditingCombo] = useState(null);
  const [comboFormData, setComboFormData] = useState({
    name: '',
    description: '',
    price: '',
    image: '',
    active: true,
    items: []
  });

  // Fetch combos (with ?all=true to include inactive for management)
  const fetchCombos = async () => {
    try {
      const response = await fetchWithAuth(`${API_URL}/combos?all=true`);
      const data = await response.json();
      if (data.success) {
        setCombos(data.combos);
      }
    } catch (error) {
      console.error('Error fetching combos:', error);
    }
  };

  const fetchModifiers = async ({ silent = false } = {}) => {
    try {
      const response = await fetchWithAuth(`${API_URL}/modifiers?all=true`);
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        setModifiers(data.modifiers || []);
      } else {
        throw new Error(data.error || `Failed to load modifiers (${response.status})`);
      }
    } catch (error) {
      console.error('Error fetching modifiers:', error);
      if (!silent) {
        alert(`Unable to load modifiers from server: ${error.message}`);
      }
    }
  };

  useEffect(() => {
    fetchCombos();
    fetchModifiers({ silent: true });
  }, []);

  useEffect(() => {
    if (currentView === 'menu-categories') setActiveTab('categories');
    else if (currentView === 'menu-modifiers') setActiveTab('modifiers');
    else if (currentView === 'menu-pricing') setActiveTab('pricing');
    else if (currentView === 'products') setActiveTab('products');
  }, [currentView]);


  useEffect(() => {
    if (activeTab === 'modifiers') {
      fetchModifiers();
    }
  }, [activeTab]);

  useEffect(() => {
    const validIds = new Set(regularProducts.map(p => String(p.id)));
    setSelectedProductIds(prev => prev.filter(id => validIds.has(String(id))));
  }, [menuData]);

  const [nearingReorderCount, setNearingReorderCount] = useState(0);
  const [stockFilter, setStockFilter] = useState('all');

  // Inline quick barcode scan/edit state
  const [editingBarcodeId, setEditingBarcodeId] = useState(null);
  const [editingBarcodeValue, setEditingBarcodeValue] = useState('');
  const [savingBarcodeId, setSavingBarcodeId] = useState(null);
  const [barcodeInlineNotice, setBarcodeInlineNotice] = useState(null); // { type: 'ok' | 'err', text: string }
  const inlineBarcodeInputRef = useRef(null);

  const startInlineBarcodeEdit = (product) => {
    setEditingBarcodeId(product.id);
    setEditingBarcodeValue(product.barcode || '');
    setBarcodeInlineNotice(null);
    setTimeout(() => {
      inlineBarcodeInputRef.current?.focus();
      inlineBarcodeInputRef.current?.select();
    }, 20);
  };

  const cancelInlineBarcodeEdit = () => {
    setEditingBarcodeId(null);
    setEditingBarcodeValue('');
  };

  const saveInlineBarcode = async (product, advanceNext = false) => {
    const trimmed = String(editingBarcodeValue || '').trim();
    const currentVal = String(product.barcode || '').trim();
    const currentIdx = paginatedProducts.findIndex(p => p.id === product.id);
    const nextProduct = advanceNext && currentIdx >= 0 ? paginatedProducts[currentIdx + 1] : null;

    // If unchanged, just close or advance
    if (trimmed === currentVal) {
      if (nextProduct) {
        startInlineBarcodeEdit(nextProduct);
      } else {
        cancelInlineBarcodeEdit();
      }
      return;
    }

    try {
      setSavingBarcodeId(product.id);
      const res = await fetchWithAuth(`${API_URL}/products/${product.id}/barcode`, {
        method: 'PATCH',
        body: JSON.stringify({ barcode: trimmed || null })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setBarcodeInlineNotice({ type: 'err', text: data.error || 'Failed to save barcode.' });
        setTimeout(() => inlineBarcodeInputRef.current?.select(), 20);
        return;
      }

      setBarcodeInlineNotice({
        type: 'ok',
        text: trimmed ? `Saved barcode ${trimmed} for ${product.name}` : `Cleared barcode for ${product.name}`
      });
      await refreshProducts();

      if (nextProduct) {
        startInlineBarcodeEdit(nextProduct);
      } else {
        cancelInlineBarcodeEdit();
      }
    } catch (err) {
      setBarcodeInlineNotice({ type: 'err', text: `Error saving barcode: ${err.message}` });
    } finally {
      setSavingBarcodeId(null);
    }
  };

  // Calculate low stock and nearing reorder counts from non-composite products
  useEffect(() => {
    let low = 0;
    let nearing = 0;
    menuData.forEach(p => {
      if (p.isCombo || (p.ingredient_count || 0) > 0) return;
      const stock = Number(p.stock_quantity || 0);
      const threshold = Number(p.low_stock_threshold ?? 10);
      if (stock <= threshold) {
        low += 1;
      } else if (stock <= threshold * 1.5) {
        nearing += 1;
      }
    });
    setLowStockCount(low);
    setNearingReorderCount(nearing);
  }, [menuData]);

  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' });

  const handleSort = (key) => {
    setSortConfig(prev =>
      prev.key === key
        ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' }
    );
    setCurrentPage(1);
  };

  // Get only regular products (not combos)
  const regularProducts = menuData.filter(item => !item.isCombo);

  const filteredProducts = useMemo(() => {
    const filtered = regularProducts.filter(item => {
      const matchesSearch = item.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          (item.barcode && item.barcode.toLowerCase().includes(searchTerm.toLowerCase())) ||
                          (item.sku && item.sku.toLowerCase().includes(searchTerm.toLowerCase()));
      const matchesCategory = selectedCategory === 'All' || item.category === selectedCategory;

      let matchesStock = true;
      if (stockFilter !== 'all') {
        const isComposite = (item.ingredient_count || 0) > 0;
        const stock = Number(item.stock_quantity || 0);
        const threshold = Number(item.low_stock_threshold ?? 10);
        if (stockFilter === 'low') {
          matchesStock = !isComposite && stock <= threshold;
        } else if (stockFilter === 'nearing') {
          matchesStock = !isComposite && stock > threshold && stock <= threshold * 1.5;
        } else if (stockFilter === 'low_and_nearing') {
          matchesStock = !isComposite && stock <= threshold * 1.5;
        } else if (stockFilter === 'out') {
          matchesStock = !isComposite && stock <= 0;
        } else if (stockFilter === 'healthy') {
          matchesStock = isComposite || stock > threshold * 1.5;
        } else if (stockFilter === 'no_barcode') {
          matchesStock = !item.barcode || String(item.barcode).trim() === '';
        }
      }

      return matchesSearch && matchesCategory && matchesStock;
    });

    if (!sortConfig.key) return filtered;

    const getSortPrice = (p) => {
      if (Array.isArray(p.sizes) && p.sizes.length > 0) {
        return Math.min(...p.sizes.map(s => Number(s.price) || 0));
      }
      return Number(p.price) || 0;
    };

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortConfig.key === 'name') {
        cmp = String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true, sensitivity: 'base' });
      } else if (sortConfig.key === 'category') {
        cmp = String(a.category || '').localeCompare(String(b.category || ''), undefined, { numeric: true, sensitivity: 'base' });
      } else if (sortConfig.key === 'price') {
        cmp = getSortPrice(a) - getSortPrice(b);
      } else if (sortConfig.key === 'barcode') {
        const ab = a.barcode ? String(a.barcode).trim() : '';
        const bb = b.barcode ? String(b.barcode).trim() : '';
        if (!ab && !bb) return 0;
        if (!ab) return 1;
        if (!bb) return -1;
        cmp = ab.localeCompare(bb, undefined, { numeric: true, sensitivity: 'base' });
      } else if (sortConfig.key === 'stock') {
        const aComp = (a.ingredient_count || 0) > 0;
        const bComp = (b.ingredient_count || 0) > 0;
        if (aComp && bComp) return 0;
        if (aComp) return 1;
        if (bComp) return -1;
        cmp = (Number(a.stock_quantity) || 0) - (Number(b.stock_quantity) || 0);
      } else if (sortConfig.key === 'status') {
        const as = a.active !== false ? 1 : 0;
        const bs = b.active !== false ? 1 : 0;
        cmp = bs - as;
      }
      return sortConfig.direction === 'asc' ? cmp : -cmp;
    });
  }, [regularProducts, searchTerm, selectedCategory, stockFilter, sortConfig]);

  // Reset to first page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedCategory, stockFilter]);

  const paginatedProducts = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredProducts.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredProducts, currentPage]);

  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage);

  const isAllFilteredSelected = filteredProducts.length > 0 && 
    filteredProducts.every(p => selectedProductIds.includes(String(p.id)));

  // Combo handlers
  const openAddComboModal = () => {
    setEditingCombo(null);
    setComboFormData({
      name: '',
      description: '',
      price: '',
      image: '',
      active: true,
      items: [{ product_id: '', quantity: 1, size_name: '' }]
    });
    setShowComboModal(true);
  };

  const openEditComboModal = (combo) => {
    setEditingCombo(combo);
    setComboFormData({
      name: combo.name,
      description: combo.description || '',
      price: combo.price,
      image: combo.image || '',
      active: combo.active !== false,
      items: combo.items.length > 0 ? combo.items : [{ product_id: '', quantity: 1, size_name: '' }]
    });
    setShowComboModal(true);
  };

  const handleComboSubmit = async (e) => {
    e.preventDefault();

    const payload = {
      name: comboFormData.name,
      description: comboFormData.description,
      price: parseFloat(comboFormData.price),
      image: comboFormData.image,
      active: comboFormData.active,
      items: comboFormData.items.filter(item => item.product_id)
    };

    if (payload.items.length === 0) {
      alert('Please add at least one item to the combo');
      return;
    }

    try {
      const url = editingCombo
        ? `${API_URL}/combos/${editingCombo.id}`
        : `${API_URL}/combos`;

      const response = await fetchWithAuth(url, {
        method: editingCombo ? 'PUT' : 'POST',
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (result.success) {
        alert(editingCombo ? 'Combo updated!' : 'Combo created!');
        setShowComboModal(false);
        fetchCombos();
        refreshProducts();
      } else {
        alert('Error: ' + (result.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error saving combo:', error);
      alert('Error saving combo');
    }
  };

  const handleDeleteCombo = async (combo) => {
    if (!confirm(`Delete combo "${combo.name}"?`)) return;

    try {
      const response = await fetchWithAuth(`${API_URL}/combos/${combo.id}`, {
        method: 'DELETE'
      });
      const result = await response.json();

      if (result.success) {
        alert('Combo deleted');
        fetchCombos();
        refreshProducts();
      } else {
        alert('Error: ' + (result.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error deleting combo:', error);
      alert('Error deleting combo');
    }
  };

  const addComboItem = () => {
    setComboFormData(prev => ({
      ...prev,
      items: [...prev.items, { product_id: '', quantity: 1, size_name: '' }]
    }));
  };

  const updateComboItem = (index, field, value) => {
    setComboFormData(prev => ({
      ...prev,
      items: prev.items.map((item, i) =>
        i === index ? { ...item, [field]: field === 'quantity' ? parseInt(value) || 1 : value } : item
      )
    }));
  };

  const removeComboItem = (index) => {
    setComboFormData(prev => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index)
    }));
  };

  const getDefaultProductModalPos = () => {
    if (typeof window === 'undefined') return { x: 24, y: 24 };
    const modalWidth = Math.min(512, window.innerWidth - 32);
    const estimatedModalHeight = 720;
    const centeredX = Math.max(8, (window.innerWidth - modalWidth) / 2);
    const centeredY = Math.max(8, (window.innerHeight - estimatedModalHeight) / 2 - 150);
    return { x: centeredX, y: centeredY };
  };

  const startProductModalDrag = (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button,input,select,textarea,label,a')) return;
    productModalDragRef.current = {
      offsetX: e.clientX - productModalPos.x,
      offsetY: e.clientY - productModalPos.y
    };
    setIsDraggingProductModal(true);
  };

  useEffect(() => {
    if (!isDraggingProductModal) return;

    const onMouseMove = (e) => {
      const modalRect = productModalRef.current?.getBoundingClientRect();
      const modalWidth = modalRect?.width || 512;
      const modalHeight = modalRect?.height || 720;
      const minX = 8;
      const minY = 8;
      const maxX = Math.max(minX, window.innerWidth - modalWidth - 8);
      const maxY = Math.max(minY, window.innerHeight - modalHeight - 8);

      const nextX = Math.min(maxX, Math.max(minX, e.clientX - productModalDragRef.current.offsetX));
      const nextY = Math.min(maxY, Math.max(minY, e.clientY - productModalDragRef.current.offsetY));
      setProductModalPos({ x: nextX, y: nextY });
    };

    const onMouseUp = () => setIsDraggingProductModal(false);

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isDraggingProductModal]);

  const openAddModal = () => {
    // Check for draft
    const draft = localStorage.getItem('product_form_draft');
    const initialData = draft ? JSON.parse(draft) : {
      name: '',
      category: 'Pizza',
      price: '',
      description: '',
      image: '',
      popular: false,
      sku: '',
      barcode: '',
      sizes: [],
      active: true,
      stock_quantity: 0,
      low_stock_threshold: 10,
      send_to_kitchen: true,
      cost: ''
    };

    setEditingProduct(null);
    setFormData(initialData);
    setHasSizes(initialData.sizes && initialData.sizes.length > 0);
    setSelectedModifierIds([]);
    setProductModalPos(getDefaultProductModalPos());
    setShowModal(true);
  };

  // Sync draft to localStorage while editing a NEW product
  useEffect(() => {
    if (showModal && !editingProduct) {
      localStorage.setItem('product_form_draft', JSON.stringify(formData));
    }
  }, [formData, showModal, editingProduct]);

  // Clear draft on successful save
  const clearDraft = () => localStorage.removeItem('product_form_draft');

  const openEditModal = (product) => {
    setEditingProduct(product);
    setFormData({
      name: product.name,
      category: product.category,
      price: product.price || '',
      description: product.description || '',
      image: product.image || '',
      popular: product.popular || false,
      sku: product.sku || '',
      barcode: product.barcode || '',
      active: product.active !== false,
      stock_quantity: product.stock_quantity || 0,
      low_stock_threshold: product.low_stock_threshold || 10,
      send_to_kitchen: product.send_to_kitchen !== false,
      cost: product.cost || '',
      sizes: product.sizes ? product.sizes.map(s => ({ ...s, cost: s.cost || 0 })) : []
    });
    setHasSizes(product.sizes && product.sizes.length > 0);
    setSelectedModifierIds(product.modifier_ids || []);
    setProductModalPos(getDefaultProductModalPos());
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (productSaving) return;

    // Filter out incomplete size rows (missing name or price) and coerce to numbers
    const validSizes = hasSizes
      ? formData.sizes
          .filter(s => s.name?.trim() && s.price !== '' && s.price !== null && s.price !== undefined && !isNaN(parseFloat(s.price)))
          .map(s => ({
            name: s.name.trim(),
            price: parseFloat(s.price),
            cost: parseFloat(s.cost) || 0
          }))
      : null;

    if (hasSizes && (!validSizes || validSizes.length === 0)) {
      alert('Please enter at least one size with a valid name and price.');
      return;
    }

    const payload = {
      name: formData.name,
      category: formData.category,
      price: hasSizes ? null : parseFloat(formData.price) || null,
      modifier_ids: selectedModifierIds,
      description: formData.description,
      image: formData.image,
      popular: formData.popular,
      sku: formData.sku?.trim() || null,
      barcode: formData.barcode || null,
      sizes: validSizes,
      active: formData.active,
      stock_quantity: parseInt(formData.stock_quantity) || 0,
      low_stock_threshold: parseInt(formData.low_stock_threshold) || 10,
      send_to_kitchen: formData.send_to_kitchen,
      cost: parseFloat(formData.cost) || 0
    };

    setProductSaving(true);
    try {
      const url = editingProduct
        ? `${API_URL}/products/${editingProduct.id}`
        : `${API_URL}/products`;

      const response = await fetchWithAuth(url, {
        method: editingProduct ? 'PUT' : 'POST',
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (result.success) {
        clearDraft();
        alert(editingProduct ? 'Product updated!' : 'Product created!');
        setShowModal(false);
        refreshProducts();
      } else {
        alert('Error: ' + (result.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error saving product:', error);
      alert('Error saving product');
    } finally {
      setProductSaving(false);
    }
  };

  const handleDelete = async (product) => {
    if (!confirm(`Delete "${product.name}"?`)) return;

    try {
      const response = await fetchWithAuth(`${API_URL}/products/${product.id}`, {
        method: 'DELETE'
      });
      const result = await response.json();

      if (result.success) {
        alert('Product deleted');
        refreshProducts();
      } else {
        alert('Error: ' + (result.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error deleting product:', error);
      alert('Error deleting product');
    }
  };

  const toggleProductSelection = (productId) => {
    const id = String(productId);
    setSelectedProductIds(prev => (
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    ));
  };

  const toggleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      const filteredIds = new Set(filteredProducts.map(p => String(p.id)));
      setSelectedProductIds(prev => prev.filter(id => !filteredIds.has(id)));
      return;
    }
    const filteredIds = filteredProducts.map(p => String(p.id));
    setSelectedProductIds(prev => Array.from(new Set([...prev, ...filteredIds])));
  };

  const handleBulkDelete = async () => {
    const targets = regularProducts.filter(p => selectedProductIds.includes(String(p.id)));
    if (targets.length === 0) {
      alert('No products selected.');
      return;
    }
    if (!confirm(`Delete ${targets.length} selected product(s)? This cannot be undone.`)) return;

    setBulkDeleteState({ running: true, total: targets.length, done: 0, current: '' });
    let success = 0;
    const failures = [];

    for (let i = 0; i < targets.length; i++) {
      const product = targets[i];
      setBulkDeleteState({ running: true, total: targets.length, done: i, current: product.name });
      try {
        const response = await fetchWithAuth(`${API_URL}/products/${product.id}`, { method: 'DELETE' });
        const result = await response.json().catch(() => ({}));
        if (response.ok && result.success) {
          success += 1;
        } else {
          failures.push(`${product.name}: ${result.error || 'delete failed'}`);
        }
      } catch (error) {
        failures.push(`${product.name}: ${error.message}`);
      }
    }

    setBulkDeleteState({ running: true, total: targets.length, done: targets.length, current: '' });
    await refreshProducts();
    setSelectedProductIds([]);
    setBulkDeleteState({ running: false, total: 0, done: 0, current: '' });

    if (failures.length > 0) {
      const preview = failures.slice(0, 5).join('\n');
      alert(`Bulk delete done.\nDeleted: ${success}\nFailed: ${failures.length}\n\n${preview}`);
    } else {
      alert(`Bulk delete complete. Deleted ${success} product(s).`);
    }
  };

  const addSize = () => {
    setFormData(prev => ({
      ...prev,
      sizes: [...prev.sizes, { name: '', price: '', cost: '' }]
    }));
  };

  const updateSize = (index, field, value) => {
    setFormData(prev => ({
      ...prev,
      sizes: prev.sizes.map((size, i) =>
        i === index ? { ...size, [field]: (field === 'price' || field === 'cost') ? parseFloat(value) || '' : value } : size
      )
    }));
  };

  const removeSize = (index) => {
    setFormData(prev => ({
      ...prev,
      sizes: prev.sizes.filter((_, i) => i !== index)
    }));
  };

  const addCategory = async () => {
    const name = newCategoryName.trim();
    if (!name) return;
    
    // Check if category already exists in the global categories list
    if (categories.some(c => c.toLowerCase() === name.toLowerCase())) {
      alert('Category already exists.');
      return;
    }

    try {
      const res = await fetchWithAuth(`${API_URL}/categories`, {
        method: 'POST',
        body: JSON.stringify({ name })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setNewCategoryName('');
        await refreshProducts(); // This will trigger fetchCategories in App
      } else {
        throw new Error(data.error || 'Failed to add category');
      }
    } catch (e) {
      console.error('Error adding category:', e);
      alert(e.message || 'Failed to add category');
    }
  };

  const renameCategory = async () => {
    if (!renameFrom || !renameTo.trim()) return;
    const to = renameTo.trim();
    if (renameFrom.toLowerCase() === to.toLowerCase()) return;

    setCategorySaving(true);
    try {
      // Use the optimized backend endpoint for renaming categories and updating products
      const res = await fetchWithAuth(`${API_URL}/categories/rename`, {
        method: 'PUT',
        body: JSON.stringify({ from: renameFrom, to })
      });
      const data = await res.json();
      
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to rename category');
      }

      await refreshProducts();
      alert(`Category renamed successfully. ${data.updatedProducts || 0} products moved.`);
      setRenameFrom('');
      setRenameTo('');
    } catch (e) {
      console.error('Error renaming category:', e);
      alert(e.message || 'Failed to rename category');
    } finally {
      setCategorySaving(false);
    }
  };

  const deleteCategory = async (catName) => {
    const affectedCount = regularProducts.filter(
      p => String(p.category || '').toLowerCase() === String(catName).toLowerCase()
    ).length;
    const msg = affectedCount > 0
      ? `Delete category "${catName}"?\n\n${affectedCount} product(s) in this category will be moved to "Uncategorized".`
      : `Delete empty category "${catName}"?`;
    if (!window.confirm(msg)) return;

    try {
      setCategorySaving(true);
      const res = await fetchWithAuth(`${API_URL}/categories`, {
        method: 'DELETE',
        body: JSON.stringify({ name: catName })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete category');
      }
      if (selectedCategory === catName) setSelectedCategory('All');
      if (renameFrom === catName) setRenameFrom('');
      await refreshProducts();
      alert(data.message || `Category "${catName}" deleted.`);
    } catch (e) {
      console.error('Error deleting category:', e);
      alert(e.message || 'Failed to delete category');
    } finally {
      setCategorySaving(false);
    }
  };

  const addModifier = async () => {
    const name = modifierForm.name.trim();
    const price = Number(modifierForm.price || 0);
    if (!name) return;
    if (!Number.isFinite(price)) {
      alert('Modifier price is invalid.');
      return;
    }
    try {
      const res = await fetchWithAuth(`${API_URL}/modifiers`, {
        method: 'POST',
        body: JSON.stringify({
          name,
          type: modifierForm.type,
          price,
          active: !!modifierForm.active
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create modifier');
      }
      await fetchModifiers();
      setModifierForm({ name: '', type: 'addon', price: '', active: true });
    } catch (e) {
      console.error('Error creating modifier:', e);
      alert(e.message || 'Failed to create modifier');
    }
  };

  const removeModifier = async (id) => {
    try {
      const res = await fetchWithAuth(`${API_URL}/modifiers/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete modifier');
      }
      await fetchModifiers();
    } catch (e) {
      console.error('Error deleting modifier:', e);
      alert(e.message || 'Failed to delete modifier');
    }
  };

  const toggleModifier = async (id) => {
    const mod = modifiers.find(m => m.id === id);
    if (!mod) return;
    try {
      const res = await fetchWithAuth(`${API_URL}/modifiers/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: !mod.active })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update modifier');
      }
      await fetchModifiers();
    } catch (e) {
      console.error('Error updating modifier:', e);
      alert(e.message || 'Failed to update modifier');
    }
  };

  const applyPricingAdjustment = async () => {
    const raw = Number(priceAdjustValue);
    if (!Number.isFinite(raw) || raw === 0) {
      alert('Enter a valid price adjustment value.');
      return;
    }

    const targets = regularProducts.filter(p => pricingCategory === 'All' || p.category === pricingCategory);
    if (targets.length === 0) {
      alert('No products matched the selected category.');
      return;
    }

    setPricingSaving(true);
    try {
      let updated = 0;
      for (const product of targets) {
        const scale = priceAdjustType === 'percent' ? (1 + raw / 100) : null;
        const adjust = (v) => {
          const n = Number(v || 0);
          if (!Number.isFinite(n)) return 0;
          const next = priceAdjustType === 'percent' ? n * scale : n + raw;
          return Math.max(0, Number(next.toFixed(2)));
        };

        const nextSizes = Array.isArray(product.sizes) && product.sizes.length > 0
          ? product.sizes.map(s => ({ ...s, price: adjust(s.price) }))
          : null;

        const nextPrice = nextSizes ? null : adjust(product.price);

        const payload = {
          name: product.name,
          category: product.category,
          price: nextPrice,
          description: product.description || '',
          image: product.image || '',
          popular: !!product.popular,
          sku: product.sku || null,
          barcode: product.barcode || null,
          sizes: nextSizes,
          active: product.active !== false,
          stock_quantity: parseInt(product.stock_quantity || 0, 10),
          low_stock_threshold: parseInt(product.low_stock_threshold || 10, 10),
          send_to_kitchen: product.send_to_kitchen !== false,
          cost: product.cost || 0
        };

        const res = await fetchWithAuth(`${API_URL}/products/${product.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) updated++;
      }

      await refreshProducts();
      alert(`Pricing updated for ${updated}/${targets.length} products.`);
      setPriceAdjustValue('');
    } catch (e) {
      console.error('Error applying pricing:', e);
      alert('Failed to apply pricing update.');
    } finally {
      setPricingSaving(false);
    }
  };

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

  const normalizeCsvBoolean = (v, fallback) => {
    if (v === undefined || v === null || String(v).trim() === '') return fallback;
    const raw = String(v).trim().toLowerCase();
    if (['true', '1', 'yes', 'y'].includes(raw)) return true;
    if (['false', '0', 'no', 'n'].includes(raw)) return false;
    return fallback;
  };

  const downloadCsvTemplate = () => {
    const header = [
      'name',
      'category',
      'price',
      'sku',
      'barcode',
      'stock_quantity',
      'low_stock_threshold',
      'description',
      'image',
      'active',
      'popular',
      'send_to_kitchen',
      'cost'
    ];
    const sampleRow = [
      'Classic Burger',
      'Burgers',
      '159.00',
      'BRG-001',
      '1234567890123',
      '25',
      '10',
      'Beef patty with lettuce and tomato',
      'assets/images/food/burger.jpg',
      'true',
      'false',
      'true',
      '85.00'
    ];
    const csv = `${header.join(',')}\n${sampleRow.join(',')}\n`;
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'products_import_template.csv';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 100);
  };

  const importProductsFromCsv = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setCsvImporting(true);
    setCsvStatus(`Reading ${file.name}...`);
    
    const reader = new FileReader();
    reader.onload = async (e) => {
      const raw = e.target.result;
      setCsvStatus('Sending to server...');
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 120000);

      try {
        const response = await fetchWithAuth(`${API_URL}/products/bulk`, {
          method: 'POST',
          body: JSON.stringify({ csv: raw }),
          signal: controller.signal
        });
        
        clearTimeout(timeoutId);
        const result = await response.json().catch(() => ({}));
        
        if (response.ok && result.success) {
          setCsvStatus('Refreshing list...');
          await refreshProducts();
          alert(`Successfully imported/updated ${result.imported || 0} products.`);
        } else {
          alert(`Failed to import: ${result.error || 'Unknown error'}`);
        }
      } catch (err) {
        if (err.name === 'AbortError') {
          alert('Server timeout. The import might still finish in the background.');
        } else {
          alert(`Error: ${err.message}`);
        }
      } finally {
        setCsvImporting(false);
        setCsvStatus('');
        if (event.target) event.target.value = '';
      }
    };

    reader.onerror = () => {
      alert('Failed to read the file locally.');
      setCsvImporting(false);
      setCsvStatus('');
    };

    reader.readAsText(file);
  };

  return (
    <div className="bg-gray-100 min-h-screen px-3 sm:px-4 pt-3 pb-8 font-sans antialiased text-sm text-gray-800">
      <div className="w-full max-w-[1600px] mx-auto">
        {/* Header with Tabs */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-xs px-4 py-3 mb-3">
          <div className="flex flex-col sm:flex-row gap-2.5 items-start sm:items-center justify-between mb-2.5">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-lg font-bold text-gray-900 tracking-tight">Product Management</h1>
              {lowStockCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('products');
                    setStockFilter(prev => prev === 'low' ? 'all' : 'low');
                  }}
                  title={stockFilter === 'low' ? 'Click to clear Low Stock filter' : 'Click to filter Low Stock items'}
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                    stockFilter === 'low'
                      ? 'bg-cyan-600 text-white ring-2 ring-cyan-200 shadow-xs'
                      : 'bg-gray-100 text-gray-800 border border-gray-300 hover:bg-gray-200'
                  }`}
                >
                  {lowStockCount} Low Stock
                  {stockFilter === 'low' && <span className="ml-0.5 text-[11px]">✕</span>}
                </button>
              )}
              {nearingReorderCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('products');
                    setStockFilter(prev => prev === 'nearing' ? 'all' : 'nearing');
                  }}
                  title={stockFilter === 'nearing' ? 'Click to clear Nearing Reorder filter' : 'Click to filter items nearing reorder level'}
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                    stockFilter === 'nearing'
                      ? 'bg-cyan-600 text-white ring-2 ring-cyan-200 shadow-xs'
                      : 'bg-gray-100 text-gray-800 border border-gray-300 hover:bg-gray-200'
                  }`}
                >
                  {nearingReorderCount} Nearing Reorder
                  {stockFilter === 'nearing' && <span className="ml-0.5 text-[11px]">✕</span>}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">
              {activeTab === 'products' && selectedProductIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  disabled={bulkDeleteState.running}
                  className="bg-gray-900 text-white px-3 py-1.5 rounded-lg font-semibold hover:bg-black transition-colors text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {bulkDeleteState.running
                    ? `Deleting ${bulkDeleteState.done}/${bulkDeleteState.total}...`
                    : `Delete Selected (${selectedProductIds.length})`}
                </button>
              )}
              {activeTab === 'products' && (
                <button
                  onClick={openAddModal}
                  className="bg-cyan-600 text-white px-4 py-1.5 rounded-lg font-semibold text-xs hover:bg-cyan-700 transition-colors flex items-center gap-1.5 shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  Add Product
                </button>
              )}
              {activeTab === 'combos' && (
                <button
                  onClick={openAddComboModal}
                  className="bg-cyan-600 text-white px-4 py-1.5 rounded-lg font-semibold text-xs hover:bg-cyan-700 transition-colors flex items-center gap-1.5 shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  Add Combo
                </button>
              )}
            </div>
          </div>
          <div className="flex gap-1.5 flex-wrap pt-1 border-t border-gray-100">
            {[
              { id: 'products', label: 'Products' },
              { id: 'combos', label: 'Combos' },
              { id: 'categories', label: 'Categories' },
              { id: 'modifiers', label: 'Modifiers' },
              { id: 'pricing', label: 'Pricing' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${activeTab === tab.id
                  ? 'bg-cyan-600 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'
                  }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {activeTab === 'products' && (
          <>
            {bulkDeleteState.running && (
              <div className="bg-white rounded-lg shadow-sm p-4 mb-4 border border-cyan-100">
                <div className="flex items-center justify-between mb-2 text-sm">
                  <span className="font-medium text-cyan-700">
                    Deleting products... {bulkDeleteState.done}/{bulkDeleteState.total}
                  </span>
                  <span className="text-gray-500 truncate ml-3 max-w-[60%]">{bulkDeleteState.current}</span>
                </div>
                <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-cyan-600 transition-all"
                    style={{ width: `${bulkDeleteState.total ? (bulkDeleteState.done / bulkDeleteState.total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            )}

            {/* Filters */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-xs p-2.5 mb-3 flex flex-col sm:flex-row gap-2">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <input
                  type="text"
                  placeholder="Search by name or barcode..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                />
              </div>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 bg-white"
              >
                {categories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              <select
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value)}
                className={`px-3 py-1.5 text-xs border rounded-lg focus:outline-none focus:border-cyan-500 ${
                  stockFilter !== 'all' ? 'border-cyan-500 bg-cyan-50 text-cyan-800 font-semibold' : 'border-gray-300 bg-white'
                }`}
              >
                <option value="all">All Stock Levels</option>
                <option value="low">Low Stock (≤ Reorder)</option>
                <option value="nearing">Nearing Reorder (≤ 1.5×)</option>
                <option value="low_and_nearing">Low & Nearing Reorder</option>
                <option value="out">Out of Stock (≤ 0)</option>
                <option value="healthy">Healthy Stock</option>
                <option value="no_barcode">Missing Barcode</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (editingBarcodeId !== null) {
                    cancelInlineBarcodeEdit();
                  } else if (paginatedProducts.length > 0) {
                    startInlineBarcodeEdit(paginatedProducts[0]);
                  }
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors border ${
                  editingBarcodeId !== null
                    ? 'bg-cyan-600 text-white border-cyan-600 hover:bg-cyan-700'
                    : 'bg-gray-50 text-gray-700 border-gray-300 hover:border-cyan-500 hover:text-cyan-700'
                }`}
                title="Rapidly scan barcodes row by row (Enter saves & moves to next product)"
              >
                {editingBarcodeId !== null ? '✓ Done Scanning' : '📷 Quick Scan Barcodes'}
              </button>
            </div>

            {barcodeInlineNotice && (
              <div
                className={`mb-3 px-4 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-between border ${
                  barcodeInlineNotice.type === 'err'
                    ? 'bg-gray-900 border-gray-900 text-white'
                    : 'bg-cyan-50 border-cyan-200 text-cyan-800'
                }`}
              >
                <span>{barcodeInlineNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setBarcodeInlineNotice(null)}
                  className="ml-3 opacity-60 hover:opacity-100"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Products Table */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full font-data-table">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="text-center px-2.5 py-2 text-xs font-semibold text-gray-500 w-10">
                        <input
                          type="checkbox"
                          checked={isAllFilteredSelected}
                          onChange={toggleSelectAllFiltered}
                          className="w-4 h-4 accent-cyan-600 cursor-pointer"
                          title="Select all in current filter"
                        />
                      </th>
                      {[
                        { key: 'name', label: 'Product', align: 'text-left' },
                        { key: 'category', label: 'Category', align: 'text-left' },
                        { key: 'price', label: 'Price', align: 'text-left' },
                        { key: 'barcode', label: 'Barcode', align: 'text-left' },
                        { key: 'stock', label: 'Stock', align: 'text-center' },
                        { key: 'status', label: 'Status', align: 'text-center' }
                      ].map(col => {
                        const isActive = sortConfig.key === col.key;
                        return (
                          <th
                            key={col.key}
                            onClick={() => handleSort(col.key)}
                            className={`${col.align} px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500 cursor-pointer select-none hover:bg-gray-100 hover:text-cyan-700 transition-colors whitespace-nowrap`}
                            title={`Sort by ${col.label}`}
                          >
                            <span className="inline-flex items-center gap-1">
                              {col.label}
                              <span className={`text-[10px] ${isActive ? 'text-cyan-600' : 'text-gray-300'}`}>
                                {isActive ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
                              </span>
                            </span>
                          </th>
                        );
                      })}
                      <th className="text-center px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {paginatedProducts.map(product => (
                      <tr key={product.id} className="hover:bg-gray-50/80 transition-colors">
                        <td className="px-2.5 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={selectedProductIds.includes(String(product.id))}
                            onChange={() => toggleProductSelection(product.id)}
                            className="w-4 h-4 accent-cyan-600 cursor-pointer"
                            title={`Select ${product.name}`}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 bg-gray-100 rounded-md flex items-center justify-center overflow-hidden border border-gray-200/70 shrink-0">
                              {product.image && (product.image.startsWith('http') || product.image.startsWith('assets/') || product.image.startsWith('/')) ? (
                                <img src={product.image} alt={product.name} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center bg-gray-50 text-gray-300">
                                  {product.image && product.image.length < 5 ? (
                                    <span className="text-sm">{product.image}</span>
                                  ) : (
                                    <UtensilsCrossed className="w-4 h-4 opacity-40" />
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-medium text-gray-900 leading-tight">{product.name}</p>
                              {product.popular && (
                                <span className="inline-block mt-0.5 text-[10px] font-semibold bg-cyan-50 text-cyan-700 border border-cyan-200 px-1.5 py-0 rounded-full">Popular</span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-xs text-gray-600">{product.category}</td>
                        <td className="px-3 py-2 tabular-nums">
                          {product.sizes ? (
                            <span className="text-gray-700 text-xs font-medium">
                              Php {Math.min(...product.sizes.map(s => s.price)).toFixed(2)} - {Math.max(...product.sizes.map(s => s.price)).toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-gray-900 text-xs font-semibold">Php {product.price?.toFixed(2) || '—'}</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {editingBarcodeId === product.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                ref={inlineBarcodeInputRef}
                                type="text"
                                value={editingBarcodeValue}
                                disabled={savingBarcodeId === product.id}
                                onChange={(e) => setEditingBarcodeValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    saveInlineBarcode(product, true);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelInlineBarcodeEdit();
                                  }
                                }}
                                placeholder="Scan or type + Enter"
                                className="w-40 px-2.5 py-1 bg-white border-2 border-cyan-500 rounded-md tabular-nums text-xs text-gray-900 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={savingBarcodeId === product.id}
                                onClick={() => saveInlineBarcode(product, true)}
                                className="px-2 py-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded text-xs font-bold disabled:opacity-50"
                                title="Save & jump to next row (Enter)"
                              >
                                {savingBarcodeId === product.id ? '...' : '✓'}
                              </button>
                              <button
                                type="button"
                                onClick={cancelInlineBarcodeEdit}
                                className="px-1.5 py-1 text-gray-400 hover:text-gray-700 text-xs font-bold"
                                title="Cancel (Esc)"
                              >
                                ✕
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startInlineBarcodeEdit(product)}
                              title="Click to scan or edit barcode inline"
                              className={`group inline-flex items-center gap-1.5 tabular-nums text-xs px-1.5 py-0.5 -mx-1.5 rounded hover:bg-cyan-50 hover:text-cyan-700 transition-colors ${
                                product.barcode ? 'text-gray-800' : 'text-gray-400'
                              }`}
                            >
                              <span>{product.barcode || '—'}</span>
                              <span className="text-[10px] font-sans font-semibold text-cyan-600 opacity-0 group-hover:opacity-100 transition-opacity">
                                Edit
                              </span>
                            </button>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums">
                          {product.ingredient_count > 0 ? (
                            <span className="text-[10px] uppercase font-bold tracking-wider text-gray-700 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded">
                              Composite
                            </span>
                          ) : (
                            <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${product.stock_quantity <= product.low_stock_threshold
                              ? 'bg-gray-900 text-white'
                              : 'bg-gray-100 text-gray-700'
                              }`}>
                              {product.stock_quantity}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${product.active !== false ? 'bg-cyan-50 text-cyan-700 border border-cyan-200' : 'bg-gray-100 text-gray-500'}`}>
                            {product.active !== false ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => openEditModal(product)}
                              className="p-1.5 text-gray-600 hover:text-cyan-700 hover:bg-gray-100 rounded-md transition-colors"
                              title="Edit"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                              </svg>
                            </button>
                            <button
                              onClick={() => handleDelete(product)}
                              disabled={bulkDeleteState.running}
                              className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredProducts.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-3 py-6 text-center text-xs text-gray-500">
                          No products found
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              
              {/* Pagination Controls */}
              {totalPages > 1 && (
                <div className="px-3 py-2 bg-gray-50 border-t border-gray-200 flex items-center justify-between">
                  <div className="flex-1 flex justify-between sm:hidden">
                    <button
                      onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                      disabled={currentPage === 1}
                      className="relative inline-flex items-center px-3 py-1.5 border border-gray-300 text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                      disabled={currentPage === totalPages}
                      className="ml-2 relative inline-flex items-center px-3 py-1.5 border border-gray-300 text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                  <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs text-gray-600 tabular-nums">
                        Showing <span className="font-semibold text-gray-900">{(currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-semibold text-gray-900">{Math.min(currentPage * itemsPerPage, filteredProducts.length)}</span> of{' '}
                        <span className="font-semibold text-gray-900">{filteredProducts.length}</span> results
                      </p>
                    </div>
                    <div>
                      <nav className="relative z-0 inline-flex rounded-md shadow-xs -space-x-px" aria-label="Pagination">
                        <button
                          onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                          disabled={currentPage === 1}
                          className="relative inline-flex items-center px-2 py-1.5 rounded-l-md border border-gray-300 bg-white text-xs font-medium text-gray-500 hover:bg-gray-50 disabled:opacity-50"
                        >
                          <span className="sr-only">Previous</span>
                          <svg className="h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                            <path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        </button>
                        {[...Array(totalPages)].map((_, i) => {
                          const pageNum = i + 1;
                          // Only show first, last, and pages around current
                          if (pageNum === 1 || pageNum === totalPages || (pageNum >= currentPage - 2 && pageNum <= currentPage + 2)) {
                            return (
                              <button
                                key={pageNum}
                                onClick={() => setCurrentPage(pageNum)}
                                className={`relative inline-flex items-center px-3 py-1.5 border text-xs font-medium tabular-nums ${
                                  currentPage === pageNum
                                    ? 'z-10 bg-cyan-50 border-cyan-500 text-cyan-700 font-semibold'
                                    : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'
                                }`}
                              >
                                {pageNum}
                              </button>
                            );
                          } else if (pageNum === currentPage - 3 || pageNum === currentPage + 3) {
                            return <span key={pageNum} className="relative inline-flex items-center px-2.5 py-1.5 border border-gray-300 bg-white text-xs font-medium text-gray-500">...</span>;
                          }
                          return null;
                        })}
                        <button
                          onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                          disabled={currentPage === totalPages}
                          className="relative inline-flex items-center px-2 py-1.5 rounded-r-md border border-gray-300 bg-white text-xs font-medium text-gray-500 hover:bg-gray-50 disabled:opacity-50"
                        >
                          <span className="sr-only">Next</span>
                          <svg className="h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                            <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
                          </svg>
                        </button>
                      </nav>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Combos Tab */}
        {activeTab === 'combos' && (
          <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full font-data-table">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Combo</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Items Included</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Price</th>
                    <th className="text-center px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Status</th>
                    <th className="text-center px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {combos.map(combo => (
                    <tr key={combo.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2.5">
                          {combo.image ? (
                            <img
                              src={combo.image}
                              alt={combo.name}
                              className="w-9 h-9 object-cover rounded-md shrink-0"
                              onError={(e) => {
                                e.target.onerror = null;
                                e.target.src = '';
                                e.target.parentElement.innerHTML = `<div class="w-9 h-9 bg-cyan-100 rounded-md flex items-center justify-center"><span class="text-cyan-600 font-bold text-xs">C${combo.id}</span></div>`;
                              }}
                            />
                          ) : (
                            <div className="w-9 h-9 bg-cyan-100 rounded-md flex items-center justify-center shrink-0">
                              <span className="text-cyan-600 font-bold text-xs">C{combo.id}</span>
                            </div>
                          )}
                          <div>
                            <p className="font-medium text-gray-900 leading-tight">{combo.name}</p>
                            {combo.description && (
                              <p className="text-xs text-gray-500 truncate max-w-xs">{combo.description}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-gray-600 text-xs">
                        {combo.items.map((item, idx) => (
                          <span key={idx}>
                            {item.quantity}x {item.product_name}{item.size_name ? ` (${item.size_name})` : ''}
                            {idx < combo.items.length - 1 ? ', ' : ''}
                          </span>
                        ))}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        <span className="text-cyan-700 font-semibold text-xs">Php {combo.price.toFixed(2)}</span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${combo.active !== false ? 'bg-cyan-100 text-cyan-700' : 'bg-gray-100 text-gray-500'}`}>
                          {combo.active !== false ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => openEditComboModal(combo)}
                            className="p-1.5 text-gray-600 hover:text-cyan-700 hover:bg-gray-100 rounded-md transition-colors"
                            title="Edit"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>
                          <button
                            onClick={() => handleDeleteCombo(combo)}
                            className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {combos.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-xs text-gray-500">
                        No combos yet. Click "Add Combo" to create one.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {/* Categories Tab */}
        {activeTab === 'categories' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="bg-white rounded-xl border border-gray-200 shadow-xs p-3.5">
                <h3 className="text-sm font-bold text-gray-900 mb-2">Add Category</h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Category name"
                    className="flex-1 px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="button"
                    onClick={addCategory}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-cyan-600 text-white rounded-lg hover:bg-cyan-700 transition-colors"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-gray-200 shadow-xs p-3.5">
                <h3 className="text-sm font-bold text-gray-900 mb-2">Rename Category</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={renameFrom}
                    onChange={(e) => setRenameFrom(e.target.value)}
                    className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 bg-white"
                  >
                    <option value="">Select category</option>
                    {categories.filter(c => c !== 'All' && c !== 'Combos').map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={renameTo}
                    onChange={(e) => setRenameTo(e.target.value)}
                    placeholder="New category name"
                    className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="button"
                    disabled={categorySaving}
                    onClick={renameCategory}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-gray-900 text-white rounded-lg hover:bg-black disabled:opacity-60 transition-colors"
                  >
                    {categorySaving ? 'Saving...' : 'Apply Rename'}
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-gray-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-gray-900">Current Categories</h3>
                <span className="text-[11px] text-gray-400">Click ✕ on a category to delete it</span>
              </div>
              <div className="p-3.5 flex flex-wrap gap-1.5">
                {categories.filter(c => c !== 'All' && c !== 'Combos').map(cat => {
                  const count = regularProducts.filter(
                    p => String(p.category || '').toLowerCase() === String(cat).toLowerCase()
                  ).length;
                  const canDelete = String(cat).toLowerCase() !== 'uncategorized';
                  return (
                    <span
                      key={cat}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 bg-gray-100 text-gray-700 rounded-full text-xs border border-gray-200"
                    >
                      <span className="font-medium">{cat}</span>
                      <span className="text-[11px] text-gray-400 tabular-nums">({count})</span>
                      {canDelete && (
                        <button
                          type="button"
                          disabled={categorySaving}
                          onClick={() => deleteCategory(cat)}
                          title={`Delete category "${cat}"`}
                          className="ml-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] text-gray-400 hover:bg-gray-200 hover:text-gray-900 transition-colors disabled:opacity-40"
                        >
                          ✕
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Modifiers Tab */}
        {activeTab === 'modifiers' && (
          <div className="space-y-3">
            <div className="bg-white rounded-xl border border-gray-200 shadow-xs p-3.5">
              <h3 className="text-sm font-bold text-gray-900 mb-2">Add Modifier</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                <input
                  type="text"
                  value={modifierForm.name}
                  onChange={(e) => setModifierForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="Modifier name"
                  className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                />
                <select
                  value={modifierForm.type}
                  onChange={(e) => setModifierForm(prev => ({ ...prev, type: e.target.value }))}
                  className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 bg-white"
                >
                  <option value="addon">Add-on</option>
                  <option value="option">Option</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={modifierForm.price}
                  onChange={(e) => setModifierForm(prev => ({ ...prev, price: e.target.value }))}
                  placeholder="Price"
                  className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="button"
                  onClick={addModifier}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-cyan-600 text-white rounded-lg hover:bg-cyan-700 transition-colors"
                >
                  Save Modifier
                </button>
              </div>
              <p className="text-[11px] text-gray-500 mt-1.5">Modifiers are stored in database.</p>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
              <table className="w-full font-data-table">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Name</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Type</th>
                    <th className="text-right px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Price</th>
                    <th className="text-center px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Status</th>
                    <th className="text-center px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {modifiers.map(mod => (
                    <tr key={mod.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className="px-3 py-2 text-xs font-medium text-gray-900">{mod.name}</td>
                      <td className="px-3 py-2 text-xs text-gray-600 capitalize">{mod.type}</td>
                      <td className="px-3 py-2 text-xs text-right tabular-nums text-gray-700">Php {Number(mod.price || 0).toFixed(2)}</td>
                      <td className="px-3 py-2 text-center">
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${mod.active ? 'bg-cyan-100 text-cyan-700' : 'bg-gray-100 text-gray-500'}`}>
                          {mod.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-center gap-1.5">
                          <button type="button" onClick={() => toggleModifier(mod.id)} className="px-2 py-0.5 text-[11px] font-semibold bg-gray-100 text-gray-800 hover:bg-cyan-50 hover:text-cyan-700 rounded transition-colors">
                            Toggle
                          </button>
                          <button type="button" onClick={() => removeModifier(mod.id)} className="px-2 py-0.5 text-[11px] font-semibold bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900 rounded transition-colors">
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {modifiers.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-xs text-gray-500">No modifiers yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Pricing Tab */}
        {activeTab === 'pricing' && (
          <div className="space-y-3">
            <div className="bg-white rounded-xl border border-gray-200 shadow-xs p-3.5">
              <h3 className="text-sm font-bold text-gray-900 mb-2">Bulk Pricing Update</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                <select
                  value={pricingCategory}
                  onChange={(e) => setPricingCategory(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 bg-white"
                >
                  <option value="All">All Categories</option>
                  {categories.filter(c => c !== 'All' && c !== 'Combos').map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
                <select
                  value={priceAdjustType}
                  onChange={(e) => setPriceAdjustType(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 bg-white"
                >
                  <option value="percent">Percent (%)</option>
                  <option value="fixed">Fixed Amount (Php)</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={priceAdjustValue}
                  onChange={(e) => setPriceAdjustValue(e.target.value)}
                  placeholder={priceAdjustType === 'percent' ? 'e.g. 5 or -5' : 'e.g. 10 or -10'}
                  className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="button"
                  disabled={pricingSaving}
                  onClick={applyPricingAdjustment}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-cyan-600 text-white rounded-lg hover:bg-cyan-700 disabled:opacity-60 transition-colors"
                >
                  {pricingSaving ? 'Applying...' : 'Apply Pricing'}
                </button>
              </div>
              <p className="text-[11px] text-gray-500 mt-1.5">Updates regular prices and size prices for matched products.</p>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
              <table className="w-full font-data-table">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Product</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Category</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Current Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {regularProducts
                    .filter(p => pricingCategory === 'All' || p.category === pricingCategory)
                    .slice(0, 100)
                    .map(p => (
                      <tr key={p.id} className="hover:bg-gray-50/80 transition-colors">
                        <td className="px-3 py-2 text-xs font-medium text-gray-900">{p.name}</td>
                        <td className="px-3 py-2 text-xs text-gray-600">{p.category}</td>
                        <td className="px-3 py-2 text-xs tabular-nums font-medium text-gray-800">
                          {Array.isArray(p.sizes) && p.sizes.length > 0
                            ? `Php ${Math.min(...p.sizes.map(s => Number(s.price || 0))).toFixed(2)} - ${Math.max(...p.sizes.map(s => Number(s.price || 0))).toFixed(2)}`
                            : `Php ${Number(p.price || 0).toFixed(2)}`}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Add/Edit Product Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-[90]">
          <div
            ref={productModalRef}
            className={`absolute bg-white rounded-xl shadow-2xl w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100vh-16px)] overflow-hidden flex flex-col ${isDraggingProductModal ? 'cursor-grabbing' : ''}`}
            style={{ left: `${productModalPos.x}px`, top: `${productModalPos.y}px` }}
          >
            <div 
              className="p-6 border-b border-gray-200 flex justify-between items-center bg-white sticky top-0 z-10 cursor-grab active:cursor-grabbing"
              onMouseDown={startProductModalDrag}
            >
              <div>
                <h2 className="text-xl font-bold text-gray-800">
                  {editingProduct ? 'Edit Product' : 'Add New Product'}
                </h2>
                <p className="text-xs text-gray-400 mt-1 uppercase tracking-widest font-bold">Product Information & Inventory</p>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            {productSaving && (
              <div className="px-6 py-2 bg-cyan-50 border-b border-cyan-100">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-cyan-700 font-medium">Saving product...</span>
                  <span className="text-cyan-600">Please wait</span>
                </div>
                <div className="w-full h-1.5 bg-cyan-100 rounded-full overflow-hidden">
                  <div className="h-full w-1/2 bg-cyan-600 animate-pulse"></div>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
              <div className="p-6 grid grid-cols-2 gap-4 overflow-y-auto scrollbar-hide min-h-0 bg-white">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Category *</label>
                  <select
                    required
                    value={formData.category}
                    onChange={(e) => setFormData(prev => ({ ...prev, category: e.target.value }))}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                  >
                    {categories.filter(c => c !== 'All' && c !== 'Combos').map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Barcode</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={formData.barcode}
                      onChange={(e) => setFormData(prev => ({ ...prev, barcode: e.target.value }))}
                      placeholder="Scan or enter"
                      className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 font-mono text-sm"
                    />
                    <button
                      type="button"
                      onClick={startBarcodeScanner}
                      className="p-2 bg-gray-100 hover:bg-cyan-50 border border-gray-200 rounded-lg text-gray-500 hover:text-cyan-600 transition-colors"
                      title="Scan Barcode"
                    >
                      <Maximize className="w-5 h-5" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">SKU</label>
                  <input
                    type="text"
                    value={formData.sku}
                    onChange={(e) => setFormData(prev => ({ ...prev, sku: e.target.value }))}
                    placeholder="Enter SKU"
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 font-mono"
                  />
                </div>

                <div className="flex items-center gap-2 col-span-2">
                  <input
                    type="checkbox"
                    id="hasSizes"
                    checked={hasSizes}
                    onChange={(e) => {
                      setHasSizes(e.target.checked);
                      if (e.target.checked && formData.sizes.length === 0) {
                        setFormData(prev => ({ ...prev, sizes: [{ name: 'Small', price: '', cost: '' }, { name: 'Medium', price: '', cost: '' }, { name: 'Large', price: '', cost: '' }] }));
                      }
                    }}
                    className="w-4 h-4 text-cyan-600 rounded focus:ring-cyan-500"
                  />
                  <label htmlFor="hasSizes" className="text-sm font-medium text-gray-700">
                    Has multiple sizes (e.g., Small/Medium/Large)
                  </label>
                </div>

                {hasSizes ? (
                  <div className="col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-2">Sizes & Prices *</label>
                    <div className="space-y-2">
                      {formData.sizes.map((size, index) => (
                        <div key={index} className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Size name"
                            value={size.name}
                            onChange={(e) => updateSize(index, 'name', e.target.value)}
                            className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price"
                            value={size.price}
                            onChange={(e) => updateSize(index, 'price', e.target.value)}
                            className="w-24 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Cost"
                            value={size.cost}
                            onChange={(e) => updateSize(index, 'cost', e.target.value)}
                            className="w-24 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                          />
                          <button
                            type="button"
                            onClick={() => removeSize(index)}
                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={addSize}
                      className="mt-2 text-cyan-600 text-sm font-medium hover:text-cyan-700"
                    >
                      + Add Size
                    </button>
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Price *</label>
                    <input
                      type="number"
                      step="0.01"
                      required={!hasSizes}
                      value={formData.price}
                      onChange={(e) => setFormData(prev => ({ ...prev, price: e.target.value }))}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Unit Cost (Php)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.cost}
                    onChange={(e) => setFormData(prev => ({ ...prev, cost: e.target.value }))}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                  />
                  <p className="text-[10px] text-gray-500 mt-1">Foundational for profit tracking</p>
                </div>

                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                  <textarea
                    value={formData.description}
                    onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                    rows={2}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Product Photo</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={formData.image}
                      onChange={(e) => setFormData(prev => ({ ...prev, image: e.target.value }))}
                      placeholder="assets/images/food/..."
                      className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                    />
                    <label className="flex items-center justify-center p-2 rounded-lg bg-gray-100 hover:bg-cyan-50 border border-gray-200 cursor-pointer transition-all group" title="Browse Photo">
                      <input 
                        type="file" 
                        accept="image/*" 
                        className="hidden" 
                        onChange={(e) => handlePhotoUpload(e.target.files[0], 'product')}
                        disabled={imageUploading}
                      />
                      {imageUploading ? (
                        <div className="w-5 h-5 border-2 border-cyan-600 border-t-transparent rounded-full animate-spin"></div>
                      ) : (
                        <Upload className="w-5 h-5 text-gray-500 group-hover:text-cyan-600" />
                      )}
                    </label>
                    <label className="flex items-center justify-center p-2 rounded-lg bg-gray-100 hover:bg-cyan-50 border border-gray-200 cursor-pointer transition-all group" title="Take a Photo">
                      <input 
                        type="file" 
                        accept="image/*" 
                        capture="environment"
                        className="hidden" 
                        onChange={(e) => handlePhotoUpload(e.target.files[0], 'product')}
                        disabled={imageUploading}
                      />
                      {imageUploading ? (
                        <div className="w-5 h-5 border-2 border-cyan-600 border-t-transparent rounded-full animate-spin"></div>
                      ) : (
                        <Camera className="w-5 h-5 text-gray-500 group-hover:text-cyan-600" />
                      )}
                    </label>
                  </div>
                  {formData.image && (
                    <div className="mt-2 relative inline-block group">
                      <img src={formData.image} alt="Preview" className="w-16 h-16 object-cover rounded-lg border border-gray-100 shadow-sm transition-transform group-hover:scale-110" onError={(e) => { e.target.style.display = 'none'; }} />
                      <button 
                        type="button" 
                        onClick={() => setFormData(prev => ({ ...prev, image: '' }))}
                        className="absolute -top-1 -right-1 bg-red-100 text-red-600 rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4 col-span-2">
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-1">
                      Stock Quantity
                      {editingProduct && editingProduct.ingredient_count > 0 && (
                        <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded tracking-wider uppercase font-bold">Menu Composite</span>
                      )}
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={formData.stock_quantity}
                      disabled={!!editingProduct}
                      onChange={(e) => setFormData(prev => ({ ...prev, stock_quantity: e.target.value }))}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 disabled:bg-gray-100 disabled:text-gray-400"
                    />
                    {editingProduct && editingProduct.ingredient_count > 0 && (
                      <p className="text-[11px] text-gray-500 mt-1 italic">Calculated automatically via recipes. Check Raw Materials.</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Low Stock Alert</label>
                    <input
                      type="number"
                      min="0"
                      value={formData.low_stock_threshold}
                      disabled={!!editingProduct}
                      onChange={(e) => setFormData(prev => ({ ...prev, low_stock_threshold: e.target.value }))}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 disabled:bg-gray-100 disabled:text-gray-400"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 col-span-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="popular"
                      checked={formData.popular}
                      onChange={(e) => setFormData(prev => ({ ...prev, popular: e.target.checked }))}
                      className="w-4 h-4 text-cyan-600 rounded focus:ring-cyan-500"
                    />
                    <label htmlFor="popular" className="text-sm font-medium text-gray-700">
                      Mark as Popular
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="active"
                      checked={formData.active}
                      onChange={(e) => setFormData(prev => ({ ...prev, active: e.target.checked }))}
                      className="w-4 h-4 text-cyan-600 rounded focus:ring-cyan-500"
                    />
                    <label htmlFor="active" className="text-sm font-medium text-gray-700">
                      Active (Show in POS)
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="send_to_kitchen"
                      checked={formData.send_to_kitchen}
                      onChange={(e) => setFormData(prev => ({ ...prev, send_to_kitchen: e.target.checked }))}
                      className="w-4 h-4 text-orange-500 rounded focus:ring-orange-400"
                    />
                    <label htmlFor="send_to_kitchen" className="text-sm font-medium text-gray-700">
                      Send to Kitchen (KDS)
                    </label>
                  </div>
                </div>
              </div>

              {/* Barcode Scanner Overlay (Inside Modal) */}
              {isScanningBarcode && (
                <div className="absolute inset-0 bg-black z-50 flex flex-col">
                  <div className="p-4 flex justify-between items-center bg-gray-900 border-b border-gray-800">
                    <h3 className="text-white font-bold">Center Barcode in Frame</h3>
                    <button 
                      type="button"
                      onClick={stopBarcodeScanner}
                      className="text-white hover:text-red-400"
                    >
                      <X className="w-6 h-6" />
                    </button>
                  </div>
                  <div className="flex-1 bg-black relative">
                    <div id="product-barcode-scanner" className="w-full h-full"></div>
                    {/* Laser Line Animation (CSS) */}
                    <div className="absolute top-1/2 left-0 w-full h-0.5 bg-red-500 shadow-[0_0_15px_rgba(239,68,68,0.8)] animate-pulse"></div>
                  </div>
                  <div className="p-6 bg-gray-900 text-center">
                    <p className="text-gray-400 text-xs">Point at the 1D/2D barcode to automatically capture</p>
                  </div>
                </div>
              )}

              {/* Modifier Assignment */}
              {modifiers.length > 0 && (
                <div className="px-6 pb-4">
                  <div className="border border-gray-200 rounded-xl p-4">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <h4 className="text-sm font-semibold text-gray-800">Add-ons &amp; Options</h4>
                        <p className="text-xs text-gray-500 mt-0.5">Select which modifiers apply to this product in the POS</p>
                      </div>
                      {selectedModifierIds.length > 0 && (
                        <span className="text-xs bg-violet-100 text-violet-700 font-semibold px-2 py-0.5 rounded-full">
                          {selectedModifierIds.length} selected
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {modifiers.filter(m => m.active !== false).map(mod => {
                        const isSelected = selectedModifierIds.includes(mod.id);
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            onClick={() => setSelectedModifierIds(prev =>
                              isSelected ? prev.filter(id => id !== mod.id) : [...prev, mod.id]
                            )}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                              isSelected
                                ? 'bg-violet-600 border-violet-600 text-white'
                                : 'bg-white border-gray-200 text-gray-600 hover:border-violet-400 hover:text-violet-600'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${
                              mod.type === 'addon' ? 'bg-emerald-400' : 'bg-amber-400'
                            } ${isSelected ? 'opacity-80' : ''}`} />
                            {mod.name}
                            {parseFloat(mod.price) > 0 && (
                              <span className={isSelected ? 'text-violet-200' : 'text-gray-400'}>
                                +{parseFloat(mod.price).toFixed(0)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {selectedModifierIds.length === 0 && (
                      <p className="text-xs text-gray-400 mt-2 italic">No add-ons — modifier picker will be skipped in POS</p>
                    )}
                  </div>
                </div>
              )}

              <div className="sticky bottom-0 z-10 flex gap-3 p-6 pt-4 border-t border-gray-200 bg-white">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  disabled={productSaving}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={productSaving}
                  className="flex-1 px-4 py-2 bg-cyan-600 text-white rounded-lg hover:bg-cyan-700 transition-colors font-medium disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {productSaving ? 'Saving...' : (editingProduct ? 'Update Product' : 'Create Product')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add/Edit Combo Modal */}
      {showComboModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-200 flex justify-between items-center sticky top-0 bg-white">
              <h2 className="text-xl font-bold text-gray-800">
                {editingCombo ? 'Edit Combo' : 'Add New Combo'}
              </h2>
              <button
                onClick={() => setShowComboModal(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <form onSubmit={handleComboSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Combo Name *</label>
                <input
                  type="text"
                  required
                  value={comboFormData.name}
                  onChange={(e) => setComboFormData(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g., Family Meal Deal"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Combo Price *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={comboFormData.price}
                  onChange={(e) => setComboFormData(prev => ({ ...prev, price: e.target.value }))}
                  placeholder="Total combo price"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <textarea
                  value={comboFormData.description}
                  onChange={(e) => setComboFormData(prev => ({ ...prev, description: e.target.value }))}
                  rows={2}
                  placeholder="Optional description"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Image URL / Upload</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={comboFormData.image}
                    onChange={(e) => setComboFormData(prev => ({ ...prev, image: e.target.value }))}
                    placeholder="e.g., assets/images/food/combo.png"
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                  />
                  <label className="flex items-center justify-center p-2 rounded-lg bg-gray-100 hover:bg-cyan-50 border border-gray-200 cursor-pointer transition-all group" title="Browse Photo">
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      onChange={(e) => handlePhotoUpload(e.target.files[0], 'combo')}
                      disabled={imageUploading}
                    />
                    {imageUploading ? (
                      <div className="w-5 h-5 border-2 border-cyan-600 border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      <Upload className="w-5 h-5 text-gray-500 group-hover:text-cyan-600" />
                    )}
                  </label>
                  <label className="flex items-center justify-center p-2 rounded-lg bg-gray-100 hover:bg-cyan-50 border border-gray-200 cursor-pointer transition-all group" title="Take a Photo">
                    <input 
                      type="file" 
                      accept="image/*" 
                      capture="environment"
                      className="hidden" 
                      onChange={(e) => handlePhotoUpload(e.target.files[0], 'combo')}
                      disabled={imageUploading}
                    />
                    {imageUploading ? (
                      <div className="w-5 h-5 border-2 border-cyan-600 border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      <Camera className="w-5 h-5 text-gray-500 group-hover:text-cyan-600" />
                    )}
                  </label>
                </div>
                {comboFormData.image && (
                  <div className="mt-2">
                    <img
                      src={comboFormData.image}
                      alt="Preview"
                      className="w-20 h-20 object-cover rounded-lg border border-gray-200"
                      onError={(e) => { e.target.style.display = 'none'; }}
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Items Included *</label>
                <div className="space-y-2">
                  {comboFormData.items.map((item, index) => (
                    <div key={index} className="flex gap-2 items-center">
                      <select
                        value={item.product_id}
                        onChange={(e) => updateComboItem(index, 'product_id', e.target.value)}
                        className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                      >
                        <option value="">Select product...</option>
                        {regularProducts.map(product => (
                          <option key={product.id} value={product.id}>
                            {product.name} {product.sizes ? '(has sizes)' : `- Php ${product.price?.toFixed(2)}`}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        value={item.quantity}
                        onChange={(e) => updateComboItem(index, 'quantity', e.target.value)}
                        className="w-16 px-2 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500 text-center"
                        title="Quantity"
                      />
                      <input
                        type="text"
                        value={item.size_name || ''}
                        onChange={(e) => updateComboItem(index, 'size_name', e.target.value)}
                        placeholder="Size"
                        className="w-20 px-2 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-cyan-500"
                        title="Size (optional)"
                      />
                      <button
                        type="button"
                        onClick={() => removeComboItem(index)}
                        className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                        disabled={comboFormData.items.length === 1}
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={addComboItem}
                  className="mt-2 text-cyan-600 text-sm font-medium hover:text-cyan-700"
                >
                  + Add Item
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="comboActive"
                  checked={comboFormData.active}
                  onChange={(e) => setComboFormData(prev => ({ ...prev, active: e.target.checked }))}
                  className="w-4 h-4 text-cyan-600 rounded focus:ring-cyan-500"
                />
                <label htmlFor="comboActive" className="text-sm font-medium text-gray-700">
                  Active (Show in POS)
                </label>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowComboModal(false)}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 bg-cyan-600 text-white rounded-lg hover:bg-cyan-700 transition-colors font-medium"
                >
                  {editingCombo ? 'Update Combo' : 'Create Combo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProductManagementPage;
