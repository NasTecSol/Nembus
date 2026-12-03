import 'dart:developer' as developer;
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart';

class DatabaseService {
  static DatabaseService? _instance;
  Database? _db;

  DatabaseService._();

  factory DatabaseService() {
    _instance ??= DatabaseService._();
    return _instance!;
  }

  Database get database {
    if (_db == null) {
      throw StateError('DatabaseService has not been initialized. Call initDatabase() first.');
    }
    return _db!;
  }

  bool get isOpen => _db != null && _db!.isOpen;

  /// Returns the absolute path where the local database resides.
  Future<String> getDatabasePath() async {
    final docsDir = await getApplicationDocumentsDirectory();
    return p.join(docsDir.path, 'nembus_pos_local.db');
  }

  /// Initializes the SQLite engine with WAL mode and NORMAL synchronous writes.
  /// All logs are directed exclusively to the developer console.
  Future<void> initDatabase() async {
    if (_db != null && _db!.isOpen) return;

    final dbPath = await getDatabasePath();
    developer.log('Initializing local SQLite at: $dbPath', name: 'DatabaseService');

    _db = await openDatabase(
      dbPath,
      version: 1,
      onConfigure: (db) async {
        // High concurrency and crash durability settings
        await db.rawQuery('PRAGMA journal_mode = WAL;');
        await db.execute('PRAGMA synchronous = NORMAL;');
        await db.execute('PRAGMA foreign_keys = ON;');
      },
      onCreate: (db, version) async {
        developer.log('Local SQLite file instantiated.', name: 'DatabaseService');
      },
      onOpen: (db) async {
        // Ensure critical columns exist on SQLite users table so Nembus core queries never throw missing-column errors
        try {
          await db.execute('ALTER TABLE users ADD COLUMN must_reset_password BOOLEAN DEFAULT 0;');
        } catch (_) {}
        try {
          await db.execute('ALTER TABLE users ADD COLUMN sap_imported BOOLEAN DEFAULT 0;');
        } catch (_) {}
        await _ensureRestaurantAndPosSchemaUpgrades(db);
      },
    );

    developer.log('Local SQLite ready (WAL mode active).', name: 'DatabaseService');
  }

