import 'dart:async';
import 'dart:convert';
import 'dart:developer' as developer;
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:sqflite/sqflite.dart';
import '../database/db_service.dart';
import '../ffi/nembus_bridge.dart';
import '../services/pos_receipt_engine.dart';
import '../singleton/singleton_class.dart';
import '../widgets/thermal_receipt_widget.dart';
import 'printer_test_screen.dart';

class RestaurantPosScreen extends StatefulWidget {
  final String tenantSlug;
  final String tenantName;
  final int userId;
  final String username;
  final String roleName;
  final int storeId;
  final String storeName;
  final int posTerminalId;
  final String posTerminalName;
  final String initialView; // 'tables', 'menu', 'kds', 'bills'
  final String initialOrderSource; // 'dining', 'takeaway'

  const RestaurantPosScreen({
    super.key,
    required this.tenantSlug,
    required this.tenantName,
    required this.userId,
    required this.username,
    required this.roleName,
    required this.storeId,
    required this.storeName,
    required this.posTerminalId,
    required this.posTerminalName,
    this.initialView = 'tables',
    this.initialOrderSource = 'dining',
  });

  @override
  State<RestaurantPosScreen> createState() => _RestaurantPosScreenState();
}

class _RestaurantPosScreenState extends State<RestaurantPosScreen> {
  // Current Active View: 'tables', 'menu', 'checkout', 'kds', 'bills'
  late String _currentView;

  // Active Dining / Takeaway state
  late String _orderSource; // 'dining' or 'takeaway'
  Map<String, dynamic>? _selectedTable;

  // Menu Catalog State
  List<Map<String, dynamic>> _categories = [];
  int? _selectedCategoryId;
  String _searchQuery = '';
  bool _isLoadingMenu = true;

  // Tables Floor Plan State
  List<Map<String, dynamic>> _tables = [];
  String _selectedSection = 'All';
  bool _isLoadingTables = true;

  // Bills State
  List<Map<String, dynamic>> _bills = [];
  bool _isLoadingBills = false;
  String _billsFilter = 'All';

  // KDS State
  List<Map<String, dynamic>> _kdsOrders = [];
  bool _isLoadingKds = false;
  String _kdsFilter = 'All';

  // Customer State
  Map<String, dynamic> _selectedCustomer = {
    'id': 1,
    'name': 'Guest (ضيف)',
    'phone': '12345678',
    'code': '10',
  };
  List<Map<String, dynamic>> _customers = [];

  // Cart & Offline Go Handler Calculated Order State
  String? _activeCartId;
  String _appliedCouponCode = '';
  String _appliedDiscountCode = '';
  String? _couponError;
  final TextEditingController _couponController = TextEditingController();
  int? _activeOrderIdForAddItems;
  String? _activeOrderNumberForAddItems;

  final List<Map<String, dynamic>> _cartItems = [];
  Map<String, dynamic> _calculatedOrder = {
    'subtotal': '0.00',
    'discount_amount': '0.00',
    'discount_label': '',
    'tax_rate': '0.00',
    'tax_amount': '0.00',
    'total_amount': '0.00',
    'item_count': 0,
  };
  bool _isCalculating = false;

  // Cart visibility toggle
  bool _isOrderDrawerVisible = true;

  // Toast banner for kitchen dispatch
  String? _kitchenNotificationToast;
  Timer? _toastTimer;

  // Drawer Cash Amount
  double _drawerCashAmount = 0.00;

  // Theme Constants (Clean Modern White / Light Slate matching screenshots)
  static const Color scaffoldBg = Color(0xFFF8FAFC);
  static const Color cardBg = Colors.white;
  static const Color borderSubtle = Color(0xFFE2E8F0);
  static const Color darkPill = Color(0xFF0F172A);
  static const Color darkPillLight = Color(0xFF1E293B);
  static const Color primarySky = Color(0xFF0EA5E9);
  static const Color primaryTeal = Color(0xFF06B6D4);
  static const Color emeraldGreen = Color(0xFF10B981);
  static const Color emeraldBg = Color(0xFFECFDF5);
  static const Color amberOrange = Color(0xFFF59E0B);
  static const Color amberBg = Color(0xFFFFFBEB);
  static const Color roseRed = Color(0xFFEF4444);
  static const Color roseBg = Color(0xFFFEF2F2);
  static const Color indigoAccent = Color(0xFF6366F1);
  static const Color indigoBg = Color(0xFFEEF2FF);
  static const Color textMain = Color(0xFF0F172A);
  static const Color textMuted = Color(0xFF64748B);

  @override
  void initState() {
    super.initState();
    _currentView = widget.initialView;
    _orderSource = widget.initialOrderSource;
    _loadInitialData();
  }

  @override
  void dispose() {
    _toastTimer?.cancel();
    _couponController.dispose();
    super.dispose();
  }

  // Store Payment Methods, Tax Rate, and Promotions (Dynamic from local SQLite DB)
  List<Map<String, dynamic>> _storePaymentMethods = [];
  double _storeTaxRate = 15.0;
  List<Map<String, dynamic>> _activePromotions = [];

  Future<void> _loadInitialData() async {
    await Future.wait([
      _fetchMenu(),
      _fetchTables(),
      _fetchCustomers(),
      _fetchDrawerBalance(),
      _fetchStorePaymentMethodsAndTax(),
      _fetchKdsOrders(),
      _fetchBills(),
    ]);
  }

  Future<void> _fetchDrawerBalance() async {
    try {
      final db = DatabaseService().database;
      final sess = await db.query(
        'cashier_sessions',
        where: 'status = ?',
        whereArgs: ['open'],
        orderBy: 'id DESC',
        limit: 1,
      );
      if (sess.isNotEmpty) {
        final opening = (sess.first['opening_balance'] as num?)?.toDouble() ?? 0.0;
        final txns = await db.rawQuery('''
          SELECT COALESCE(SUM(total_amount), 0) AS total_sales
          FROM pos_transactions
          WHERE cashier_session_id = ? AND status = 'completed'
        ''', [sess.first['id']]);
        final sales = (txns.first['total_sales'] as num?)?.toDouble() ?? 0.0;
        if (mounted) {
          setState(() {
            _drawerCashAmount = opening + sales;
          });
        }
      }
    } catch (_) {}
  }

  Future<void> _fetchStorePaymentMethodsAndTax() async {
    try {
      final db = DatabaseService().database;

      // 1. Fetch dynamic tax rate from local SQL DB tax_categories
      try {
        final taxRows = await db.query(
          'tax_categories',
          where: 'is_active = 1',
          orderBy: 'id ASC',
          limit: 1,
        );
        if (taxRows.isNotEmpty && taxRows.first['tax_rate'] != null) {
          _storeTaxRate = (taxRows.first['tax_rate'] as num).toDouble();
        }
      } catch (e) {
        developer.log('Error querying tax_categories: $e', name: 'RestaurantPOS');
      }

      // 2. Fetch store available payment methods from local SQL DB / Go Core
      List<Map<String, dynamic>> methods = [];
      try {
        final storeRows = await db.query(
          'stores',
          where: 'id = ?',
          whereArgs: [widget.storeId],
          limit: 1,
        );
        if (storeRows.isNotEmpty) {
          final rawMeta = storeRows.first['metadata'];
          if (rawMeta != null && rawMeta.toString().isNotEmpty) {
            Map<String, dynamic> metaMap = {};
            if (rawMeta is String) {
              try {
                metaMap = jsonDecode(rawMeta) as Map<String, dynamic>;
              } catch (_) {}
            } else if (rawMeta is Map) {
              metaMap = Map<String, dynamic>.from(rawMeta);
            }

            final pmList = metaMap['payment_methods'] ??
                metaMap['available_payment_methods'] ??
                metaMap['pos_payment_methods'];
            if (pmList is List && pmList.isNotEmpty) {
              for (final pm in pmList) {
                if (pm is String && pm.trim().isNotEmpty) {
                  methods.add({
                    'code': pm.trim(),
                    'name': _formatMethodName(pm.trim()),
                    'icon': _resolvePaymentIcon(pm.trim()),
                  });
                } else if (pm is Map) {
                  final code = pm['code'] ?? pm['id'] ?? pm['name'] ?? 'cash';
                  final name = pm['name'] ?? pm['label'] ?? code;
                  methods.add({
                    'code': code.toString(),
                    'name': name.toString(),
                    'icon': _resolvePaymentIcon(code.toString()),
                  });
                }
              }
            }
          }
        }
      } catch (e) {
        developer.log('Error querying store payment methods: $e', name: 'RestaurantPOS');
      }

      // Fallback: check distinct payment methods used previously in local DB
      if (methods.isEmpty) {
        try {
          final distinctPayments = await db.rawQuery('''
            SELECT DISTINCT payment_method 
            FROM pos_payments 
            WHERE payment_method IS NOT NULL AND TRIM(payment_method) != ''
          ''');
          if (distinctPayments.isNotEmpty) {
            for (final r in distinctPayments) {
              final pm = r['payment_method']?.toString();
              if (pm != null && pm.trim().isNotEmpty) {
                methods.add({
                  'code': pm.trim(),
                  'name': _formatMethodName(pm.trim()),
                  'icon': _resolvePaymentIcon(pm.trim()),
                });
              }
            }
          }
        } catch (_) {}
      }

      // Standard fallback matching store POS operations
      if (methods.isEmpty) {
        methods = [
          {'code': 'Cash', 'name': 'Cash', 'icon': Icons.money},
          {'code': 'Card', 'name': 'Card', 'icon': Icons.credit_card},
          {'code': 'Split', 'name': 'Split', 'icon': Icons.call_split},
        ];
      }

      // 3. Fetch active restaurant promotions / deals from Go offline handler
      List<Map<String, dynamic>> promos = [];
      try {
        final promoResp = NembusBridge().callHandler(
          handler: 'restaurant',
          action: 'listActiveRestaurantPromotions',
          payload: {'store_id': widget.storeId},
        );
        if (promoResp['success'] == true && promoResp['data'] is List) {
          promos = (promoResp['data'] as List)
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
        }
      } catch (_) {}

      if (promos.isEmpty) {
        try {
          final promoRows = await db.query('restaurant_promotions', where: 'is_active = 1 OR is_active IS NULL');
          promos = promoRows.map((r) => Map<String, dynamic>.from(r)).toList();
        } catch (_) {}
      }
      if (promos.isEmpty) {
        try {
          final promoRows = await db.query('promotions', where: 'is_active = 1 OR is_active IS NULL');
          promos = promoRows.map((r) => Map<String, dynamic>.from(r)).toList();
        } catch (_) {}
      }

      if (mounted) {
        setState(() {
          _storePaymentMethods = methods;
          _activePromotions = promos;
        });
      }
    } catch (e) {
      developer.log('Error fetching store payment methods and tax: $e', name: 'RestaurantPOS');
    }
  }

  static IconData _resolvePaymentIcon(String method) {
    final m = method.toLowerCase();
    if (m.contains('cash')) return Icons.money;
    if (m.contains('split')) return Icons.call_split;
    if (m.contains('card') || m.contains('credit') || m.contains('pos') || m.contains('mada')) return Icons.credit_card;
    if (m.contains('bank') || m.contains('transfer')) return Icons.account_balance;
    if (m.contains('wallet') || m.contains('apple') || m.contains('pay')) return Icons.account_balance_wallet;
    return Icons.payment;
  }

  static String _formatMethodName(String method) {
    if (method.isEmpty) return 'Cash';
    return method[0].toUpperCase() + method.substring(1);
  }

  // =========================================================================
  // BACKEND HANDLER INTEGRATION (Zero Business Logic in Flutter)
  // All state, calculation, taxes, table states come strictly from Go backend
  // =========================================================================

  Future<void> _fetchMenu() async {
    setState(() => _isLoadingMenu = true);
    try {
      List<Map<String, dynamic>> cats = [];

      // 1. Primary: Go Offline Core Handler (returns categories, items, modifiers, and combo_components)
      try {
        final menuResp = NembusBridge().callHandler(
          handler: 'restaurant',
          action: 'getFullMenu',
          payload: {'store_id': widget.storeId},
        );

        if (menuResp['success'] == true && menuResp['data'] is Map) {
          final data = Map<String, dynamic>.from(menuResp['data'] as Map);
          if (data['categories'] is List) {
            cats = (data['categories'] as List)
                .map((e) => Map<String, dynamic>.from(e as Map))
                .toList();
          }
        }
      } catch (ffiErr) {
        developer.log('FFI menu fetch error: $ffiErr', name: 'RestaurantPOS');
      }

      // 2. Fallback to direct SQLite local database queries if handler returned empty
      if (cats.isEmpty) {
        try {
          final db = DatabaseService().database;

          List<Map<String, dynamic>> catRows = await db.query(
            'menu_categories',
            where: 'store_id = ? AND (is_active = 1 OR is_active IS NULL)',
            whereArgs: [widget.storeId],
            orderBy: 'display_order ASC, name ASC',
          );
          if (catRows.isEmpty) {
            catRows = await db.query(
              'menu_categories',
              where: 'is_active = 1 OR is_active IS NULL',
              orderBy: 'display_order ASC, name ASC',
            );
          }

          List<Map<String, dynamic>> rawItems = [];
          try {
            rawItems = await db.query(
              'menu_items',
              where: 'is_active = 1 OR is_active IS NULL',
              orderBy: 'display_order ASC, name ASC',
            );
          } catch (_) {}

          List<Map<String, dynamic>> allModifiers = [];
          try {
            allModifiers = await db.query(
              'menu_item_modifiers',
              where: 'is_active = 1 OR is_active IS NULL',
              orderBy: 'display_order ASC, id ASC',
            );
          } catch (_) {}

          List<Map<String, dynamic>> allCombos = [];
          try {
            allCombos = await db.rawQuery('''
              SELECT cc.*, COALESCE(mi.name, 'Item #' || cc.component_menu_item_id) AS component_name
              FROM menu_item_combo_components cc
              LEFT JOIN menu_items mi ON mi.id = cc.component_menu_item_id
              ORDER BY cc.display_order ASC, cc.group_name ASC, cc.id ASC
            ''');
          } catch (_) {}

          final Map<int, List<Map<String, dynamic>>> modifiersByItemId = {};
          for (final mod in allModifiers) {
            final mItemId = (mod['menu_item_id'] as num?)?.toInt();
            if (mItemId != null) {
              modifiersByItemId.putIfAbsent(mItemId, () => []).add(Map<String, dynamic>.from(mod));
            }
          }
          final Map<int, List<Map<String, dynamic>>> combosByItemId = {};
          for (final cc in allCombos) {
            final pItemId = (cc['parent_menu_item_id'] as num?)?.toInt();
            if (pItemId != null) {
              combosByItemId.putIfAbsent(pItemId, () => []).add(Map<String, dynamic>.from(cc));
            }
          }

          Map<String, dynamic> mapMenuItem(Map<String, dynamic> it) {
            final itemId = (it['menu_item_id'] ?? it['id'] as num?)?.toInt() ?? 0;
            final rawPrice = (it['base_price'] as num?)?.toDouble() ?? 0.0;
            final mods = modifiersByItemId[itemId] ?? [];
            final combos = combosByItemId[itemId] ?? [];
            final itemType = (it['item_type'] ?? (combos.isNotEmpty ? 'combo' : 'standard')).toString();
            return {
              'id': itemId,
              'menu_item_id': itemId,
              'name': it['item_name'] ?? it['name'] ?? '',
              'price': rawPrice,
              'base_price': rawPrice,
              'image': it['image_url'] ?? '',
              'description': it['description'] ?? '',
              'preparation_time_min': (it['preparation_time_min'] as num?)?.toInt() ?? 10,
              'item_type': itemType,
              'is_combo': itemType == 'combo' || combos.isNotEmpty,
              'modifiers': mods,
              'combo_components': combos,
            };
          }

          if (catRows.isNotEmpty) {
            cats = catRows.map((c) => Map<String, dynamic>.from(c)).toList();
            for (final cat in cats) {
              final catId = cat['id'];
              cat['items'] = rawItems
                  .where((it) => (it['category_id'] ?? it['menu_category_id']) == catId)
                  .map(mapMenuItem)
                  .toList();
            }
          } else if (rawItems.isNotEmpty) {
            cats = [
              {
                'id': 1,
                'name': 'All Menu Items',
                'items': rawItems.map(mapMenuItem).toList(),
              }
            ];
          }
        } catch (dbErr) {
          developer.log('SQLite menu fetch error: $dbErr', name: 'RestaurantPOS');
        }
      }

      if (mounted) {
        setState(() {
          _categories = cats;
          if (_selectedCategoryId == null && cats.isNotEmpty) {
            _selectedCategoryId = (cats.first['id'] as num?)?.toInt();
          }
          _isLoadingMenu = false;
        });
      }
    } catch (e) {
      developer.log('Error fetching menu: $e', name: 'RestaurantPOS');
      if (mounted) {
        setState(() {
          _categories = [];
          _isLoadingMenu = false;
        });
      }
    }
  }

  Future<void> _fetchTables() async {
    setState(() => _isLoadingTables = true);
    try {
      List<Map<String, dynamic>> tList = [];

      // 1. Primary: Go Offline Core Handler (includes real-time decoupled occupancy)
      try {
        final resp = NembusBridge().callHandler(
          handler: 'restaurant',
          action: 'listTables',
          payload: {'store_id': widget.storeId},
        );
        if (resp['success'] == true && resp['data'] is List) {
          tList = (resp['data'] as List)
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
        }
      } catch (ffiErr) {
        developer.log('FFI listTables error: $ffiErr', name: 'RestaurantPOS');
      }

      // 2. Fallback to local SQLite only if Go bridge returned empty
      if (tList.isEmpty) {
        try {
          final db = DatabaseService().database;
          List<Map<String, dynamic>> rows = await db.query(
            'restaurant_tables',
            where: 'store_id = ? AND (is_active = 1 OR is_active IS NULL)',
            whereArgs: [widget.storeId],
            orderBy: 'section ASC, table_number ASC',
          );
          if (rows.isEmpty) {
            rows = await db.query('restaurant_tables', orderBy: 'section ASC, table_number ASC');
          }
          tList = rows.map((r) => Map<String, dynamic>.from(r)).toList();

          final activeOrderRows = await db.rawQuery('''
            SELECT table_id, id as order_id, order_number, total_amount, status,
                   COALESCE(payment_status, 'unpaid') AS payment_status
            FROM restaurant_orders
            WHERE table_id IS NOT NULL
              AND status NOT IN ('voided', 'cancelled')
              AND NOT (status = 'completed' AND COALESCE(payment_status, 'unpaid') = 'paid')
            ORDER BY id DESC
          ''');
          final Map<int, Map<String, dynamic>> occupiedMap = {};
          for (final o in activeOrderRows) {
            final tid = (o['table_id'] as num?)?.toInt();
            if (tid != null && !occupiedMap.containsKey(tid)) {
              occupiedMap[tid] = Map<String, dynamic>.from(o);
            }
          }

          for (final tbl in tList) {
            final tblId = (tbl['id'] as num?)?.toInt();
            if (tblId != null && occupiedMap.containsKey(tblId)) {
              tbl['status'] = 'occupied';
              tbl['is_occupied'] = true;
              tbl['active_order'] = occupiedMap[tblId];
            } else {
              tbl['status'] = 'available';
              tbl['is_occupied'] = false;
            }
          }
        } catch (dbErr) {
          developer.log('SQLite restaurant_tables query error: $dbErr', name: 'RestaurantPOS');
        }
      }

      if (mounted) {
        setState(() {
          _tables = tList;
          _isLoadingTables = false;
        });
      }
    } catch (e) {
      developer.log('Error fetching tables: $e', name: 'RestaurantPOS');
      if (mounted) {
        setState(() {
          _tables = [];
          _isLoadingTables = false;
        });
      }
    }
  }

  Future<void> _fetchCustomers() async {
    try {
      final db = DatabaseService().database;
      final rows = await db.query('customers', limit: 20);
      if (rows.isNotEmpty) {
        if (mounted) {
          setState(() {
            _customers = rows.map((r) => Map<String, dynamic>.from(r)).toList();
          });
        }
        return;
      }
    } catch (_) {}

    // Fallback default customers matching Screenshot 5
    if (mounted) {
      setState(() {
        _customers = [
          {'id': 1, 'name': 'Guest (ضيف)', 'phone': '12345678', 'code': '10'},
          {'id': 2, 'name': 'Jane Doe', 'phone': '0551234567', 'code': '11'},
          {'id': 3, 'name': 'aku', 'phone': '03123456789', 'code': '12'},
          {'id': 4, 'name': 'shoaib', 'phone': '0318588585', 'code': '13'},
        ];
      });
    }
  }

