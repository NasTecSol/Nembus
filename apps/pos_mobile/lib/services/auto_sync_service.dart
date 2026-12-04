import 'dart:async';
import 'dart:convert';
import 'dart:developer' as developer;
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../database/db_service.dart';
import '../ffi/nembus_bridge.dart';
import '../singleton/singleton_class.dart';

/// Reactive background service that:
/// 1. Monitors real internet & Cloud Server reachability (`isOnline`).
/// 2. Watches local SQLite `sync_queue` for any local DB mutations (both via immediate
///    `notifyLocalChange()` triggers and periodic lightweight polling).
/// 3. Automatically drains pending local changes to Cloud Server via gRPC whenever
///    internet is connected (and retries automatically the moment connectivity returns).
class AutoSyncService {
  AutoSyncService._internal();

  static final AutoSyncService _instance = AutoSyncService._internal();
  factory AutoSyncService() => _instance;

  /// Whether internet / Cloud Server is currently reachable.
  final ValueNotifier<bool> isOnline = ValueNotifier<bool>(true);

  /// Whether an outbox sync is currently running.
  final ValueNotifier<bool> isSyncing = ValueNotifier<bool>(false);

  /// Live local sync_queue counters for dashboard badges.
  final ValueNotifier<int> pendingCount = ValueNotifier<int>(0);
  final ValueNotifier<int> syncedCount = ValueNotifier<int>(0);
  final ValueNotifier<int> failedCount = ValueNotifier<int>(0);
  final ValueNotifier<String?> lastSyncedAt = ValueNotifier<String?>(null);
  final ValueNotifier<String?> lastError = ValueNotifier<String?>(null);

  Timer? _pollTimer;
  Timer? _debounceTimer;
  bool _started = false;
  bool _connectivityCheckInFlight = false;
  bool _syncInFlight = false;
  bool _rerunRequested = false;

  int _lastSeenMaxQueueId = -1;
  int _consecutiveFailures = 0;
  DateTime? _nextRetryAfter;

  String? _tenantSlugOverride;
  int? _storeIdOverride;

  static final math.Random _random = math.Random.secure();
  static final RegExp _uuidRegex = RegExp(
    r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
  );

  /// Supported entity types accepted by Cloud Server gRPC StreamPush (sync_server.go).
  static const Set<String> supportedSyncEntities = {
    'customers',
    'pos_transactions',
    'pos_transaction_lines',
    'pos_payments',
    'cashier_sessions',
    'sales_returns',
    'sales_return_lines',
    'stock_movements',
    'carts',
    'sales_orders_v2',
    'sales_order_lines_v2',
    'draft_cart_templates',
    'restaurant_orders',
    'restaurant_order_items',
    'kiosk_sessions',
    'stock_counts',
    'stock_count_lines',
    'waste_logs',
  };