  /// Idempotently upgrades existing SQLite databases with the latest restaurant
  /// cart, combo, coupon, decoupled payment/kitchen status, and nullable
  /// pos_transaction_lines.product_id schema.
  Future<void> _ensureRestaurantAndPosSchemaUpgrades(Database db) async {
    Future<void> safeExec(String sql) async {
      try {
        await db.execute(sql);
      } catch (_) {}
    }

    // Only run upgrades if base tables already exist (skip on brand-new unmigrated DB)
    final tables = await db.rawQuery(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('restaurant_orders', 'pos_transaction_lines')",
    );
    if (tables.isEmpty) return;

    // 1. Ensure new restaurant tables exist
    await safeExec('''
      CREATE TABLE IF NOT EXISTS menu_item_combo_components (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        parent_menu_item_id INTEGER NOT NULL,
        component_menu_item_id INTEGER NOT NULL,
        group_name VARCHAR(100) NOT NULL,
        min_selection INTEGER DEFAULT 1,
        max_selection INTEGER DEFAULT 1,
        price_adjustment DECIMAL(15,2) DEFAULT 0.00,
        display_order INTEGER DEFAULT 0,
        metadata TEXT DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    ''');
    await safeExec('''
      CREATE TABLE IF NOT EXISTS restaurant_promotions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        store_id INTEGER NOT NULL,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        promotion_type VARCHAR(50) NOT NULL,
        action_metadata TEXT DEFAULT '{}',
        valid_from TIMESTAMP,
        valid_to TIMESTAMP,
        schedule_json TEXT DEFAULT '{}',
        applies_to VARCHAR(50) DEFAULT 'all',
        target_menu_item_ids TEXT DEFAULT '{}',
        target_menu_category_ids TEXT DEFAULT '{}',
        target_customer_types TEXT DEFAULT '{}',
        target_customer_tiers TEXT DEFAULT '{}',
        min_order_amount DECIMAL(15,2),
        min_quantity DECIMAL(15,3),
        coupon_code VARCHAR(50),
        usage_limit INTEGER,
        usage_count INTEGER DEFAULT 0,
        usage_per_customer INTEGER,
        discount_value DECIMAL(15,4),
        is_stackable BOOLEAN DEFAULT 0,
        is_active BOOLEAN DEFAULT 1,
        created_by INTEGER,
        metadata TEXT DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(store_id, code)
      );
    ''');
    await safeExec('''
      CREATE TABLE IF NOT EXISTS restaurant_carts (
        id TEXT PRIMARY KEY,
        cart_number VARCHAR(50) UNIQUE,
        organization_id INTEGER,
        store_id INTEGER NOT NULL,
        table_id INTEGER,
        order_type VARCHAR(30) NOT NULL DEFAULT 'dine_in',
        customer_id INTEGER,
        guest_identifier VARCHAR(255),
        guest_name VARCHAR(255),
        guest_email VARCHAR(255),
        guest_phone VARCHAR(50),
        cart_status VARCHAR(50) NOT NULL DEFAULT 'active',
        channel VARCHAR(50) DEFAULT 'pos',
        payment_method VARCHAR(100),
        payment_gateway VARCHAR(100),
        device_info TEXT DEFAULT '{}',
        created_by_user_id INTEGER,
        cashier_id INTEGER,
        pos_terminal_id INTEGER,
        kiosk_session_id TEXT,
        subtotal DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        total_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        coupon_code VARCHAR(100),
        discount_code VARCHAR(100),
        delivery_address TEXT DEFAULT '{}',
        converted_to_order_id INTEGER,
        converted_at TIMESTAMP,
        last_activity_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP,
        notes TEXT,
        metadata TEXT DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    ''');
    await safeExec('''
      CREATE TABLE IF NOT EXISTS restaurant_cart_items (
        id TEXT PRIMARY KEY,
        cart_id TEXT NOT NULL,
        organization_id INTEGER,
        menu_item_id INTEGER NOT NULL,
        quantity DECIMAL(15,3) NOT NULL,
        unit_price DECIMAL(15,4) NOT NULL,
        modifiers_snapshot TEXT DEFAULT '[]',
        modifiers_total DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        combo_components_snapshot TEXT DEFAULT '[]',
        combo_total DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        tax_category_id INTEGER,
        tax_rate DECIMAL(5,2) DEFAULT 0.00,
        tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        line_total DECIMAL(15,2) NOT NULL,
        customization_details TEXT DEFAULT '{}',
        notes TEXT,
        metadata TEXT DEFAULT '{}',
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    ''');
    await safeExec('''
      CREATE TABLE IF NOT EXISTS restaurant_order_status_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_order_id INTEGER NOT NULL,
        store_id INTEGER NOT NULL,
        from_status VARCHAR(30),
        to_status VARCHAR(30) NOT NULL,
        reason VARCHAR(255),
        notes TEXT,
        changed_by_user_id INTEGER,
        metadata TEXT DEFAULT '{}',
        changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    ''');

    // 2. Add missing columns on existing tables
    for (final alter in [
      "ALTER TABLE menu_items ADD COLUMN product_variant_id INTEGER;",
      "ALTER TABLE menu_items ADD COLUMN item_type VARCHAR(20) NOT NULL DEFAULT 'standard';",
      "ALTER TABLE restaurant_orders ADD COLUMN organization_id INTEGER;",
      "ALTER TABLE restaurant_orders ADD COLUMN pos_terminal_id INTEGER;",
      "ALTER TABLE restaurant_orders ADD COLUMN kiosk_session_id TEXT;",
      "ALTER TABLE restaurant_orders ADD COLUMN created_by_user_id INTEGER;",
      "ALTER TABLE restaurant_orders ADD COLUMN source_cart_id TEXT;",
      "ALTER TABLE restaurant_orders ADD COLUMN order_type VARCHAR(30) NOT NULL DEFAULT 'dine_in';",
      "ALTER TABLE restaurant_orders ADD COLUMN payment_status VARCHAR(30) NOT NULL DEFAULT 'unpaid';",
      "ALTER TABLE restaurant_orders ADD COLUMN customer_name VARCHAR(255);",
      "ALTER TABLE restaurant_orders ADD COLUMN customer_email VARCHAR(255);",
      "ALTER TABLE restaurant_orders ADD COLUMN customer_phone VARCHAR(50);",
      "ALTER TABLE restaurant_orders ADD COLUMN delivery_address TEXT DEFAULT '{}';",
      "ALTER TABLE restaurant_orders ADD COLUMN coupon_code VARCHAR(100);",
      "ALTER TABLE restaurant_orders ADD COLUMN discount_code VARCHAR(100);",
      "ALTER TABLE restaurant_order_items ADD COLUMN menu_item_name VARCHAR(255);",
      "ALTER TABLE restaurant_order_items ADD COLUMN combo_components_snapshot TEXT DEFAULT '[]';",
      "ALTER TABLE restaurant_order_items ADD COLUMN combo_total DECIMAL(15,2) DEFAULT 0;",
      "ALTER TABLE restaurant_order_items ADD COLUMN tax_category_id INTEGER;",
      "ALTER TABLE restaurant_order_items ADD COLUMN tax_rate DECIMAL(5,2) DEFAULT 0;",
      "ALTER TABLE restaurant_order_items ADD COLUMN line_total DECIMAL(15,2) DEFAULT 0;",
      "ALTER TABLE pos_transactions ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;",
      "ALTER TABLE pos_transaction_lines ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;",
      "ALTER TABLE pos_payments ADD COLUMN status VARCHAR(30) DEFAULT 'completed';",
      "ALTER TABLE pos_payments ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;",
    ]) {
      await safeExec(alter);
    }

    // 3. Backfill payment_status on legacy rows that had status='paid'
    await safeExec(
      "UPDATE restaurant_orders SET payment_status = 'paid' WHERE (payment_status IS NULL OR payment_status = 'unpaid') AND (status = 'paid' OR paid_at IS NOT NULL);",
    );

    // 4. Make pos_transaction_lines.product_id nullable if legacy table had NOT NULL
    try {
      final cols = await db.rawQuery("PRAGMA table_info('pos_transaction_lines')");
      final prodCol = cols.where((c) => c['name'] == 'product_id').toList();
      if (prodCol.isNotEmpty && prodCol.first['notnull'] == 1) {
        await db.execute('PRAGMA foreign_keys = OFF;');
        await db.execute('ALTER TABLE pos_transaction_lines RENAME TO pos_transaction_lines_legacy;');
        await db.execute('''
          CREATE TABLE pos_transaction_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transaction_id INTEGER NOT NULL REFERENCES pos_transactions(id) ON DELETE CASCADE,
            product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
            product_variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
            quantity DECIMAL(15,3) NOT NULL,
            uom_id INTEGER REFERENCES units_of_measure(id) ON DELETE SET NULL,
            unit_price DECIMAL(15,4) NOT NULL,
            discount_amount DECIMAL(15,2) DEFAULT 0,
            tax_amount DECIMAL(15,2) DEFAULT 0,
            subtotal DECIMAL(15,2) NOT NULL,
            line_total DECIMAL(15,2) DEFAULT 0,
            cost_price DECIMAL(15,2) DEFAULT 0,
            line_number INTEGER,
            serial_number VARCHAR(100),
            batch_number VARCHAR(100),
            metadata TEXT DEFAULT '{}',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          );
        ''');
        await db.execute('''
          INSERT INTO pos_transaction_lines (
            id, transaction_id, product_id, product_variant_id, quantity, uom_id,
            unit_price, discount_amount, tax_amount, subtotal, line_total, cost_price,
            line_number, serial_number, batch_number, metadata, created_at
          )
          SELECT
            id, transaction_id, product_id, product_variant_id, quantity, uom_id,
            unit_price, discount_amount, tax_amount, subtotal, line_total, cost_price,
            line_number, serial_number, batch_number, metadata, created_at
          FROM pos_transaction_lines_legacy;
        ''');
        await db.execute('DROP TABLE pos_transaction_lines_legacy;');
        await db.execute('PRAGMA foreign_keys = ON;');
      }
    } catch (e) {
      developer.log('pos_transaction_lines nullable migration note: $e', name: 'DatabaseService');
      await safeExec('PRAGMA foreign_keys = ON;');
    }
  }

  /// Cleans / wipes all data and tables by resetting the database file.
  Future<void> purgeDatabase() async {
    developer.log('Purging local SQLite database file...', name: 'DatabaseService');
    final dbPath = await getDatabasePath();
    if (_db != null && _db!.isOpen) {
      await _db!.close();
      _db = null;
    }
    await deleteDatabase(dbPath);
    await initDatabase();
    developer.log('Local SQLite database cleanly reset.', name: 'DatabaseService');
  }

  Future<void> close() async {
    if (_db != null && _db!.isOpen) {
      await _db!.close();
      _db = null;
    }
  }
}