  Future<void> _fetchBills() async {
    setState(() => _isLoadingBills = true);
    try {
      final resp = NembusBridge().callHandler(
        handler: 'restaurant',
        action: 'listOrders',
        payload: {'store_id': widget.storeId, 'limit': 100},
      );

      if (resp['success'] == true && resp['data'] is List) {
        final bList = (resp['data'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        if (mounted) {
          setState(() {
            _bills = bList;
            _isLoadingBills = false;
          });
        }
        return;
      }

      // Fallback to local SQLite DB only if bridge unavailable
      final db = DatabaseService().database;
      final rows = await db.rawQuery('''
        SELECT 
          ro.id, ro.order_number, ro.status,
          COALESCE(ro.payment_status, CASE WHEN ro.paid_at IS NOT NULL OR ro.status = 'paid' THEN 'paid' ELSE 'unpaid' END) AS payment_status,
          ro.order_type, ro.order_source,
          ro.subtotal, ro.discount_amount, ro.tax_amount, ro.total_amount, ro.amount_paid,
          ro.coupon_code, ro.pos_transaction_id,
          ro.ordered_at, ro.confirmed_at, ro.served_at, ro.paid_at,
          ro.table_id, rt.table_number, rt.table_name
        FROM restaurant_orders ro
        LEFT JOIN restaurant_tables rt ON ro.table_id = rt.id
        ORDER BY ro.ordered_at DESC, ro.id DESC
        LIMIT 100
      ''');
      if (mounted) {
        setState(() {
          _bills = rows.map((r) => Map<String, dynamic>.from(r)).toList();
          _isLoadingBills = false;
        });
      }
    } catch (e) {
      developer.log('Error fetching bills: $e', name: 'RestaurantPOS');
      if (mounted) setState(() => _isLoadingBills = false);
    }
  }

  Future<void> _fetchKdsOrders() async {
    setState(() => _isLoadingKds = true);
    try {
      List<Map<String, dynamic>> kList = [];

      final resp = NembusBridge().callHandler(
        handler: 'restaurant',
        action: 'getKdsOrders',
        payload: {'store_id': widget.storeId},
      );

      if (resp['success'] == true && resp['data'] is List) {
        kList = (resp['data'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      } else {
        // Fallback if bridge unavailable
        final db = DatabaseService().database;
        final rows = await db.rawQuery('''
          SELECT 
            ro.id AS order_id, ro.id, ro.order_number, ro.status,
            COALESCE(ro.payment_status, 'unpaid') AS payment_status,
            ro.order_type, ro.order_source, ro.ordered_at, ro.confirmed_at, ro.served_at, ro.paid_at,
            ro.subtotal, ro.discount_amount, ro.tax_amount, ro.total_amount, ro.notes,
            ro.table_id, rt.table_number, rt.table_name, rt.section
          FROM restaurant_orders ro
          LEFT JOIN restaurant_tables rt ON ro.table_id = rt.id
          WHERE ro.status NOT IN ('voided', 'cancelled')
          ORDER BY ro.ordered_at DESC, ro.id DESC
        ''');

        for (final row in rows) {
          final oMap = Map<String, dynamic>.from(row);
          final oId = oMap['order_id'] ?? oMap['id'];
          final List<Map<String, dynamic>> items = [];
          if (oId != null) {
            final itemRows = await db.rawQuery('''
              SELECT roi.*, COALESCE(NULLIF(roi.menu_item_name, ''), mi.name, 'Item #' || roi.menu_item_id) as item_name
              FROM restaurant_order_items roi
              LEFT JOIN menu_items mi ON roi.menu_item_id = mi.id
              WHERE roi.order_id = ?
              ORDER BY COALESCE(roi.line_number, roi.id) ASC
            ''', [oId]);
            for (final ir in itemRows) {
              items.add({
                'id': ir['id'],
                'menu_item_id': ir['menu_item_id'],
                'menu_item_name': ir['item_name'] ?? 'Item',
                'name': ir['item_name'] ?? 'Item',
                'quantity': (ir['quantity'] as num?)?.toInt() ?? 1,
                'unit_price': (ir['unit_price'] as num?)?.toDouble() ?? 0.0,
                'modifiers_snapshot': _tryDecodeList(ir['modifiers_snapshot']),
                'combo_components_snapshot': _tryDecodeList(ir['combo_components_snapshot']),
                'notes': ir['notes'] ?? '',
                'status': ir['status'] ?? 'pending',
              });
            }
          }
          oMap['items'] = items;
          kList.add(oMap);
        }
      }

      if (mounted) {
        setState(() {
          _kdsOrders = kList;
          _isLoadingKds = false;
        });
      }
    } catch (e) {
      developer.log('Error fetching KDS: $e', name: 'RestaurantPOS');
      if (mounted) setState(() => _isLoadingKds = false);
    }
  }

  static List<dynamic> _tryDecodeList(dynamic raw) {
    if (raw is List) return raw;
    if (raw is String && raw.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is List) return decoded;
      } catch (_) {}
    }
    return [];
  }

  /// Advances or updates kitchen order status via offline Go handler
  /// (PATCH /api/restaurant/orders/:order_id/status).
  /// Strictly decoupled from payment: preserves payment_status!
  Future<void> _updateKdsOrderStatus(
    int orderId,
    String newStatus,
    String orderNum, {
    String? reason,
    String? notes,
  }) async {
    try {
      final resp = NembusBridge().callHandler(
        handler: 'restaurant',
        action: 'updateOrderStatus',
        payload: {
          'order_id': orderId,
          'status': newStatus,
          'reason': reason ?? 'kds_status_advance',
          'notes': notes ?? 'Status updated to $newStatus from KDS',
          'changed_by_user_id': widget.userId,
        },
      );

      if (resp['success'] != true) {
        final errMsg = resp['error']?.toString() ?? resp['message']?.toString() ?? 'Failed to update status';
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(backgroundColor: roseRed, content: Text(errMsg)),
          );
        }
        return;
      }

      final label = _formatKitchenStatusLabel(newStatus);
      _showKitchenBannerToast('Order $orderNum marked as $label');

      await Future.wait([
        _fetchKdsOrders(),
        _fetchTables(),
        _fetchBills(),
      ]);
    } catch (e) {
      developer.log('Error updating KDS status: $e', name: 'RestaurantPOS');
    }
  }

  static String _formatKitchenStatusLabel(String status) {
    switch (status.toLowerCase()) {
      case 'pending':
        return 'PENDING';
      case 'confirmed':
        return 'CONFIRMED';
      case 'preparing':
      case 'in_preparation':
        return 'PREPARING';
      case 'ready':
      case 'ready_to_serve':
        return 'READY';
      case 'served':
        return 'SERVED';
      case 'completed':
        return 'COMPLETED';
      case 'cancelled':
        return 'CANCELLED';
      case 'voided':
        return 'VOIDED';
      default:
        return status.toUpperCase();
    }
  }

  static Color _kitchenStatusColor(String status) {
    switch (status.toLowerCase()) {
      case 'pending':
        return amberOrange;
      case 'confirmed':
      case 'preparing':
      case 'in_preparation':
        return primarySky;
      case 'ready':
      case 'ready_to_serve':
        return indigoAccent;
      case 'served':
        return primaryTeal;
      case 'completed':
        return emeraldGreen;
      default:
        return textMuted;
    }
  }

  static Color _kitchenStatusBg(String status) {
    switch (status.toLowerCase()) {
      case 'pending':
        return amberBg;
      case 'confirmed':
      case 'preparing':
      case 'in_preparation':
        return const Color(0xFFE0F2FE);
      case 'ready':
      case 'ready_to_serve':
        return indigoBg;
      case 'served':
        return const Color(0xFFCFFAFE);
      case 'completed':
        return emeraldBg;
      default:
        return const Color(0xFFF1F5F9);
    }
  }