  /// Configures the active tenant/store context and starts background monitoring.
  void start({String? tenantSlug, int? storeId}) {
    if (tenantSlug != null && tenantSlug.trim().isNotEmpty) {
      _tenantSlugOverride = tenantSlug.trim();
    }
    if (storeId != null && storeId > 0) {
      _storeIdOverride = storeId;
    }

    // Hook into Go FFI mutations so any Go-side SQLite write immediately schedules an auto-sync
    NembusBridge.onMutatingHandlerCompleted = () {
      notifyLocalChange();
    };

    if (_started) {
      // Already running — immediately check connectivity & queue with updated context
      unawaited(_tick(forceCheck: true));
      return;
    }

    _started = true;
    developer.log('🔄 [AutoSync] Service started', name: 'AutoSyncService');

    // Run an immediate check on startup
    unawaited(_tick(forceCheck: true));

    // Periodic check every 5 seconds for internet status & local DB changes
    _pollTimer?.cancel();
    _pollTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      unawaited(_tick());
    });
  }

  /// Stops periodic monitoring (e.g. on sign-out / factory reset).
  void stop() {
    _pollTimer?.cancel();
    _pollTimer = null;
    _debounceTimer?.cancel();
    _debounceTimer = null;
    _started = false;
    _consecutiveFailures = 0;
    _nextRetryAfter = null;
    developer.log('⏹️ [AutoSync] Service stopped', name: 'AutoSyncService');
  }

  /// Called whenever local SQLite data changes (order, sale, session, customer, stock count).
  /// Debounces rapid multi-row writes (800ms) into a single clean gRPC sync batch.
  void notifyLocalChange() {
    if (!_started) return;
    _consecutiveFailures = 0;
    _nextRetryAfter = null;
    _debounceTimer?.cancel();
    _debounceTimer = Timer(const Duration(milliseconds: 800), () {
      unawaited(_tick(forceSyncIfPending: true));
    });
  }

  /// Call on app lifecycle resume to immediately re-check connectivity and drain pending items.
  void onAppResumed() {
    if (!_started) return;
    _consecutiveFailures = 0;
    _nextRetryAfter = null;
    unawaited(_tick(forceCheck: true, forceSyncIfPending: true));
  }

  String _effectiveTenantSlug() {
    final override = _tenantSlugOverride;
    if (override != null && override.isNotEmpty) return override;
    final active = SingletonClass().activeTenantSlug;
    if (active != null && active.isNotEmpty) return active;
    return '';
  }

  int _effectiveStoreId() {
    return _storeIdOverride ?? SingletonClass().activeStoreId ?? 1;
  }

  /// Checks real internet & cloud server connectivity via TCP socket + DNS lookup.
  Future<bool> checkInternetConnected() async {
    if (_connectivityCheckInFlight) return isOnline.value;
    _connectivityCheckInFlight = true;
    try {
      final uri = Uri.tryParse(SingletonClass().baseURL);
      final host = (uri != null && uri.host.isNotEmpty)
          ? uri.host
          : 'nembus.nashrms.com';
      final port = (uri != null && uri.hasPort)
          ? uri.port
          : ((uri?.scheme == 'http') ? 80 : 443);

      // Fast real TCP reachability check against the Cloud Server (3s timeout)
      try {
        final socket = await Socket.connect(
          host,
          port,
          timeout: const Duration(seconds: 3),
        );
        socket.destroy();
        _updateOnlineState(true);
        return true;
      } catch (_) {
        // Fallback: try gRPC port directly in case HTTPS port had transient reset
        try {
          final grpcParts = SingletonClass().grpcAddress.split(':');
          final gHost = grpcParts.isNotEmpty ? grpcParts.first : host;
          final gPort = grpcParts.length > 1 ? (int.tryParse(grpcParts[1]) ?? 50051) : 50051;
          final socket = await Socket.connect(
            gHost,
            gPort,
            timeout: const Duration(seconds: 3),
          );
          socket.destroy();
          _updateOnlineState(true);
          return true;
        } catch (_) {
          _updateOnlineState(false);
          return false;
        }
      }
    } finally {
      _connectivityCheckInFlight = false;
    }
  }

  void _updateOnlineState(bool online) {
    final wasOffline = !isOnline.value;
    if (isOnline.value != online) {
      isOnline.value = online;
      developer.log(
        online
            ? '🌐 [AutoSync] Internet connected — Cloud Server reachable'
            : '📴 [AutoSync] No internet connection — Offline mode active',
        name: 'AutoSyncService',
      );
    }
    if (wasOffline && online) {
      // Connectivity just came back! Reset backoff so queued offline records sync immediately.
      _consecutiveFailures = 0;
      _nextRetryAfter = null;
    }
  }

  /// Refreshes local SQLite sync_queue counts and detects new rows.
  Future<({int pending, int failed, int synced, int maxId})> refreshQueueStatus() async {
    if (!DatabaseService().isOpen) {
      return (pending: 0, failed: 0, synced: 0, maxId: _lastSeenMaxQueueId);
    }
    try {
      final db = DatabaseService().database;
      final rows = await db.rawQuery('''
        SELECT
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_cnt,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_cnt,
          SUM(CASE WHEN status = 'synced' THEN 1 ELSE 0 END) AS synced_cnt,
          MAX(CASE WHEN status = 'synced' THEN synced_at ELSE NULL END) AS last_synced,
          COALESCE(MAX(id), 0) AS max_id
        FROM sync_queue;
      ''');

      if (rows.isEmpty) {
        return (pending: 0, failed: 0, synced: 0, maxId: _lastSeenMaxQueueId);
      }

      final r = rows.first;
      final p = (r['pending_cnt'] as num?)?.toInt() ?? 0;
      final f = (r['failed_cnt'] as num?)?.toInt() ?? 0;
      final s = (r['synced_cnt'] as num?)?.toInt() ?? 0;
      final maxId = (r['max_id'] as num?)?.toInt() ?? 0;
      final lastAt = r['last_synced']?.toString();

      pendingCount.value = p;
      failedCount.value = f;
      syncedCount.value = s;
      if (lastAt != null && lastAt.isNotEmpty) {
        lastSyncedAt.value = lastAt;
      }

      return (pending: p, failed: f, synced: s, maxId: maxId);
    } catch (_) {
      return (
        pending: pendingCount.value,
        failed: failedCount.value,
        synced: syncedCount.value,
        maxId: _lastSeenMaxQueueId,
      );
    }
  }

  Future<void> _tick({bool forceCheck = false, bool forceSyncIfPending = false}) async {
    if (!DatabaseService().isOpen) return;

    final wasOffline = !isOnline.value;
    final online = await checkInternetConnected();
    final stats = await refreshQueueStatus();

    final hasNewRows = stats.maxId > _lastSeenMaxQueueId && _lastSeenMaxQueueId != -1;
    _lastSeenMaxQueueId = stats.maxId;

    final hasUnsynced = stats.pending > 0 || stats.failed > 0;
    if (!online || !hasUnsynced) {
      return;
    }

    // If new local DB rows arrived, or we just reconnected, or caller requested sync -> sync immediately
    final justReconnected = wasOffline && online;
    if (!justReconnected && !hasNewRows && !forceSyncIfPending && !forceCheck) {
      if (_nextRetryAfter != null && DateTime.now().isBefore(_nextRetryAfter!)) {
        return;
      }
    }

    await syncNow(force: false);
  }

  String _generateUuidV4() {
    final bytes = List<int>.generate(16, (_) => _random.nextInt(256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20, 32)}';
  }

  /// Sanitizes local SQLite records and sync_queue before gRPC StreamPush:
  /// 1. Repairs non-UUID sales_order_lines_v2 IDs.
  /// 2. Syncs offline-registered customers via HTTP REST API and persists their real Cloud UUID.
  /// 3. Marks unsupported entity types as 'synced' so gRPC StreamPush skips them cleanly.
  Future<void> prepareAndSanitizeOutboxQueue({String? tenantSlug}) async {
    if (!DatabaseService().isOpen) return;
    try {
      final db = DatabaseService().database;

      await db.execute('''
        CREATE TABLE IF NOT EXISTS sync_uuid_map (
          entity_type TEXT NOT NULL,
          local_id    TEXT NOT NULL,
          cloud_uuid  TEXT NOT NULL,
          created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (entity_type, local_id)
        );
      ''');

      // 1. Repair sales_order_lines_v2 IDs that are not valid UUIDs
      final nonUuidLines = await db.query('sales_order_lines_v2');
      for (final line in nonUuidLines) {
        final curId = line['id']?.toString() ?? '';
        if (!_uuidRegex.hasMatch(curId)) {
          final newId = _generateUuidV4();
          await db.update(
            'sales_order_lines_v2',
            {'id': newId},
            where: 'id = ?',
            whereArgs: [curId],
          );
          final sqItems = await db.query(
            'sync_queue',
            where: "entity_type = 'sales_order_lines_v2' AND (entity_id = ? OR payload LIKE ?)",
            whereArgs: [curId, '%$curId%'],
          );
          for (final sq in sqItems) {
            try {
              final payloadMap = jsonDecode(sq['payload'] as String) as Map<String, dynamic>;
              payloadMap['id'] = newId;
              await db.update(
                'sync_queue',
                {
                  'entity_id': newId,
                  'payload': jsonEncode(payloadMap),
                  'status': 'pending',
                  'last_error': null,
                  'retry_count': 0,
                },
                where: 'id = ?',
                whereArgs: [sq['id']],
              );
            } catch (_) {}
          }
        }
      }

      final sqLineRows = await db.query(
        'sync_queue',
        where: "entity_type = 'sales_order_lines_v2' AND status IN ('pending', 'failed')",
      );
      for (final sq in sqLineRows) {
        try {
          final payloadMap = jsonDecode(sq['payload'] as String) as Map<String, dynamic>;
          final lineId = payloadMap['id']?.toString() ?? '';
          if (!_uuidRegex.hasMatch(lineId)) {
            final newId = _generateUuidV4();
            payloadMap['id'] = newId;
            await db.update(
              'sync_queue',
              {
                'entity_id': newId,
                'payload': jsonEncode(payloadMap),
                'status': 'pending',
                'last_error': null,
                'retry_count': 0,
              },
              where: 'id = ?',
              whereArgs: [sq['id']],
            );
            await db.update(
              'sales_order_lines_v2',
              {'id': newId},
              where: 'id = ?',
              whereArgs: [lineId],
            );
          }
        } catch (_) {}
      }

      // 2. Push any offline-created customers via HTTP REST API and save their real Cloud UUID
      final pendingCusts = await db.query(
        'sync_queue',
        where: "entity_type = 'customers' AND status IN ('pending', 'failed')",
      );
      if (pendingCusts.isNotEmpty) {
        final effectiveSlug = (tenantSlug != null && tenantSlug.isNotEmpty)
            ? tenantSlug
            : (_effectiveTenantSlug().isNotEmpty ? _effectiveTenantSlug() : 'qitaf');
        final baseUrl = SingletonClass().baseURL;
        final authToken = SingletonClass().authToken;

        for (final cItem in pendingCusts) {
          bool syncedViaHttp = false;
          String? cloudUuid;
          final localEntityId = cItem['entity_id']?.toString().trim() ?? '';

          try {
            final payload = jsonDecode(cItem['payload'] as String) as Map<String, dynamic>;
            final custCode = payload['customer_code']?.toString().trim() ?? '';
            final custName = payload['name']?.toString().trim() ?? '';
            final orgId = (payload['organization_id'] as num?)?.toInt() ?? 1;
            if (custCode.isNotEmpty && custName.isNotEmpty) {
              final headers = <String, String>{
                'Accept': 'application/json',
                'Content-Type': 'application/json',
                'x-tenant-id': effectiveSlug,
                if (authToken != null && authToken.isNotEmpty)
                  'Authorization': 'Bearer $authToken',
              };
              final body = jsonEncode({
                'name': custName,
                'customer_code': custCode,
                'phone': payload['phone'] ?? '',
                'email': payload['email'] ?? '',
                'customer_type': payload['customer_type'] ?? 'retail',
                'address': payload['address'] ?? '',
                'credit_limit': (payload['credit_limit'] ?? 0.0).toString(),
                'organization_id': orgId,
              });

              final resp = await http
                  .post(
                    Uri.parse('$baseUrl/api/customers'),
                    headers: headers,
                    body: body,
                  )
                  .timeout(const Duration(seconds: 6));

              developer.log(
                'Cloud HTTP Customer sync ($custCode): status=${resp.statusCode}',
                name: 'AutoSyncService',
              );

              if (resp.statusCode == 200 || resp.statusCode == 201) {
                syncedViaHttp = true;
                try {
                  final decoded = jsonDecode(resp.body);
                  if (decoded is Map<String, dynamic>) {
                    final data = decoded['data'];
                    final rawId = (data is Map ? data['id'] : decoded['id'])?.toString().trim();
                    if (rawId != null && _uuidRegex.hasMatch(rawId)) {
                      cloudUuid = rawId;
                    }
                  }
                } catch (_) {}
              } else if (resp.statusCode == 409) {
                try {
                  final lookupResp = await http
                      .get(
                        Uri.parse('$baseUrl/api/customers/code/${Uri.encodeComponent(custCode)}?organization_id=$orgId'),
                        headers: headers,
                      )
                      .timeout(const Duration(seconds: 6));
                  if (lookupResp.statusCode == 200) {
                    final decoded = jsonDecode(lookupResp.body);
                    if (decoded is Map<String, dynamic>) {
                      final data = decoded['data'];
                      final rawId = (data is Map ? data['id'] : decoded['id'])?.toString().trim();
                      if (rawId != null && _uuidRegex.hasMatch(rawId)) {
                        cloudUuid = rawId;
                        syncedViaHttp = true;
                      }
                    }
                  }
                } catch (_) {}
              }
            }
          } catch (e) {
            developer.log('Customer HTTP upload note: $e', name: 'AutoSyncService');
          }

          if (cloudUuid != null && localEntityId.isNotEmpty) {
            await db.rawInsert(
              '''
              INSERT INTO sync_uuid_map (entity_type, local_id, cloud_uuid, created_at)
              VALUES ('customers', ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(entity_type, local_id) DO UPDATE SET cloud_uuid = excluded.cloud_uuid;
              ''',
              [localEntityId, cloudUuid],
            );
          }

          if (syncedViaHttp) {
            await db.update(
              'sync_queue',
              {
                'status': 'synced',
                'synced_at': DateTime.now().toIso8601String(),
                'last_error': null,
              },
              where: 'id = ?',
              whereArgs: [cItem['id']],
            );
          }
        }
      }

      // 3. Mark unsupported entities as 'synced'
      final unsupportedItems = await db.query(
        'sync_queue',
        where: "status IN ('pending', 'failed')",
      );
      for (final item in unsupportedItems) {
        final entType = item['entity_type']?.toString() ?? '';
        if (!supportedSyncEntities.contains(entType)) {
          await db.update(
            'sync_queue',
            {
              'status': 'synced',
              'synced_at': DateTime.now().toIso8601String(),
              'last_error': null,
            },
            where: 'id = ?',
            whereArgs: [item['id']],
          );
        }
      }
    } catch (e) {
      developer.log('Outbox queue preparation error: $e', name: 'AutoSyncService');
    }
  }

  /// Drains pending offline outbox records to Cloud Server over gRPC (running FFI on a
  /// background isolate so the UI never stutters). Returns the raw Go sync result map.
  Future<Map<String, dynamic>> syncNow({
    bool force = false,
    String? tenantSlug,
    int? storeId,
  }) async {
    if (_syncInFlight) {
      _rerunRequested = true;
      return {
        'success': true,
        'pushed_count': 0,
        'skipped': true,
        'errors': <String>[],
      };
    }

    if (!DatabaseService().isOpen) {
      return {
        'success': false,
        'pushed_count': 0,
        'errors': ['Local database is not open'],
      };
    }

    final effectiveSlug = (tenantSlug != null && tenantSlug.trim().isNotEmpty)
        ? tenantSlug.trim()
        : _effectiveTenantSlug();
    if (effectiveSlug.isEmpty) {
      return {
        'success': false,
        'pushed_count': 0,
        'errors': ['No active tenant configured'],
      };
    }

    final online = await checkInternetConnected();
    if (!online) {
      return {
        'success': false,
        'offline': true,
        'pushed_count': 0,
        'errors': ["You're in offline mode — changes will auto-sync when internet reconnects"],
      };
    }

    _syncInFlight = true;
    isSyncing.value = true;

    try {
      await prepareAndSanitizeOutboxQueue(tenantSlug: effectiveSlug);

      final statsBefore = await refreshQueueStatus();
      if (!force && statsBefore.pending == 0 && statsBefore.failed == 0) {
        return {
          'success': true,
          'pushed_count': 0,
          'errors': <String>[],
        };
      }

      final grpcAddr = SingletonClass().grpcAddress;
      final httpBaseUrl = SingletonClass().baseURL;
      final authToken = SingletonClass().authToken;
      final effectiveStore = storeId ?? _effectiveStoreId();

      developer.log(
        '🚀 [AutoSync gRPC] Syncing outbox for tenant "$effectiveSlug" via gRPC ($grpcAddr)...',
        name: 'AutoSyncService',
      );

      final syncResp = await NembusBridge().callHandlerAsync(
        handler: 'sync',
        action: 'drainOutbox',
        payload: {
          'tenant_slug': effectiveSlug,
          'cloud_url': grpcAddr,
          'http_url': httpBaseUrl,
          if (authToken != null && authToken.isNotEmpty) 'auth_token': authToken,
          'store_id': effectiveStore,
        },
      );

      developer.log('AutoSync gRPC Result: $syncResp', name: 'AutoSyncService');

      final rawErrors = syncResp['errors'];
      final errorList = (rawErrors is List)
          ? rawErrors.map((e) => e.toString()).toList()
          : <String>[];
      final ok = syncResp['success'] == true && errorList.isEmpty;

      if (ok) {
        _consecutiveFailures = 0;
        _nextRetryAfter = null;
        lastError.value = null;
      } else {
        _consecutiveFailures++;
        final backoffSec = math.min(60, 5 * (1 << math.min(_consecutiveFailures, 4)));
        _nextRetryAfter = DateTime.now().add(Duration(seconds: backoffSec));
        lastError.value = errorList.isNotEmpty
            ? errorList.first
            : syncResp['error']?.toString();

        // Re-verify connectivity if gRPC failed due to network error
        final firstErr = (lastError.value ?? '').toLowerCase();
        if (firstErr.contains('deadline exceeded') ||
            firstErr.contains('connection failed') ||
            firstErr.contains('no such host') ||
            firstErr.contains('network is unreachable')) {
          unawaited(checkInternetConnected());
        }
      }

      await refreshQueueStatus();
      return syncResp;
    } catch (e) {
      developer.log('AutoSync error: $e', name: 'AutoSyncService');
      _consecutiveFailures++;
      _nextRetryAfter = DateTime.now().add(const Duration(seconds: 15));
      lastError.value = e.toString();
      return {
        'success': false,
        'pushed_count': 0,
        'errors': [e.toString()],
      };
    } finally {
      _syncInFlight = false;
      isSyncing.value = false;
      if (_rerunRequested) {
        _rerunRequested = false;
        notifyLocalChange();
      }
    }
  }
}
