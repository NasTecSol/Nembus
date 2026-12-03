import 'dart:convert';
import 'dart:developer' as developer;
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../database/db_service.dart';
import '../ffi/nembus_bridge.dart';
import '../singleton/singleton_class.dart';

class CashierSessionScreen extends StatefulWidget {
  final int userId;
  final String username;
  final int? storeId;
  final String? storeName;
  final int? posTerminalId;
  final String? posTerminalName;
  final int initialTabIndex;
  final VoidCallback? onSessionChanged;

  const CashierSessionScreen({
    super.key,
    required this.userId,
    required this.username,
    this.storeId,
    this.storeName,
    this.posTerminalId,
    this.posTerminalName,
    this.initialTabIndex = 0,
    this.onSessionChanged,
  });

  @override
  State<CashierSessionScreen> createState() => _CashierSessionScreenState();
}

class _CashierSessionScreenState extends State<CashierSessionScreen>
    with SingleTickerProviderStateMixin {
  static const _bgColor = Color(0xFF080C15);
  static const _cardBg = Color(0xFF111827);
  static const _cardAlt = Color(0xFF162033);
  static const _surfaceBg = Color(0xFF1E293B);
  static const _primarySky = Color(0xFF38BDF8);
  static const _emerald = Color(0xFF10B981);
  static const _amber = Color(0xFFF59E0B);
  static const _rose = Color(0xFFF43F5E);
  static const _indigo = Color(0xFF818CF8);

  late final TabController _tabController;
  final TextEditingController _searchController = TextEditingController();

  bool _isLoading = true;
  bool _isActionLoading = false;
  String? _errorMessage;
  String _searchQuery = '';
  String _historyStatusFilter = 'all'; // 'all' | 'open' | 'closed'

  Map<String, dynamic>? _activeSession;
  List<Map<String, dynamic>> _openSessions = [];
  List<Map<String, dynamic>> _closedSessions = [];
  List<Map<String, dynamic>> _allSessions = [];
  double _cumulativeSales = 0.0;

  int? _cashierId;
  String? _cashierCode;

  @override
  void initState() {
    super.initState();
    final safeInitial = widget.initialTabIndex.clamp(0, 3);
    _tabController = TabController(
      length: 4,
      vsync: this,
      initialIndex: safeInitial,
    );
    _tabController.addListener(() {
      if (mounted) setState(() {});
    });
    _loadAllSessions();
  }

  @override
  void dispose() {
    _tabController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  int _parseInt(dynamic val) {
    if (val == null) return 0;
    if (val is num) return val.toInt();
    return int.tryParse(val.toString().trim()) ?? 0;
  }

  double _parseDouble(dynamic val) {
    if (val == null) return 0.0;
    if (val is num) return val.toDouble();
    return double.tryParse(val.toString().trim()) ?? 0.0;
  }

  double? _parseNullableDouble(dynamic val) {
    if (val == null) return null;
    if (val is num) return val.toDouble();
    return double.tryParse(val.toString().trim());
  }

  Map<String, dynamic> _parseMeta(dynamic raw) {
    if (raw is Map) return Map<String, dynamic>.from(raw);
    if (raw is String && raw.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map) return Map<String, dynamic>.from(decoded);
      } catch (_) {}
    }
    return {};
  }

  Future<int> _ensureCashierRecord() async {
    if (_cashierId != null && _cashierId! > 0) return _cashierId!;

    final singleton = SingletonClass();
    if (singleton.activeCashierId != null && singleton.activeCashierId! > 0) {
      _cashierId = singleton.activeCashierId;
      _cashierCode = singleton.activeCashierCode ?? 'CASH-${widget.userId}';
      return _cashierId!;
    }

    final db = DatabaseService().database;
    final storeId = widget.storeId ?? singleton.activeStoreId ?? 1;
    final rows = await db.query(
      'cashiers',
      where: 'user_id = ?',
      whereArgs: [widget.userId],
      limit: 1,
    );
    if (rows.isNotEmpty) {
      final cid = _parseInt(rows.first['id']);
      if (cid > 0) {
        _cashierId = cid;
        _cashierCode =
            rows.first['cashier_code']?.toString() ?? 'CASH-${widget.userId}';
        return cid;
      }
    }

    final cashierCode = 'CASH-${widget.userId}';
    final cid = await db.insert('cashiers', {
      'user_id': widget.userId,
      'store_id': storeId,
      'cashier_code': cashierCode,
      'is_active': 1,
      'created_at': DateTime.now().toIso8601String(),
    });
    _cashierId = cid;
    _cashierCode = cashierCode;
    return cid;
  }

  /// Directly queries local SQLite `cashier_sessions` joined with `cashiers`,
  /// `users`, `pos_terminals`, `pos_transactions`, and `pos_payments`.
  Future<List<Map<String, dynamic>>> _querySessionsFromLocalDb() async {
    final db = DatabaseService().database;
    final rows = await db.rawQuery('''
      SELECT
        cs.id,
        cs.cashier_id,
        cs.pos_terminal_id,
        cs.session_number,
        cs.opening_time,
        cs.closing_time,
        cs.opening_balance,
        cs.closing_balance,
        cs.expected_balance,
        cs.variance,
        cs.status,
        cs.metadata,
        cs.created_at,
        cs.updated_at,
        c.cashier_code,
        c.store_id AS cashier_store_id,
        c.user_id,
        u.username,
        u.first_name,
        u.last_name,
        pt.terminal_code,
        pt.terminal_name,
        pt.store_id AS terminal_store_id
      FROM cashier_sessions cs
      LEFT JOIN cashiers c ON c.id = cs.cashier_id
      LEFT JOIN users u ON u.id = c.user_id
      LEFT JOIN pos_terminals pt ON pt.id = cs.pos_terminal_id
      ORDER BY cs.opening_time DESC, cs.id DESC
      LIMIT 300
    ''');

    final result = <Map<String, dynamic>>[];
    for (final r in rows) {
      final id = _parseInt(r['id']);
      final status = (r['status']?.toString().toLowerCase().trim() ?? 'open');
      final openBal = _parseDouble(r['opening_balance']);
      final meta = _parseMeta(r['metadata']);

      // Compute live sales metrics from local SQLite pos_transactions & pos_payments
      final txAgg = await db.rawQuery('''
        SELECT
          COUNT(*) AS tx_count,
          COALESCE(SUM(total_amount), 0) AS total_sales,
          COALESCE(SUM(tax_amount), 0) AS total_tax,
          COALESCE(SUM(discount_amount), 0) AS total_discount
        FROM pos_transactions
        WHERE cashier_session_id = ?
          AND LOWER(COALESCE(status, 'completed')) NOT IN ('cancelled', 'voided', 'draft')
      ''', [id]);

      int txCount = 0;
      double totalSales = 0.0;
      double totalTax = 0.0;
      double totalDiscount = 0.0;
      if (txAgg.isNotEmpty) {
        txCount = _parseInt(txAgg.first['tx_count']);
        totalSales = _parseDouble(txAgg.first['total_sales']);
        totalTax = _parseDouble(txAgg.first['total_tax']);
        totalDiscount = _parseDouble(txAgg.first['total_discount']);
      }

      final payRows = await db.rawQuery('''
        SELECT
          LOWER(COALESCE(p.payment_method, 'cash')) AS method,
          COALESCE(SUM(p.amount), 0) AS amt
        FROM pos_payments p
        JOIN pos_transactions t ON t.id = p.transaction_id
        WHERE t.cashier_session_id = ?
          AND LOWER(COALESCE(t.status, 'completed')) NOT IN ('cancelled', 'voided', 'draft')
        GROUP BY LOWER(COALESCE(p.payment_method, 'cash'))
      ''', [id]);

      double cashSales = 0.0;
      double nonCashSales = 0.0;
      final paymentBreakdown = <String, double>{};
      for (final p in payRows) {
        final method = (p['method']?.toString() ?? 'cash').toLowerCase();
        final amt = _parseDouble(p['amt']);
        paymentBreakdown[method] = (paymentBreakdown[method] ?? 0.0) + amt;
        if (method.contains('cash')) {
          cashSales += amt;
        } else {
          nonCashSales += amt;
        }
      }
      if (txCount > 0 && cashSales == 0 && nonCashSales == 0 && totalSales > 0) {
        cashSales = totalSales;
        paymentBreakdown['cash'] = cashSales;
      }

      final storedExpected = _parseNullableDouble(r['expected_balance']);
      final expectedBal = status == 'open'
          ? (openBal + cashSales)
          : (storedExpected ?? (openBal + cashSales));

      final first = (r['first_name']?.toString() ?? '').trim();
      final last = (r['last_name']?.toString() ?? '').trim();
      String cashierName = '$first $last'.trim();
      if (cashierName.isEmpty) {
        cashierName = (r['username']?.toString() ?? '').trim();
      }
      if (cashierName.isEmpty) {
        cashierName = (r['cashier_code']?.toString() ?? '').trim();
      }
      if (cashierName.isEmpty) {
        cashierName = 'Cashier #${_parseInt(r['cashier_id'])}';
      }

      String terminalName = (r['terminal_name']?.toString() ?? '').trim();
      if (terminalName.isEmpty) {
        terminalName = (r['terminal_code']?.toString() ?? '').trim();
      }
      if (terminalName.isEmpty) {
        terminalName = 'Terminal #${_parseInt(r['pos_terminal_id'])}';
      }

      result.add({
        'id': id,
        'cashier_id': _parseInt(r['cashier_id']),
        'pos_terminal_id': _parseInt(r['pos_terminal_id']),
        'store_id': _parseInt(r['cashier_store_id']) > 0
            ? _parseInt(r['cashier_store_id'])
            : _parseInt(r['terminal_store_id']),
        'session_number': r['session_number']?.toString() ?? 'SES-$id',
        'opening_time': r['opening_time']?.toString() ?? '',
        'closing_time': r['closing_time']?.toString(),
        'opening_balance': openBal,
        'closing_balance': _parseNullableDouble(r['closing_balance']),
        'expected_balance': expectedBal,
        'variance': _parseNullableDouble(r['variance']),
        'status': status.isEmpty ? 'open' : status,
        'is_active': status == 'open',
        'cashier_code': r['cashier_code']?.toString() ?? '',
        'cashier_name': cashierName,
        'terminal_code': r['terminal_code']?.toString() ?? '',
        'terminal_name': terminalName,
        'transaction_count': txCount,
        'total_sales': totalSales,
        'cash_sales': cashSales,
        'non_cash_sales': nonCashSales,
        'total_tax': totalTax,
        'total_discount': totalDiscount,
        'payment_breakdown': paymentBreakdown,
        'closing_note':
            (meta['closing_note'] ?? meta['notes'] ?? '').toString(),
        'metadata': meta,
      });
    }
    return result;
  }

  /// Loads itemized POS transactions for a session directly from local SQLite
  /// when needed as fallback.
  Future<List<Map<String, dynamic>>> _queryTransactionsFromLocalDb(
    int sessionId,
  ) async {
    final db = DatabaseService().database;
    final txRows = await db.rawQuery('''
      SELECT *
      FROM pos_transactions
      WHERE cashier_session_id = ?
      ORDER BY transaction_date DESC, id DESC
      LIMIT 200
    ''', [sessionId]);

    final out = <Map<String, dynamic>>[];
    for (final tx in txRows) {
      final txMap = Map<String, dynamic>.from(tx);
      final txId = _parseInt(tx['id']);
      final lineRows = await db.rawQuery('''
        SELECT l.*, p.name AS joined_product_name
        FROM pos_transaction_lines l
        LEFT JOIN products p ON p.id = l.product_id
        WHERE l.transaction_id = ?
        ORDER BY COALESCE(l.line_number, l.id) ASC
      ''', [txId]);

      final lines = lineRows.map((ln) {
        final lm = Map<String, dynamic>.from(ln);
        final lMeta = _parseMeta(ln['metadata']);
        lm['metadata'] = lMeta;
        lm['product_name'] = (ln['joined_product_name']?.toString() ?? '')
                .trim()
                .isNotEmpty
            ? ln['joined_product_name'].toString()
            : (lMeta['menu_item_name']?.toString() ??
                lMeta['product_name']?.toString() ??
                'Item');
        return lm;
      }).toList();

      txMap['lines'] = lines;
      out.add(txMap);
    }
    return out;
  }

  Future<void> _loadAllSessions() async {
    if (mounted) {
      setState(() {
        _isLoading = true;
        _errorMessage = null;
      });
    }

    try {
      final cashierId = await _ensureCashierRecord();
      final terminalId =
          widget.posTerminalId ?? SingletonClass().activeTerminalId;

      List<Map<String, dynamic>> allList = [];

      // 1. Primary: Go offline bridge handler (queries local SQLite with business logic)
      try {
        final allResp = NembusBridge().callHandler(
          handler: 'cashier_session',
          action: 'listSessions',
          payload: {
            'status': 'all',
            'limit': 300,
          },
        );
        if (allResp['success'] == true && allResp['data'] is List) {
          allList = (allResp['data'] as List)
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
        }
      } catch (e) {
        developer.log(
          'Go listSessions note (falling back to local SQLite): $e',
          name: 'CashierSessionScreen',
        );
      }

      // 2. Fallback / Local DB guarantee: read directly from local SQLite if Go returned empty
      if (allList.isEmpty) {
        allList = await _querySessionsFromLocalDb();
      }

      final openList = allList
          .where((s) => (s['status']?.toString().toLowerCase() ?? '') == 'open')
          .toList();
      final closedList = allList
          .where(
              (s) => (s['status']?.toString().toLowerCase() ?? '') == 'closed')
          .toList();

      // Determine active session (prefer Go getActiveCashierSession -> Singleton match -> latest open)
      Map<String, dynamic>? activeRec;
      try {
        final activeResp = NembusBridge().callHandler(
          handler: 'cashier_session',
          action: 'getActiveCashierSession',
          payload: {
            'cashier_id': cashierId,
            if (terminalId != null && terminalId > 0)
              'pos_terminal_id': terminalId,
          },
        );
        if (activeResp['success'] == true && activeResp['data'] is Map) {
          activeRec = Map<String, dynamic>.from(activeResp['data'] as Map);
        }
      } catch (_) {}

      if (activeRec == null && openList.isNotEmpty) {
        final singletonSessionId = SingletonClass().activeCashierSessionId;
        if (singletonSessionId != null && singletonSessionId > 0) {
          for (final s in openList) {
            if (_parseInt(s['id']) == singletonSessionId) {
              activeRec = s;
              break;
            }
          }
        }
        activeRec ??= openList.first;
      }

      // Sync SingletonClass with the active open session if found
      if (activeRec != null) {
        final activeId = _parseInt(activeRec['id']);
        final activeNum =
            activeRec['session_number']?.toString() ?? 'SES-$activeId';
        if (activeId > 0 &&
            SingletonClass().activeCashierSessionId != activeId) {
          final openedAt =
              DateTime.tryParse(activeRec['opening_time']?.toString() ?? '') ??
                  DateTime.now();
          await SingletonClass().startCashierSession(
            sessionId: activeId,
            sessionNumber: activeNum,
            cashierId: _parseInt(activeRec['cashier_id']) > 0
                ? _parseInt(activeRec['cashier_id'])
                : cashierId,
            cashierCode: activeRec['cashier_code']?.toString() ?? _cashierCode,
            openedAt: openedAt,
          );
          widget.onSessionChanged?.call();
        }
      }

      double totalSalesAll = 0.0;
      for (final s in allList) {
        totalSalesAll += _parseDouble(s['total_sales']);
      }

      if (mounted) {
        setState(() {
          _activeSession = activeRec;
          _openSessions = openList;
          _closedSessions = closedList;
          _allSessions = allList;
          _cumulativeSales = totalSalesAll;
          _isLoading = false;
        });
      }
    } catch (e, st) {
      developer.log(
        'Error loading cashier sessions: $e\n$st',
        name: 'CashierSessionScreen',
      );
      if (mounted) {
        setState(() {
          _errorMessage = 'Failed to load cashier sessions: $e';
          _isLoading = false;
        });
      }
    }
  }

  Future<void> _startNewSession(double openingBalance, String note) async {
    if (_isActionLoading) return;
    setState(() => _isActionLoading = true);

    try {
      final cashierId = await _ensureCashierRecord();
      final posTerminalId =
          widget.posTerminalId ?? SingletonClass().activeTerminalId ?? 1;
      String sessionNumber = 'SES-${DateTime.now().millisecondsSinceEpoch}';
      DateTime openedAt = DateTime.now();

      final resp = NembusBridge().callHandler(
        handler: 'cashier_session',
        action: 'openCashierSession',
        payload: {
          'cashier_id': cashierId,
          'pos_terminal_id': posTerminalId,
          'session_number': sessionNumber,
          'opening_balance': openingBalance.toStringAsFixed(2),
          if (note.trim().isNotEmpty) 'opening_note': note.trim(),
        },
      );

      int sessionId = 0;
      if (resp['success'] == true && resp['data'] is Map) {
        final data = Map<String, dynamic>.from(resp['data'] as Map);
        sessionId = _parseInt(data['id']);
        if (data['session_number'] != null &&
            data['session_number'].toString().trim().isNotEmpty) {
          sessionNumber = data['session_number'].toString().trim();
        }
        final parsed = DateTime.tryParse(data['opening_time']?.toString() ?? '');
        if (parsed != null) openedAt = parsed.toLocal();
      }

      // Local SQLite fallback if Go bridge did not return a valid integer id
      if (sessionId <= 0) {
        final db = DatabaseService().database;
        final metaStr = jsonEncode(
          note.trim().isNotEmpty ? {'opening_note': note.trim()} : {},
        );
        sessionId = await db.insert('cashier_sessions', {
          'cashier_id': cashierId,
          'pos_terminal_id': posTerminalId,
          'session_number': sessionNumber,
          'opening_time': openedAt.toIso8601String(),
          'opening_balance': openingBalance,
          'expected_balance': openingBalance,
          'status': 'open',
          'metadata': metaStr,
          'created_at': openedAt.toIso8601String(),
          'updated_at': openedAt.toIso8601String(),
        });
      }

      await SingletonClass().startCashierSession(
        sessionId: sessionId,
        sessionNumber: sessionNumber,
        cashierId: cashierId,
        cashierCode: _cashierCode,
        openedAt: openedAt,
      );
      widget.onSessionChanged?.call();

      if (mounted) {
        setState(() => _isActionLoading = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: _emerald,
            behavior: SnackBarBehavior.floating,
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            content: Text(
              'Session #$sessionNumber opened (Float: SAR ${openingBalance.toStringAsFixed(2)})',
              style: GoogleFonts.inter(
                color: Colors.white,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        );
      }
      await _loadAllSessions();
    } catch (e) {
      developer.log('Start session failed: $e', name: 'CashierSessionScreen');
      if (mounted) {
        setState(() => _isActionLoading = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: _rose,
            content: Text('Failed to start session: $e'),
          ),
        );
      }
    }
  }

  Future<void> _closeSession({
    required int sessionId,
    required String sessionNumber,
    required double closingBalance,
    required double expectedBalance,
    required String closingNote,
  }) async {
    if (_isActionLoading) return;
    setState(() => _isActionLoading = true);

    try {
      final variance = closingBalance - expectedBalance;
      final note = closingNote.trim().isEmpty
          ? 'Closed from Cashier Sessions'
          : closingNote.trim();

      final resp = NembusBridge().callHandler(
        handler: 'cashier_session',
        action: 'closeCashierSession',
        payload: {
          'id': sessionId,
          'closing_balance': closingBalance.toStringAsFixed(2),
          'expected_balance': expectedBalance.toStringAsFixed(2),
          'variance': variance.toStringAsFixed(2),
          'closed_by': widget.userId,
          'closing_note': note,
        },
      );

      // Local SQLite fallback if Go call didn't report success
      if (resp['success'] != true) {
        final db = DatabaseService().database;
        final nowIso = DateTime.now().toIso8601String();
        await db.update(
          'cashier_sessions',
          {
            'closing_time': nowIso,
            'closing_balance': closingBalance,
            'expected_balance': expectedBalance,
            'variance': variance,
            'status': 'closed',
            'metadata': jsonEncode({
              'closing_note': note,
              'closed_by': widget.userId,
            }),
            'updated_at': nowIso,
          },
          where: 'id = ?',
          whereArgs: [sessionId],
        );
      }

      if (SingletonClass().activeCashierSessionId == sessionId) {
        await SingletonClass().closeCashierSession();
      }
      widget.onSessionChanged?.call();

      if (mounted) {
        setState(() => _isActionLoading = false);
        final varText = variance.abs() < 0.01
            ? 'Balanced'
            : '${variance > 0 ? '+' : '-'}SAR ${variance.abs().toStringAsFixed(2)}';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: _emerald,
            behavior: SnackBarBehavior.floating,
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            content: Text(
              'Session $sessionNumber closed • Variance: $varText',
              style: GoogleFonts.inter(
                color: Colors.white,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        );
      }
      await _loadAllSessions();
    } catch (e) {
      developer.log('Close session failed: $e', name: 'CashierSessionScreen');
      if (mounted) {
        setState(() => _isActionLoading = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: _rose,
            content: Text('Failed to close session: $e'),
          ),
        );
      }
    }
  }

  void _showStartSessionDialog() {
    final floatCtrl = TextEditingController(text: '0.00');
    final noteCtrl = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: _cardBg,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: _emerald.withValues(alpha: 0.4)),
        ),
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(9),
              decoration: BoxDecoration(
                color: _emerald.withValues(alpha: 0.16),
                borderRadius: BorderRadius.circular(12),
              ),
              child: const Icon(Icons.play_arrow_rounded, color: _emerald),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                'Open Cashier Session',
                style: GoogleFonts.inter(
                  color: Colors.white,
                  fontWeight: FontWeight.w800,
                  fontSize: 16,
                ),
              ),
            ),
          ],
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Enter your opening drawer cash float. Session will be saved immediately in local DB for offline POS.',
              style: GoogleFonts.inter(color: Colors.white60, fontSize: 12.5),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: floatCtrl,
              keyboardType:
                  const TextInputType.numberWithOptions(decimal: true),
              style: GoogleFonts.inter(
                color: Colors.white,
                fontSize: 17,
                fontWeight: FontWeight.w800,
              ),
              decoration: InputDecoration(
                labelText: 'Opening Cash Float (SAR)',
                labelStyle: GoogleFonts.inter(color: Colors.white60),
                prefixIcon:
                    const Icon(Icons.payments_outlined, color: _emerald),
                filled: true,
                fillColor: _surfaceBg,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: noteCtrl,
              style: GoogleFonts.inter(color: Colors.white, fontSize: 13),
              decoration: InputDecoration(
                labelText: 'Shift Note (optional)',
                labelStyle: GoogleFonts.inter(color: Colors.white60),
                prefixIcon:
                    const Icon(Icons.notes_rounded, color: Colors.white54),
                filled: true,
                fillColor: _surfaceBg,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: Text(
              'Cancel',
              style: GoogleFonts.inter(color: Colors.white60),
            ),
          ),
          ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              backgroundColor: _emerald,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            icon: const Icon(Icons.play_arrow_rounded, size: 18),
            label: Text(
              'Open Shift',
              style: GoogleFonts.inter(fontWeight: FontWeight.w700),
            ),
            onPressed: () {
              final val = double.tryParse(floatCtrl.text.trim()) ?? 0.0;
              final note = noteCtrl.text;
              Navigator.of(ctx).pop();
              _startNewSession(val, note);
            },
          ),
        ],
      ),
    );
  }

  void _showCloseSessionDialog(Map<String, dynamic> session) {
    final sessionId = _parseInt(session['id']);
    final sessionNumber =
        session['session_number']?.toString() ?? 'SES-$sessionId';
    final openingBal = _parseDouble(session['opening_balance']);
    final cashSales = _parseDouble(session['cash_sales']);
    final nonCashSales = _parseDouble(session['non_cash_sales']);
    final expectedBal = _parseDouble(session['expected_balance']);

    final closingCtrl =
        TextEditingController(text: expectedBal.toStringAsFixed(2));
    final noteCtrl = TextEditingController();

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          final actual =
              double.tryParse(closingCtrl.text.trim()) ?? expectedBal;
          final variance = actual - expectedBal;
          final varColor = variance.abs() < 0.01
              ? _emerald
              : (variance > 0 ? _primarySky : _rose);

          return AlertDialog(
            backgroundColor: _cardBg,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(20),
              side: BorderSide(color: _rose.withValues(alpha: 0.4)),
            ),
            title: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(9),
                  decoration: BoxDecoration(
                    color: _rose.withValues(alpha: 0.16),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Icon(Icons.stop_circle_rounded, color: _rose),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Close Cashier Session',
                        style: GoogleFonts.inter(
                          color: Colors.white,
                          fontWeight: FontWeight.w800,
                          fontSize: 15.5,
                        ),
                      ),
                      Text(
                        sessionNumber,
                        style: GoogleFonts.inter(
                          color: Colors.white60,
                          fontSize: 11.5,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: _surfaceBg,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Column(
                      children: [
                        _summaryLine('Opening Float', openingBal),
                        const SizedBox(height: 7),
                        _summaryLine('Cash Sales', cashSales,
                            valueColor: _emerald),
                        const SizedBox(height: 7),
                        _summaryLine('Card / Non-Cash', nonCashSales),
                        const Divider(color: Colors.white12, height: 18),
                        _summaryLine(
                          'Expected Drawer Cash',
                          expectedBal,
                          bold: true,
                          valueColor: _primarySky,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: closingCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    onChanged: (_) => setDialogState(() {}),
                    style: GoogleFonts.inter(
                      color: Colors.white,
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                    ),
                    decoration: InputDecoration(
                      labelText: 'Actual Cash Counted (SAR)',
                      labelStyle: GoogleFonts.inter(color: Colors.white60),
                      prefixIcon: const Icon(
                        Icons.account_balance_wallet_outlined,
                        color: _amber,
                      ),
                      filled: true,
                      fillColor: _surfaceBg,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: BorderSide.none,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: varColor.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(12),
                      border:
                          Border.all(color: varColor.withValues(alpha: 0.4)),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          'Drawer Variance',
                          style: GoogleFonts.inter(
                            color: Colors.white70,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Text(
                          variance.abs() < 0.01
                              ? 'SAR 0.00 (Balanced)'
                              : '${variance > 0 ? '+' : '-'}SAR ${variance.abs().toStringAsFixed(2)}',
                          style: GoogleFonts.inter(
                            color: varColor,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: noteCtrl,
                    style: GoogleFonts.inter(color: Colors.white, fontSize: 13),
                    decoration: InputDecoration(
                      labelText: 'Closing Note (optional)',
                      labelStyle: GoogleFonts.inter(color: Colors.white60),
                      filled: true,
                      fillColor: _surfaceBg,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: BorderSide.none,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(),
                child: Text(
                  'Cancel',
                  style: GoogleFonts.inter(color: Colors.white60),
                ),
              ),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: _rose,
                  foregroundColor: Colors.white,
                  padding:
                      const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                icon: const Icon(Icons.stop_rounded, size: 18),
                label: Text(
                  'Close Shift',
                  style: GoogleFonts.inter(fontWeight: FontWeight.w700),
                ),
                onPressed: () {
                  Navigator.of(ctx).pop();
                  _closeSession(
                    sessionId: sessionId,
                    sessionNumber: sessionNumber,
                    closingBalance: actual,
                    expectedBalance: expectedBal,
                    closingNote: noteCtrl.text,
                  );
                },
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _openSessionDetailSheet(Map<String, dynamic> session) async {
    final sessionId = _parseInt(session['id']);
    Map<String, dynamic> summary = session;
    List<Map<String, dynamic>> txns = [];

    try {
      final resp = NembusBridge().callHandler(
        handler: 'cashier_session',
        action: 'getSessionSummary',
        payload: {'id': sessionId},
      );
      if (resp['success'] == true && resp['data'] is Map) {
        summary = Map<String, dynamic>.from(resp['data'] as Map);
        if (summary['transactions'] is List) {
          txns = (summary['transactions'] as List)
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
        }
      }
    } catch (_) {}

    if (txns.isEmpty) {
      txns = await _queryTransactionsFromLocalDb(sessionId);
    }

    if (!mounted) return;

    final detailSession = summary['session'] is Map
        ? Map<String, dynamic>.from(summary['session'] as Map)
        : session;

    final status =
        (detailSession['status']?.toString().toLowerCase() ?? 'open');
    final isOpen = status == 'open';
    final sessionNumber =
        detailSession['session_number']?.toString() ?? 'SES-$sessionId';
    final openingBal = _parseDouble(detailSession['opening_balance']);
    final expectedBal = _parseDouble(detailSession['expected_balance']);
    final closingBal = _parseNullableDouble(detailSession['closing_balance']);
    final variance = _parseNullableDouble(detailSession['variance']);
    final totalSales = _parseDouble(detailSession['total_sales']);
    final cashSales = _parseDouble(detailSession['cash_sales']);
    final nonCashSales = _parseDouble(detailSession['non_cash_sales']);
    final closingNote = detailSession['closing_note']?.toString() ?? '';

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => DraggableScrollableSheet(
        initialChildSize: 0.8,
        minChildSize: 0.45,
        maxChildSize: 0.94,
        builder: (_, scrollCtrl) => Container(
          decoration: BoxDecoration(
            color: _bgColor,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
            border: Border(
              top: BorderSide(color: Colors.white.withValues(alpha: 0.1)),
            ),
          ),
          child: Column(
            children: [
              const SizedBox(height: 10),
              Container(
                width: 44,
                height: 4,
                decoration: BoxDecoration(
                  color: Colors.white24,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              Padding(
                padding:
                    const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: (isOpen ? _emerald : _primarySky)
                            .withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        isOpen
                            ? Icons.point_of_sale_rounded
                            : Icons.receipt_long_rounded,
                        color: isOpen ? _emerald : _primarySky,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            sessionNumber,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                              fontSize: 16,
                            ),
                          ),
                          Text(
                            '${detailSession['cashier_name'] ?? 'Cashier'} • ${detailSession['terminal_name'] ?? 'POS'}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(
                              color: Colors.white60,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    _statusChip(status),
                  ],
                ),
              ),
              const Divider(color: Colors.white12, height: 1),
              Expanded(
                child: ListView(
                  controller: scrollCtrl,
                  padding: const EdgeInsets.all(16),
                  children: [
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: _cardBg,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(
                          color: Colors.white.withValues(alpha: 0.08),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Shift Reconciliation',
                            style: GoogleFonts.inter(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                              fontSize: 14,
                            ),
                          ),
                          const SizedBox(height: 12),
                          _summaryLine(
                            'Opened At',
                            null,
                            textValue: _formatTimestamp(
                              detailSession['opening_time']?.toString(),
                            ),
                          ),
                          if (!isOpen &&
                              detailSession['closing_time'] != null) ...[
                            const SizedBox(height: 6),
                            _summaryLine(
                              'Closed At',
                              null,
                              textValue: _formatTimestamp(
                                detailSession['closing_time']?.toString(),
                              ),
                            ),
                          ],
                          const SizedBox(height: 6),
                          _summaryLine(
                            'Shift Duration',
                            null,
                            textValue: _formatDuration(
                              detailSession['opening_time']?.toString(),
                              detailSession['closing_time']?.toString(),
                            ),
                          ),
                          const Divider(color: Colors.white12, height: 18),
                          _summaryLine('Opening Float', openingBal),
                          const SizedBox(height: 6),
                          _summaryLine('Cash Sales', cashSales,
                              valueColor: _emerald),
                          const SizedBox(height: 6),
                          _summaryLine('Card / Non-Cash Sales', nonCashSales),
                          const SizedBox(height: 6),
                          _summaryLine('Total Sales', totalSales,
                              bold: true, valueColor: _primarySky),
                          const Divider(color: Colors.white12, height: 18),
                          _summaryLine('Expected Drawer Cash', expectedBal,
                              bold: true),
                          if (closingBal != null) ...[
                            const SizedBox(height: 6),
                            _summaryLine('Closing Cash Counted', closingBal,
                                bold: true),
                          ],
                          if (variance != null) ...[
                            const SizedBox(height: 6),
                            _summaryLine(
                              'Variance',
                              null,
                              bold: true,
                              textValue: variance.abs() < 0.01
                                  ? 'SAR 0.00 (Balanced)'
                                  : '${variance > 0 ? '+' : '-'}SAR ${variance.abs().toStringAsFixed(2)}',
                              valueColor: variance.abs() < 0.01
                                  ? _emerald
                                  : (variance > 0 ? _primarySky : _rose),
                            ),
                          ],
                          if (closingNote.isNotEmpty) ...[
                            const SizedBox(height: 10),
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: _surfaceBg,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Text(
                                'Note: $closingNote',
                                style: GoogleFonts.inter(
                                  color: Colors.white70,
                                  fontSize: 12,
                                  fontStyle: FontStyle.italic,
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    if (isOpen) ...[
                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: _rose,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          icon: const Icon(Icons.stop_circle_outlined),
                          label: Text(
                            'Close This Session',
                            style: GoogleFonts.inter(
                              fontWeight: FontWeight.w700,
                              fontSize: 14,
                            ),
                          ),
                          onPressed: () {
                            Navigator.of(ctx).pop();
                            _showCloseSessionDialog(detailSession);
                          },
                        ),
                      ),
                      const SizedBox(height: 18),
                    ],
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          'Session Transactions',
                          style: GoogleFonts.inter(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                            fontSize: 14.5,
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 9, vertical: 3),
                          decoration: BoxDecoration(
                            color: _primarySky.withValues(alpha: 0.16),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Text(
                            '${txns.length} receipts',
                            style: GoogleFonts.inter(
                              color: _primarySky,
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (txns.isEmpty)
                      Container(
                        padding: const EdgeInsets.all(22),
                        decoration: BoxDecoration(
                          color: _cardBg,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(
                            color: Colors.white.withValues(alpha: 0.06),
                          ),
                        ),
                        child: Column(
                          children: [
                            Icon(Icons.receipt_outlined,
                                size: 34,
                                color: Colors.white.withValues(alpha: 0.25)),
                            const SizedBox(height: 8),
                            Text(
                              'No POS transactions recorded in this session yet.',
                              textAlign: TextAlign.center,
                              style: GoogleFonts.inter(
                                color: Colors.white54,
                                fontSize: 12.5,
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      ...txns.map((tx) {
                        final txNum = tx['transaction_number']?.toString() ??
                            'TXN-${tx['id']}';
                        final txTotal = _parseDouble(tx['total_amount']);
                        final txStatus =
                            tx['status']?.toString() ?? 'completed';
                        final lines = (tx['lines'] is List)
                            ? (tx['lines'] as List)
                                .whereType<Map>()
                                .map((e) => Map<String, dynamic>.from(e))
                                .toList()
                            : <Map<String, dynamic>>[];

                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: _cardBg,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: Colors.white.withValues(alpha: 0.07),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      txNum,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: GoogleFonts.inter(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w700,
                                        fontSize: 13.5,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Text(
                                    'SAR ${txTotal.toStringAsFixed(2)}',
                                    style: GoogleFonts.inter(
                                      color: _emerald,
                                      fontWeight: FontWeight.w800,
                                      fontSize: 13.5,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${tx['transaction_type'] ?? 'sale'} • ${txStatus.toUpperCase()} • ${_formatTimestamp(tx['transaction_date']?.toString())}',
                                style: GoogleFonts.inter(
                                  color: Colors.white54,
                                  fontSize: 11,
                                ),
                              ),
                              if (lines.isNotEmpty) ...[
                                const Divider(
                                    color: Colors.white10, height: 14),
                                ...lines.map((ln) {
                                  final qty = _parseDouble(ln['quantity']);
                                  final lnName = ln['product_name']
                                          ?.toString() ??
                                      (ln['metadata'] is Map
                                          ? (ln['metadata']
                                                  as Map)['menu_item_name']
                                              ?.toString()
                                          : null) ??
                                      'Item';
                                  final lnTotal =
                                      _parseDouble(ln['line_total']);
                                  return Padding(
                                    padding: const EdgeInsets.only(bottom: 4),
                                    child: Row(
                                      children: [
                                        Expanded(
                                          child: Text(
                                            '${qty % 1 == 0 ? qty.toInt() : qty}x $lnName',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: GoogleFonts.inter(
                                              color: Colors.white70,
                                              fontSize: 12,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Text(
                                          'SAR ${lnTotal.toStringAsFixed(2)}',
                                          style: GoogleFonts.inter(
                                            color: Colors.white70,
                                            fontSize: 12,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                      ],
                                    ),
                                  );
                                }),
                              ],
                            ],
                          ),
                        );
                      }),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _summaryLine(
    String label,
    double? amount, {
    String? textValue,
    bool bold = false,
    Color? valueColor,
  }) {
    return Row(
      children: [
        Expanded(
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: GoogleFonts.inter(
              color: bold ? Colors.white : Colors.white70,
              fontSize: 12.5,
              fontWeight: bold ? FontWeight.w700 : FontWeight.w500,
            ),
          ),
        ),
        const SizedBox(width: 8),
        Text(
          textValue ?? 'SAR ${(amount ?? 0).toStringAsFixed(2)}',
          style: GoogleFonts.inter(
            color: valueColor ?? Colors.white,
            fontSize: bold ? 13.5 : 12.5,
            fontWeight: bold ? FontWeight.w800 : FontWeight.w600,
          ),
        ),
      ],
    );
  }

  String _formatTimestamp(String? iso) {
    if (iso == null || iso.trim().isEmpty) return '—';
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return iso;
    final mo = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    final h = dt.hour.toString().padLeft(2, '0');
    final mi = dt.minute.toString().padLeft(2, '0');
    return '${dt.year}-$mo-$d $h:$mi';
  }

  String _formatDuration(String? openIso, String? closeIso) {
    final start = openIso != null ? DateTime.tryParse(openIso) : null;
    if (start == null) return '—';
    final end = (closeIso != null && closeIso.isNotEmpty
            ? DateTime.tryParse(closeIso)
            : null) ??
        DateTime.now().toUtc();
    final diff = end.toUtc().difference(start.toUtc());
    if (diff.isNegative) return '0m';
    final hrs = diff.inHours;
    final mins = diff.inMinutes.remainder(60);
    if (hrs > 0) return '${hrs}h ${mins}m';
    return '${mins}m';
  }

  Widget _statusChip(String status) {
    final isOpen = status.toLowerCase() == 'open';
    final color = isOpen ? _emerald : const Color(0xFF94A3B8);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withValues(alpha: 0.45)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 5),
          Text(
            isOpen ? 'OPEN' : 'CLOSED',
            style: GoogleFonts.inter(
              color: color,
              fontSize: 10,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.5,
            ),
          ),
        ],
      ),
    );
  }

  Widget _overviewStrip() {
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
      color: _bgColor,
      child: Row(
        children: [
          _kpiCard(
            label: 'Open',
            value: '${_openSessions.length}',
            accent: _emerald,
            icon: Icons.play_circle_outline_rounded,
          ),
          const SizedBox(width: 8),
          _kpiCard(
            label: 'Closed',
            value: '${_closedSessions.length}',
            accent: _indigo,
            icon: Icons.check_circle_outline_rounded,
          ),
          const SizedBox(width: 8),
          _kpiCard(
            label: 'History',
            value: '${_allSessions.length}',
            accent: _amber,
            icon: Icons.history_rounded,
          ),
          const SizedBox(width: 8),
          _kpiCard(
            label: 'Total Sales',
            value: 'SAR ${_cumulativeSales.toStringAsFixed(0)}',
            accent: _primarySky,
            icon: Icons.payments_outlined,
          ),
        ],
      ),
    );
  }

  Widget _kpiCard({
    required String label,
    required String value,
    required Color accent,
    required IconData icon,
  }) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        decoration: BoxDecoration(
          color: _cardBg,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: accent.withValues(alpha: 0.24)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(icon, size: 13, color: accent),
                const SizedBox(width: 4),
                Expanded(
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.inter(
                      color: Colors.white54,
                      fontSize: 10,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 5),
            Text(
              value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.inter(
                color: Colors.white,
                fontSize: 13.5,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _segmentedTabBar() {
    final labels = [
      ('Active', _activeSession != null ? 1 : 0, _emerald),
      ('Open', _openSessions.length, _primarySky),
      ('Close', _closedSessions.length, _indigo),
      ('History', _allSessions.length, _amber),
    ];

    return Container(
      margin: const EdgeInsets.fromLTRB(14, 4, 14, 10),
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: _cardBg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
      ),
      child: Row(
        children: List.generate(labels.length, (i) {
          final isSelected = _tabController.index == i;
          final (title, count, color) = labels[i];
          return Expanded(
            child: GestureDetector(
              onTap: () => _tabController.animateTo(i),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 4),
                decoration: BoxDecoration(
                  color: isSelected
                      ? color.withValues(alpha: 0.18)
                      : Colors.transparent,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: isSelected
                        ? color.withValues(alpha: 0.5)
                        : Colors.transparent,
                  ),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Flexible(
                      child: Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.inter(
                          color: isSelected ? color : Colors.white60,
                          fontSize: 12,
                          fontWeight:
                              isSelected ? FontWeight.w800 : FontWeight.w600,
                        ),
                      ),
                    ),
                    const SizedBox(width: 4),
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 5, vertical: 1),
                      decoration: BoxDecoration(
                        color: isSelected
                            ? color.withValues(alpha: 0.25)
                            : Colors.white.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        '$count',
                        style: GoogleFonts.inter(
                          color: isSelected ? color : Colors.white54,
                          fontSize: 9.5,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        }),
      ),
    );
  }

  Widget _metricTile(String label, String value, {Color? color}) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        decoration: BoxDecoration(
          color: _surfaceBg,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.inter(
                color: Colors.white54,
                fontSize: 10.5,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.inter(
                color: color ?? Colors.white,
                fontSize: 13,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildActiveTab() {
    if (_activeSession == null) {
      return RefreshIndicator(
        color: _primarySky,
        onRefresh: _loadAllSessions,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 34),
              decoration: BoxDecoration(
                color: _cardBg,
                borderRadius: BorderRadius.circular(22),
                border: Border.all(color: _amber.withValues(alpha: 0.3)),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: _amber.withValues(alpha: 0.14),
                      shape: BoxShape.circle,
                      border:
                          Border.all(color: _amber.withValues(alpha: 0.35)),
                    ),
                    child: const Icon(
                      Icons.lock_clock_rounded,
                      size: 42,
                      color: _amber,
                    ),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    'No Active Cashier Session',
                    textAlign: TextAlign.center,
                    style: GoogleFonts.inter(
                      color: Colors.white,
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Open a new cashier session to unlock POS checkout, track drawer cash, and record offline sales.',
                    textAlign: TextAlign.center,
                    style: GoogleFonts.inter(
                      color: Colors.white60,
                      fontSize: 13,
                      height: 1.45,
                    ),
                  ),
                  const SizedBox(height: 22),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: _emerald,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                      icon: const Icon(Icons.play_arrow_rounded),
                      label: Text(
                        'Start Cashier Session',
                        style: GoogleFonts.inter(
                          fontWeight: FontWeight.w700,
                          fontSize: 14,
                        ),
                      ),
                      onPressed:
                          _isActionLoading ? null : _showStartSessionDialog,
                    ),
                  ),
                  if (_allSessions.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    TextButton(
                      onPressed: () => _tabController.animateTo(3),
                      child: Text(
                        'View ${_allSessions.length} Past Sessions in History →',
                        style: GoogleFonts.inter(
                          color: _primarySky,
                          fontWeight: FontWeight.w600,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      );
    }

    final s = _activeSession!;
    final sessionNum = s['session_number']?.toString() ?? 'SES-${s['id']}';
    final openingBal = _parseDouble(s['opening_balance']);
    final expectedBal = _parseDouble(s['expected_balance']);
    final cashSales = _parseDouble(s['cash_sales']);
    final nonCashSales = _parseDouble(s['non_cash_sales']);
    final totalSales = _parseDouble(s['total_sales']);
    final txCount = _parseInt(s['transaction_count']);
    final cashRatio =
        totalSales > 0 ? (cashSales / totalSales).clamp(0.0, 1.0) : 0.0;

    return RefreshIndicator(
      color: _primarySky,
      onRefresh: _loadAllSessions,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 4, 14, 24),
        children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              gradient: LinearGradient(
                colors: [
                  _emerald.withValues(alpha: 0.2),
                  _cardAlt,
                  _cardBg,
                ],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(22),
              border: Border.all(color: _emerald.withValues(alpha: 0.45)),
              boxShadow: [
                BoxShadow(
                  color: _emerald.withValues(alpha: 0.1),
                  blurRadius: 18,
                  offset: const Offset(0, 6),
                ),
              ],
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(11),
                      decoration: BoxDecoration(
                        color: _emerald.withValues(alpha: 0.2),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: const Icon(
                        Icons.point_of_sale_rounded,
                        color: _emerald,
                        size: 24,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'ACTIVE SHIFT',
                            style: GoogleFonts.inter(
                              color: const Color(0xFF34D399),
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 1.0,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            sessionNum,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(
                              color: Colors.white,
                              fontSize: 17,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    _statusChip('open'),
                  ],
                ),
                const SizedBox(height: 14),
                // Hero Expected Balance Box
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.28),
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(
                      color: _emerald.withValues(alpha: 0.3),
                    ),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'EXPECTED DRAWER CASH',
                              style: GoogleFonts.inter(
                                color: Colors.white60,
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 0.8,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'SAR ${expectedBal.toStringAsFixed(2)}',
                              style: GoogleFonts.inter(
                                color: const Color(0xFF34D399),
                                fontSize: 24,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: _surfaceBg,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Column(
                          children: [
                            Text(
                              _formatDuration(
                                  s['opening_time']?.toString(), null),
                              style: GoogleFonts.inter(
                                color: Colors.white,
                                fontWeight: FontWeight.w800,
                                fontSize: 13,
                              ),
                            ),
                            Text(
                              'elapsed',
                              style: GoogleFonts.inter(
                                color: Colors.white54,
                                fontSize: 10,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 12,
                  runSpacing: 6,
                  children: [
                    _infoBadge(
                      Icons.person_outline,
                      '${s['cashier_name'] ?? widget.username}',
                    ),
                    _infoBadge(
                      Icons.computer_rounded,
                      '${s['terminal_name'] ?? widget.posTerminalName ?? 'Terminal'}',
                    ),
                    _infoBadge(
                      Icons.schedule_rounded,
                      'Opened ${_formatTimestamp(s['opening_time']?.toString())}',
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    _metricTile(
                      'Opening Float',
                      'SAR ${openingBal.toStringAsFixed(2)}',
                    ),
                    const SizedBox(width: 8),
                    _metricTile(
                      'Total Sales ($txCount)',
                      'SAR ${totalSales.toStringAsFixed(2)}',
                      color: _primarySky,
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    _metricTile(
                      'Cash Sales',
                      'SAR ${cashSales.toStringAsFixed(2)}',
                      color: _emerald,
                    ),
                    const SizedBox(width: 8),
                    _metricTile(
                      'Card / Non-Cash',
                      'SAR ${nonCashSales.toStringAsFixed(2)}',
                      color: _indigo,
                    ),
                  ],
                ),
                if (totalSales > 0) ...[
                  const SizedBox(height: 12),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: SizedBox(
                      height: 7,
                      child: Row(
                        children: [
                          Expanded(
                            flex: (cashRatio * 100).round().clamp(1, 100),
                            child: Container(color: _emerald),
                          ),
                          if (cashRatio < 1.0)
                            Expanded(
                              flex: ((1 - cashRatio) * 100)
                                  .round()
                                  .clamp(1, 100),
                              child: Container(color: _indigo),
                            ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 5),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Cash ${(cashRatio * 100).toStringAsFixed(0)}%',
                        style: GoogleFonts.inter(
                            color: _emerald,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700),
                      ),
                      Text(
                        'Card / Other ${((1 - cashRatio) * 100).toStringAsFixed(0)}%',
                        style: GoogleFonts.inter(
                            color: _indigo,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 18),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: _primarySky,
                          side: BorderSide(
                            color: _primarySky.withValues(alpha: 0.5),
                          ),
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                        icon: const Icon(Icons.receipt_long_rounded, size: 17),
                        label: Text(
                          'Transactions',
                          style: GoogleFonts.inter(fontWeight: FontWeight.w700),
                        ),
                        onPressed: () => _openSessionDetailSheet(s),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: _rose,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                        icon: const Icon(Icons.stop_rounded, size: 17),
                        label: Text(
                          'Close Shift',
                          style: GoogleFonts.inter(fontWeight: FontWeight.w700),
                        ),
                        onPressed: _isActionLoading
                            ? null
                            : () => _showCloseSessionDialog(s),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _infoBadge(IconData icon, String text) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 13.5, color: Colors.white54),
        const SizedBox(width: 5),
        Text(
          text,
          style: GoogleFonts.inter(color: Colors.white70, fontSize: 12),
        ),
      ],
    );
  }

  Widget _buildSessionList(
    List<Map<String, dynamic>> sessions, {
    required String emptyTitle,
    required String emptySubtitle,
    bool showSearchAndFilters = false,
  }) {
    final query = _searchQuery.trim().toLowerCase();
    final filtered = sessions.where((s) {
      if (showSearchAndFilters && _historyStatusFilter != 'all') {
        final st = (s['status']?.toString().toLowerCase() ?? '');
        if (st != _historyStatusFilter) return false;
      }
      if (showSearchAndFilters && query.isNotEmpty) {
        final hay =
            '${s['session_number']} ${s['cashier_name']} ${s['cashier_code']} ${s['terminal_name']} ${s['status']}'
                .toLowerCase();
        return hay.contains(query);
      }
      return true;
    }).toList();

    return Column(
      children: [
        if (showSearchAndFilters)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 4, 14, 8),
            child: Column(
              children: [
                TextField(
                  controller: _searchController,
                  onChanged: (v) => setState(() => _searchQuery = v),
                  style: GoogleFonts.inter(color: Colors.white, fontSize: 13.5),
                  decoration: InputDecoration(
                    hintText: 'Search session #, cashier, terminal...',
                    hintStyle: GoogleFonts.inter(color: Colors.white38),
                    prefixIcon:
                        const Icon(Icons.search_rounded, color: Colors.white54),
                    suffixIcon: _searchQuery.isNotEmpty
                        ? IconButton(
                            icon:
                                const Icon(Icons.close, color: Colors.white54),
                            onPressed: () {
                              _searchController.clear();
                              setState(() => _searchQuery = '');
                            },
                          )
                        : null,
                    filled: true,
                    fillColor: _cardBg,
                    contentPadding: const EdgeInsets.symmetric(
                        horizontal: 14, vertical: 10),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: BorderSide(
                          color: Colors.white.withValues(alpha: 0.08)),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: BorderSide(
                          color: Colors.white.withValues(alpha: 0.08)),
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    _filterPill('All (${_allSessions.length})', 'all'),
                    const SizedBox(width: 8),
                    _filterPill('Open (${_openSessions.length})', 'open'),
                    const SizedBox(width: 8),
                    _filterPill('Closed (${_closedSessions.length})', 'closed'),
                  ],
                ),
              ],
            ),
          ),
        Expanded(
          child: RefreshIndicator(
            color: _primarySky,
            onRefresh: _loadAllSessions,
            child: filtered.isEmpty
                ? ListView(
                    children: [
                      SizedBox(
                        height: MediaQuery.of(context).size.height * 0.4,
                        child: Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  Icons.history_toggle_off_rounded,
                                  size: 46,
                                  color: Colors.white.withValues(alpha: 0.25),
                                ),
                                const SizedBox(height: 12),
                                Text(
                                  emptyTitle,
                                  style: GoogleFonts.inter(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w700,
                                    fontSize: 15.5,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  emptySubtitle,
                                  textAlign: TextAlign.center,
                                  style: GoogleFonts.inter(
                                    color: Colors.white54,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(14, 4, 14, 24),
                    itemCount: filtered.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 12),
                    itemBuilder: (_, idx) => _buildSessionCard(filtered[idx]),
                  ),
          ),
        ),
      ],
    );
  }

  Widget _filterPill(String label, String key) {
    final active = _historyStatusFilter == key;
    return GestureDetector(
      onTap: () => setState(() => _historyStatusFilter = key),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: active ? _primarySky.withValues(alpha: 0.18) : _cardBg,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: active
                ? _primarySky.withValues(alpha: 0.6)
                : Colors.white.withValues(alpha: 0.08),
          ),
        ),
        child: Text(
          label,
          style: GoogleFonts.inter(
            color: active ? _primarySky : Colors.white60,
            fontSize: 11.5,
            fontWeight: active ? FontWeight.w700 : FontWeight.w500,
          ),
        ),
      ),
    );
  }

  Widget _buildSessionCard(Map<String, dynamic> s) {
    final id = _parseInt(s['id']);
    final status = (s['status']?.toString().toLowerCase() ?? 'open');
    final isOpen = status == 'open';
    final isCurrentActive =
        _activeSession != null && _parseInt(_activeSession!['id']) == id;
    final sessionNum = s['session_number']?.toString() ?? 'SES-$id';
    final openingBal = _parseDouble(s['opening_balance']);
    final expectedBal = _parseDouble(s['expected_balance']);
    final closingBal = _parseNullableDouble(s['closing_balance']);
    final variance = _parseNullableDouble(s['variance']);
    final totalSales = _parseDouble(s['total_sales']);
    final txCount = _parseInt(s['transaction_count']);
    final accentColor = isOpen ? _emerald : _indigo;

    return InkWell(
      borderRadius: BorderRadius.circular(18),
      onTap: () => _openSessionDetailSheet(s),
      child: Container(
        decoration: BoxDecoration(
          color: _cardBg,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: isOpen
                ? _emerald.withValues(alpha: 0.4)
                : Colors.white.withValues(alpha: 0.08),
          ),
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(18),
          child: Container(
            decoration: BoxDecoration(
              border: Border(
                left: BorderSide(color: accentColor, width: 4),
              ),
            ),
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  sessionNum,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: GoogleFonts.inter(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w800,
                                    fontSize: 14.5,
                                  ),
                                ),
                              ),
                              if (isCurrentActive) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: _primarySky.withValues(alpha: 0.16),
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Text(
                                    'ACTIVE',
                                    style: GoogleFonts.inter(
                                      color: _primarySky,
                                      fontSize: 9,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          const SizedBox(height: 3),
                          Text(
                            '${s['cashier_name'] ?? 'Cashier'} • ${s['terminal_name'] ?? 'Terminal'}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(
                              color: Colors.white60,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    _statusChip(status),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                     Icon(Icons.access_time_rounded,
                        size: 13, color: Colors.white54),
                    const SizedBox(width: 5),
                    Expanded(
                      child: Text(
                        isOpen
                            ? 'Opened ${_formatTimestamp(s['opening_time']?.toString())} • ${_formatDuration(s['opening_time']?.toString(), null)}'
                            : '${_formatTimestamp(s['opening_time']?.toString())} → ${_formatTimestamp(s['closing_time']?.toString())} (${_formatDuration(s['opening_time']?.toString(), s['closing_time']?.toString())})',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.inter(
                          color: Colors.white54,
                          fontSize: 11,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    _metricTile(
                      'Opening',
                      'SAR ${openingBal.toStringAsFixed(2)}',
                    ),
                    const SizedBox(width: 8),
                    _metricTile(
                      'Sales ($txCount)',
                      'SAR ${totalSales.toStringAsFixed(2)}',
                      color: _primarySky,
                    ),
                    const SizedBox(width: 8),
                    _metricTile(
                      isOpen ? 'Expected' : 'Closing',
                      'SAR ${(isOpen ? expectedBal : (closingBal ?? expectedBal)).toStringAsFixed(2)}',
                      color: isOpen ? _emerald : Colors.white,
                    ),
                  ],
                ),
                if (!isOpen && variance != null) ...[
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Expected: SAR ${expectedBal.toStringAsFixed(2)}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.inter(
                            color: Colors.white54,
                            fontSize: 11.5,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: (variance.abs() < 0.01
                                  ? _emerald
                                  : (variance > 0 ? _primarySky : _rose))
                              .withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          variance.abs() < 0.01
                              ? 'Balanced'
                              : '${variance > 0 ? '+' : '-'}SAR ${variance.abs().toStringAsFixed(2)}',
                          style: GoogleFonts.inter(
                            color: variance.abs() < 0.01
                                ? _emerald
                                : (variance > 0 ? _primarySky : _rose),
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
                if (isOpen) ...[
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      TextButton.icon(
                        onPressed: () => _openSessionDetailSheet(s),
                        icon: const Icon(Icons.visibility_outlined,
                            size: 16, color: _primarySky),
                        label: Text(
                          'Summary',
                          style: GoogleFonts.inter(
                            color: _primarySky,
                            fontWeight: FontWeight.w600,
                            fontSize: 12,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: _rose,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 13,
                            vertical: 8,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        icon: const Icon(Icons.stop_rounded, size: 15),
                        label: Text(
                          'Close Shift',
                          style: GoogleFonts.inter(
                            fontWeight: FontWeight.w700,
                            fontSize: 12,
                          ),
                        ),
                        onPressed: _isActionLoading
                            ? null
                            : () => _showCloseSessionDialog(s),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _bgColor,
      appBar: AppBar(
        backgroundColor: _cardBg,
        foregroundColor: Colors.white,
        elevation: 0,
        titleSpacing: 4,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'POS Cashier Sessions',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.inter(
                fontWeight: FontWeight.w800,
                fontSize: 16,
                color: Colors.white,
              ),
            ),
            Text(
              '${widget.storeName ?? SingletonClass().activeStoreName ?? 'Store'} • Local DB Offline',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.inter(
                fontSize: 11,
                color: Colors.white60,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh from Local DB',
            icon: const Icon(Icons.refresh_rounded, color: _primarySky),
            onPressed: _isLoading ? null : _loadAllSessions,
          ),
          Padding(
            padding: const EdgeInsets.only(right: 10),
            child: TextButton.icon(
              style: TextButton.styleFrom(
                backgroundColor: _emerald.withValues(alpha: 0.16),
                foregroundColor: _emerald,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              icon: const Icon(Icons.add_rounded, size: 17),
              label: Text(
                'Open',
                style: GoogleFonts.inter(
                    fontWeight: FontWeight.w700, fontSize: 12.5),
              ),
              onPressed: _isActionLoading ? null : _showStartSessionDialog,
            ),
          ),
        ],
      ),
      body: _isLoading
          ? const Center(
              child: CircularProgressIndicator(color: _primarySky),
            )
          : _errorMessage != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.error_outline,
                            color: _rose, size: 42),
                        const SizedBox(height: 12),
                        Text(
                          _errorMessage!,
                          textAlign: TextAlign.center,
                          style: GoogleFonts.inter(color: Colors.white70),
                        ),
                        const SizedBox(height: 16),
                        ElevatedButton(
                          onPressed: _loadAllSessions,
                          child: const Text('Retry'),
                        ),
                      ],
                    ),
                  ),
                )
              : Column(
                  children: [
                    _overviewStrip(),
                    _segmentedTabBar(),
                    Expanded(
                      child: TabBarView(
                        controller: _tabController,
                        children: [
                          // Tab 1: Active
                          _buildActiveTab(),
                          // Tab 2: Open
                          _buildSessionList(
                            _openSessions,
                            emptyTitle: 'No Open Sessions',
                            emptySubtitle:
                                'All cashier sessions are currently closed. Tap "Open" to start a new shift.',
                          ),
                          // Tab 3: Close
                          _buildSessionList(
                            _closedSessions,
                            emptyTitle: 'No Closed Sessions Yet',
                            emptySubtitle:
                                'Closed sessions with cash counts and variances from local DB will appear here.',
                          ),
                          // Tab 4: History
                          _buildSessionList(
                            _allSessions,
                            emptyTitle: 'No Session History',
                            emptySubtitle:
                                'Start your first cashier session to track shift history offline.',
                            showSearchAndFilters: true,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
    );
  }
}