  /// Syncs Flutter cart display strictly from the offline Go cart handler response.
  void _syncCartFromHandlerData(Map<String, dynamic> data) {
    final cart = data['cart'] is Map ? Map<String, dynamic>.from(data['cart'] as Map) : <String, dynamic>{};
    final items = data['items'] is List
        ? (data['items'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList()
        : <Map<String, dynamic>>[];

    final cartId = cart['id']?.toString();
    final subtotal = (cart['subtotal'] as num?)?.toDouble() ?? 0.0;
    final discount = (cart['discount_amount'] as num?)?.toDouble() ?? 0.0;
    final tax = (cart['tax_amount'] as num?)?.toDouble() ?? 0.0;
    final total = (cart['total_amount'] as num?)?.toDouble() ?? 0.0;
    final coupon = (cart['coupon_code'] ?? '').toString();
    final discCode = (cart['discount_code'] ?? '').toString();

    int itemCount = 0;
    for (final it in items) {
      itemCount += (it['quantity'] as num?)?.toInt() ?? 1;
    }

    if (mounted) {
      setState(() {
        if (cartId != null && cartId.isNotEmpty) {
          _activeCartId = cartId;
        }
        _cartItems
          ..clear()
          ..addAll(items);
        _appliedCouponCode = coupon;
        _appliedDiscountCode = discCode;
        if (coupon.isNotEmpty && _couponController.text.isEmpty) {
          _couponController.text = coupon;
        }
        _calculatedOrder = {
          'subtotal': subtotal.toStringAsFixed(2),
          'discount_amount': discount.toStringAsFixed(2),
          'discount_label': coupon.isNotEmpty ? coupon : discCode,
          'tax_rate': (subtotal > 0 && tax > 0) ? ((tax / subtotal) * 100).toStringAsFixed(0) : '0',
          'tax_amount': tax.toStringAsFixed(2),
          'total_amount': total.toStringAsFixed(2),
          'item_count': itemCount,
          'cart_id': _activeCartId,
          'coupon_code': coupon,
          'discount_code': discCode,
        };
        _isCalculating = false;
      });
    }
  }

  String? _lastCartError;

  /// Ensures an active offline Restaurant Cart exists via POST /api/restaurant/carts/new handler.
  String? _ensureActiveCart() {
    _lastCartError = null;
    if (_activeCartId != null && _activeCartId!.isNotEmpty) {
      return _activeCartId;
    }
    final activeCashierId = SingletonClass().activeCashierId;
    final rawCustId = _selectedCustomer['id'];
    final custId = rawCustId is num
        ? rawCustId.toInt()
        : int.tryParse(rawCustId?.toString() ?? '');
    final rawTableId = _selectedTable?['id'];
    final tableId = rawTableId is num
        ? rawTableId.toInt()
        : int.tryParse(rawTableId?.toString() ?? '');

    final payload = <String, dynamic>{
      'cart_number': '',
      'store_id': widget.storeId,
      if (tableId != null && tableId > 0) 'table_id': tableId,
      'order_type': _orderSource == 'dining' ? 'dine_in' : 'takeaway',
      if (custId != null && custId > 0) 'customer_id': custId,
      'guest_name': _selectedCustomer['name'] ?? 'Walk-in Guest',
      'guest_email': _selectedCustomer['email'] ?? '',
      'guest_phone': _selectedCustomer['phone'] ?? '',
      'cart_status': 'active',
      'channel': 'pos',
      if (widget.userId > 0) 'created_by_user_id': widget.userId,
      if (activeCashierId != null && activeCashierId > 0)
        'cashier_id': activeCashierId,
      if (widget.posTerminalId > 0) 'pos_terminal_id': widget.posTerminalId,
      'notes': _selectedTable != null
          ? 'Table ${_selectedTable!['table_number']} order'
          : 'Takeaway order',
      'items': [],
    };

    final resp = NembusBridge().callHandler(
      handler: 'restaurant',
      action: 'createNewCart',
      payload: payload,
    );
    developer.log(
      'Offline createNewCart resp: $resp',
      name: 'RestaurantPosScreen',
    );
    if (resp['success'] == true && resp['data'] is Map) {
      final data = Map<String, dynamic>.from(resp['data'] as Map);
      final cart = data['cart'] is Map
          ? Map<String, dynamic>.from(data['cart'] as Map)
          : data;
      final id = cart['id']?.toString();
      if (id != null && id.isNotEmpty) {
        _activeCartId = id;
        return id;
      }
    }
    _lastCartError = resp['error']?.toString() ??
        resp['message']?.toString() ??
        'Could not initialize offline restaurant cart.';
    return null;
  }

  // ==========================================
  // OFFLINE CART ACTIONS (Via Go Bridge Handler)
  // ==========================================

  void _addToCart(
    Map<String, dynamic> item,
    List<Map<String, dynamic>> selectedModifiers,
    String notes,
    int quantity, {
    List<Map<String, dynamic>> selectedCombos = const [],
  }) {
    final menuItemId = (item['menu_item_id'] ?? item['id'] as num?)?.toInt();
    if (menuItemId == null || menuItemId <= 0) return;

    final modifierIds = selectedModifiers
        .map((m) => (m['modifier_id'] ?? m['id'] as num?)?.toInt())
        .whereType<int>()
        .where((id) => id > 0)
        .toList();
    final comboComponentIds = selectedCombos
        .map((c) => (c['combo_component_id'] ?? c['id'] as num?)?.toInt())
        .whereType<int>()
        .where((id) => id > 0)
        .toList();

    final cartId = _ensureActiveCart();
    if (cartId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: roseRed,
          content: Text(
            _lastCartError ?? 'Could not initialize offline restaurant cart.',
          ),
        ),
      );
      return;
    }

    final resp = NembusBridge().callHandler(
      handler: 'restaurant',
      action: 'addCartItem',
      payload: {
        'cart_id': cartId,
        'store_id': widget.storeId,
        'menu_item_id': menuItemId,
        'quantity': quantity,
        'modifier_ids': modifierIds,
        'modifiers': selectedModifiers,
        'combo_component_ids': comboComponentIds,
        'combo_components': selectedCombos,
        'notes': notes,
      },
    );

    if (resp['success'] == true && resp['data'] is Map) {
      _syncCartFromHandlerData(Map<String, dynamic>.from(resp['data'] as Map));
    } else {
      final errMsg = resp['error']?.toString() ?? resp['message']?.toString() ?? 'Failed to add item to cart';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(backgroundColor: roseRed, content: Text(errMsg)),
      );
    }
  }

  void _removeFromCart(int index) {
    if (index < 0 || index >= _cartItems.length) return;
    final itemId = _cartItems[index]['id']?.toString();
    if (itemId == null || itemId.isEmpty) return;

    final resp = NembusBridge().callHandler(
      handler: 'restaurant',
      action: 'removeCartItem',
      payload: {'item_id': itemId},
    );
    if (resp['success'] == true && resp['data'] is Map) {
      _syncCartFromHandlerData(Map<String, dynamic>.from(resp['data'] as Map));
    }
  }

  void _updateCartItemQty(int index, int delta) {
    if (index < 0 || index >= _cartItems.length) return;
    final itemId = _cartItems[index]['id']?.toString();
    final currentQty = (_cartItems[index]['quantity'] as num?)?.toInt() ?? 1;
    final newQty = currentQty + delta;
    if (newQty <= 0) {
      _removeFromCart(index);
      return;
    }
    if (itemId == null || itemId.isEmpty) return;

    final resp = NembusBridge().callHandler(
      handler: 'restaurant',
      action: 'updateCartItem',
      payload: {'item_id': itemId, 'quantity': newQty},
    );
    if (resp['success'] == true && resp['data'] is Map) {
      _syncCartFromHandlerData(Map<String, dynamic>.from(resp['data'] as Map));
    }
  }

  void _applyCouponCode(String rawCode) {
    final code = rawCode.trim();
    if (code.isEmpty) {
      setState(() => _couponError = 'Enter a coupon code');
      return;
    }
    if (_activeCartId == null || _cartItems.isEmpty) {
      setState(() => _couponError = 'Add items before applying a coupon');
      return;
    }

    final resp = NembusBridge().callHandler(
      handler: 'restaurant',
      action: 'applyCoupon',
      payload: {'cart_id': _activeCartId, 'coupon_code': code},
    );

    if (resp['success'] == true && resp['data'] is Map) {
      setState(() => _couponError = null);
      _syncCartFromHandlerData(Map<String, dynamic>.from(resp['data'] as Map));
      _showKitchenBannerToast('Coupon $code applied!');
    } else {
      setState(() {
        _couponError = resp['error']?.toString() ?? resp['message']?.toString() ?? 'Invalid coupon code';
      });
    }
  }

  void _removeCouponCode() {
    if (_activeCartId == null) return;
    final resp = NembusBridge().callHandler(
      handler: 'restaurant',
      action: 'removeCoupon',
      payload: {'cart_id': _activeCartId},
    );
    if (resp['success'] == true && resp['data'] is Map) {
      _couponController.clear();
      setState(() => _couponError = null);
      _syncCartFromHandlerData(Map<String, dynamic>.from(resp['data'] as Map));
    }
  }

  void _clearCart({bool keepTable = false}) {
    if (_activeCartId != null && _activeCartId!.isNotEmpty) {
      try {
        NembusBridge().callHandler(
          handler: 'restaurant',
          action: 'clearCart',
          payload: {'cart_id': _activeCartId},
        );
      } catch (_) {}
    }
    _couponController.clear();
    setState(() {
      _cartItems.clear();
      _activeCartId = null;
      _appliedCouponCode = '';
      _appliedDiscountCode = '';
      _couponError = null;
      _activeOrderIdForAddItems = null;
      _activeOrderNumberForAddItems = null;
      if (!keepTable) {
        _selectedTable = null;
      }
      _calculatedOrder = {
        'subtotal': '0.00',
        'discount_amount': '0.00',
        'discount_label': '',
        'tax_rate': '0',
        'tax_amount': '0.00',
        'total_amount': '0.00',
        'item_count': 0,
      };
    });
  }

  // ==========================================
  // SEND TO KITCHEN ACTION (POST /carts/:id/checkout or /orders/:id/items)
  // ==========================================

  Future<void> _sendOrderToKitchen() async {
    if (_cartItems.isEmpty) return;

    if (_orderSource == 'dining' && _selectedTable == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: amberOrange,
          behavior: SnackBarBehavior.floating,
          content: Row(
            children: [
              const Icon(Icons.table_restaurant, color: Colors.white),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Please select a dining table before placing the order.',
                  style: GoogleFonts.inter(color: Colors.white, fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ),
      );
      setState(() => _currentView = 'tables');
      return;
    }

    try {
      // Case 1: Appending new items to an existing unpaid table order (POST /orders/:order_id/items)
      if (_activeOrderIdForAddItems != null) {
        final targetOrderId = _activeOrderIdForAddItems!;
        final targetOrderNum = _activeOrderNumberForAddItems ?? '#$targetOrderId';
        for (final itm in _cartItems) {
          final mods = (itm['modifiers_snapshot'] as List? ?? []);
          final combos = (itm['combo_components_snapshot'] as List? ?? []);
          final resp = NembusBridge().callHandler(
            handler: 'restaurant',
            action: 'addOrderItem',
            payload: {
              'order_id': targetOrderId,
              'menu_item_id': itm['menu_item_id'],
              'quantity': itm['quantity'],
              'unit_price': itm['unit_price'],
              'modifiers': mods,
              'combo_components': combos,
              'discount_amount': itm['discount_amount'] ?? 0,
              'notes': itm['notes'] ?? '',
            },
          );
          if (resp['success'] != true) {
            final errMsg = resp['error']?.toString() ?? resp['message']?.toString() ?? 'Failed to add item';
            if (mounted) {
              ScaffoldMessenger.of(context).showSnackBar(SnackBar(backgroundColor: roseRed, content: Text(errMsg)));
            }
            return;
          }
        }
        _showKitchenBannerToast('Added items to Order $targetOrderNum!');
        _clearCart();
        await Future.wait([_fetchTables(), _fetchKdsOrders(), _fetchBills()]);
        if (mounted) setState(() => _currentView = 'kds');
        return;
      }

      // Case 2: Checkout active restaurant cart into an UNPAID kitchen order (POST /carts/:id/checkout)
      final cartId = _activeCartId;
      if (cartId == null || cartId.isEmpty) return;

      final resp = NembusBridge().callHandler(
        handler: 'restaurant',
        action: 'checkoutCart',
        payload: {
          'cart_id': cartId,
          'order_number': '',
          'order_source': _orderSource == 'dining' ? 'table' : 'takeaway',
          'order_type': _orderSource == 'dining' ? 'dine_in' : 'takeaway',
          'table_id': _selectedTable?['id'],
          'cashier_id': SingletonClass().activeCashierId ?? 1,
          'cashier_session_id': SingletonClass().activeCashierSessionId ?? 1,
          'customer_id': _selectedCustomer['id'],
          'pos_terminal_id': widget.posTerminalId,
          'created_by_user_id': widget.userId,
          'customer_name': _selectedCustomer['name'] ?? 'Walk-in Guest',
          'customer_email': _selectedCustomer['email'] ?? '',
          'customer_phone': _selectedCustomer['phone'] ?? '',
          'delivery_address': {},
          'payment_status': 'unpaid',
          'payment_method': '',
          'amount_paid': 0,
          'coupon_code': _appliedCouponCode,
          'discount_code': _appliedDiscountCode,
          'notes': 'Sent to kitchen',
          'status': 'pending',
          'metadata': {},
        },
      );

      if (resp['success'] != true) {
        final errMsg = resp['error']?.toString() ?? resp['message']?.toString() ?? 'Failed to send order to kitchen';
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(backgroundColor: roseRed, content: Text(errMsg)));
        }
        return;
      }

      final data = resp['data'] is Map ? Map<String, dynamic>.from(resp['data'] as Map) : <String, dynamic>{};
      final orderMap = data['order'] is Map ? Map<String, dynamic>.from(data['order'] as Map) : <String, dynamic>{};
      final resolvedNum = orderMap['order_number']?.toString() ?? 'Order';

      _showKitchenBannerToast('Order $resolvedNum sent to kitchen!');

      // Cart is now converted — reset local UI cart reference without calling clearCart
      _couponController.clear();
      setState(() {
        _cartItems.clear();
        _activeCartId = null;
        _appliedCouponCode = '';
        _appliedDiscountCode = '';
        _couponError = null;
        _selectedTable = null;
        _calculatedOrder = {
          'subtotal': '0.00',
          'discount_amount': '0.00',
          'discount_label': '',
          'tax_rate': '0',
          'tax_amount': '0.00',
          'total_amount': '0.00',
          'item_count': 0,
        };
      });

      await Future.wait([_fetchTables(), _fetchKdsOrders(), _fetchBills()]);

      if (mounted) {
        setState(() {
          _currentView = 'kds';
        });
      }
    } catch (e) {
      developer.log('Order creation error: $e', name: 'RestaurantPOS');
    }
  }

  void _showKitchenBannerToast(String message) {
    _toastTimer?.cancel();
    setState(() {
      _kitchenNotificationToast = message;
    });
    _toastTimer = Timer(const Duration(seconds: 4), () {
      if (mounted) {
        setState(() {
          _kitchenNotificationToast = null;
        });
      }
    });
  }

  // ==========================================
  // ITEM CUSTOMIZATION & COMBO BUILDER DIALOG
  // ==========================================

  void _showItemCustomizationDialog(Map<String, dynamic> item) {
    final modifiers = (item['modifiers'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final comboComponents = (item['combo_components'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();

    // Group combo components by group_name preserving order
    final Map<String, List<Map<String, dynamic>>> comboGroups = {};
    for (final cc in comboComponents) {
      final gName = (cc['group_name'] ?? 'Choice').toString();
      comboGroups.putIfAbsent(gName, () => []).add(cc);
    }

    final List<Map<String, dynamic>> selectedMods = [];
    final Map<String, List<Map<String, dynamic>>> selectedCombosByGroup = {};
    // Pre-select default first option for single-choice required groups so UX is super fast
    comboGroups.forEach((groupName, choices) {
      final minSel = (choices.first['min_selection'] as num?)?.toInt() ?? 1;
      if (minSel > 0 && choices.isNotEmpty) {
        selectedCombosByGroup[groupName] = [choices.first];
      } else {
        selectedCombosByGroup[groupName] = [];
      }
    });

    final notesController = TextEditingController();
    int qty = 1;

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dialogCtx, setDialogState) {
          // Validate required combo group selections
          bool combosValid = true;
          comboGroups.forEach((gName, choices) {
            final minSel = (choices.first['min_selection'] as num?)?.toInt() ?? 1;
            final chosen = selectedCombosByGroup[gName] ?? [];
            if (chosen.length < minSel) {
              combosValid = false;
            }
          });

          final basePrice = (item['base_price'] ?? item['price'] as num?)?.toDouble() ?? 0.0;
          double modAdj = 0.0;
          for (final m in selectedMods) {
            modAdj += (m['price_adjustment'] ?? m['price'] as num?)?.toDouble() ?? 0.0;
          }
          double comboAdj = 0.0;
          for (final list in selectedCombosByGroup.values) {
            for (final c in list) {
              comboAdj += (c['price_adjustment'] as num?)?.toDouble() ?? 0.0;
            }
          }
          final previewTotal = (basePrice + modAdj + comboAdj) * qty;

          return AlertDialog(
            backgroundColor: Colors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: const BorderSide(color: borderSubtle)),
            titlePadding: const EdgeInsets.fromLTRB(20, 20, 20, 10),
            contentPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
            actionsPadding: const EdgeInsets.fromLTRB(20, 10, 20, 20),
            title: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: comboGroups.isNotEmpty ? indigoBg : const Color(0xFFF1F5F9),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(
                    comboGroups.isNotEmpty ? Icons.fastfood_rounded : Icons.restaurant_menu,
                    color: comboGroups.isNotEmpty ? indigoAccent : textMain,
                    size: 22,
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item['name']?.toString() ?? 'Select Options',
                        style: GoogleFonts.inter(color: textMain, fontWeight: FontWeight.bold, fontSize: 17),
                      ),
                      const SizedBox(height: 2),
                      Row(
                        children: [
                          Text(
                            '${basePrice.toStringAsFixed(2)} SAR',
                            style: GoogleFonts.inter(color: primarySky, fontSize: 13, fontWeight: FontWeight.w700),
                          ),
                          if (comboGroups.isNotEmpty) ...[
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(color: indigoBg, borderRadius: BorderRadius.circular(6)),
                              child: Text('COMBO DEAL', style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.w800, color: indigoAccent)),
                            ),
                          ],
                        ],
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close, color: textMuted),
                  onPressed: () => Navigator.pop(ctx),
                ),
              ],
            ),
            content: SizedBox(
              width: 460,
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (item['description'] != null && item['description'].toString().isNotEmpty) ...[
                      Text(
                        item['description'].toString(),
                        style: GoogleFonts.inter(color: textMuted, fontSize: 13),
                      ),
                      const SizedBox(height: 14),
                    ],

                    // Combo Component Choice Groups
                    if (comboGroups.isNotEmpty) ...[
                      ...comboGroups.entries.map((entry) {
                        final gName = entry.key;
                        final choices = entry.value;
                        final minSel = (choices.first['min_selection'] as num?)?.toInt() ?? 1;
                        final maxSel = (choices.first['max_selection'] as num?)?.toInt() ?? 1;
                        final selectedList = selectedCombosByGroup[gName] ?? [];

                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    gName,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: GoogleFonts.inter(color: textMain, fontWeight: FontWeight.w700, fontSize: 14),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: selectedList.length >= minSel ? emeraldBg : amberBg,
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Text(
                                    minSel == maxSel ? 'Choose $minSel' : 'Choose $minSel-$maxSel',
                                    style: GoogleFonts.inter(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w700,
                                      color: selectedList.length >= minSel ? emeraldGreen : amberOrange,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            ...choices.map((cc) {
                              final ccId = (cc['combo_component_id'] ?? cc['id'] as num?)?.toInt();
                              final compName = (cc['component_name'] ?? 'Option').toString();
                              final priceAdj = (cc['price_adjustment'] as num?)?.toDouble() ?? 0.0;
                              final isSel = selectedList.any((s) => (s['combo_component_id'] ?? s['id']) == ccId);

                              return Container(
                                margin: const EdgeInsets.only(bottom: 6),
                                decoration: BoxDecoration(
                                  color: isSel ? indigoBg : const Color(0xFFF8FAFC),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: isSel ? indigoAccent : borderSubtle),
                                ),
                                child: ListTile(
                                  dense: true,
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 0),
                                  leading: Icon(
                                    maxSel == 1
                                        ? (isSel ? Icons.radio_button_checked : Icons.radio_button_off)
                                        : (isSel ? Icons.check_box : Icons.check_box_outline_blank),
                                    color: isSel ? indigoAccent : textMuted,
                                    size: 20,
                                  ),
                                  title: Text(
                                    compName,
                                    style: GoogleFonts.inter(color: textMain, fontSize: 13, fontWeight: isSel ? FontWeight.w700 : FontWeight.w500),
                                  ),
                                  trailing: priceAdj > 0
                                      ? Text('+ ${priceAdj.toStringAsFixed(2)} SAR', style: GoogleFonts.inter(color: indigoAccent, fontSize: 12, fontWeight: FontWeight.bold))
                                      : Text('Included', style: GoogleFonts.inter(color: emeraldGreen, fontSize: 11, fontWeight: FontWeight.w600)),
                                  onTap: () {
                                    setDialogState(() {
                                      final cur = List<Map<String, dynamic>>.from(selectedCombosByGroup[gName] ?? []);
                                      if (maxSel == 1) {
                                        selectedCombosByGroup[gName] = [cc];
                                      } else {
                                        if (isSel) {
                                          cur.removeWhere((s) => (s['combo_component_id'] ?? s['id']) == ccId);
                                        } else if (cur.length < maxSel) {
                                          cur.add(cc);
                                        }
                                        selectedCombosByGroup[gName] = cur;
                                      }
                                    });
                                  },
                                ),
                              );
                            }),
                            const SizedBox(height: 10),
                          ],
                        );
                      }),
                    ],

                    // Modifiers / Customization options
                    if (modifiers.isNotEmpty) ...[
                      Text(
                        'Options & Add-ons',
                        style: GoogleFonts.inter(color: textMain, fontWeight: FontWeight.w700, fontSize: 14),
                      ),
                      const SizedBox(height: 8),
                      ...modifiers.map((mod) {
                        final modId = (mod['modifier_id'] ?? mod['id'] as num?)?.toInt();
                        final modName = (mod['modifier_name'] ?? mod['name'] ?? '').toString();
                        final modPriceVal = (mod['price_adjustment'] as num?)?.toDouble() ?? double.tryParse(mod['price_adjustment']?.toString() ?? '0') ?? 0.0;
                        final isSelected = selectedMods.any((m) => (m['modifier_id'] ?? m['id']) == modId && m['name'] == modName);

                        return Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          decoration: BoxDecoration(
                            color: isSelected ? const Color(0xFFF0FDF4) : const Color(0xFFF8FAFC),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: isSelected ? emeraldGreen : borderSubtle),
                          ),
                          child: CheckboxListTile(
                            value: isSelected,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 0),
                            activeColor: emeraldGreen,
                            dense: true,
                            title: Text(modName, style: GoogleFonts.inter(color: textMain, fontSize: 13, fontWeight: isSelected ? FontWeight.w600 : FontWeight.normal)),
                            secondary: Text('+ ${modPriceVal.toStringAsFixed(2)} SAR', style: GoogleFonts.inter(color: emeraldGreen, fontSize: 12, fontWeight: FontWeight.bold)),
                            onChanged: (checked) {
                              setDialogState(() {
                                if (checked == true) {
                                  selectedMods.add({
                                    'id': modId,
                                    'modifier_id': modId,
                                    'modifier_name': modName,
                                    'name': modName,
                                    'price_adjustment': modPriceVal,
                                    'price': modPriceVal,
                                  });
                                } else {
                                  selectedMods.removeWhere((m) => (m['modifier_id'] ?? m['id']) == modId && m['name'] == modName);
                                }
                              });
                            },
                          ),
                        );
                      }),
                      const SizedBox(height: 12),
                    ],

                    // Special Kitchen Notes
                    Text(
                      'Special Kitchen Instructions',
                      style: GoogleFonts.inter(color: textMain, fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                    const SizedBox(height: 6),
                    TextField(
                      controller: notesController,
                      style: GoogleFonts.inter(color: textMain, fontSize: 13),
                      maxLines: 2,
                      decoration: InputDecoration(
                        hintText: 'e.g. Extra crispy, Less ice, Sauce on the side...',
                        hintStyle: GoogleFonts.inter(color: Colors.black26),
                        filled: true,
                        fillColor: const Color(0xFFF8FAFC),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: borderSubtle)),
                        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: borderSubtle)),
                        contentPadding: const EdgeInsets.all(12),
                      ),
                    ),
                    const SizedBox(height: 16),

                    // Quantity Selector
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                      decoration: BoxDecoration(color: const Color(0xFFF8FAFC), borderRadius: BorderRadius.circular(12), border: Border.all(color: borderSubtle)),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('Quantity', style: GoogleFonts.inter(color: textMain, fontWeight: FontWeight.w600, fontSize: 13)),
                          Row(
                            children: [
                              IconButton(
                                icon: const Icon(Icons.remove_circle_outline, color: textMain, size: 22),
                                onPressed: qty > 1 ? () => setDialogState(() => qty--) : null,
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(8), border: Border.all(color: borderSubtle)),
                                child: Text('$qty', style: GoogleFonts.inter(color: textMain, fontWeight: FontWeight.bold, fontSize: 15)),
                              ),
                              IconButton(
                                icon: const Icon(Icons.add_circle_outline, color: textMain, size: 22),
                                onPressed: () => setDialogState(() => qty++),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text('Cancel', style: GoogleFonts.inter(color: textMuted)),
              ),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: combosValid ? darkPill : Colors.grey.shade300,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                onPressed: combosValid
                    ? () {
                        final allCombos = selectedCombosByGroup.values.expand((e) => e).toList();
                        Navigator.pop(ctx);
                        _addToCart(
                          item,
                          selectedMods,
                          notesController.text.trim(),
                          qty,
                          selectedCombos: allCombos,
                        );
                      }
                    : null,
                child: Text(
                  'Add • ${previewTotal.toStringAsFixed(2)} SAR',
                  style: GoogleFonts.inter(fontWeight: FontWeight.bold),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  // ==========================================
  // CUSTOMER SELECTOR DIALOG (Screenshot 5)
  // ==========================================

  void _showCustomerSelectionSheet() {
    final searchCtrl = TextEditingController();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => StatefulBuilder(
        builder: (modalCtx, setModalState) {
          final query = searchCtrl.text.toLowerCase().trim();
          final filtered = query.isEmpty
              ? _customers
              : _customers.where((c) {
                  final name = (c['name'] ?? '').toString().toLowerCase();
                  final phone = (c['phone'] ?? '').toString().toLowerCase();
                  return name.contains(query) || phone.contains(query);
                }).toList();

          return Container(
            height: MediaQuery.of(modalCtx).size.height * 0.75,
            decoration: const BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
            ),
            child: Column(
              children: [
                // Drag handle
                Container(
                  margin: const EdgeInsets.only(top: 10, bottom: 6),
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(color: Colors.grey.shade300, borderRadius: BorderRadius.circular(2)),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
                  child: Row(
                    children: [
                      const Icon(Icons.person_add_alt_1, color: textMain, size: 22),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '+ Select Customer',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.inter(fontSize: 16, fontWeight: FontWeight.w700, color: textMain),
                        ),
                      ),
                      IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.pop(ctx)),
                    ],
                  ),
                ),
                const Divider(height: 1, color: borderSubtle),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: searchCtrl,
                          onChanged: (_) => setModalState(() {}),
                          decoration: InputDecoration(
                            hintText: 'Search customers...',
                            prefixIcon: const Icon(Icons.search, size: 18),
                            filled: true,
                            fillColor: const Color(0xFFF8FAFC),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: borderSubtle)),
                            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      ElevatedButton(
                        onPressed: () {
                          // Quick guest create
                          Navigator.pop(ctx);
                        },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: Colors.white,
                          foregroundColor: textMain,
                          side: const BorderSide(color: borderSubtle),
                          elevation: 0,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                        child: const Text('+ New Guest'),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: ListView.builder(
                    itemCount: filtered.length,
                    itemBuilder: (cCtx, i) {
                      final cust = filtered[i];
                      final name = cust['name']?.toString() ?? 'Customer';
                      final phone = cust['phone']?.toString() ?? '';
                      final isSelected = _selectedCustomer['name'] == name;

                      return ListTile(
                        leading: CircleAvatar(
                          backgroundColor: const Color(0xFFF1F5F9),
                          child: Text(name.isNotEmpty ? name[0].toUpperCase() : 'G', style: const TextStyle(color: textMain, fontWeight: FontWeight.bold)),
                        ),
                        title: Text(name, style: GoogleFonts.inter(fontWeight: FontWeight.w600, color: textMain)),
                        subtitle: phone.isNotEmpty ? Text(phone, style: GoogleFonts.inter(fontSize: 12, color: textMuted)) : null,
                        trailing: isSelected ? const Icon(Icons.check_circle, color: emeraldGreen) : const Icon(Icons.arrow_forward_ios, size: 14, color: textMuted),
                        onTap: () {
                          setState(() {
                            _selectedCustomer = cust;
                          });
                          Navigator.pop(ctx);
                        },
                      );
                    },
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  // ==========================================
  // MAIN SCAFFOLD & VIEW DISPATCH
  // ==========================================

  PreferredSizeWidget _buildAppBar() {
    final screenWidth = MediaQuery.of(context).size.width;
    final isCompact = screenWidth < 600;

    return AppBar(
      backgroundColor: darkPillLight,
      elevation: 0,
      titleSpacing: 0,
      leading: IconButton(
        icon: const Icon(Icons.arrow_back_ios_new_rounded, color: Colors.white70, size: 18),
        onPressed: () {
          if (_currentView == 'checkout') {
            setState(() => _currentView = 'menu');
          } else if (_currentView == 'menu' || _currentView == 'kds' || _currentView == 'bills') {
            setState(() => _currentView = 'tables');
          } else {
            Navigator.of(context).pop();
          }
        },
      ),
      title: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            _currentView == 'checkout'
                ? 'Checkout'
                : (_currentView == 'kds'
                    ? 'Kitchen Display'
                    : (_currentView == 'bills'
                        ? 'Bills History'
                        : 'Restaurant POS')),
            style: GoogleFonts.inter(
              fontWeight: FontWeight.w800,
              fontSize: 16,
              color: Colors.white,
              letterSpacing: -0.3,
            ),
            overflow: TextOverflow.ellipsis,
          ),
          Text(
            '${widget.storeName.isNotEmpty ? widget.storeName : "Store"} • ${_orderSource.toUpperCase()}${_selectedTable != null ? " • Table ${_selectedTable!["table_number"]}" : ""}',
            overflow: TextOverflow.ellipsis,
            maxLines: 1,
            style: GoogleFonts.inter(fontSize: 10.5, color: Colors.white54),
          ),
        ],
      ),
      actions: [
        // Drawer SAR Badge (tap to view Cashier Session Transactions & populated lines)
        InkWell(
          onTap: _showSessionTransactionsSheet,
          borderRadius: BorderRadius.circular(6),
          child: Container(
            margin: const EdgeInsets.symmetric(vertical: 10),
            padding: EdgeInsets.symmetric(horizontal: isCompact ? 6 : 9, vertical: 3.5),
            decoration: BoxDecoration(
              color: emeraldBg,
              borderRadius: BorderRadius.circular(6),
              border: Border.all(color: emeraldGreen.withValues(alpha: 0.3)),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.account_balance_wallet, color: emeraldGreen, size: 13),
                const SizedBox(width: 4),
                Text(
                  isCompact
                      ? 'SAR ${_drawerCashAmount.toStringAsFixed(0)}'
                      : 'DRAWER SAR ${_drawerCashAmount.toStringAsFixed(2)}',
                  style: GoogleFonts.inter(color: emeraldGreen, fontWeight: FontWeight.bold, fontSize: 10.5),
                ),
              ],
            ),
          ),
        ),
        IconButton(
          tooltip: 'Kitchen Display',
          icon: Icon(Icons.tv_rounded, color: _currentView == 'kds' ? primarySky : Colors.white70, size: 20),
          padding: const EdgeInsets.symmetric(horizontal: 4),
          constraints: const BoxConstraints(),
          onPressed: () {
            final nextView = _currentView == 'kds' ? 'tables' : 'kds';
            setState(() => _currentView = nextView);
            if (nextView == 'kds') _fetchKdsOrders();
          },
        ),
        IconButton(
          tooltip: 'Bills & Invoices',
          icon: Icon(Icons.receipt_long_rounded, color: _currentView == 'bills' ? primarySky : Colors.white70, size: 20),
          padding: const EdgeInsets.symmetric(horizontal: 6),
          constraints: const BoxConstraints(),
          onPressed: () {
            final nextView = _currentView == 'bills' ? 'tables' : 'bills';
            setState(() => _currentView = nextView);
            if (nextView == 'bills') _fetchBills();
          },
        ),
        IconButton(
          tooltip: 'Printer Configuration & Test',
          icon: const Icon(Icons.print_rounded, color: Colors.white70, size: 20),
          padding: const EdgeInsets.symmetric(horizontal: 6),
          constraints: const BoxConstraints(),
          onPressed: () {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const PrinterTestScreen(),
              ),
            );
          },
        ),
        const SizedBox(width: 6),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: scaffoldBg,
      appBar: _buildAppBar(),
      body: SafeArea(
        child: Column(
          children: [
            if (_kitchenNotificationToast != null) _buildKitchenToastBanner(),
            Expanded(
              child: _buildCurrentViewBody(),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildKitchenToastBanner() {
    return Container(
      width: double.infinity,
      color: emeraldGreen,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        children: [
          const Icon(Icons.check_circle, color: Colors.white, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              _kitchenNotificationToast!,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.inter(
                color: Colors.white,
                fontWeight: FontWeight.bold,
                fontSize: 13.5,
              ),
            ),
          ),
          const SizedBox(width: 8),
          InkWell(
            onTap: () => setState(() => _kitchenNotificationToast = null),
            child: const Icon(Icons.close, color: Colors.white, size: 18),
          ),
        ],
      ),
    );
  }

  Widget _buildCurrentViewBody() {
    switch (_currentView) {
      case 'tables':
        return _buildTableFloorPlanView();
      case 'menu':
        return _buildMenuCatalogView();
      case 'checkout':
        return _buildCheckoutView();
      case 'kds':
        return _buildKdsView();
      case 'bills':
        return _buildBillsView();
      default:
        return _buildTableFloorPlanView();
    }
  }

  // =========================================================================
  // VIEW 1: TABLE SELECTION & FLOOR PLAN (Screenshot 1)
  // =========================================================================

  Widget _buildTableFloorPlanView() {
    final availableCount = _tables.where((t) => t['status'] == 'available').length;
    final occupiedCount = _tables.where((t) => t['status'] == 'occupied').length;

    // Filter tables by section
    final filteredTables = _tables.where((t) {
      if (_selectedSection != 'All' && t['section'] != _selectedSection) {
        return false;
      }
      if (_searchQuery.isNotEmpty) {
        final num = (t['table_number'] ?? '').toString().toLowerCase();
        final name = (t['table_name'] ?? '').toString().toLowerCase();
        return num.contains(_searchQuery) || name.contains(_searchQuery);
      }
      return true;
    }).toList();

    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Subheader Row: Title, Available/Occupied Badges, Take-Away Mode Button
          Builder(
            builder: (context) {
              final screenWidth = MediaQuery.of(context).size.width;
              final isCompact = screenWidth < 750;

              final titleSection = Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(Icons.table_restaurant, color: textMain, size: 24),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Table Selection & Floor Plan',
                          style: GoogleFonts.inter(fontSize: isCompact ? 16 : 18, fontWeight: FontWeight.w800, color: textMain),
                        ),
                        Text(
                          'Select an available table for Dine-In or switch to Take-Away mode',
                          style: GoogleFonts.inter(fontSize: 12, color: textMuted),
                        ),
                      ],
                    ),
                  ),
                ],
              );

              final actionBadges = [
                // Available Badge
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: emeraldBg,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: emeraldGreen.withValues(alpha: 0.3)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.circle, color: emeraldGreen, size: 8),
                      const SizedBox(width: 6),
                      Text('$availableCount Available', style: GoogleFonts.inter(color: emeraldGreen, fontWeight: FontWeight.bold, fontSize: 12)),
                    ],
                  ),
                ),
                const SizedBox(width: 8),

                // Occupied Badge
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: roseBg,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: roseRed.withValues(alpha: 0.3)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.circle, color: roseRed, size: 8),
                      const SizedBox(width: 6),
                      Text('$occupiedCount Occupied', style: GoogleFonts.inter(color: roseRed, fontWeight: FontWeight.bold, fontSize: 12)),
                    ],
                  ),
                ),
                const SizedBox(width: 10),

                // Take-Away Mode Switch Button
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: darkPill,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  ),
                  icon: const Icon(Icons.shopping_bag_outlined, size: 16),
                  label: const Text('Take-Away Mode', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                  onPressed: () {
                    setState(() {
                      _orderSource = 'takeaway';
                      _selectedTable = null;
                      _currentView = 'menu';
                    });
                  },
                ),
                const SizedBox(width: 8),

                // Refresh Button
                IconButton(
                  icon: const Icon(Icons.refresh, color: textMain, size: 20),
                  onPressed: _fetchTables,
                ),
              ];

              if (isCompact) {
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    titleSection,
                    const SizedBox(height: 10),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      physics: const BouncingScrollPhysics(),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: actionBadges,
                      ),
                    ),
                  ],
                );
              }

              return Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(child: titleSection),
                  const SizedBox(width: 12),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: actionBadges,
                  ),
                ],
              );
            },
          ),
          const SizedBox(height: 16),

          // Section Filter Chips (Dynamically from real database tables)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            physics: const BouncingScrollPhysics(),
            child: Row(
              children: [
                _buildSectionFilterChip('All', _tables.length),
                ..._tables
                    .map((t) => (t['section'] ?? '').toString())
                    .where((s) => s.isNotEmpty)
                    .toSet()
                    .map((s) => Padding(
                          padding: const EdgeInsets.only(left: 8),
                          child: _buildSectionFilterChip(
                            s,
                            _tables.where((t) => t['section'] == s).length,
                          ),
                        )),
              ],
            ),
          ),
          const SizedBox(height: 20),

          // Tables Grid (Responsive for Mobile, Tablet, Desktop - Zero Overflows)
          Expanded(
            child: _isLoadingTables
                ? const Center(child: CircularProgressIndicator(color: darkPill))
                : filteredTables.isEmpty
                    ? Center(child: Text('No tables configured in database.', style: GoogleFonts.inter(color: textMuted)))
                    : LayoutBuilder(
                        builder: (ctx, constraints) {
                          int crossAxisCount = 2;
                          double childAspectRatio = 1.05;
                          if (constraints.maxWidth > 1200) {
                            crossAxisCount = 5;
                            childAspectRatio = 1.35;
                          } else if (constraints.maxWidth > 850) {
                            crossAxisCount = 4;
                            childAspectRatio = 1.25;
                          } else if (constraints.maxWidth > 580) {
                            crossAxisCount = 3;
                            childAspectRatio = 1.15;
                          } else {
                            crossAxisCount = 2;
                            childAspectRatio = 1.02;
                          }

                          return GridView.builder(
                            itemCount: filteredTables.length,
                            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                              crossAxisCount: crossAxisCount,
                              crossAxisSpacing: 12,
                              mainAxisSpacing: 12,
                              childAspectRatio: childAspectRatio,
                            ),
                            itemBuilder: (ctx, idx) {
                              final table = filteredTables[idx];
                              final isOccupied = table['status'] == 'occupied';

                              return Material(
                                color: Colors.transparent,
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(16),
                                  onTap: () {
                                    if (isOccupied) {
                                      _showOccupiedTableDialog(table);
                                    } else {
                                      setState(() {
                                        _selectedTable = table;
                                        _orderSource = 'dining';
                                        _currentView = 'menu';
                                      });
                                    }
                                  },
                                  child: Container(
                                    decoration: BoxDecoration(
                                      color: cardBg,
                                      borderRadius: BorderRadius.circular(16),
                                      border: Border.all(color: borderSubtle),
                                      boxShadow: const [
                                        BoxShadow(color: Color(0x06000000), blurRadius: 8, offset: Offset(0, 2)),
                                      ],
                                    ),
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        // Top row: Status pill & Section
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            Flexible(
                                              child: Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2.5),
                                                decoration: BoxDecoration(
                                                  color: isOccupied ? roseBg : emeraldBg,
                                                  borderRadius: BorderRadius.circular(6),
                                                ),
                                                child: Row(
                                                  mainAxisSize: MainAxisSize.min,
                                                  children: [
                                                    Icon(Icons.circle, color: isOccupied ? roseRed : emeraldGreen, size: 6),
                                                    const SizedBox(width: 4),
                                                    Flexible(
                                                      child: Text(
                                                        isOccupied ? 'OCCUPIED' : 'AVAILABLE',
                                                        style: GoogleFonts.inter(
                                                          fontSize: 8.5,
                                                          fontWeight: FontWeight.w800,
                                                          color: isOccupied ? roseRed : emeraldGreen,
                                                        ),
                                                        overflow: TextOverflow.ellipsis,
                                                        maxLines: 1,
                                                      ),
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            ),
                                            const SizedBox(width: 4),
                                            Flexible(
                                              child: Text(
                                                (table['section'] ?? '').toString().toUpperCase(),
                                                style: GoogleFonts.inter(fontSize: 9, fontWeight: FontWeight.w600, color: textMuted),
                                                overflow: TextOverflow.ellipsis,
                                                maxLines: 1,
                                                textAlign: TextAlign.end,
                                              ),
                                            ),
                                          ],
                                        ),

                                        // Center: Table Number in rounded box + Name
                                        Center(
                                          child: Column(
                                            mainAxisSize: MainAxisSize.min,
                                            children: [
                                              Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                                                decoration: BoxDecoration(
                                                  color: const Color(0xFFF8FAFC),
                                                  borderRadius: BorderRadius.circular(10),
                                                  border: Border.all(color: borderSubtle),
                                                ),
                                                child: Text(
                                                  table['table_number']?.toString() ?? '',
                                                  style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 15, color: textMain),
                                                  overflow: TextOverflow.ellipsis,
                                                ),
                                              ),
                                              const SizedBox(height: 4),
                                              Text(
                                                table['table_name']?.toString() ?? '',
                                                style: GoogleFonts.inter(fontWeight: FontWeight.w600, fontSize: 11.5, color: textMuted),
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ],
                                          ),
                                        ),

                                        // Bottom row: Seats & Select link
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            Expanded(
                                              child: Row(
                                                mainAxisSize: MainAxisSize.min,
                                                children: [
                                                  const Icon(Icons.people_outline, size: 13, color: textMuted),
                                                  const SizedBox(width: 3),
                                                  Flexible(
                                                    child: Text(
                                                      '${table['capacity'] ?? 4} Seats',
                                                      style: GoogleFonts.inter(fontSize: 10.5, color: textMuted),
                                                      overflow: TextOverflow.ellipsis,
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                            Row(
                                              mainAxisSize: MainAxisSize.min,
                                              children: [
                                                Text(
                                                  isOccupied ? 'View' : 'Select',
                                                  style: GoogleFonts.inter(fontWeight: FontWeight.w700, fontSize: 11.5, color: textMain),
                                                ),
                                                const SizedBox(width: 2),
                                                const Icon(Icons.arrow_forward, size: 11, color: textMain),
                                              ],
                                            ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              );
                            },
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }

  Widget _buildSectionFilterChip(String label, int count) {
    final isSelected = _selectedSection == label;
    return InkWell(
      onTap: () => setState(() => _selectedSection = label),
      borderRadius: BorderRadius.circular(20),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
        decoration: BoxDecoration(
          color: isSelected ? darkPill : Colors.white,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: isSelected ? darkPill : borderSubtle),
        ),
        child: Text(
          '$label $count',
          style: GoogleFonts.inter(
            color: isSelected ? Colors.white : textMain,
            fontWeight: FontWeight.w600,
            fontSize: 12,
          ),
        ),
      ),
    );
  }

  Future<void> _showOccupiedTableDialog(Map<String, dynamic> table) async {
    final activeOrder = table['active_order'] as Map<String, dynamic>? ?? {};
    final tableNum = table['table_number']?.toString() ?? 'Table';
    final tableName = table['table_name']?.toString() ?? 'Dining Table';
    final section = (table['section'] ?? 'Indoor').toString();
    final capacity = (table['capacity'] ?? 4).toString();
    final orderId = (activeOrder['order_id'] ?? activeOrder['id'] as num?)?.toInt();

    String orderNum = activeOrder['order_number']?.toString() ?? 'Active Order';
    String kitchenStatus = (activeOrder['status'] ?? 'pending').toString().toLowerCase();
    String paymentStatus = (activeOrder['payment_status'] ?? 'unpaid').toString().toLowerCase();
    List<Map<String, dynamic>> orderItems = [];
    double subtotal = (activeOrder['subtotal'] as num?)?.toDouble() ?? 0.0;
    double discount = (activeOrder['discount_amount'] as num?)?.toDouble() ?? 0.0;
    double tax = (activeOrder['tax_amount'] as num?)?.toDouble() ?? 0.0;
    double total = double.tryParse(activeOrder['total_amount']?.toString() ?? '0') ?? 0.0;
    String elapsedText = '';

    // Load full authoritative order + items via offline Go handler (GET /api/restaurant/orders/:order_id)
    if (orderId != null) {
      try {
        final resp = NembusBridge().callHandler(
          handler: 'restaurant',
          action: 'getOrder',
          payload: {'order_id': orderId},
        );
        if (resp['success'] == true && resp['data'] is Map) {
          final data = Map<String, dynamic>.from(resp['data'] as Map);
          final oData = data['order'] is Map ? Map<String, dynamic>.from(data['order'] as Map) : <String, dynamic>{};
          orderNum = oData['order_number']?.toString() ?? orderNum;
          kitchenStatus = (oData['status'] ?? kitchenStatus).toString().toLowerCase();
          paymentStatus = (oData['payment_status'] ?? paymentStatus).toString().toLowerCase();
          subtotal = (oData['subtotal'] as num?)?.toDouble() ?? subtotal;
          discount = (oData['discount_amount'] as num?)?.toDouble() ?? discount;
          tax = (oData['tax_amount'] as num?)?.toDouble() ?? tax;
          total = (oData['total_amount'] as num?)?.toDouble() ?? total;

          if (oData['ordered_at'] != null) {
            try {
              final dt = DateTime.parse(oData['ordered_at'].toString());
              final diff = DateTime.now().difference(dt);
              elapsedText = diff.inMinutes < 60
                  ? '${diff.inMinutes}m ago'
                  : '${diff.inHours}h ${diff.inMinutes % 60}m ago';
            } catch (_) {}
          }
          if (data['items'] is List) {
            orderItems = (data['items'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
          }
        }
      } catch (err) {
        developer.log('Error reading table active order: $err', name: 'RestaurantPOS');
      }
    }

    final isPaid = paymentStatus == 'paid';
    if (!mounted) return;

    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        backgroundColor: Colors.white,
        elevation: 8,
        insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Header: Table Info & Occupied Badge
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: const Color(0xFFF1F5F9),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: const Icon(Icons.table_restaurant_rounded, color: darkPill, size: 22),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  tableNum,
                                  style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 16, color: textMain),
                                  overflow: TextOverflow.ellipsis,
                                ),
                                Text(
                                  '$tableName • $section • $capacity Seats',
                                  style: GoogleFonts.inter(fontSize: 11, color: textMuted),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close_rounded, size: 20, color: textMuted),
                      onPressed: () => Navigator.pop(ctx),
                      padding: EdgeInsets.zero,
                      constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                // Decoupled Kitchen Status + Payment Status badges (Message #2)
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: _kitchenStatusBg(kitchenStatus),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        'KITCHEN: ${_formatKitchenStatusLabel(kitchenStatus)}',
                        style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.w800, color: _kitchenStatusColor(kitchenStatus)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: isPaid ? emeraldBg : amberBg,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        isPaid ? 'PAID' : 'UNPAID',
                        style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.w800, color: isPaid ? emeraldGreen : amberOrange),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                const Divider(height: 1, color: borderSubtle),
                const SizedBox(height: 12),

                // Order Number & Time
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF8FAFC),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: borderSubtle),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            const Icon(Icons.receipt_long_rounded, size: 15, color: textMuted),
                            const SizedBox(width: 6),
                            Flexible(
                              child: Text(
                                orderNum,
                                style: GoogleFonts.inter(fontWeight: FontWeight.w700, fontSize: 12, color: textMain),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (elapsedText.isNotEmpty)
                        Text(
                          elapsedText,
                          style: GoogleFonts.inter(fontSize: 11, color: textMuted, fontWeight: FontWeight.w500),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),

                // Ordered Items Preview
                if (orderItems.isNotEmpty) ...[
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Text(
                      'ORDER ITEMS (${orderItems.length})',
                      style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.bold, color: textMuted, letterSpacing: 0.6),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Container(
                    constraints: const BoxConstraints(maxHeight: 150),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFAFAFA),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: borderSubtle),
                    ),
                    child: ListView.separated(
                      shrinkWrap: true,
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      itemCount: orderItems.length,
                      separatorBuilder: (_, __) => const Divider(height: 8, color: borderSubtle),
                      itemBuilder: (iCtx, iIdx) {
                        final item = orderItems[iIdx];
                        final qty = (item['quantity'] as num?)?.toInt() ?? 1;
                        final name = (item['menu_item_name'] ?? item['name'] ?? 'Item').toString();
                        final lineTotal = (item['line_total'] as num?)?.toDouble() ??
                            (((item['unit_price'] as num?)?.toDouble() ?? 0.0) * qty);
                        final combos = (item['combo_components_snapshot'] as List? ?? []);
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Row(
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                                        decoration: BoxDecoration(color: darkPill, borderRadius: BorderRadius.circular(4)),
                                        child: Text('${qty}x', style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.bold, color: Colors.white)),
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(name, style: GoogleFonts.inter(fontSize: 11.5, fontWeight: FontWeight.w600, color: textMain), overflow: TextOverflow.ellipsis),
                                      ),
                                    ],
                                  ),
                                ),
                                Text('SAR ${lineTotal.toStringAsFixed(2)}', style: GoogleFonts.inter(fontSize: 11.5, fontWeight: FontWeight.bold, color: textMain)),
                              ],
                            ),
                            if (combos.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(left: 28, top: 2),
                                child: Text(
                                  combos.map((c) => '${c['component_name'] ?? ''}').join(' • '),
                                  style: GoogleFonts.inter(fontSize: 10, color: indigoAccent, fontWeight: FontWeight.w500),
                                ),
                              ),
                          ],
                        );
                      },
                    ),
                  ),
                  const SizedBox(height: 12),
                ],

                // Total Bill Card
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: emeraldBg.withValues(alpha: 0.5),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: emeraldGreen.withValues(alpha: 0.3)),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isPaid ? 'BILL PAID' : 'CURRENT BILL DUE',
                            style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.bold, color: textMuted, letterSpacing: 0.5),
                          ),
                          Text(
                            'Sub SAR ${subtotal.toStringAsFixed(2)}${discount > 0 ? " • Disc -${discount.toStringAsFixed(2)}" : ""}${tax > 0 ? " • Tax ${tax.toStringAsFixed(2)}" : ""}',
                            style: GoogleFonts.inter(fontSize: 10, color: textMuted),
                          ),
                        ],
                      ),
                      Text(
                        'SAR ${total.toStringAsFixed(2)}',
                        style: GoogleFonts.inter(fontSize: 18, fontWeight: FontWeight.w900, color: emeraldGreen),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Action Buttons (respects decoupled paid vs kitchen state!)
                if (!isPaid)
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            side: const BorderSide(color: borderSubtle),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            foregroundColor: textMain,
                          ),
                          icon: const Icon(Icons.add_shopping_cart_rounded, size: 16),
                          label: const Text('Add Items', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                          onPressed: () {
                            Navigator.pop(ctx);
                            _clearCart(keepTable: true);
                            setState(() {
                              _selectedTable = table;
                              _orderSource = 'dining';
                              _activeOrderIdForAddItems = orderId;
                              _activeOrderNumberForAddItems = orderNum;
                              _currentView = 'menu';
                            });
                          },
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            backgroundColor: darkPill,
                            foregroundColor: Colors.white,
                            elevation: 0,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                          icon: const Icon(Icons.payment_rounded, size: 16),
                          label: const Text('Pay & Settle', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                          onPressed: () {
                            Navigator.pop(ctx);
                            if (orderId != null) {
                              _openOrderSettlement(orderId, table: table);
                            }
                          },
                        ),
                      ),
                    ],
                  )
                else
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            side: const BorderSide(color: borderSubtle),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            foregroundColor: textMain,
                          ),
                          icon: const Icon(Icons.tv_rounded, size: 16),
                          label: const Text('View in KDS', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                          onPressed: () {
                            Navigator.pop(ctx);
                            _fetchKdsOrders();
                            setState(() => _currentView = 'kds');
                          },
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            backgroundColor: emeraldGreen,
                            foregroundColor: Colors.white,
                            elevation: 0,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                          icon: const Icon(Icons.check_circle_outline, size: 16),
                          label: const Text('Complete & Free', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                          onPressed: () async {
                            Navigator.pop(ctx);
                            if (orderId != null) {
                              await _updateKdsOrderStatus(
                                orderId,
                                'completed',
                                orderNum,
                                reason: 'table_cleared',
                                notes: 'Completed and table $tableNum freed',
                              );
                            }
                          },
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// Opens Checkout to settle ANY existing unpaid order (from Table, KDS, or Bills)
  /// using the offline Go handler `getOrder` -> `settleOrder`.
  Future<void> _openOrderSettlement(int orderId, {Map<String, dynamic>? table}) async {
    if (table != null) {
      _selectedTable = table;
      _orderSource = 'dining';
    }

    List<Map<String, dynamic>> orderItems = [];
    double subtotal = 0.0;
    double discount = 0.0;
    double tax = 0.0;
    double effectiveTotal = 0.0;
    String orderNum = 'RO-$orderId';
    String couponCode = '';
    String kitchenStatus = 'pending';

    try {
      final resp = NembusBridge().callHandler(
        handler: 'restaurant',
        action: 'getOrder',
        payload: {'order_id': orderId},
      );
      if (resp['success'] == true && resp['data'] is Map) {
        final data = Map<String, dynamic>.from(resp['data'] as Map);
        final oData = data['order'] is Map ? Map<String, dynamic>.from(data['order'] as Map) : <String, dynamic>{};
        subtotal = (oData['subtotal'] as num?)?.toDouble() ?? 0.0;
        discount = (oData['discount_amount'] as num?)?.toDouble() ?? 0.0;
        tax = (oData['tax_amount'] as num?)?.toDouble() ?? 0.0;
        effectiveTotal = (oData['total_amount'] as num?)?.toDouble() ?? 0.0;
        orderNum = oData['order_number']?.toString() ?? orderNum;
        couponCode = oData['coupon_code']?.toString() ?? '';
        kitchenStatus = (oData['status'] ?? 'pending').toString();
        if (data['items'] is List) {
          orderItems = (data['items'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        }
      }
    } catch (err) {
      developer.log('Error loading order for settlement: $err', name: 'RestaurantPOS');
    }

    if (!mounted) return;
    setState(() {
      _cartItems
        ..clear()
        ..addAll(orderItems);
      _calculatedOrder = {
        'subtotal': subtotal.toStringAsFixed(2),
        'discount_amount': discount.toStringAsFixed(2),
        'discount_label': couponCode,
        'tax_rate': (subtotal > 0 && tax > 0) ? ((tax / subtotal) * 100).toStringAsFixed(0) : '0',
        'tax_amount': tax.toStringAsFixed(2),
        'total_amount': effectiveTotal.toStringAsFixed(2),
        'order_id': orderId,
        'order_number': orderNum,
        'kitchen_status': kitchenStatus,
        'coupon_code': couponCode,
      };
      _currentView = 'checkout';
    });
  }

  // =========================================================================
  // VIEW 2: MENU CATALOG & RIGHT ORDER PANEL (Screenshot 3)
  // =========================================================================

  Widget _buildMenuCatalogView() {
    final screenWidth = MediaQuery.of(context).size.width;
    final isCompact = screenWidth < 800;

    final catalogContent = Padding(
      padding: EdgeInsets.fromLTRB(isCompact ? 14 : 20, 16, isCompact ? 14 : 12, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Top subheader: Tables Floor back button, Title, Hide Order toggle
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Row(
                  children: [
                    if (_orderSource == 'dining') ...[
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: textMain,
                          side: const BorderSide(color: borderSubtle),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                        ),
                        icon: const Icon(Icons.arrow_back, size: 14),
                        label: const Text('Tables', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                        onPressed: () => setState(() => _currentView = 'tables'),
                      ),
                      const SizedBox(width: 10),
                    ],
                    const Icon(Icons.restaurant_menu, color: textMain, size: 20),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        'Menu Catalog',
                        style: GoogleFonts.inter(fontSize: isCompact ? 16 : 18, fontWeight: FontWeight.w800, color: textMain),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: darkPill,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                ),
                icon: Icon(isCompact ? Icons.shopping_bag_outlined : (_isOrderDrawerVisible ? Icons.visibility_off : Icons.shopping_cart), size: 14),
                label: Text(
                  isCompact ? 'Order (${_cartItems.length})' : (_isOrderDrawerVisible ? 'Hide Order (${_cartItems.length})' : 'View Order (${_cartItems.length})'),
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                ),
                onPressed: () {
                  if (isCompact) {
                    _showMobileCartBottomSheet();
                  } else {
                    setState(() => _isOrderDrawerVisible = !_isOrderDrawerVisible);
                  }
                },
              ),
            ],
          ),
          const SizedBox(height: 14),

          // Category Horizontal Pills (Screenshot 3)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            physics: const BouncingScrollPhysics(),
            child: Row(
              children: [
                _buildCategoryChip('All Categories', null),
                ..._categories.map((c) => _buildCategoryChip(c['name'] ?? '', c['id'] as int?)),
              ],
            ),
          ),
          const SizedBox(height: 16),

          // Product Grid
          Expanded(
            child: _isLoadingMenu
                ? const Center(child: CircularProgressIndicator(color: darkPill))
                : _buildMenuGrid(),
          ),
        ],
      ),
    );

    if (isCompact) {
      return Column(
        children: [
          Expanded(child: catalogContent),
          if (_cartItems.isNotEmpty)
            _buildMobileOrderBottomBar(),
        ],
      );
    }

    return Row(
      children: [
        // Left Area: Category pills & Product Grid
        Expanded(
          flex: _isOrderDrawerVisible ? 7 : 10,
          child: catalogContent,
        ),

        // Right Area: Order / Cart Panel (Screenshot 3)
        if (_isOrderDrawerVisible)
          Container(
            width: 360,
            decoration: const BoxDecoration(
              color: Colors.white,
              border: Border(left: BorderSide(color: borderSubtle)),
            ),
            child: _buildRightOrderCartPanel(),
          ),
      ],
    );
  }

  void _showMobileCartBottomSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          return Container(
            height: MediaQuery.of(context).size.height * 0.85,
            decoration: const BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
            ),
            child: Column(
              children: [
                Container(
                  margin: const EdgeInsets.only(top: 8, bottom: 4),
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: Colors.black26,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
                Expanded(child: _buildRightOrderCartPanel()),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildMobileOrderBottomBar() {
    final total = _calculatedOrder['total_amount'] ?? '0.00';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      decoration: BoxDecoration(
        color: Colors.white,
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.08),
            blurRadius: 10,
            offset: const Offset(0, -3),
          ),
        ],
        border: const Border(top: BorderSide(color: borderSubtle)),
      ),
      child: SafeArea(
        top: false,
        child: Row(
          children: [
            Expanded(
              child: InkWell(
                onTap: _showMobileCartBottomSheet,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      '${_cartItems.length} items • SAR $total',
                      style: GoogleFonts.inter(fontWeight: FontWeight.w900, fontSize: 13, color: textMain),
                    ),
                    Text(
                      _orderSource == 'dining' ? 'Table ${_selectedTable?['table_number'] ?? '-'} • Tap to review' : 'Take-Away • Tap to review',
                      style: GoogleFonts.inter(fontSize: 10.5, color: textMuted),
                    ),
                  ],
                ),
              ),
            ),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: emeraldGreen,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
              icon: const Icon(Icons.check_circle_outline, size: 14),
              label: const Text('Kitchen', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 11)),
              onPressed: _sendOrderToKitchen,
            ),
            const SizedBox(width: 6),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: darkPill,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
              icon: const Icon(Icons.payment, size: 14),
              label: const Text('Pay & Settle', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 11)),
              onPressed: () => setState(() => _currentView = 'checkout'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCategoryChip(String label, int? categoryId) {
    final isSelected = (categoryId == null && _selectedCategoryId == null) || (_selectedCategoryId == categoryId);
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: InkWell(
        onTap: () => setState(() => _selectedCategoryId = categoryId),
        borderRadius: BorderRadius.circular(20),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
          decoration: BoxDecoration(
            color: isSelected ? darkPill : Colors.white,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: isSelected ? darkPill : borderSubtle),
          ),
          child: Text(
            label,
            style: GoogleFonts.inter(
              color: isSelected ? Colors.white : textMain,
              fontWeight: FontWeight.w600,
              fontSize: 12,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildMenuGrid() {
    List<Map<String, dynamic>> itemsToShow = [];
    if (_selectedCategoryId == null) {
      for (final cat in _categories) {
        final items = (cat['items'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        itemsToShow.addAll(items);
      }
    } else {
      final selectedCat = _categories.firstWhere(
        (c) => c['id'] == _selectedCategoryId,
        orElse: () => {'items': []},
      );
      itemsToShow = (selectedCat['items'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }

    if (_searchQuery.isNotEmpty) {
      itemsToShow = itemsToShow.where((i) {
        final name = (i['name'] ?? '').toString().toLowerCase();
        final desc = (i['description'] ?? '').toString().toLowerCase();
        return name.contains(_searchQuery) || desc.contains(_searchQuery);
      }).toList();
    }

    if (itemsToShow.isEmpty) {
      return Center(
        child: Text('No items found in this category.', style: GoogleFonts.inter(color: textMuted)),
      );
    }

    return LayoutBuilder(
      builder: (ctx, constraints) {
        int crossAxisCount = 2;
        double childAspectRatio = 1.05;
        if (constraints.maxWidth > 1100) {
          crossAxisCount = 4;
          childAspectRatio = 1.45;
        } else if (constraints.maxWidth > 750) {
          crossAxisCount = 3;
          childAspectRatio = 1.3;
        } else if (constraints.maxWidth > 480) {
          crossAxisCount = 2;
          childAspectRatio = 1.15;
        } else {
          crossAxisCount = 2;
          childAspectRatio = 0.98;
        }

        return GridView.builder(
          itemCount: itemsToShow.length,
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: crossAxisCount,
            crossAxisSpacing: 12,
            mainAxisSpacing: 12,
            childAspectRatio: childAspectRatio,
          ),
          itemBuilder: (ctx, idx) {
            final item = itemsToShow[idx];
            final prepTime = item['preparation_time_min'] ?? 15;
            final priceNum = (item['base_price'] ?? item['price'] as num?)?.toDouble() ?? 0.0;
            final mods = item['modifiers'] as List? ?? [];
            final combos = item['combo_components'] as List? ?? [];
            final isCombo = item['is_combo'] == true || item['item_type'] == 'combo' || combos.isNotEmpty;

            return Container(
              decoration: BoxDecoration(
                color: cardBg,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: isCombo ? indigoAccent.withValues(alpha: 0.45) : borderSubtle),
                boxShadow: const [
                  BoxShadow(color: Color(0x06000000), blurRadius: 6, offset: Offset(0, 2)),
                ],
              ),
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  // Top Badges (Prep Time + COMBO / MODIFIERS indicator)
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF1F5F9),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          '⏱ $prepTime mins',
                          style: GoogleFonts.inter(fontSize: 9.5, color: textMuted, fontWeight: FontWeight.w600),
                        ),
                      ),
                      if (isCombo)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: indigoBg,
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            'COMBO',
                            style: GoogleFonts.inter(fontSize: 8.5, color: indigoAccent, fontWeight: FontWeight.w800),
                          ),
                        ),
                    ],
                  ),

                  // Title and Description
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        item['name']?.toString() ?? '',
                        style: GoogleFonts.inter(fontWeight: FontWeight.w700, fontSize: 13, color: textMain),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      const SizedBox(height: 2),
                      Text(
                        item['description']?.toString() ?? (isCombo ? 'Customizable meal deal' : 'Freshly prepared item'),
                        style: GoogleFonts.inter(fontSize: 10.5, color: textMuted),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],
                  ),

                  // Bottom Price & Plus Button
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Flexible(
                        child: Text(
                          '${priceNum.toStringAsFixed(2)} SAR',
                          style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 13, color: textMain),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      InkWell(
                        onTap: () {
                          final opts = item['options'] as List? ?? [];
                          if (mods.isNotEmpty || combos.isNotEmpty || opts.isNotEmpty) {
                            _showItemCustomizationDialog(item);
                          } else {
                            _addToCart(item, [], '', 1);
                          }
                        },
                        borderRadius: BorderRadius.circular(20),
                        child: Container(
                          width: 28,
                          height: 28,
                          decoration: BoxDecoration(
                            color: isCombo ? indigoAccent : darkPill,
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(Icons.add, color: Colors.white, size: 18),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  // =========================================================================
  // RIGHT CART / ORDER DRAWER (Offline Restaurant Cart + Combos + Coupons)
  // =========================================================================

  Widget _buildRightOrderCartPanel() {
    final subtotal = _calculatedOrder['subtotal']?.toString() ?? '0.00';
    final discountStr = _calculatedOrder['discount_amount']?.toString() ?? '0.00';
    final discountVal = double.tryParse(discountStr) ?? 0.0;
    final vat = _calculatedOrder['tax_amount']?.toString() ?? '0.00';
    final vatVal = double.tryParse(vat) ?? 0.0;
    final total = _calculatedOrder['total_amount']?.toString() ?? '0.00';

    final orderHeaderTitle = _orderSource == 'dining' && _selectedTable != null
        ? 'Table ${_selectedTable!['table_number']} (${_selectedTable!['section']})'
        : 'Take-Away Order';

    return Column(
      children: [
        // Cart Header
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Row(
                      children: [
                        Icon(_orderSource == 'dining' ? Icons.table_restaurant : Icons.shopping_bag_outlined, size: 18, color: textMain),
                        const SizedBox(width: 8),
                        Flexible(
                          child: Text(
                            orderHeaderTitle,
                            style: GoogleFonts.inter(fontSize: 14, fontWeight: FontWeight.w800, color: textMain),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 6),
                        InkWell(
                          onTap: () => setState(() => _currentView = 'tables'),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(color: const Color(0xFFF1F5F9), borderRadius: BorderRadius.circular(6)),
                            child: Text('Change', style: GoogleFonts.inter(fontSize: 10, color: textMuted, fontWeight: FontWeight.bold)),
                          ),
                        ),
                      ],
                    ),
                  ),
                  InkWell(
                    onTap: () => _clearCart(),
                    child: Text('Clear', style: GoogleFonts.inter(fontSize: 11, color: roseRed, fontWeight: FontWeight.bold)),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              if (_activeOrderIdForAddItems != null)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(color: amberBg, borderRadius: BorderRadius.circular(6), border: Border.all(color: amberOrange.withValues(alpha: 0.4))),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.add_circle_outline, size: 13, color: amberOrange),
                      const SizedBox(width: 4),
                      Text(
                        'Appending to Order ${_activeOrderNumberForAddItems ?? "#$_activeOrderIdForAddItems"}',
                        style: GoogleFonts.inter(fontSize: 10.5, color: amberOrange, fontWeight: FontWeight.w700),
                      ),
                    ],
                  ),
                )
              else
                Text(
                  _activeCartId != null ? 'Cart Active • Offline Handler' : 'New Order Ready',
                  style: GoogleFonts.inter(fontSize: 10.5, color: emeraldGreen, fontWeight: FontWeight.w700),
                ),
            ],
          ),
        ),
        const Divider(height: 1, color: borderSubtle),

        // Customer Row
        InkWell(
          onTap: _showCustomerSelectionSheet,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            color: const Color(0xFFF8FAFC),
            child: Row(
              children: [
                const Icon(Icons.person_outline, size: 18, color: textMuted),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('CUSTOMER', style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.bold, color: textMuted)),
                      Text(
                        _selectedCustomer['name'] ?? 'Guest (ضيف)',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: textMain),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                const Icon(Icons.arrow_forward_ios, size: 12, color: textMuted),
              ],
            ),
          ),
        ),
        const Divider(height: 1, color: borderSubtle),

        // Cart Items List
        Expanded(
          child: _cartItems.isEmpty
              ? Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(Icons.remove_shopping_cart_outlined, size: 36, color: Colors.black26),
                      const SizedBox(height: 8),
                      Text('No items in order', style: GoogleFonts.inter(color: textMuted, fontSize: 13)),
                    ],
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(14),
                  itemCount: _cartItems.length,
                  separatorBuilder: (_, __) => const Divider(height: 16, color: borderSubtle),
                  itemBuilder: (ctx, i) {
                    final item = _cartItems[i];
                    final mods = (item['modifiers_snapshot'] ?? item['modifiers']) as List? ?? [];
                    final combos = (item['combo_components_snapshot'] ?? item['combo_components']) as List? ?? [];
                    final qty = (item['quantity'] as num?)?.toInt() ?? 1;
                    final unitPrice = (item['unit_price'] as num?)?.toDouble() ?? 0.0;
                    final lineTotal = (item['line_total'] as num?)?.toDouble() ?? (unitPrice * qty);
                    final lineDiscount = (item['discount_amount'] as num?)?.toDouble() ?? 0.0;
                    final notes = (item['notes'] ?? '').toString();
                    final meta = item['metadata'] is Map ? Map<String, dynamic>.from(item['metadata'] as Map) : <String, dynamic>{};
                    final appliedCoupon = meta['applied_coupon_code']?.toString() ?? '';

                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                (item['menu_item_name'] ?? item['name'] ?? '').toString(),
                                style: GoogleFonts.inter(fontWeight: FontWeight.w700, fontSize: 13, color: textMain),
                              ),
                            ),
                            Text(
                              '${lineTotal.toStringAsFixed(2)} SAR',
                              style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 13, color: textMain),
                            ),
                          ],
                        ),
                        Text(
                          '${unitPrice.toStringAsFixed(2)} SAR × $qty',
                          style: GoogleFonts.inter(fontSize: 11, color: textMuted),
                        ),
                        if (combos.isNotEmpty) ...[
                          const SizedBox(height: 3),
                          ...combos.map((c) {
                            final g = (c['group_name'] ?? '').toString();
                            final cn = (c['component_name'] ?? '').toString();
                            final pa = (c['price_adjustment'] as num?)?.toDouble() ?? 0.0;
                            return Text(
                              '• ${g.isNotEmpty ? "$g: " : ""}$cn${pa > 0 ? " (+${pa.toStringAsFixed(2)})" : ""}',
                              style: GoogleFonts.inter(fontSize: 10.5, color: indigoAccent, fontWeight: FontWeight.w600),
                            );
                          }),
                        ],
                        if (mods.isNotEmpty) ...[
                          const SizedBox(height: 3),
                          ...mods.map((m) {
                            final mn = (m['modifier_name'] ?? m['name'] ?? '').toString();
                            final mp = (m['price_adjustment'] ?? m['price'] as num?)?.toDouble() ?? 0.0;
                            return Text(
                              '+ $mn (${mp.toStringAsFixed(2)} SAR)',
                              style: GoogleFonts.inter(fontSize: 10.5, color: amberOrange, fontWeight: FontWeight.w600),
                            );
                          }),
                        ],
                        if (notes.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(
                            'Note: $notes',
                            style: GoogleFonts.inter(fontSize: 10.5, color: textMuted, fontStyle: FontStyle.italic),
                          ),
                        ],
                        if (lineDiscount > 0) ...[
                          const SizedBox(height: 3),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(color: emeraldBg, borderRadius: BorderRadius.circular(4)),
                            child: Text(
                              '${appliedCoupon.isNotEmpty ? appliedCoupon : "Discount"}: -${lineDiscount.toStringAsFixed(2)} SAR',
                              style: GoogleFonts.inter(fontSize: 10, color: emeraldGreen, fontWeight: FontWeight.w700),
                            ),
                          ),
                        ],
                        const SizedBox(height: 6),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            InkWell(
                              onTap: () => _removeFromCart(i),
                              child: Row(
                                children: [
                                  const Icon(Icons.delete_outline, size: 14, color: textMuted),
                                  const SizedBox(width: 4),
                                  Text('Remove', style: GoogleFonts.inter(fontSize: 11, color: textMuted)),
                                ],
                              ),
                            ),
                            Container(
                              decoration: BoxDecoration(
                                color: const Color(0xFFF1F5F9),
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Row(
                                children: [
                                  InkWell(
                                    onTap: () => _updateCartItemQty(i, -1),
                                    child: const Padding(
                                      padding: EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                      child: Text('-', style: TextStyle(fontWeight: FontWeight.bold)),
                                    ),
                                  ),
                                  Padding(
                                    padding: const EdgeInsets.symmetric(horizontal: 6),
                                    child: Text('$qty', style: GoogleFonts.inter(fontWeight: FontWeight.bold, fontSize: 12)),
                                  ),
                                  InkWell(
                                    onTap: () => _updateCartItemQty(i, 1),
                                    child: const Padding(
                                      padding: EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                      child: Text('+', style: TextStyle(fontWeight: FontWeight.bold)),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ],
                    );
                  },
                ),
        ),

        // Coupon Code Input Bar (Message #1: PIZZA20 etc.)
        if (_activeOrderIdForAddItems == null && _cartItems.isNotEmpty)
          Container(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
            decoration: const BoxDecoration(
              color: Colors.white,
              border: Border(top: BorderSide(color: borderSubtle)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (_appliedCouponCode.isNotEmpty)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    decoration: BoxDecoration(
                      color: emeraldBg,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: emeraldGreen.withValues(alpha: 0.4)),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.local_offer_rounded, size: 14, color: emeraldGreen),
                            const SizedBox(width: 6),
                            Text(
                              'Coupon: $_appliedCouponCode',
                              style: GoogleFonts.inter(fontSize: 11.5, fontWeight: FontWeight.w700, color: emeraldGreen),
                            ),
                          ],
                        ),
                        InkWell(
                          onTap: _removeCouponCode,
                          child: const Icon(Icons.close, size: 16, color: emeraldGreen),
                        ),
                      ],
                    ),
                  )
                else
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _couponController,
                          textCapitalization: TextCapitalization.characters,
                          style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w600, color: textMain),
                          decoration: InputDecoration(
                            hintText: 'Coupon code (e.g. PIZZA20)',
                            hintStyle: GoogleFonts.inter(fontSize: 11.5, color: textMuted),
                            isDense: true,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                            filled: true,
                            fillColor: const Color(0xFFF8FAFC),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(8), borderSide: const BorderSide(color: borderSubtle)),
                            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(8), borderSide: const BorderSide(color: borderSubtle)),
                          ),
                          onSubmitted: _applyCouponCode,
                        ),
                      ),
                      const SizedBox(width: 8),
                      ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: darkPill,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          elevation: 0,
                        ),
                        onPressed: () => _applyCouponCode(_couponController.text),
                        child: Text('Apply', style: GoogleFonts.inter(fontSize: 11.5, fontWeight: FontWeight.bold)),
                      ),
                    ],
                  ),
                if (_couponError != null && _couponError!.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(_couponError!, style: GoogleFonts.inter(fontSize: 10.5, color: roseRed, fontWeight: FontWeight.w600)),
                  ),
              ],
            ),
          ),

        // Summary Calculations & Action Buttons
        Container(
          padding: const EdgeInsets.all(14),
          decoration: const BoxDecoration(
            color: Color(0xFFF8FAFC),
            border: Border(top: BorderSide(color: borderSubtle)),
          ),
          child: Column(
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Subtotal', style: GoogleFonts.inter(fontSize: 12, color: textMuted)),
                  Text('$subtotal SAR', style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w600, color: textMain)),
                ],
              ),
              if (discountVal > 0) ...[
                const SizedBox(height: 4),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      _appliedCouponCode.isNotEmpty ? 'Discount ($_appliedCouponCode)' : 'Discount',
                      style: GoogleFonts.inter(fontSize: 12, color: emeraldGreen, fontWeight: FontWeight.w600),
                    ),
                    Text('-$discountStr SAR', style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: emeraldGreen)),
                  ],
                ),
              ],
              if (vatVal > 0) ...[
                const SizedBox(height: 4),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('Tax / VAT', style: GoogleFonts.inter(fontSize: 12, color: textMuted)),
                    Text('$vat SAR', style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w600, color: textMain)),
                  ],
                ),
              ],
              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Total Amount', style: GoogleFonts.inter(fontSize: 14, fontWeight: FontWeight.w800, color: textMain)),
                  Text('$total SAR', style: GoogleFonts.inter(fontSize: 16, fontWeight: FontWeight.w900, color: textMain)),
                ],
              ),
              const SizedBox(height: 12),

              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: emeraldGreen,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                        elevation: 0,
                      ),
                      icon: const Icon(Icons.check_circle_outline, size: 16),
                      label: Text(
                        _activeOrderIdForAddItems != null ? 'Add to Order' : 'Send to Kitchen',
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                      ),
                      onPressed: _cartItems.isEmpty ? null : _sendOrderToKitchen,
                    ),
                  ),
                  if (_activeOrderIdForAddItems == null) ...[
                    const SizedBox(width: 8),
                    Expanded(
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: darkPill,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                          elevation: 0,
                        ),
                        icon: const Icon(Icons.payment, size: 16),
                        label: const Text('Pay & Settle', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                        onPressed: _cartItems.isEmpty ? null : () => setState(() => _currentView = 'checkout'),
                      ),
                    ),
                  ],
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }

  // =========================================================================
  // VIEW 3: CHECKOUT SCREEN
  // =========================================================================

  Widget _buildCheckoutView() {
    return _CheckoutScreenWidget(
      cartItems: _cartItems,
      calculatedOrder: _calculatedOrder,
      paymentMethods: _storePaymentMethods,
      selectedCustomer: _selectedCustomer,
      storeId: widget.storeId,
      posTerminalId: widget.posTerminalId,
      userId: widget.userId,
      tableId: _selectedTable?['id'],
      orderSource: _orderSource,
      activeCartId: _activeCartId,
      appliedCouponCode: _appliedCouponCode,
      appliedDiscountCode: _appliedDiscountCode,
      onBack: () => setState(() => _currentView = _calculatedOrder['order_id'] != null ? 'tables' : 'menu'),
      onOrderCompleted: () {
        _couponController.clear();
        setState(() {
          _cartItems.clear();
          _activeCartId = null;
          _appliedCouponCode = '';
          _appliedDiscountCode = '';
          _couponError = null;
          _activeOrderIdForAddItems = null;
          _activeOrderNumberForAddItems = null;
          _selectedTable = null;
          _calculatedOrder = {
            'subtotal': '0.00',
            'discount_amount': '0.00',
            'discount_label': '',
            'tax_rate': '0',
            'tax_amount': '0.00',
            'total_amount': '0.00',
            'item_count': 0,
          };
          _currentView = 'tables';
        });
        _fetchTables();
        _fetchBills();
        _fetchKdsOrders();
        _fetchDrawerBalance();
      },
    );
  }

  // =========================================================================
  // VIEW 4: KITCHEN DISPLAY SYSTEM (KDS - Decoupled Kitchen Lifecycle)
  // =========================================================================

  String? _nextKdsStatus(String currentStatus) {
    switch (currentStatus.toLowerCase()) {
      case 'pending':
      case 'confirmed':
        return 'preparing';
      case 'preparing':
      case 'in_preparation':
        return 'ready';
      case 'ready':
      case 'ready_to_serve':
        return 'served';
      case 'served':
        return 'completed';
      default:
        return null;
    }
  }

  String _nextKdsActionLabel(String currentStatus) {
    switch (currentStatus.toLowerCase()) {
      case 'pending':
      case 'confirmed':
        return 'Start Preparing';
      case 'preparing':
      case 'in_preparation':
        return 'Mark Ready';
      case 'ready':
      case 'ready_to_serve':
        return 'Deliver (Served)';
      case 'served':
        return 'Complete Order';
      default:
        return 'Completed';
    }
  }

  String _nextKdsReason(String nextStatus) {
    switch (nextStatus) {
      case 'preparing':
        return 'kitchen_started';
      case 'ready':
        return 'food_ready';
      case 'served':
        return 'food_delivered';
      case 'completed':
        return 'order_completed';
      default:
        return 'kds_advance';
    }
  }

  Widget _buildKdsView() {
    String normStatus(Map<String, dynamic> o) {
      final s = (o['status'] ?? 'pending').toString().toLowerCase();
      if (s == 'in_preparation') return 'preparing';
      if (s == 'ready_to_serve') return 'ready';
      return s;
    }

    final pendingCount = _kdsOrders.where((o) => normStatus(o) == 'pending' || normStatus(o) == 'confirmed').length;
    final prepCount = _kdsOrders.where((o) => normStatus(o) == 'preparing').length;
    final readyCount = _kdsOrders.where((o) => normStatus(o) == 'ready').length;
    final servedCount = _kdsOrders.where((o) => normStatus(o) == 'served').length;
    final completedCount = _kdsOrders.where((o) => normStatus(o) == 'completed').length;

    final filteredOrders = _kdsOrders.where((kds) {
      final s = normStatus(kds);
      if (_kdsFilter == 'Pending') return s == 'pending' || s == 'confirmed';
      if (_kdsFilter == 'Preparing') return s == 'preparing';
      if (_kdsFilter == 'Ready') return s == 'ready';
      if (_kdsFilter == 'Served') return s == 'served';
      if (_kdsFilter == 'Completed') return s == 'completed';
      return true;
    }).toList();

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _buildFilterPill('All', _kdsFilter == 'All', _kdsOrders.length, () => setState(() => _kdsFilter = 'All')),
                      const SizedBox(width: 8),
                      _buildFilterPill('Pending', _kdsFilter == 'Pending', pendingCount, () => setState(() => _kdsFilter = 'Pending'), color: amberOrange),
                      const SizedBox(width: 8),
                      _buildFilterPill('Preparing', _kdsFilter == 'Preparing', prepCount, () => setState(() => _kdsFilter = 'Preparing'), color: primarySky),
                      const SizedBox(width: 8),
                      _buildFilterPill('Ready', _kdsFilter == 'Ready', readyCount, () => setState(() => _kdsFilter = 'Ready'), color: indigoAccent),
                      const SizedBox(width: 8),
                      _buildFilterPill('Served', _kdsFilter == 'Served', servedCount, () => setState(() => _kdsFilter = 'Served'), color: primaryTeal),
                      const SizedBox(width: 8),
                      _buildFilterPill('Completed', _kdsFilter == 'Completed', completedCount, () => setState(() => _kdsFilter = 'Completed'), color: emeraldGreen),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 6),
              IconButton(
                icon: const Icon(Icons.refresh_rounded, color: textMain, size: 20),
                tooltip: 'Refresh KDS',
                onPressed: _fetchKdsOrders,
              ),
            ],
          ),
          const SizedBox(height: 12),

          Expanded(
            child: _isLoadingKds
                ? const Center(child: CircularProgressIndicator(color: darkPill))
                : filteredOrders.isEmpty
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.kitchen_rounded, size: 48, color: Color(0xFFCBD5E1)),
                            const SizedBox(height: 12),
                            Text(
                              _kdsFilter == 'All' ? 'No kitchen orders yet.' : 'No $_kdsFilter orders.',
                              style: GoogleFonts.inter(color: textMuted, fontWeight: FontWeight.w600, fontSize: 14),
                            ),
                          ],
                        ),
                      )
                    : LayoutBuilder(
                        builder: (ctx, constraints) {
                          int crossAxisCount = 1;
                          double childAspectRatio = 0.96;
                          if (constraints.maxWidth > 1050) {
                            crossAxisCount = 3;
                            childAspectRatio = 0.92;
                          } else if (constraints.maxWidth > 620) {
                            crossAxisCount = 2;
                            childAspectRatio = 0.95;
                          } else {
                            crossAxisCount = 1;
                            childAspectRatio = 1.02;
                          }

                          return GridView.builder(
                            itemCount: filteredOrders.length,
                            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                              crossAxisCount: crossAxisCount,
                              crossAxisSpacing: 12,
                              mainAxisSpacing: 12,
                              childAspectRatio: childAspectRatio,
                            ),
                            itemBuilder: (ctx, idx) {
                              final kds = filteredOrders[idx];
                              final orderNum = kds['order_number']?.toString() ?? '';
                              final items = (kds['items'] as List? ?? []);
                              final rawStatus = normStatus(kds);
                              final payStatus = (kds['payment_status'] ?? 'unpaid').toString().toLowerCase();
                              final isPaid = payStatus == 'paid';
                              final orderId = (kds['order_id'] ?? kds['id'] as num?)?.toInt();
                              final isTakeaway = kds['order_source'] == 'takeaway' || kds['order_type'] == 'takeaway';
                              final tableNum = kds['table_number']?.toString();
                              final nextStatus = _nextKdsStatus(rawStatus);

                              final statusColor = _kitchenStatusColor(rawStatus);
                              final statusBgColor = _kitchenStatusBg(rawStatus);
                              final statusLabel = _formatKitchenStatusLabel(rawStatus);

                              String elapsed = '';
                              if (kds['ordered_at'] != null) {
                                try {
                                  final dt = DateTime.parse(kds['ordered_at'].toString());
                                  final diff = DateTime.now().difference(dt);
                                  elapsed = diff.inMinutes < 60
                                      ? '${diff.inMinutes}m ago'
                                      : '${diff.inHours}h ${diff.inMinutes % 60}m ago';
                                } catch (_) {}
                              }

                              return Container(
                                decoration: BoxDecoration(
                                  color: cardBg,
                                  borderRadius: BorderRadius.circular(16),
                                  border: Border.all(color: borderSubtle),
                                  boxShadow: const [
                                    BoxShadow(color: Color(0x06000000), blurRadius: 8, offset: Offset(0, 2)),
                                  ],
                                ),
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    // Header: Order Number + Kitchen Status + Payment Status (Decoupled!)
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Expanded(
                                          child: Text(
                                            orderNum,
                                            style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 13.5, color: textMain),
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                        const SizedBox(width: 6),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                                          decoration: BoxDecoration(color: statusBgColor, borderRadius: BorderRadius.circular(6)),
                                          child: Text(
                                            statusLabel,
                                            style: GoogleFonts.inter(fontSize: 9, fontWeight: FontWeight.w800, color: statusColor),
                                          ),
                                        ),
                                        const SizedBox(width: 4),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                                          decoration: BoxDecoration(color: isPaid ? emeraldBg : amberBg, borderRadius: BorderRadius.circular(6)),
                                          child: Text(
                                            isPaid ? 'PAID' : 'UNPAID',
                                            style: GoogleFonts.inter(fontSize: 9, fontWeight: FontWeight.w800, color: isPaid ? emeraldGreen : amberOrange),
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 4),
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Text(
                                          tableNum != null && tableNum.isNotEmpty ? 'Table $tableNum' : (isTakeaway ? 'Takeaway' : 'Counter'),
                                          style: GoogleFonts.inter(fontSize: 11, color: textMuted, fontWeight: FontWeight.w600),
                                        ),
                                        if (elapsed.isNotEmpty)
                                          Text(elapsed, style: GoogleFonts.inter(fontSize: 10.5, color: textMuted)),
                                      ],
                                    ),
                                    const Divider(height: 14, color: borderSubtle),

                                    // Items List (including Combos, Modifiers & Kitchen Notes)
                                    Expanded(
                                      child: items.isEmpty
                                          ? Center(child: Text('No items listed', style: GoogleFonts.inter(fontSize: 11, color: textMuted)))
                                          : ListView.builder(
                                              physics: const ClampingScrollPhysics(),
                                              itemCount: items.length,
                                              itemBuilder: (iCtx, iIdx) {
                                                final itm = items[iIdx] as Map;
                                                final q = (itm['quantity'] as num?)?.toInt() ?? 1;
                                                final name = (itm['menu_item_name'] ?? itm['name'] ?? itm['item_name'] ?? 'Item').toString();
                                                final combos = (itm['combo_components_snapshot'] as List? ?? []);
                                                final mods = (itm['modifiers_snapshot'] as List? ?? []);
                                                final note = (itm['notes'] ?? '').toString();
                                                return Padding(
                                                  padding: const EdgeInsets.only(bottom: 6),
                                                  child: Column(
                                                    crossAxisAlignment: CrossAxisAlignment.start,
                                                    children: [
                                                      Row(
                                                        children: [
                                                          Container(
                                                            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                                                            decoration: BoxDecoration(color: darkPill, borderRadius: BorderRadius.circular(4)),
                                                            child: Text('${q}x', style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.bold, color: Colors.white)),
                                                          ),
                                                          const SizedBox(width: 6),
                                                          Expanded(
                                                            child: Text(
                                                              name,
                                                              style: GoogleFonts.inter(fontSize: 11.5, color: textMain, fontWeight: FontWeight.w700),
                                                              overflow: TextOverflow.ellipsis,
                                                            ),
                                                          ),
                                                        ],
                                                      ),
                                                      if (combos.isNotEmpty)
                                                        Padding(
                                                          padding: const EdgeInsets.only(left: 26, top: 2),
                                                          child: Text(
                                                            combos.map((c) => '${c['component_name'] ?? ''}').join(' • '),
                                                            style: GoogleFonts.inter(fontSize: 10, color: indigoAccent, fontWeight: FontWeight.w600),
                                                          ),
                                                        ),
                                                      if (mods.isNotEmpty)
                                                        Padding(
                                                          padding: const EdgeInsets.only(left: 26, top: 1),
                                                          child: Text(
                                                            mods.map((m) => '+ ${m['modifier_name'] ?? m['name'] ?? ''}').join(', '),
                                                            style: GoogleFonts.inter(fontSize: 10, color: amberOrange, fontWeight: FontWeight.w600),
                                                          ),
                                                        ),
                                                      if (note.isNotEmpty)
                                                        Padding(
                                                          padding: const EdgeInsets.only(left: 26, top: 1),
                                                          child: Text(
                                                            'Note: $note',
                                                            style: GoogleFonts.inter(fontSize: 10, color: textMuted, fontStyle: FontStyle.italic),
                                                          ),
                                                        ),
                                                    ],
                                                  ),
                                                );
                                              },
                                            ),
                                    ),

                                    const SizedBox(height: 8),

                                    // KDS Advance Action Button (Message #2: preparing -> ready -> served -> completed) + optional Pay Bill
                                    Row(
                                      children: [
                                        if (nextStatus != null)
                                          Expanded(
                                            flex: 3,
                                            child: ElevatedButton.icon(
                                              style: ElevatedButton.styleFrom(
                                                backgroundColor: _kitchenStatusColor(nextStatus),
                                                foregroundColor: Colors.white,
                                                padding: const EdgeInsets.symmetric(vertical: 9),
                                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(9)),
                                                elevation: 0,
                                              ),
                                              icon: const Icon(Icons.fast_forward_rounded, size: 14),
                                              label: Text(
                                                _nextKdsActionLabel(rawStatus),
                                                style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.bold),
                                              ),
                                              onPressed: orderId == null
                                                  ? null
                                                  : () => _updateKdsOrderStatus(
                                                        orderId,
                                                        nextStatus,
                                                        orderNum,
                                                        reason: _nextKdsReason(nextStatus),
                                                        notes: tableNum != null ? 'Delivered/Updated for Table $tableNum' : 'KDS advance to $nextStatus',
                                                      ),
                                            ),
                                          )
                                        else
                                          Expanded(
                                            flex: 3,
                                            child: Container(
                                              padding: const EdgeInsets.symmetric(vertical: 9),
                                              alignment: Alignment.center,
                                              decoration: BoxDecoration(color: emeraldBg, borderRadius: BorderRadius.circular(9)),
                                              child: Text('KITCHEN COMPLETE', style: GoogleFonts.inter(fontSize: 10.5, fontWeight: FontWeight.w800, color: emeraldGreen)),
                                            ),
                                          ),
                                        if (!isPaid && orderId != null) ...[
                                          const SizedBox(width: 6),
                                          OutlinedButton(
                                            style: OutlinedButton.styleFrom(
                                              foregroundColor: darkPill,
                                              side: const BorderSide(color: borderSubtle),
                                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                                              minimumSize: Size.zero,
                                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(9)),
                                            ),
                                            onPressed: () => _openOrderSettlement(orderId),
                                            child: Text('Pay', style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w800)),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ],
                                ),
                              );
                            },
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }

  // =========================================================================
  // VIEW 5: BILLS HISTORY (Strictly uses payment_status, decoupled from KDS)
  // =========================================================================

  Widget _buildBillsView() {
    bool isBillPaid(Map<String, dynamic> b) {
      final ps = (b['payment_status'] ?? '').toString().toLowerCase();
      if (ps.isNotEmpty) return ps == 'paid';
      return (b['status'] ?? '').toString().toLowerCase() == 'paid';
    }

    final unpaidCount = _bills.where((b) => !isBillPaid(b)).length;
    final paidCount = _bills.where((b) => isBillPaid(b)).length;

    final filteredBills = _bills.where((bill) {
      final paid = isBillPaid(bill);
      if (_billsFilter == 'Unpaid' || _billsFilter == 'Pending') return !paid;
      if (_billsFilter == 'Paid') return paid;
      return true;
    }).toList();

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _buildFilterPill('All', _billsFilter == 'All', _bills.length, () => setState(() => _billsFilter = 'All')),
                      const SizedBox(width: 8),
                      _buildFilterPill('Unpaid', _billsFilter == 'Unpaid' || _billsFilter == 'Pending', unpaidCount, () => setState(() => _billsFilter = 'Unpaid'), color: amberOrange),
                      const SizedBox(width: 8),
                      _buildFilterPill('Paid', _billsFilter == 'Paid', paidCount, () => setState(() => _billsFilter = 'Paid'), color: emeraldGreen),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 6),
              IconButton(
                icon: const Icon(Icons.refresh_rounded, color: textMain, size: 20),
                tooltip: 'Refresh Bills',
                onPressed: _fetchBills,
              ),
            ],
          ),
          const SizedBox(height: 12),

          Expanded(
            child: _isLoadingBills
                ? const Center(child: CircularProgressIndicator(color: darkPill))
                : filteredBills.isEmpty
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.receipt_long_rounded, size: 48, color: Color(0xFFCBD5E1)),
                            const SizedBox(height: 12),
                            Text(
                              _billsFilter == 'All' ? 'No past bills recorded.' : 'No $_billsFilter bills found.',
                              style: GoogleFonts.inter(color: textMuted, fontWeight: FontWeight.w600, fontSize: 14),
                            ),
                          ],
                        ),
                      )
                    : ListView.separated(
                        itemCount: filteredBills.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 8),
                        itemBuilder: (ctx, idx) {
                          final bill = filteredBills[idx];
                          final paid = isBillPaid(bill);
                          final kitchenStatus = (bill['status'] ?? 'pending').toString().toLowerCase();
                          final orderId = (bill['id'] as num?)?.toInt();
                          final orderNum = bill['order_number']?.toString() ?? 'RO-';
                          final tableInfo = bill['table_number'] != null ? 'Table ${bill['table_number']}' : 'Takeaway';
                          final totalAmt = ((bill['total_amount'] as num?)?.toDouble() ?? double.tryParse(bill['total_amount']?.toString() ?? '0') ?? 0.0).toStringAsFixed(2);
                          final coupon = (bill['coupon_code'] ?? '').toString();

                          String orderedAt = bill['ordered_at']?.toString() ?? '';
                          if (orderedAt.contains('T')) {
                            try {
                              final dt = DateTime.parse(orderedAt);
                              orderedAt = '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
                            } catch (_) {}
                          }

                          return InkWell(
                            borderRadius: BorderRadius.circular(12),
                            onTap: orderId == null ? null : () => _showOrderDetailSheet(orderId),
                            child: Container(
                              decoration: BoxDecoration(
                                color: cardBg,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: borderSubtle),
                              ),
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          orderNum,
                                          style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 13, color: textMain),
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          '$tableInfo${orderedAt.isNotEmpty ? " • $orderedAt" : ""}${coupon.isNotEmpty ? " • 🏷 $coupon" : ""}',
                                          style: GoogleFonts.inter(fontSize: 11, color: textMuted),
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                                        decoration: BoxDecoration(
                                          color: _kitchenStatusBg(kitchenStatus),
                                          borderRadius: BorderRadius.circular(6),
                                        ),
                                        child: Text(
                                          _formatKitchenStatusLabel(kitchenStatus),
                                          style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.bold, color: _kitchenStatusColor(kitchenStatus)),
                                        ),
                                      ),
                                      const SizedBox(width: 5),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                                        decoration: BoxDecoration(
                                          color: paid ? emeraldBg : amberBg,
                                          borderRadius: BorderRadius.circular(6),
                                        ),
                                        child: Text(
                                          paid ? 'PAID' : 'UNPAID',
                                          style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.bold, color: paid ? emeraldGreen : amberOrange),
                                        ),
                                      ),
                                      const SizedBox(width: 10),
                                      Text(
                                        'SAR $totalAmt',
                                        style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 13, color: textMain),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }

  /// Displays complete order details, combo snapshots, coupon discounts, kitchen history,
  /// and populated POS transaction lines (Message #1, #2, #3) strictly via offline Go handlers.
  void _showOrderDetailSheet(int orderId) {
    final orderResp = NembusBridge().callHandler(
      handler: 'restaurant',
      action: 'getOrder',
      payload: {'order_id': orderId},
    );
    if (orderResp['success'] != true || orderResp['data'] is! Map) return;

    final data = Map<String, dynamic>.from(orderResp['data'] as Map);
    final order = Map<String, dynamic>.from(data['order'] as Map? ?? {});
    final items = (data['items'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();

    final histResp = NembusBridge().callHandler(
      handler: 'restaurant',
      action: 'getOrderStatusHistory',
      payload: {'order_id': orderId},
    );
    final history = (histResp['success'] == true && histResp['data'] is List)
        ? (histResp['data'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList()
        : <Map<String, dynamic>>[];

    final posTxnId = (order['pos_transaction_id'] as num?)?.toInt();
    List<Map<String, dynamic>> txnFullLines = [];
    if (posTxnId != null && posTxnId > 0) {
      final txnResp = NembusBridge().callHandler(
        handler: 'pos',
        action: 'getTransactionFull',
        payload: {'id': posTxnId},
      );
      if (txnResp['success'] == true && txnResp['data'] is List) {
        txnFullLines = (txnResp['data'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
    }

    final isPaid = (order['payment_status'] ?? 'unpaid').toString().toLowerCase() == 'paid';
    final kitchenStatus = (order['status'] ?? 'pending').toString().toLowerCase();

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        height: MediaQuery.of(context).size.height * 0.82,
        decoration: const BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(bottom: 12),
                decoration: BoxDecoration(color: Colors.grey.shade300, borderRadius: BorderRadius.circular(2)),
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(order['order_number']?.toString() ?? 'Order #$orderId', style: GoogleFonts.inter(fontSize: 17, fontWeight: FontWeight.w800, color: textMain)),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
                            decoration: BoxDecoration(color: _kitchenStatusBg(kitchenStatus), borderRadius: BorderRadius.circular(6)),
                            child: Text(_formatKitchenStatusLabel(kitchenStatus), style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w800, color: _kitchenStatusColor(kitchenStatus))),
                          ),
                          const SizedBox(width: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
                            decoration: BoxDecoration(color: isPaid ? emeraldBg : amberBg, borderRadius: BorderRadius.circular(6)),
                            child: Text(isPaid ? 'PAID' : 'UNPAID', style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w800, color: isPaid ? emeraldGreen : amberOrange)),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.pop(ctx)),
              ],
            ),
            const Divider(height: 20, color: borderSubtle),
            Expanded(
              child: ListView(
                children: [
                  Text('ORDER ITEMS (${items.length})', style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w800, color: textMuted)),
                  const SizedBox(height: 8),
                  ...items.map((it) {
                    final name = (it['menu_item_name'] ?? it['name'] ?? 'Item').toString();
                    final qty = (it['quantity'] as num?)?.toInt() ?? 1;
                    final lineTot = (it['line_total'] as num?)?.toDouble() ?? 0.0;
                    final disc = (it['discount_amount'] as num?)?.toDouble() ?? 0.0;
                    final combos = (it['combo_components_snapshot'] as List? ?? []);
                    final mods = (it['modifiers_snapshot'] as List? ?? []);
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: const Color(0xFFF8FAFC), borderRadius: BorderRadius.circular(10), border: Border.all(color: borderSubtle)),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(child: Text('${qty}x $name', style: GoogleFonts.inter(fontWeight: FontWeight.w700, fontSize: 13, color: textMain))),
                              Text('SAR ${lineTot.toStringAsFixed(2)}', style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 13, color: textMain)),
                            ],
                          ),
                          if (combos.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Text(combos.map((c) => '${c['group_name']}: ${c['component_name']}').join(' • '), style: GoogleFonts.inter(fontSize: 11, color: indigoAccent)),
                            ),
                          if (mods.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 2),
                              child: Text(mods.map((m) => '+ ${m['modifier_name'] ?? m['name']}').join(', '), style: GoogleFonts.inter(fontSize: 11, color: amberOrange)),
                            ),
                          if (disc > 0)
                            Padding(
                              padding: const EdgeInsets.only(top: 2),
                              child: Text('Discount: -SAR ${disc.toStringAsFixed(2)}', style: GoogleFonts.inter(fontSize: 11, color: emeraldGreen, fontWeight: FontWeight.w600)),
                            ),
                        ],
                      ),
                    );
                  }),
                  if (txnFullLines.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Text('POS TRANSACTION #$posTxnId LINES (${txnFullLines.length})', style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w800, color: textMuted)),
                    const SizedBox(height: 6),
                    ...txnFullLines.map((ln) => Padding(
                          padding: const EdgeInsets.only(bottom: 4),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  '#${ln['line_number']} ${ln['product_name']} × ${ln['quantity']}',
                                  style: GoogleFonts.inter(fontSize: 12, color: textMain, fontWeight: FontWeight.w600),
                                ),
                              ),
                              Text('SAR ${((ln['line_total'] as num?)?.toDouble() ?? 0.0).toStringAsFixed(2)}', style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.bold)),
                            ],
                          ),
                        )),
                  ],
                  if (history.isNotEmpty) ...[
                    const SizedBox(height: 14),
                    Text('KITCHEN STATUS HISTORY', style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.w800, color: textMuted)),
                    const SizedBox(height: 6),
                    ...history.map((h) => Padding(
                          padding: const EdgeInsets.only(bottom: 4),
                          child: Text(
                            '• ${h['from_status'] ?? 'new'} → ${h['to_status']}${h['reason'] != null && h['reason'].toString().isNotEmpty ? " (${h['reason']})" : ""}',
                            style: GoogleFonts.inter(fontSize: 11.5, color: textMuted),
                          ),
                        )),
                  ],
                ],
              ),
            ),
            const Divider(height: 16, color: borderSubtle),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('Total', style: GoogleFonts.inter(fontSize: 15, fontWeight: FontWeight.w800, color: textMain)),
                Text('SAR ${((order['total_amount'] as num?)?.toDouble() ?? 0.0).toStringAsFixed(2)}', style: GoogleFonts.inter(fontSize: 17, fontWeight: FontWeight.w900, color: textMain)),
              ],
            ),
            if (!isPaid) ...[
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: darkPill,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  icon: const Icon(Icons.payment_rounded, size: 18),
                  label: const Text('Pay & Settle Order', style: TextStyle(fontWeight: FontWeight.bold)),
                  onPressed: () {
                    Navigator.pop(ctx);
                    _openOrderSettlement(orderId);
                  },
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Displays Cashier Session POS Transactions with populated restaurant line items
  /// via offline Go handler (`pos` / `listTransactionsByCashierSession`, Message #3).
  void _showSessionTransactionsSheet() {
    final sessionId = SingletonClass().activeCashierSessionId ?? 1;
    final cashierId = SingletonClass().activeCashierId ?? 1;
    final resp = NembusBridge().callHandler(
      handler: 'pos',
      action: 'listTransactionsByCashierSession',
      payload: {
        'cashier_id': cashierId,
        'cashier_session_id': sessionId,
        'page': 1,
        'limit': 50,
      },
    );

    final List<Map<String, dynamic>> txns = [];
    if (resp['success'] == true && resp['data'] is Map) {
      final d = Map<String, dynamic>.from(resp['data'] as Map);
      if (d['data'] is List) {
        for (final t in d['data'] as List) {
          txns.add(Map<String, dynamic>.from(t as Map));
        }
      }
    }

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        height: MediaQuery.of(context).size.height * 0.78,
        decoration: const BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(bottom: 12),
                decoration: BoxDecoration(color: Colors.grey.shade300, borderRadius: BorderRadius.circular(2)),
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Session Transactions', style: GoogleFonts.inter(fontSize: 17, fontWeight: FontWeight.w800, color: textMain)),
                    Text('Session #$sessionId • ${txns.length} transaction(s)', style: GoogleFonts.inter(fontSize: 11.5, color: textMuted)),
                  ],
                ),
                IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.pop(ctx)),
              ],
            ),
            const Divider(height: 16, color: borderSubtle),
            Expanded(
              child: txns.isEmpty
                  ? Center(child: Text('No transactions recorded in this session yet.', style: GoogleFonts.inter(color: textMuted)))
                  : ListView.separated(
                      itemCount: txns.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 10),
                      itemBuilder: (tCtx, idx) {
                        final txn = txns[idx];
                        final lines = (txn['lines'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
                        final total = (txn['total_amount'] as num?)?.toDouble() ?? 0.0;
                        return Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(color: const Color(0xFFF8FAFC), borderRadius: BorderRadius.circular(12), border: Border.all(color: borderSubtle)),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Expanded(
                                    child: Text(
                                      txn['transaction_number']?.toString() ?? 'TXN',
                                      style: GoogleFonts.inter(fontWeight: FontWeight.w800, fontSize: 12.5, color: textMain),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  Text('SAR ${total.toStringAsFixed(2)}', style: GoogleFonts.inter(fontWeight: FontWeight.w900, fontSize: 13, color: emeraldGreen)),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${txn['transaction_type'] ?? 'restaurant_sale'} • ${lines.length} line item(s)',
                                style: GoogleFonts.inter(fontSize: 10.5, color: textMuted, fontWeight: FontWeight.w600),
                              ),
                              if (lines.isNotEmpty) ...[
                                const Divider(height: 12, color: borderSubtle),
                                ...lines.map((ln) => Padding(
                                      padding: const EdgeInsets.only(bottom: 3),
                                      child: Row(
                                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                        children: [
                                          Expanded(
                                            child: Text(
                                              '${ln['quantity']}x ${ln['product_name'] ?? 'Item'}',
                                              style: GoogleFonts.inter(fontSize: 11.5, color: textMain, fontWeight: FontWeight.w600),
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                          ),
                                          Text(
                                            'SAR ${((ln['line_total'] as num?)?.toDouble() ?? 0.0).toStringAsFixed(2)}',
                                            style: GoogleFonts.inter(fontSize: 11.5, fontWeight: FontWeight.w700, color: textMain),
                                          ),
                                        ],
                                      ),
                                    )),
                              ],
                            ],
                          ),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildFilterPill(String title, bool isSelected, int count, VoidCallback onTap, {Color? color}) {
    final activeColor = color ?? darkPill;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(
          color: isSelected ? activeColor : const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: isSelected ? activeColor : borderSubtle),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              title,
              style: GoogleFonts.inter(
                fontSize: 11.5,
                fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                color: isSelected ? Colors.white : textMain,
              ),
            ),
            const SizedBox(width: 5),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
              decoration: BoxDecoration(
                color: isSelected ? Colors.white.withValues(alpha: 0.25) : Colors.white,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                '$count',
                style: GoogleFonts.inter(
                  fontSize: 10,
                  fontWeight: FontWeight.bold,
                  color: isSelected ? Colors.white : textMuted,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

}

// =========================================================================
// CHECKOUT SCREEN COMPONENT (Decoupled Settlement & Offline Handler Flow)
// =========================================================================

class _CheckoutScreenWidget extends StatefulWidget {
  final List<Map<String, dynamic>> cartItems;
  final Map<String, dynamic> calculatedOrder;
  final List<Map<String, dynamic>> paymentMethods;
  final Map<String, dynamic> selectedCustomer;
  final int storeId;
  final int posTerminalId;
  final int userId;
  final int? tableId;
  final String orderSource;
  final String? activeCartId;
  final String appliedCouponCode;
  final String appliedDiscountCode;
  final VoidCallback onBack;
  final VoidCallback onOrderCompleted;

  const _CheckoutScreenWidget({
    required this.cartItems,
    required this.calculatedOrder,
    required this.paymentMethods,
    required this.selectedCustomer,
    required this.storeId,
    required this.posTerminalId,
    required this.userId,
    required this.tableId,
    required this.orderSource,
    required this.activeCartId,
    required this.appliedCouponCode,
    required this.appliedDiscountCode,
    required this.onBack,
    required this.onOrderCompleted,
  });

  @override
  State<_CheckoutScreenWidget> createState() => _CheckoutScreenWidgetState();
}

class _CheckoutScreenWidgetState extends State<_CheckoutScreenWidget> {
  late String _selectedMethod;
  String _keypadInput = '0.00';
  bool _isFirstKey = true;
  bool _isProcessing = false;

  @override
  void initState() {
    super.initState();
    if (widget.paymentMethods.isNotEmpty) {
      _selectedMethod = widget.paymentMethods.first['code']?.toString() ??
          widget.paymentMethods.first['name']?.toString() ??
          'Cash';
    } else {
      _selectedMethod = 'Cash';
    }
  }

  double get _totalDue => double.tryParse(widget.calculatedOrder['total_amount']?.toString() ?? '0') ?? 0.0;
  double get _tendered => double.tryParse(_keypadInput) ?? 0.0;
  double get _changeDue => (_tendered - _totalDue) > 0 ? (_tendered - _totalDue) : 0.0;
  double get _shortAmount => (_totalDue - _tendered) > 0 ? (_totalDue - _tendered) : 0.0;

  void _handleKey(String key) {
    setState(() {
      if (key == 'BACK') {
        if (_keypadInput.length <= 1) {
          _keypadInput = '0';
          _isFirstKey = true;
        } else {
          _keypadInput = _keypadInput.substring(0, _keypadInput.length - 1);
        }
        return;
      }

      if (_isFirstKey) {
        if (key == '.') {
          _keypadInput = '0.';
        } else {
          _keypadInput = key;
        }
        _isFirstKey = false;
        return;
      }

      if (key == '.' && _keypadInput.contains('.')) return;
      _keypadInput += key;
    });
  }

  void _setQuickCash(double amount) {
    setState(() {
      _keypadInput = amount.toStringAsFixed(2);
      _isFirstKey = false;
    });
  }

  /// Settles payment strictly through the offline Go bridge handler:
  /// - Existing order -> `settleOrder` (POST /api/restaurant/orders/:id/settle):
  ///   ONLY updates payment_status='paid', amount_paid, change_given, paid_at & creates
  ///   pos_transactions + populated pos_transaction_lines; PRESERVES kitchen order.status!
  /// - New direct cart -> `checkoutCart` (POST /api/restaurant/carts/:id/checkout):
  ///   Creates order with status='pending' and payment_status='paid' + pos_transaction_lines!
  Future<void> _completeOrder() async {
    if (_isProcessing) return;
    setState(() => _isProcessing = true);

    final isCardMethod = _selectedMethod.toLowerCase().contains('card') ||
        _selectedMethod.toLowerCase().contains('credit') ||
        _selectedMethod.toLowerCase().contains('mada') ||
        _selectedMethod.toLowerCase().contains('pos');
    final amountPaid = isCardMethod ? _totalDue : _tendered;

    final subtotal = double.tryParse(widget.calculatedOrder['subtotal']?.toString() ?? '0') ?? 0.0;
    final discount = double.tryParse(widget.calculatedOrder['discount_amount']?.toString() ?? '0') ?? 0.0;
    final tax = double.tryParse(widget.calculatedOrder['tax_amount']?.toString() ?? '0') ?? 0.0;
    final total = double.tryParse(widget.calculatedOrder['total_amount']?.toString() ?? '0') ?? 0.0;
    final existingOrderId = (widget.calculatedOrder['order_id'] as num?)?.toInt();
    final existingOrderNum = widget.calculatedOrder['order_number']?.toString();

    try {
      Map<String, dynamic> resp;
      if (existingOrderId != null) {
        // Message #2: Strictly settle payment without altering kitchen order.status!
        resp = NembusBridge().callHandler(
          handler: 'restaurant',
          action: 'settleOrder',
          payload: {
            'order_id': existingOrderId,
            'payment_method': _selectedMethod.toLowerCase(),
            'amount_paid': amountPaid,
            'cashier_id': SingletonClass().activeCashierId ?? 1,
            'cashier_session_id': SingletonClass().activeCashierSessionId ?? 1,
            'pos_terminal_id': widget.posTerminalId,
          },
        );
      } else {
        // Message #1 + #3: Checkout active restaurant cart with immediate payment
        final cartId = widget.activeCartId ?? widget.calculatedOrder['cart_id']?.toString();
        if (cartId == null || cartId.isEmpty) {
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(backgroundColor: Color(0xFFEF4444), content: Text('No active restaurant cart to checkout.')),
            );
          }
          return;
        }
        resp = NembusBridge().callHandler(
          handler: 'restaurant',
          action: 'checkoutCart',
          payload: {
            'cart_id': cartId,
            'order_number': '',
            'order_source': widget.orderSource == 'dining' ? 'table' : 'takeaway',
            'order_type': widget.orderSource == 'dining' ? 'dine_in' : 'takeaway',
            'table_id': widget.tableId,
            'cashier_id': SingletonClass().activeCashierId ?? 1,
            'cashier_session_id': SingletonClass().activeCashierSessionId ?? 1,
            'customer_id': widget.selectedCustomer['id'],
            'pos_terminal_id': widget.posTerminalId,
            'created_by_user_id': widget.userId,
            'customer_name': widget.selectedCustomer['name'] ?? 'Walk-in Guest',
            'customer_email': widget.selectedCustomer['email'] ?? '',
            'customer_phone': widget.selectedCustomer['phone'] ?? '',
            'delivery_address': {},
            'payment_status': 'paid',
            'payment_method': _selectedMethod.toLowerCase(),
            'amount_paid': amountPaid,
            'coupon_code': widget.appliedCouponCode,
            'discount_code': widget.appliedDiscountCode,
            'notes': 'Paid at checkout via $_selectedMethod',
            'status': 'pending',
            'metadata': {},
          },
        );
      }

      if (resp['success'] != true) {
        final errMsg = resp['error']?.toString() ?? resp['message']?.toString() ?? 'Failed to settle order';
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(backgroundColor: const Color(0xFFEF4444), content: Text(errMsg)),
          );
        }
        return;
      }

      final respData = resp['data'] is Map ? Map<String, dynamic>.from(resp['data'] as Map) : <String, dynamic>{};
      final orderObj = respData['order'] is Map ? Map<String, dynamic>.from(respData['order'] as Map) : <String, dynamic>{};
      final resolvedNum = orderObj['order_number']?.toString() ?? existingOrderNum ?? 'RO';
      final resolvedSub = (orderObj['subtotal'] as num?)?.toDouble() ?? subtotal;
      final resolvedDisc = (orderObj['discount_amount'] as num?)?.toDouble() ?? discount;
      final resolvedTax = (orderObj['tax_amount'] as num?)?.toDouble() ?? tax;
      final resolvedTotal = (orderObj['total_amount'] as num?)?.toDouble() ?? total;
      final resolvedChange = (orderObj['change_given'] as num?)?.toDouble() ?? (_changeDue > 0 ? _changeDue : 0.0);

      // Show ThermalReceiptWidget modal with backend template & ZATCA QR
      ReceiptTemplate? receiptTmpl;
      final effectiveStoreName = SingletonClass().activeStoreName ?? 'Restaurant POS';
      try {
        receiptTmpl = await PosReceiptEngine.fetchReceiptTemplate(
          storeId: widget.storeId,
          salesOrderId: resolvedNum,
          totalAmount: resolvedTotal,
          taxAmount: resolvedTax,
          storeName: effectiveStoreName,
        );
      } catch (tmplErr) {
        developer.log('Template resolution note: $tmplErr', name: 'RestaurantPOS');
      }

      if (mounted) {
        await showDialog(
          context: context,
          barrierDismissible: false,
          builder: (ctx) => Dialog(
            backgroundColor: Colors.transparent,
            insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: ThermalReceiptWidget(
                template: receiptTmpl,
                qrCodeBase64: receiptTmpl?.qrCodeBase64,
                storeName: effectiveStoreName,
                orderNumber: resolvedNum,
                cashierName: SingletonClass().activeCashierCode ?? 'Cashier',
                terminalName: SingletonClass().activeTerminalName ?? 'Main POS',
                customerName: widget.selectedCustomer['name']?.toString() ?? 'Dining Guest',
                paymentMethod: _selectedMethod,
                cartItems: widget.cartItems.isNotEmpty
                    ? widget.cartItems
                    : [
                        {
                          'name': 'Restaurant Order $resolvedNum',
                          'price': resolvedSub,
                          'unit_price': resolvedSub,
                          'quantity': 1,
                        }
                      ],
                subtotal: resolvedSub,
                discount: resolvedDisc,
                taxAmount: resolvedTax,
                totalAmount: resolvedTotal,
                changeDue: resolvedChange,
                onProceedWithoutPrint: () => Navigator.of(ctx).pop(),
                onBack: () => Navigator.of(ctx).pop(),
              ),
            ),
          ),
        );
      }

      widget.onOrderCompleted();
    } catch (e) {
      developer.log('Settlement error: $e', name: 'RestaurantPOS');
    } finally {
      if (mounted) setState(() => _isProcessing = false);
    }
  }

  Widget _buildOrderSummaryCard(
    bool isCompact,
    String subtotal,
    String discountStr,
    String discountLabel,
    String vat,
    String taxRate,
    double totalDue,
  ) {
    final discountVal = double.tryParse(discountStr) ?? 0.0;
    final kitchenStatus = widget.calculatedOrder['kitchen_status']?.toString();

    Widget buildItemRow(Map<String, dynamic> item) {
      final qty = (item['quantity'] as num?)?.toInt() ?? 1;
      final name = (item['menu_item_name'] ?? item['name'] ?? 'Item').toString();
      final lineTotal = (item['line_total'] as num?)?.toDouble() ??
          (((item['unit_price'] as num?)?.toDouble() ?? (item['price'] as num?)?.toDouble() ?? 0.0) * qty);
      final combos = (item['combo_components_snapshot'] ?? item['combo_components']) as List? ?? [];
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  '$name × $qty',
                  style: GoogleFonts.inter(fontSize: 13, color: const Color(0xFF0F172A), fontWeight: FontWeight.w600),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Text('SAR ${lineTotal.toStringAsFixed(2)}', style: GoogleFonts.inter(fontSize: 13, fontWeight: FontWeight.w700, color: const Color(0xFF0F172A))),
            ],
          ),
          if (combos.isNotEmpty)
            Text(
              combos.map((c) => '${c['component_name'] ?? ''}').join(' • '),
              style: GoogleFonts.inter(fontSize: 10.5, color: const Color(0xFF6366F1)),
            ),
        ],
      );
    }

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      padding: EdgeInsets.all(isCompact ? 16 : 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: isCompact ? MainAxisSize.min : MainAxisSize.max,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('CURRENT ORDER', style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.bold, color: const Color(0xFF64748B), letterSpacing: 0.8)),
              if (kitchenStatus != null && kitchenStatus.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(color: const Color(0xFFE0F2FE), borderRadius: BorderRadius.circular(6)),
                  child: Text('KDS: ${kitchenStatus.toUpperCase()}', style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.w800, color: const Color(0xFF0EA5E9))),
                ),
            ],
          ),
          const SizedBox(height: 14),
          if (isCompact)
            ListView.separated(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: widget.cartItems.length,
              separatorBuilder: (_, __) => const SizedBox(height: 8),
              itemBuilder: (ctx, i) => buildItemRow(widget.cartItems[i]),
            )
          else
            Expanded(
              child: ListView.separated(
                itemCount: widget.cartItems.length,
                separatorBuilder: (_, __) => const SizedBox(height: 10),
                itemBuilder: (ctx, i) => buildItemRow(widget.cartItems[i]),
              ),
            ),
          const Divider(color: Color(0xFFE2E8F0)),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Subtotal', style: GoogleFonts.inter(fontSize: 12, color: const Color(0xFF64748B))),
              Text('SAR $subtotal', style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w600, color: const Color(0xFF0F172A))),
            ],
          ),
          if (discountVal > 0) ...[
            const SizedBox(height: 4),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    discountLabel.isNotEmpty ? 'Discount ($discountLabel)' : 'Discount / Promotions',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.inter(fontSize: 12, color: const Color(0xFF10B981), fontWeight: FontWeight.w600),
                  ),
                ),
                const SizedBox(width: 8),
                Text('-SAR $discountStr', style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700, color: const Color(0xFF10B981))),
              ],
            ),
          ],
          const SizedBox(height: 4),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Tax (VAT $taxRate%)', style: GoogleFonts.inter(fontSize: 12, color: const Color(0xFF64748B))),
              Text('SAR $vat', style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w600, color: const Color(0xFF0F172A))),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Total Due', style: GoogleFonts.inter(fontSize: 15, fontWeight: FontWeight.w900, color: const Color(0xFF0F172A))),
              Text('SAR ${totalDue.toStringAsFixed(2)}', style: GoogleFonts.inter(fontSize: 18, fontWeight: FontWeight.w900, color: const Color(0xFF0F172A))),
            ],
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFFF8FAFC),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.star, color: Color(0xFF10B981), size: 14),
                    const SizedBox(width: 4),
                    Text('Loyalty Member', style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.bold, color: const Color(0xFF10B981))),
                  ],
                ),
                const SizedBox(height: 4),
                Text(widget.selectedCustomer['name'] ?? 'Guest (ضيف)', style: GoogleFonts.inter(fontWeight: FontWeight.w700, fontSize: 13, color: const Color(0xFF0F172A))),
                Text('Member #: ${widget.selectedCustomer['code'] ?? '10'}', style: GoogleFonts.inter(fontSize: 10.5, color: const Color(0xFF64748B))),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPaymentKeypadCard(bool isCompact, bool isSufficient, double shortAmount, double changeDue) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      padding: EdgeInsets.all(isCompact ? 16 : 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: isCompact ? MainAxisSize.min : MainAxisSize.max,
        children: [
          Text('SELECT PAYMENT METHOD', style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.bold, color: const Color(0xFF64748B), letterSpacing: 0.8)),
          const SizedBox(height: 12),

          // Method Tabs (Dynamically loaded from store in SQLite)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            physics: const BouncingScrollPhysics(),
            child: Row(
              children: (widget.paymentMethods.isNotEmpty
                      ? widget.paymentMethods
                      : [
                          {'code': 'Cash', 'name': 'Cash', 'icon': Icons.money},
                          {'code': 'Card', 'name': 'Card', 'icon': Icons.credit_card},
                        ])
                  .map((pm) {
                final code = pm['code']?.toString() ?? 'Cash';
                final name = pm['name']?.toString() ?? code;
                final icon = (pm['icon'] is IconData) ? pm['icon'] as IconData : Icons.payment;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: _buildPaymentTab(code, name, icon),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 16),

          // AMOUNT TENDERED Display
          Text('AMOUNT TENDERED', style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.bold, color: const Color(0xFF64748B))),
          const SizedBox(height: 6),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFF10B981), width: 1.5),
            ),
            child: Text(
              'SAR $_keypadInput',
              style: GoogleFonts.inter(fontSize: 22, fontWeight: FontWeight.w900, color: const Color(0xFF0F172A)),
            ),
          ),
          const SizedBox(height: 12),

          // QUICK CASH Pills (SAR 25, 50, 100, 200)
          Text('QUICK CASH', style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.bold, color: const Color(0xFF64748B))),
          const SizedBox(height: 6),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            physics: const BouncingScrollPhysics(),
            child: Row(
              children: [
                _buildQuickCashButton(25.0),
                const SizedBox(width: 8),
                _buildQuickCashButton(50.0),
                const SizedBox(width: 8),
                _buildQuickCashButton(100.0),
                const SizedBox(width: 8),
                _buildQuickCashButton(200.0),
              ],
            ),
          ),
          const SizedBox(height: 16),

          // Numeric Keypad Grid
          SizedBox(
            height: 220,
            child: Column(
              children: [
                Expanded(
                  child: Row(
                    children: [
                      _buildKeypadKey('1'),
                      const SizedBox(width: 8),
                      _buildKeypadKey('2'),
                      const SizedBox(width: 8),
                      _buildKeypadKey('3'),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                Expanded(
                  child: Row(
                    children: [
                      _buildKeypadKey('4'),
                      const SizedBox(width: 8),
                      _buildKeypadKey('5'),
                      const SizedBox(width: 8),
                      _buildKeypadKey('6'),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                Expanded(
                  child: Row(
                    children: [
                      _buildKeypadKey('7'),
                      const SizedBox(width: 8),
                      _buildKeypadKey('8'),
                      const SizedBox(width: 8),
                      _buildKeypadKey('9'),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                Expanded(
                  child: Row(
                    children: [
                      _buildKeypadKey('.'),
                      const SizedBox(width: 8),
                      _buildKeypadKey('0'),
                      const SizedBox(width: 8),
                      _buildKeypadKey('BACK', isAction: true),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),

          // Short / Change & Action Buttons
          if (isCompact) ...[
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: isSufficient ? const Color(0xFFECFDF5) : const Color(0xFFFEF2F2),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: isSufficient ? const Color(0xFF10B981) : const Color(0xFFEF4444)),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    isSufficient ? 'CHANGE DUE' : 'AMOUNT SHORT',
                    style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.bold, color: isSufficient ? const Color(0xFF10B981) : const Color(0xFFEF4444)),
                  ),
                  Text(
                    isSufficient ? 'SAR ${changeDue.toStringAsFixed(2)}' : 'SAR ${shortAmount.toStringAsFixed(2)}',
                    style: GoogleFonts.inter(fontSize: 15, fontWeight: FontWeight.w900, color: isSufficient ? const Color(0xFF10B981) : const Color(0xFFEF4444)),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  flex: 4,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFFF59E0B),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    icon: const Icon(Icons.pause, size: 16),
                    label: const Text('Suspend', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                    onPressed: widget.onBack,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  flex: 6,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: isSufficient ? const Color(0xFF06B6D4) : Colors.grey.shade300,
                      foregroundColor: isSufficient ? Colors.white : Colors.grey.shade500,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    icon: _isProcessing
                        ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                        : const Icon(Icons.check_circle, size: 16),
                    label: const Text('COMPLETE', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                    onPressed: isSufficient && !_isProcessing ? _completeOrder : null,
                  ),
                ),
              ],
            ),
          ] else
            Row(
              children: [
                Expanded(
                  flex: 4,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    decoration: BoxDecoration(
                      color: isSufficient ? const Color(0xFFECFDF5) : const Color(0xFFFEF2F2),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: isSufficient ? const Color(0xFF10B981) : const Color(0xFFEF4444)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          isSufficient ? 'CHANGE DUE' : 'AMOUNT SHORT',
                          style: GoogleFonts.inter(fontSize: 9.5, fontWeight: FontWeight.bold, color: isSufficient ? const Color(0xFF10B981) : const Color(0xFFEF4444)),
                        ),
                        Text(
                          isSufficient ? 'SAR ${changeDue.toStringAsFixed(2)}' : 'SAR ${shortAmount.toStringAsFixed(2)}',
                          style: GoogleFonts.inter(fontSize: 14, fontWeight: FontWeight.w900, color: isSufficient ? const Color(0xFF10B981) : const Color(0xFFEF4444)),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFF59E0B),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                  icon: const Icon(Icons.pause, size: 16),
                  label: const Text('Suspend & Edit', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                  onPressed: widget.onBack,
                ),
                const SizedBox(width: 10),
                Expanded(
                  flex: 5,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: isSufficient ? const Color(0xFF06B6D4) : Colors.grey.shade300,
                      foregroundColor: isSufficient ? Colors.white : Colors.grey.shade500,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    icon: _isProcessing
                        ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                        : const Icon(Icons.check_circle, size: 16),
                    label: const Text('COMPLETE ORDER', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                    onPressed: isSufficient && !_isProcessing ? _completeOrder : null,
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final subtotal = widget.calculatedOrder['subtotal']?.toString() ?? '0.00';
    final discountStr = widget.calculatedOrder['discount_amount']?.toString() ?? '0.00';
    final discountLabel = widget.calculatedOrder['discount_label']?.toString() ?? '';
    final vat = widget.calculatedOrder['tax_amount']?.toString() ?? '0.00';
    final taxRate = widget.calculatedOrder['tax_rate']?.toString() ?? '15.00';
    final totalDue = _totalDue;
    final isCardMethod = _selectedMethod.toLowerCase().contains('card') ||
        _selectedMethod.toLowerCase().contains('credit') ||
        _selectedMethod.toLowerCase().contains('mada') ||
        _selectedMethod.toLowerCase().contains('pos');
    final isSufficient = isCardMethod || _tendered >= totalDue;
    final shortAmount = (totalDue - _tendered) > 0 ? (totalDue - _tendered) : 0.0;
    final changeDue = (_tendered - totalDue) > 0 ? (_tendered - totalDue) : 0.0;

    final screenWidth = MediaQuery.of(context).size.width;
    final isCompact = screenWidth < 800;

    return isCompact
        ? SingleChildScrollView(
            physics: const BouncingScrollPhysics(),
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                _buildOrderSummaryCard(true, subtotal, discountStr, discountLabel, vat, taxRate, totalDue),
                const SizedBox(height: 16),
                _buildPaymentKeypadCard(true, isSufficient, shortAmount, changeDue),
              ],
            ),
          )
        : Padding(
            padding: const EdgeInsets.all(24),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  flex: 4,
                  child: _buildOrderSummaryCard(false, subtotal, discountStr, discountLabel, vat, taxRate, totalDue),
                ),
                const SizedBox(width: 20),
                Expanded(
                  flex: 6,
                  child: _buildPaymentKeypadCard(false, isSufficient, shortAmount, changeDue),
                ),
              ],
            ),
          );
  }

  Widget _buildPaymentTab(String code, String label, IconData icon) {
    final isSel = _selectedMethod.toLowerCase() == code.toLowerCase();
    return InkWell(
      onTap: () {
        setState(() {
          _selectedMethod = code;
          if (code.toLowerCase().contains('card') ||
              code.toLowerCase().contains('credit') ||
              code.toLowerCase().contains('mada') ||
              code.toLowerCase().contains('pos')) {
            _keypadInput = _totalDue.toStringAsFixed(2);
            _isFirstKey = false;
          }
        });
      },
      borderRadius: BorderRadius.circular(10),
      child: Container(
        constraints: const BoxConstraints(minWidth: 85),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(
          color: isSel ? const Color(0xFF0F172A) : const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: isSel ? const Color(0xFF0F172A) : const Color(0xFFE2E8F0)),
        ),
        child: Column(
          children: [
            Icon(icon, color: isSel ? Colors.white : const Color(0xFF0F172A), size: 20),
            const SizedBox(height: 4),
            Text(
              label,
              style: GoogleFonts.inter(
                fontSize: 11,
                fontWeight: FontWeight.bold,
                color: isSel ? Colors.white : const Color(0xFF0F172A),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildQuickCashButton(double amount) {
    return OutlinedButton(
      style: OutlinedButton.styleFrom(
        foregroundColor: const Color(0xFF0F172A),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      ),
      onPressed: () => _setQuickCash(amount),
      child: Text('SAR ${amount.toStringAsFixed(2)}', style: GoogleFonts.inter(fontSize: 11, fontWeight: FontWeight.bold)),
    );
  }

  Widget _buildKeypadKey(String label, {bool isAction = false}) {
    return Expanded(
      child: InkWell(
        onTap: () => _handleKey(label),
        borderRadius: BorderRadius.circular(10),
        child: Container(
          decoration: BoxDecoration(
            color: isAction ? const Color(0xFFFEF2F2) : const Color(0xFFF8FAFC),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: isAction ? const Color(0xFFFCA5A5) : const Color(0xFFE2E8F0)),
          ),
          alignment: Alignment.center,
          child: label == 'BACK'
              ? const Icon(Icons.backspace, color: Color(0xFFEF4444), size: 18)
              : Text(
                  label,
                  style: GoogleFonts.inter(fontSize: 18, fontWeight: FontWeight.w700, color: const Color(0xFF0F172A)),
                ),
        ),
      ),
    );
  }
}
