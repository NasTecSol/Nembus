import 'dart:async';
import 'dart:convert';
import 'dart:developer' as developer;
import 'dart:io';
import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:sqflite/sqflite.dart';

import '../database/db_service.dart';

/// Supported printer protocols for WLAN and OS printing.
enum PrinterProtocol {
  escPos,
  ippPdf,
  hpPcl,
  rawPdf,
  system,
}

extension PrinterProtocolX on PrinterProtocol {
  /// Stored inside `local_printer_configs.connection_type` (VARCHAR(50)).
  String get dbValue {
    switch (this) {
      case PrinterProtocol.escPos:
        return 'Network:escpos';
      case PrinterProtocol.ippPdf:
        return 'Network:ipp_pdf';
      case PrinterProtocol.hpPcl:
        return 'Network:pcl';
      case PrinterProtocol.rawPdf:
        return 'Network:raw_pdf';
      case PrinterProtocol.system:
        return 'System';
    }
  }

  String get shortLabel {
    switch (this) {
      case PrinterProtocol.escPos:
        return 'ESC/POS Thermal';
      case PrinterProtocol.ippPdf:
        return 'IPP Silent (HP / AirPrint)';
      case PrinterProtocol.hpPcl:
        return 'HP PCL Text';
      case PrinterProtocol.rawPdf:
        return 'Raw PDF';
      case PrinterProtocol.system:
        return 'System Print';
    }
  }

  String get subtitle {
    switch (this) {
      case PrinterProtocol.escPos:
        return 'Thermal receipt printers (Port 9100)';
      case PrinterProtocol.ippPdf:
        return 'HP LaserJet & AirPrint Wi-Fi printers — auto PDF / URF, no dialog (Port 631)';
      case PrinterProtocol.hpPcl:
        return 'Legacy HP LaserJet PCL5/PCL6 raw TCP (Port 9100)';
      case PrinterProtocol.rawPdf:
        return 'PDF-Direct network printers (Port 9100)';
      case PrinterProtocol.system:
        return 'OS AirPrint / Android Print dialog';
    }
  }

  int get defaultPort {
    switch (this) {
      case PrinterProtocol.ippPdf:
        return 631;
      case PrinterProtocol.system:
        return 0;
      case PrinterProtocol.escPos:
      case PrinterProtocol.hpPcl:
      case PrinterProtocol.rawPdf:
        return 9100;
    }
  }

  bool get isNetwork => this != PrinterProtocol.system;

  static PrinterProtocol fromDbValue(String? raw, {int? port}) {
    final v = (raw ?? '').trim().toLowerCase();
    if (v == 'system') return PrinterProtocol.system;
    if (v == 'network:ipp_pdf' || v == 'ipp' || v == 'ipp_pdf') {
      return PrinterProtocol.ippPdf;
    }
    if (v == 'network:pcl' || v == 'pcl' || v == 'hp_pcl') {
      return PrinterProtocol.hpPcl;
    }
    if (v == 'network:raw_pdf' || v == 'raw_pdf') {
      return PrinterProtocol.rawPdf;
    }
    if (v == 'network:escpos' || v == 'escpos') {
      return PrinterProtocol.escPos;
    }
    if (port == 631) return PrinterProtocol.ippPdf;
    return PrinterProtocol.escPos;
  }
}

/// Represents a saved printer configuration in `local_printer_configs`.
class LocalPrinterConfig {
  final int? id;
  final String printerName;
  final String connectionType; // e.g. 'Network:escpos', 'Network:ipp_pdf', 'Network:pcl', 'System'
  final String ipAddress;
  final int port;
  final bool isDefault;
  final String? createdAt;
  final String? updatedAt;

  const LocalPrinterConfig({
    this.id,
    required this.printerName,
    this.connectionType = 'Network:escpos',
    required this.ipAddress,
    this.port = 9100,
    this.isDefault = false,
    this.createdAt,
    this.updatedAt,
  });

  PrinterProtocol get protocol => PrinterProtocolX.fromDbValue(connectionType, port: port);

  factory LocalPrinterConfig.fromMap(Map<String, dynamic> map) {
    final rawDefault = map['is_default'];
    final isDef = rawDefault == 1 || rawDefault == true || rawDefault == '1';
    final rawPort = map['port'];
    int parsedPort = 9100;
    if (rawPort is num && rawPort >= 0) {
      parsedPort = rawPort.toInt();
    } else if (rawPort != null) {
      parsedPort = int.tryParse(rawPort.toString()) ?? 9100;
    }

    final rawConn = (map['connection_type'] ?? 'Network:escpos').toString();
    final protocol = PrinterProtocolX.fromDbValue(rawConn, port: parsedPort);
    if (parsedPort == 0 && protocol.isNetwork) {
      parsedPort = protocol.defaultPort;
    }

    return LocalPrinterConfig(
      id: (map['id'] as num?)?.toInt(),
      printerName: (map['printer_name'] ?? '').toString(),
      connectionType: rawConn,
      ipAddress: (map['ip_address'] ?? '').toString(),
      port: parsedPort,
      isDefault: isDef,
      createdAt: map['created_at']?.toString(),
      updatedAt: map['updated_at']?.toString(),
    );
  }

  Map<String, dynamic> toDbMap() => {
        'printer_name': printerName.trim(),
        'connection_type': connectionType.trim().isEmpty ? 'Network:escpos' : connectionType.trim(),
        'ip_address': ipAddress.trim(),
        'port': port,
        'is_default': isDefault ? 1 : 0,
        'updated_at': DateTime.now().toIso8601String(),
      };

  LocalPrinterConfig copyWith({
    int? id,
    String? printerName,
    String? connectionType,
    String? ipAddress,
    int? port,
    bool? isDefault,
    String? createdAt,
    String? updatedAt,
  }) {
    return LocalPrinterConfig(
      id: id ?? this.id,
      printerName: printerName ?? this.printerName,
      connectionType: connectionType ?? this.connectionType,
      ipAddress: ipAddress ?? this.ipAddress,
      port: port ?? this.port,
      isDefault: isDefault ?? this.isDefault,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }
}

/// Outcome of a connection test or test print action.
class PrinterTestResult {
  final bool success;
  final String message;
  final int? latencyMs;
  final int? bytesSent;
  final DateTime timestamp;

  PrinterTestResult({
    required this.success,
    required this.message,
    this.latencyMs,
    this.bytesSent,
    DateTime? timestamp,
  }) : timestamp = timestamp ?? DateTime.now();
}

/// Service for managing saved printer configurations in SQLite (`local_printer_configs`)
/// and executing silent WLAN network printing (ESC/POS, IPP PDF, HP PCL, Raw PDF)
/// as well as parallel multi-printer test prints.
class PrinterTestService {
  static final PrinterTestService _instance = PrinterTestService._internal();
  factory PrinterTestService() => _instance;
  PrinterTestService._internal();

  // Standard ESC/POS & PCL control bytes
  static const int _esc = 0x1B;
  static const int _gs = 0x1D;
  static const int _ff = 0x0C;

  /// Paper width constant representing A4 page (for HP LaserJet / office printers).
  static const int paperWidthA4 = 210;

  Future<Database?> _getReadyDb() async {
    try {
      if (!DatabaseService().isOpen) {
        await DatabaseService().initDatabase();
      }
      final db = DatabaseService().database;
      await db.execute('''
        CREATE TABLE IF NOT EXISTS local_printer_configs (
          id              INTEGER PRIMARY KEY AUTOINCREMENT,
          printer_name    VARCHAR(100) NOT NULL,
          connection_type VARCHAR(50)  NOT NULL,
          ip_address      VARCHAR(45),
          port            INTEGER,
          is_default      BOOLEAN      DEFAULT 0,
          created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
          updated_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
        );
      ''');
      return db;
    } catch (e) {
      developer.log('Could not open local_printer_configs table: $e', name: 'PrinterTestService');
      return null;
    }
  }

  /// Loads all saved printer configurations ordered with default first.
  Future<List<LocalPrinterConfig>> loadPrinters() async {
    final db = await _getReadyDb();
    if (db == null) return [];
    final rows = await db.query(
      'local_printer_configs',
      orderBy: 'is_default DESC, id ASC',
    );
    return rows.map(LocalPrinterConfig.fromMap).toList();
  }

  /// Inserts a new printer config or updates an existing one by `id`.
  Future<LocalPrinterConfig> savePrinter(LocalPrinterConfig config) async {
    final db = await _getReadyDb();
    if (db == null) {
      throw StateError('Local SQLite database is unavailable.');
    }

    return await db.transaction((txn) async {
      if (config.isDefault) {
        await txn.update('local_printer_configs', {'is_default': 0});
      }

      final values = config.toDbMap();
      if (config.id != null) {
        await txn.update(
          'local_printer_configs',
          values,
          where: 'id = ?',
          whereArgs: [config.id],
        );
        return config;
      } else {
        values['created_at'] = DateTime.now().toIso8601String();
        final insertedId = await txn.insert('local_printer_configs', values);
        return config.copyWith(id: insertedId);
      }
    });
  }

  /// Marks a single printer as the default printer.
  Future<void> setDefaultPrinter(int id) async {
    final db = await _getReadyDb();
    if (db == null) return;
    await db.transaction((txn) async {
      await txn.update('local_printer_configs', {'is_default': 0});
      await txn.update(
        'local_printer_configs',
        {
          'is_default': 1,
          'updated_at': DateTime.now().toIso8601String(),
        },
        where: 'id = ?',
        whereArgs: [id],
      );
    });
  }

  /// Removes a printer configuration by `id`.
  Future<void> deletePrinter(int id) async {
    final db = await _getReadyDb();
    if (db == null) return;
    await db.delete(
      'local_printer_configs',
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  /// Validates an IPv4 / hostname string and TCP port.
  static String? validateNetworkTarget(String ip, int? port) {
    final trimmedIp = ip.trim();
    if (trimmedIp.isEmpty) {
      return 'Printer IP address is required.';
    }
    final ipv4Regex = RegExp(
      r'^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$',
    );
    final hostRegex = RegExp(r'^[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]$');
    if (!ipv4Regex.hasMatch(trimmedIp) && !hostRegex.hasMatch(trimmedIp)) {
      return 'Enter a valid IPv4 address (e.g. 192.168.18.116) or hostname.';
    }
    if (port == null || port < 1 || port > 65535) {
      return 'Port must be between 1 and 65535 (9100 for Raw/ESC-POS/PCL, 631 for IPP).';
    }
    return null;
  }

  /// Verifies network printer connectivity (uses IPP probe for IPP protocol, TCP check for raw ports).
  Future<PrinterTestResult> testConnection({
    required String ipAddress,
    int port = 9100,
    PrinterProtocol protocol = PrinterProtocol.escPos,
    Duration timeout = const Duration(seconds: 4),
  }) async {
    final validationError = validateNetworkTarget(ipAddress, port);
    if (validationError != null) {
      return PrinterTestResult(success: false, message: validationError);
    }

    final host = ipAddress.trim();
    if (protocol == PrinterProtocol.ippPdf) {
      return _probeIppPrinter(host: host, port: port, timeout: timeout);
    }

    final sw = Stopwatch()..start();
    Socket? socket;
    try {
      socket = await Socket.connect(host, port, timeout: timeout);
      sw.stop();
      return PrinterTestResult(
        success: true,
        latencyMs: sw.elapsedMilliseconds,
        message: 'Connected to $host:$port (${protocol.shortLabel}) in ${sw.elapsedMilliseconds} ms.',
      );
    } on SocketException catch (e) {
      sw.stop();
      return PrinterTestResult(
        success: false,
        latencyMs: sw.elapsedMilliseconds,
        message: _formatSocketError(host, port, e),
      );
    } on TimeoutException {
      sw.stop();
      return PrinterTestResult(
        success: false,
        latencyMs: sw.elapsedMilliseconds,
        message: 'Connection timed out after ${timeout.inSeconds}s reaching $host:$port. '
            'Verify the printer is powered on and on the same Wi-Fi network.',
      );
    } catch (e) {
      sw.stop();
      return PrinterTestResult(
        success: false,
        latencyMs: sw.elapsedMilliseconds,
        message: 'Connection failed ($host:$port): $e',
      );
    } finally {
      try {
        await socket?.close();
      } catch (_) {}
    }
  }

  /// Builds a clean ESC/POS thermal test receipt payload (CRLF + partial cut).
  static List<int> buildEscPosTestReceipt({
    required String printerName,
    required String ipAddress,
    required int port,
    int paperWidthMm = 80,
    String? customNote,
    String? billLabel,
    DateTime? timestamp,
  }) {
    final cols = paperWidthMm <= 58 ? 32 : 48;
    final divider = '${'-' * cols}\r\n';
    final doubleDivider = '${'=' * cols}\r\n';
    final formattedTime = _formatTimestamp(timestamp ?? DateTime.now());

    final bytes = <int>[];
    void addRaw(List<int> cmd) => bytes.addAll(cmd);
    void addText(String text) => bytes.addAll(utf8.encode(text));

    List<int> cmdInit() => [_esc, 0x40]; // ESC @
    List<int> cmdAlign(int n) => [_esc, 0x61, n];
    List<int> cmdBold(bool on) => [_esc, 0x45, on ? 1 : 0];
    List<int> cmdDoubleSize(bool on) => [_gs, 0x21, on ? 0x11 : 0x00];
    List<int> cmdDoubleHeight(bool on) => [_gs, 0x21, on ? 0x01 : 0x00];
    List<int> cmdUnderline(bool on) => [_esc, 0x2D, on ? 1 : 0];
    List<int> cmdFeed(int lines) => [_esc, 0x64, lines];
    List<int> cmdPartialCut() => [_gs, 0x56, 66, 0];

    String twoCol(String left, String right) {
      final space = cols - left.length - right.length;
      if (space < 1) return '$left $right\r\n';
      return '$left${' ' * space}$right\r\n';
    }

    addRaw(cmdInit());
    addRaw(cmdAlign(1));
    addRaw(cmdBold(true));
    addRaw(cmdDoubleSize(true));
    addText('NEMBUS POS\r\n');
    addRaw(cmdDoubleSize(false));
    addRaw(cmdDoubleHeight(true));
    addText('${(billLabel?.trim().isNotEmpty ?? false) ? billLabel!.trim().toUpperCase() : "PRINTER TEST SLIP"}\r\n');
    addRaw(cmdDoubleHeight(false));
    addRaw(cmdBold(false));
    addText(doubleDivider);

    addRaw(cmdAlign(0));
    addText(twoCol('Printer:', printerName.trim().isEmpty ? 'Thermal Printer' : printerName.trim()));
    addText(twoCol('Target:', '$ipAddress:$port'));
    addText(twoCol('Protocol:', 'ESC/POS Thermal'));
    addText(twoCol('Paper:', '${paperWidthMm}mm ($cols cols)'));
    addText(twoCol('Date/Time:', formattedTime));
    addText(divider);

    addRaw(cmdBold(true));
    addText('SAMPLE BILL ITEMS\r\n');
    addRaw(cmdBold(false));
    addText(twoCol('1x Test Item', 'SAR 15.00'));
    addText(twoCol('Total:', 'SAR 15.00'));
    addText(divider);

    addRaw(cmdAlign(0));
    addRaw(cmdBold(true));
    addText('Bold OK  ');
    addRaw(cmdBold(false));
    addRaw(cmdUnderline(true));
    addText('Underline OK\r\n');
    addRaw(cmdUnderline(false));

    final note = customNote?.trim() ?? '';
    if (note.isNotEmpty) {
      addText(divider);
      addRaw(cmdBold(true));
      addText('TEST NOTE:\r\n');
      addRaw(cmdBold(false));
      addText('$note\r\n');
    }

    addText(divider);
    addRaw(cmdAlign(1));
    addRaw(cmdBold(true));
    addText('*** WLAN PRINT SUCCESSFUL ***\r\n');
    addRaw(cmdBold(false));
    addText('\r\n');
    addRaw(cmdFeed(3));
    addRaw(cmdPartialCut());

    return bytes;
  }

  /// Builds an HP PCL5 / PJL test page payload for LaserJet printers on TCP port 9100.
  /// Includes UEL, PJL language switch, PCL line termination (ESC &k2G), and Form Feed (0x0C)
  /// so the LaserJet prints and ejects the page immediately without a dialog.
  static List<int> buildHpPclTestPage({
    required String printerName,
    required String ipAddress,
    required int port,
    String? customNote,
    String? billLabel,
    DateTime? timestamp,
  }) {
    final formattedTime = _formatTimestamp(timestamp ?? DateTime.now());
    final title = (billLabel?.trim().isNotEmpty ?? false)
        ? billLabel!.trim().toUpperCase()
        : 'WLAN PRINTER TEST BILL';
    final effectiveName = printerName.trim().isEmpty ? 'HP Network Printer' : printerName.trim();
    final note = customNote?.trim() ?? '';

    final bytes = <int>[];
    void addStr(String s) => bytes.addAll(utf8.encode(s));

    // Universal Exit Language (UEL) + PJL Job Header
    addStr('\x1B%-12345X@PJL JOB NAME="NembusPOS Test"\r\n');
    addStr('@PJL ENTER LANGUAGE = PCL\r\n');

    // PCL Reset + Line Termination (CR=CR, LF=CR+LF, FF=CR+FF) + Courier 10 CPI 12pt
    addStr('\x1BE');
    addStr('\x1B&k2G');
    addStr('\x1B(s0p10h12v0s0b3T');

    addStr('================================================\r\n');
    addStr('                  NEMBUS POS\r\n');
    addStr('            $title\r\n');
    addStr('================================================\r\n');
    addStr('Printer   : $effectiveName\r\n');
    addStr('Target    : $ipAddress:$port\r\n');
    addStr('Protocol  : HP PCL / PJL (Silent WLAN TCP)\r\n');
    addStr('Date/Time : $formattedTime\r\n');
    addStr('------------------------------------------------\r\n');
    addStr('Item                                       Total\r\n');
    addStr('------------------------------------------------\r\n');
    addStr('1x Sample Order Item                   SAR 25.00\r\n');
    addStr('------------------------------------------------\r\n');
    addStr('TOTAL                                  SAR 25.00\r\n');
    if (note.isNotEmpty) {
      addStr('------------------------------------------------\r\n');
      addStr('NOTE: $note\r\n');
    }
    addStr('================================================\r\n');
    addStr('      *** SILENT WLAN PRINT SUCCESSFUL ***\r\n');
    addStr('================================================\r\n');

    // Form Feed to eject page + PCL Reset + PJL EOJ + UEL
    bytes.add(_ff);
    addStr('\x1BE');
    addStr('\x1B%-12345X@PJL EOJ\r\n');
    addStr('\x1B%-12345X');

    return bytes;
  }

  /// Generates a PDF test slip/bill (A4 for LaserJet/office printers, roll80/roll57 for thermal).
  static Future<Uint8List> buildTestPdfBytes({
    required String printerName,
    required String targetInfo,
    required String protocolLabel,
    int paperWidthMm = paperWidthA4,
    String? customNote,
    String? billLabel,
    DateTime? timestamp,
  }) async {
    final formattedTime = _formatTimestamp(timestamp ?? DateTime.now());
    final title = (billLabel?.trim().isNotEmpty ?? false)
        ? billLabel!.trim().toUpperCase()
        : 'WLAN PRINTER TEST BILL';
    final effectiveName = printerName.trim().isEmpty ? 'Network Printer' : printerName.trim();
    final note = customNote?.trim() ?? '';

    final PdfPageFormat pageFormat;
    final bool isRoll;
    if (paperWidthMm <= 58) {
      pageFormat = PdfPageFormat.roll57;
      isRoll = true;
    } else if (paperWidthMm <= 80) {
      pageFormat = PdfPageFormat.roll80;
      isRoll = true;
    } else {
      pageFormat = PdfPageFormat.a4;
      isRoll = false;
    }

    final doc = pw.Document();
    final content = pw.Container(
      width: isRoll ? null : 280,
      padding: const pw.EdgeInsets.all(10),
      decoration: isRoll
          ? null
          : pw.BoxDecoration(
              border: pw.Border.all(color: PdfColors.grey600, width: 0.8),
            ),
      child: pw.Column(
        crossAxisAlignment: pw.CrossAxisAlignment.stretch,
        mainAxisSize: pw.MainAxisSize.min,
        children: [
          pw.Text(
            'NEMBUS POS',
            textAlign: pw.TextAlign.center,
            style: pw.TextStyle(fontSize: 16, fontWeight: pw.FontWeight.bold),
          ),
          pw.SizedBox(height: 2),
          pw.Text(
            title,
            textAlign: pw.TextAlign.center,
            style: pw.TextStyle(fontSize: 11, fontWeight: pw.FontWeight.bold),
          ),
          pw.Divider(),
          _pdfMetaRow('Printer:', effectiveName),
          _pdfMetaRow('Target:', targetInfo),
          _pdfMetaRow('Protocol:', protocolLabel),
          _pdfMetaRow('Date/Time:', formattedTime),
          pw.Divider(),
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text('Item', style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold)),
              pw.Text('Total', style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold)),
            ],
          ),
          pw.SizedBox(height: 4),
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text('1x Test Order Item', style: const pw.TextStyle(fontSize: 9)),
              pw.Text('SAR 25.00', style: const pw.TextStyle(fontSize: 9)),
            ],
          ),
          pw.Divider(),
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text('TOTAL', style: pw.TextStyle(fontSize: 11, fontWeight: pw.FontWeight.bold)),
              pw.Text('SAR 25.00', style: pw.TextStyle(fontSize: 11, fontWeight: pw.FontWeight.bold)),
            ],
          ),
          if (note.isNotEmpty) ...[
            pw.Divider(),
            pw.Text('NOTE:', style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold)),
            pw.SizedBox(height: 2),
            pw.Text(note, style: const pw.TextStyle(fontSize: 9.5)),
          ],
          pw.Divider(),
          pw.Text(
            '*** SILENT WLAN PRINT SUCCESSFUL ***',
            textAlign: pw.TextAlign.center,
            style: pw.TextStyle(fontSize: 9.5, fontWeight: pw.FontWeight.bold),
          ),
        ],
      ),
    );

    doc.addPage(
      pw.Page(
        pageFormat: pageFormat,
        margin: isRoll ? const pw.EdgeInsets.all(6) : const pw.EdgeInsets.all(24),
        build: (_) => isRoll ? content : pw.Align(alignment: pw.Alignment.topCenter, child: content),
      ),
    );

    return doc.save();
  }

  static pw.Widget _pdfMetaRow(String label, String value) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 1.5),
      child: pw.Row(
        mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
        children: [
          pw.Text(label, style: const pw.TextStyle(fontSize: 9)),
          pw.SizedBox(width: 8),
          pw.Expanded(
            child: pw.Text(
              value,
              textAlign: pw.TextAlign.right,
              style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold),
            ),
          ),
        ],
      ),
    );
  }

  /// Encodes an RFC 8011 IPP `Get-Printer-Attributes` (0x000B) binary request.
  static Uint8List buildIppGetAttributesRequest({required String printerUri}) {
    final b = BytesBuilder();
    // IPP 2.0 (0x02, 0x00), Get-Printer-Attributes (0x00, 0x0B), request-id = 1
    b.add([0x02, 0x00, 0x00, 0x0B, 0x00, 0x00, 0x00, 0x01]);
    b.addByte(0x01); // operation-attributes-tag
    _writeIppAttr(b, 0x47, 'attributes-charset', 'utf-8');
    _writeIppAttr(b, 0x48, 'attributes-natural-language', 'en');
    _writeIppAttr(b, 0x45, 'printer-uri', printerUri);
    _writeIppAttr(b, 0x44, 'requested-attributes', 'printer-make-and-model');
    _writeIppAttr(b, 0x44, '', 'printer-info');
    _writeIppAttr(b, 0x44, '', 'printer-state');
    _writeIppAttr(b, 0x44, '', 'document-format-supported');
    _writeIppAttr(b, 0x44, '', 'urf-supported');
    b.addByte(0x03); // end-of-attributes-tag
    return b.toBytes();
  }

  /// Encodes an RFC 8011 IPP `Print-Job` (0x0002) binary request with appended document bytes.
  static Uint8List buildIppPrintJobRequest({
    required String printerUri,
    required String jobName,
    required String documentFormat,
    required Uint8List documentBytes,
  }) {
    final b = BytesBuilder();
    // IPP 1.1 (0x01, 0x01), Print-Job (0x00, 0x02), request-id = 1
    b.add([0x01, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x01]);
    b.addByte(0x01); // operation-attributes-tag
    _writeIppAttr(b, 0x47, 'attributes-charset', 'utf-8');
    _writeIppAttr(b, 0x48, 'attributes-natural-language', 'en');
    _writeIppAttr(b, 0x45, 'printer-uri', printerUri);
    _writeIppAttr(b, 0x42, 'requesting-user-name', 'NembusPOS');
    _writeIppAttr(b, 0x42, 'job-name', jobName);
    _writeIppAttr(b, 0x49, 'document-format', documentFormat);
    b.addByte(0x03); // end-of-attributes-tag
    b.add(documentBytes);
    return b.toBytes();
  }

  /// Encodes a single 8-bit grayscale (`W8`) page into Apple Raster (`image/urf`) format.
  ///
  /// Uses nearest-neighbor integer/fractional scaling from [srcWidth]x[srcHeight]
  /// into [targetWidth]x[targetHeight] at [dpi] (e.g. 600 dpi -> 4960x7016 for A4),
  /// keeping memory small while producing crisp output with PackBits RLE + white-EOL.
  static Uint8List encodeUrfGrayscalePage({
    required Uint8List grayPixels,
    required int srcWidth,
    required int srcHeight,
    required int targetWidth,
    required int targetHeight,
    required int dpi,
    int quality = 4,
  }) {
    final out = BytesBuilder(copy: false);

    // 1. UNIRAST File Header (12 bytes): "UNIRAST\0" + uint32 pageCount(1)
    out.add(const [0x55, 0x4E, 0x49, 0x52, 0x41, 0x53, 0x54, 0x00]);
    _writeUint32BE(out, 1);

    // 2. URF Page Header (32 bytes)
    out.addByte(8); // bitsPerPixel = 8 (W8)
    out.addByte(0); // colorSpace = 0 (sGray / W8 luminance)
    out.addByte(0); // duplex = 0 (none)
    out.addByte(quality); // quality: 3=draft, 4=normal, 5=high
    _writeUint32BE(out, 0); // mediaType = default
    _writeUint32BE(out, 0); // inputSlot = default
    _writeUint32BE(out, targetWidth);
    _writeUint32BE(out, targetHeight);
    _writeUint32BE(out, dpi);
    _writeUint32BE(out, 0); // reserved
    _writeUint32BE(out, 0); // reserved

    // 3. Encode scanlines with line-repeat + URF PackBits RLE
    final lineBuf = Uint8List(targetWidth);
    Uint8List? prevLine;
    int prevLineRepeat = 0;

    void flushPrevLine() {
      if (prevLine == null) return;
      _writeUrfEncodedScanline(out, prevLine!, prevLineRepeat);
      prevLine = null;
      prevLineRepeat = 0;
    }

    for (int ty = 0; ty < targetHeight; ty++) {
      final sy = (ty * srcHeight) ~/ targetHeight;
      final srcRowOffset = sy * srcWidth;

      for (int tx = 0; tx < targetWidth; tx++) {
        final sx = (tx * srcWidth) ~/ targetWidth;
        final idx = srcRowOffset + sx;
        lineBuf[tx] = idx < grayPixels.length ? grayPixels[idx] : 0xFF;
      }

      if (prevLine != null && _bytesEqual(prevLine!, lineBuf) && prevLineRepeat < 255) {
        prevLineRepeat++;
      } else {
        flushPrevLine();
        prevLine = Uint8List.fromList(lineBuf);
        prevLineRepeat = 0;
      }
    }
    flushPrevLine();

    return out.toBytes();
  }

  /// Converts premultiplied/straight RGBA bytes onto a white background into 8-bit grayscale.
  static Uint8List rgbaToGrayscaleOnWhite(Uint8List rgba, int pixelCount) {
    final gray = Uint8List(pixelCount);
    for (int i = 0; i < pixelCount; i++) {
      final base = i * 4;
      if (base + 3 >= rgba.length) {
        gray[i] = 0xFF;
        continue;
      }
      final r = rgba[base];
      final g = rgba[base + 1];
      final b = rgba[base + 2];
      final a = rgba[base + 3];
      if (a == 0) {
        gray[i] = 0xFF;
      } else if (a == 255) {
        gray[i] = ((r * 77 + g * 150 + b * 29) >> 8).clamp(0, 255);
      } else {
        final invA = 255 - a;
        final br = (r * a + 255 * invA) ~/ 255;
        final bg = (g * a + 255 * invA) ~/ 255;
        final bb = (b * a + 255 * invA) ~/ 255;
        gray[i] = ((br * 77 + bg * 150 + bb * 29) >> 8).clamp(0, 255);
      }
    }
    return gray;
  }

  static void _writeUrfEncodedScanline(BytesBuilder out, Uint8List line, int lineRepeat) {
    out.addByte(lineRepeat & 0xFF);

    // Trim trailing pure-white (0xFF) pixels using URF white-EOL code (0x80)
    int effectiveLen = line.length;
    while (effectiveLen > 0 && line[effectiveLen - 1] == 0xFF) {
      effectiveLen--;
    }

    int x = 0;
    while (x < effectiveLen) {
      // Check for a repeat run of identical bytes
      int runLen = 1;
      final first = line[x];
      while (x + runLen < effectiveLen && runLen < 128 && line[x + runLen] == first) {
        runLen++;
      }

      if (runLen >= 2) {
        // Repeat code: 0..127 means repeat next pixel (code + 1) times
        out.addByte(runLen - 1);
        out.addByte(first);
        x += runLen;
      } else {
        // Literal run: collect pixels until we hit a repeat run of >= 2 or max 128
        final litStart = x;
        int litLen = 1;
        while (litStart + litLen < effectiveLen && litLen < 128) {
          final cur = litStart + litLen;
          if (cur + 1 < effectiveLen && line[cur] == line[cur + 1]) {
            break;
          }
          litLen++;
        }
        if (litLen == 1) {
          // Single pixel encoded as repeat-1 (code = 0)
          out.addByte(0);
          out.addByte(line[litStart]);
        } else {
          // Literal run of 2..128 bytes: code = 257 - litLen (129..255)
          out.addByte(257 - litLen);
          for (int k = 0; k < litLen; k++) {
            out.addByte(line[litStart + k]);
          }
        }
        x += litLen;
      }
    }

    if (effectiveLen < line.length) {
      // 0x80 fills the remainder of the scanline with white (0xFF)
      out.addByte(0x80);
    }
  }

  static bool _bytesEqual(Uint8List a, Uint8List b) {
    if (a.length != b.length) return false;
    for (int i = 0; i < a.length; i++) {
      if (a[i] != b[i]) return false;
    }
    return true;
  }

  static void _writeUint32BE(BytesBuilder out, int v) {
    out.add([
      (v >> 24) & 0xFF,
      (v >> 16) & 0xFF,
      (v >> 8) & 0xFF,
      v & 0xFF,
    ]);
  }

  /// Rasterizes a PDF document to Apple Raster (`image/urf`, W8 grayscale) at [targetDpi].
  /// Renders at `targetDpi / 4` (e.g. 150 dpi for 600 dpi target) and scales cleanly
  /// during URF encoding to stay fast and low-memory on mobile tablets.
  static Future<Uint8List> rasterizePdfToUrf({
    required Uint8List pdfBytes,
    int targetDpi = 600,
    int paperWidthMm = paperWidthA4,
  }) async {
    final rasterDpi = targetDpi >= 600 ? 150.0 : (targetDpi >= 300 ? 150.0 : targetDpi.toDouble());
    PdfRaster? firstPage;
    await for (final page in Printing.raster(pdfBytes, pages: const [0], dpi: rasterDpi)) {
      firstPage = page;
      break;
    }
    if (firstPage == null) {
      throw StateError('Failed to rasterize PDF page for Apple Raster (image/urf) printing.');
    }

    final gray = rgbaToGrayscaleOnWhite(firstPage.pixels, firstPage.width * firstPage.height);

    // Exact standard A4 pixel dimensions at targetDpi (or scale proportionally for non-A4)
    final int targetWidth;
    final int targetHeight;
    if (paperWidthMm >= 200) {
      targetWidth = targetDpi == 600 ? 4960 : (210 / 25.4 * targetDpi).round();
      targetHeight = targetDpi == 600 ? 7016 : (297 / 25.4 * targetDpi).round();
    } else {
      final scale = targetDpi / rasterDpi;
      targetWidth = (firstPage.width * scale).round();
      targetHeight = (firstPage.height * scale).round();
    }

    return encodeUrfGrayscalePage(
      grayPixels: gray,
      srcWidth: firstPage.width,
      srcHeight: firstPage.height,
      targetWidth: targetWidth,
      targetHeight: targetHeight,
      dpi: targetDpi,
    );
  }

  static void _writeIppAttr(BytesBuilder b, int valueTag, String name, String value) {
    final nameBytes = utf8.encode(name);
    final valBytes = utf8.encode(value);
    b.addByte(valueTag);
    b.add([(nameBytes.length >> 8) & 0xFF, nameBytes.length & 0xFF]);
    b.add(nameBytes);
    b.add([(valBytes.length >> 8) & 0xFF, valBytes.length & 0xFF]);
    b.add(valBytes);
  }

  /// Parses the 16-bit IPP status code from an IPP response body.
  static int? parseIppStatusCode(Uint8List responseBytes) {
    if (responseBytes.length < 4) return null;
    return (responseBytes[2] << 8) | responseBytes[3];
  }

  /// Sends a test print using the configured protocol (ESC/POS, IPP PDF, HP PCL, Raw PDF, or System).
  Future<PrinterTestResult> sendNetworkTestPrint({
    required String printerName,
    required String ipAddress,
    int port = 9100,
    PrinterProtocol protocol = PrinterProtocol.escPos,
    int paperWidthMm = 80,
    String? customNote,
    String? billLabel,
    Duration timeout = const Duration(seconds: 6),
  }) async {
    if (protocol == PrinterProtocol.system) {
      return sendSystemTestPrint(
        printerName: printerName,
        paperWidthMm: paperWidthMm,
        customNote: customNote,
      );
    }

    final validationError = validateNetworkTarget(ipAddress, port);
    if (validationError != null) {
      return PrinterTestResult(success: false, message: validationError);
    }

    final host = ipAddress.trim();

    switch (protocol) {
      case PrinterProtocol.ippPdf:
        final pdfBytes = await buildTestPdfBytes(
          printerName: printerName,
          targetInfo: '$host:$port',
          protocolLabel: 'IPP Silent (HP / AirPrint)',
          paperWidthMm: paperWidthMm,
          customNote: customNote,
          billLabel: billLabel,
        );
        return _sendIppPrintJob(
          printerName: printerName,
          host: host,
          port: port,
          pdfBytes: pdfBytes,
          paperWidthMm: paperWidthMm,
          timeout: timeout,
        );

      case PrinterProtocol.hpPcl:
        final pclBytes = buildHpPclTestPage(
          printerName: printerName,
          ipAddress: host,
          port: port,
          customNote: customNote,
          billLabel: billLabel,
        );
        return _sendRawTcpPayload(
          printerName: printerName,
          host: host,
          port: port,
          protocolLabel: 'HP PCL',
          payload: pclBytes,
          timeout: timeout,
        );

      case PrinterProtocol.rawPdf:
        final pdfBytes = await buildTestPdfBytes(
          printerName: printerName,
          targetInfo: '$host:$port',
          protocolLabel: 'Raw PDF (TCP)',
          paperWidthMm: paperWidthMm,
          customNote: customNote,
          billLabel: billLabel,
        );
        return _sendRawTcpPayload(
          printerName: printerName,
          host: host,
          port: port,
          protocolLabel: 'Raw PDF',
          payload: pdfBytes,
          timeout: timeout,
        );

      case PrinterProtocol.escPos:
        final escPosBytes = buildEscPosTestReceipt(
          printerName: printerName,
          ipAddress: host,
          port: port,
          paperWidthMm: paperWidthMm,
          customNote: customNote,
          billLabel: billLabel,
        );
        return _sendRawTcpPayload(
          printerName: printerName,
          host: host,
          port: port,
          protocolLabel: 'ESC/POS',
          payload: escPosBytes,
          timeout: timeout,
        );

      case PrinterProtocol.system:
        return sendSystemTestPrint(
          printerName: printerName,
          paperWidthMm: paperWidthMm,
          customNote: customNote,
        );
    }
  }

  /// Dispatches separate, distinct test bills to multiple WLAN printers concurrently.
  Future<Map<int, PrinterTestResult>> sendMultiPrinterTestPrints({
    required List<LocalPrinterConfig> printers,
    required int paperWidthMm,
    String? customNote,
  }) async {
    final results = <int, PrinterTestResult>{};
    final networkPrinters = printers.where((p) => p.id != null && p.protocol.isNetwork).toList();

    await Future.wait(
      List.generate(networkPrinters.length, (idx) async {
        final printer = networkPrinters[idx];
        final billNum = idx + 1;
        final effectivePaper = (printer.protocol == PrinterProtocol.ippPdf ||
                printer.protocol == PrinterProtocol.hpPcl ||
                printer.protocol == PrinterProtocol.rawPdf)
            ? paperWidthA4
            : paperWidthMm;

        final res = await sendNetworkTestPrint(
          printerName: printer.printerName,
          ipAddress: printer.ipAddress,
          port: printer.port,
          protocol: printer.protocol,
          paperWidthMm: effectivePaper,
          billLabel: 'BILL #$billNum - ${printer.printerName}',
          customNote: (customNote?.trim().isNotEmpty ?? false)
              ? '${customNote!.trim()} (Printer #$billNum)'
              : 'Simultaneous multi-printer test — Bill #$billNum',
        );
        results[printer.id!] = res;
      }),
    );

    return results;
  }

  Future<PrinterTestResult> _sendRawTcpPayload({
    required String printerName,
    required String host,
    required int port,
    required String protocolLabel,
    required List<int> payload,
    required Duration timeout,
  }) async {
    final sw = Stopwatch()..start();
    Socket? socket;
    try {
      socket = await Socket.connect(host, port, timeout: timeout);
      socket.add(payload);
      await socket.flush();
      // Give Wi-Fi printer modules time to drain their TCP receive buffer before closing.
      await Future<void>.delayed(const Duration(milliseconds: 400));
      sw.stop();
      return PrinterTestResult(
        success: true,
        latencyMs: sw.elapsedMilliseconds,
        bytesSent: payload.length,
        message: 'Sent $protocolLabel test bill to "$printerName" ($host:$port) — '
            '${payload.length} bytes in ${sw.elapsedMilliseconds} ms.',
      );
    } on SocketException catch (e) {
      sw.stop();
      return PrinterTestResult(
        success: false,
        latencyMs: sw.elapsedMilliseconds,
        message: _formatSocketError(host, port, e),
      );
    } on TimeoutException {
      sw.stop();
      return PrinterTestResult(
        success: false,
        latencyMs: sw.elapsedMilliseconds,
        message: 'Timed out sending $protocolLabel job to $host:$port after ${timeout.inSeconds}s.',
      );
    } catch (e) {
      sw.stop();
      return PrinterTestResult(
        success: false,
        latencyMs: sw.elapsedMilliseconds,
        message: 'Failed to print ($protocolLabel) to $host:$port: $e',
      );
    } finally {
      try {
        await socket?.close();
      } catch (_) {}
    }
  }

  /// Extracts the preferred Apple Raster (`image/urf`) DPI from an IPP attributes response.
  /// Prefers 300 dpi if supported (faster), otherwise uses the printer's supported RS value (e.g. 600).
  static int parseUrfPreferredDpi(String ippAsciiText) {
    final matches = RegExp(r'RS(\d+)(?:-(\d+))?').allMatches(ippAsciiText);
    final dpis = <int>[];
    for (final m in matches) {
      final first = int.tryParse(m.group(1) ?? '');
      final second = int.tryParse(m.group(2) ?? '');
      if (first != null && first >= 150 && first <= 1200) dpis.add(first);
      if (second != null && second >= 150 && second <= 1200) dpis.add(second);
    }
    if (dpis.isEmpty) return 600;
    if (dpis.contains(300)) return 300;
    if (dpis.contains(600)) return 600;
    dpis.sort();
    return dpis.first;
  }

  Future<_IppCapabilities?> _discoverIppCapabilities({
    required String host,
    required int port,
    required Duration timeout,
  }) async {
    // Check /ipp/printer and /ipp/print (HP LaserJet M130fw uses /ipp/printer)
    const paths = ['/ipp/printer', '/ipp/print', '/'];
    String lastError = 'No IPP endpoint responded on $host:$port.';

    for (final path in paths) {
      final printerUri = 'ipp://$host:$port$path';
      final body = buildIppGetAttributesRequest(printerUri: printerUri);
      final resp = await _postIpp(
        host: host,
        port: port,
        path: path,
        body: body,
        timeout: timeout,
      );

      if (resp.error != null) {
        lastError = resp.error!;
        continue;
      }

      if (resp.httpStatus == 200) {
        final ippCode = parseIppStatusCode(resp.bytes);
        if (ippCode != null && ippCode <= 0x00FF) {
          final asciiText = _extractPrintableAscii(resp.bytes);
          return _IppCapabilities(
            scheme: resp.scheme,
            path: path,
            supportsPdf: asciiText.contains('application/pdf'),
            supportsUrf: asciiText.contains('image/urf'),
            supportsPclm: asciiText.contains('application/PCLm'),
            urfDpi: parseUrfPreferredDpi(asciiText),
          );
        }
        lastError = 'IPP endpoint $path returned status 0x${(ippCode ?? 0).toRadixString(16)}.';
      } else {
        lastError = 'HTTP ${resp.httpStatus} at ${resp.scheme}://$host:$port$path.';
      }
    }

    return _IppCapabilities.failed(lastError);
  }

  Future<PrinterTestResult> _probeIppPrinter({
    required String host,
    required int port,
    required Duration timeout,
  }) async {
    final sw = Stopwatch()..start();
    final caps = await _discoverIppCapabilities(host: host, port: port, timeout: timeout);
    sw.stop();

    if (caps == null || !caps.ok) {
      return PrinterTestResult(
        success: false,
        latencyMs: sw.elapsedMilliseconds,
        message: '${caps?.error ?? "IPP unreachable on $host:$port."} '
            'Verify port 631 is open or try HP PCL (port 9100).',
      );
    }

    final formats = <String>[
      if (caps.supportsPdf) 'PDF',
      if (caps.supportsUrf) 'AirPrint/URF (${caps.urfDpi}dpi)',
      if (caps.supportsPclm) 'PCLm',
    ];
    final fmtNote = formats.isNotEmpty ? ' • Supports: ${formats.join(", ")}' : '';
    return PrinterTestResult(
      success: true,
      latencyMs: sw.elapsedMilliseconds,
      message: 'IPP ready at ${caps.scheme}://$host:$port${caps.path} (${sw.elapsedMilliseconds} ms)$fmtNote.',
    );
  }

  Future<PrinterTestResult> _sendIppPrintJob({
    required String printerName,
    required String host,
    required int port,
    required Uint8List pdfBytes,
    required int paperWidthMm,
    required Duration timeout,
  }) async {
    final sw = Stopwatch()..start();

    // 1. Discover exact working IPP endpoint & supported document formats
    final caps = await _discoverIppCapabilities(host: host, port: port, timeout: timeout);
    final pathsToTry = (caps != null && caps.ok)
        ? <String>[caps.path]
        : const <String>['/ipp/printer', '/ipp/print', '/'];

    final bool preferUrf = caps != null && caps.ok && !caps.supportsPdf && caps.supportsUrf;
    final int urfDpi = caps?.urfDpi ?? 600;

    // Build candidate (format, payload) pairs in priority order
    final jobsToTry = <MapEntry<String, Uint8List>>[];
    if (preferUrf) {
      try {
        final urfBytes = await rasterizePdfToUrf(
          pdfBytes: pdfBytes,
          targetDpi: urfDpi,
          paperWidthMm: paperWidthMm,
        );
        jobsToTry.add(MapEntry('image/urf', urfBytes));
      } catch (e) {
        developer.log('URF rasterization fallback note: $e', name: 'PrinterTestService');
      }
      jobsToTry.add(MapEntry('application/octet-stream', pdfBytes));
    } else {
      jobsToTry.add(MapEntry('application/pdf', pdfBytes));
      if (caps == null || !caps.ok || caps.supportsUrf) {
        try {
          final urfBytes = await rasterizePdfToUrf(
            pdfBytes: pdfBytes,
            targetDpi: urfDpi,
            paperWidthMm: paperWidthMm,
          );
          jobsToTry.add(MapEntry('image/urf', urfBytes));
        } catch (_) {}
      }
      jobsToTry.add(MapEntry('application/octet-stream', pdfBytes));
    }

    String lastError = 'IPP print failed on $host:$port.';

    for (final path in pathsToTry) {
      final printerUri = 'ipp://$host:$port$path';
      for (final job in jobsToTry) {
        final format = job.key;
        final docBytes = job.value;
        final ippPayload = buildIppPrintJobRequest(
          printerUri: printerUri,
          jobName: 'Nembus POS - $printerName',
          documentFormat: format,
          documentBytes: docBytes,
        );

        final resp = await _postIpp(
          host: host,
          port: port,
          path: path,
          body: ippPayload,
          timeout: timeout,
        );

        if (resp.error != null) {
          lastError = resp.error!;
          break;
        }

        if (resp.httpStatus == 200) {
          final ippCode = parseIppStatusCode(resp.bytes);
          if (ippCode != null && ippCode <= 0x00FF) {
            sw.stop();
            final modeDesc = format == 'image/urf' ? 'image/urf @ ${urfDpi}dpi' : format;
            return PrinterTestResult(
              success: true,
              latencyMs: sw.elapsedMilliseconds,
              bytesSent: docBytes.length,
              message: 'Silent IPP print sent to "$printerName" (${resp.scheme}://$host:$port$path, '
                  '$modeDesc) — ${docBytes.length} bytes in ${sw.elapsedMilliseconds} ms.',
            );
          }

          final codeHex = '0x${(ippCode ?? 0).toRadixString(16).padLeft(4, '0')}';
          lastError = 'IPP rejected $format at $path (status $codeHex).';
          // 0x040A = document-format-not-supported, 0x040B = attribute-or-values-not-supported -> try next format
          if (ippCode == 0x040A || ippCode == 0x040B) {
            continue;
          }
          break;
        } else {
          lastError = 'HTTP ${resp.httpStatus} from ${resp.scheme}://$host:$port$path.';
          if (resp.httpStatus == 404) {
            break;
          }
        }
      }
    }

    sw.stop();
    return PrinterTestResult(
      success: false,
      latencyMs: sw.elapsedMilliseconds,
      message: '$lastError If this HP printer supports PCL5, try "HP PCL Text (Port 9100)".',
    );
  }

  /// Sends an IPP HTTP POST, automatically falling back to HTTPS (IPPS) on 426/301/302 or TLS errors.
  Future<_IppHttpResponse> _postIpp({
    required String host,
    required int port,
    required String path,
    required Uint8List body,
    required Duration timeout,
  }) async {
    Future<_IppHttpResponse> attempt(String scheme) async {
      final client = HttpClient();
      client.connectionTimeout = timeout;
      // Allow the printer's local self-signed TLS certificate only for this target host.
      client.badCertificateCallback = (cert, certHost, certPort) => certHost == host;
      try {
        final uri = Uri(scheme: scheme, host: host, port: port, path: path);
        final req = await client.postUrl(uri).timeout(timeout);
        req.headers.set(HttpHeaders.contentTypeHeader, 'application/ipp');
        req.headers.set(HttpHeaders.acceptHeader, 'application/ipp');
        req.contentLength = body.length;
        req.add(body);
        final res = await req.close().timeout(timeout);
        final builder = BytesBuilder();
        await for (final chunk in res) {
          builder.add(chunk);
        }
        return _IppHttpResponse(
          scheme: scheme,
          httpStatus: res.statusCode,
          bytes: builder.toBytes(),
        );
      } on SocketException catch (e) {
        return _IppHttpResponse(
          scheme: scheme,
          httpStatus: 0,
          bytes: Uint8List(0),
          error: _formatSocketError(host, port, e),
        );
      } on TimeoutException {
        return _IppHttpResponse(
          scheme: scheme,
          httpStatus: 0,
          bytes: Uint8List(0),
          error: 'Timed out connecting to $scheme://$host:$port$path.',
        );
      } catch (e) {
        return _IppHttpResponse(
          scheme: scheme,
          httpStatus: 0,
          bytes: Uint8List(0),
          error: 'IPP $scheme error ($host:$port$path): $e',
        );
      } finally {
        client.close(force: true);
      }
    }

    final first = await attempt('http');
    // HP printers commonly respond 426 Upgrade Required (or 301/302/400) when IPPS/TLS is required.
    if (first.error == null &&
        (first.httpStatus == 426 ||
            first.httpStatus == 301 ||
            first.httpStatus == 302 ||
            first.httpStatus == 400)) {
      final tls = await attempt('https');
      if (tls.error == null && tls.httpStatus > 0) {
        return tls;
      }
    }
    return first;
  }

  /// Opens the OS System Print dialog with a sample test slip PDF.
  Future<PrinterTestResult> sendSystemTestPrint({
    required String printerName,
    int paperWidthMm = 80,
    String? customNote,
  }) async {
    try {
      final pageFormat = paperWidthMm <= 58
          ? PdfPageFormat.roll57
          : (paperWidthMm <= 80 ? PdfPageFormat.roll80 : PdfPageFormat.a4);
      final printed = await Printing.layoutPdf(
        name: 'Printer_Test_${printerName.replaceAll(RegExp(r'[^a-zA-Z0-9]'), '_')}',
        format: pageFormat,
        onLayout: (format) => buildTestPdfBytes(
          printerName: printerName,
          targetInfo: 'OS System Print',
          protocolLabel: 'AirPrint / OS Print',
          paperWidthMm: paperWidthMm,
          customNote: customNote,
        ),
      );

      return PrinterTestResult(
        success: printed,
        message: printed
            ? 'System print dialog completed for "$printerName".'
            : 'System print dialog was cancelled.',
      );
    } catch (e) {
      return PrinterTestResult(
        success: false,
        message: 'System print failed: $e',
      );
    }
  }

  static String _extractPrintableAscii(Uint8List bytes) {
    final buf = StringBuffer();
    for (final b in bytes) {
      if (b >= 32 && b <= 126) {
        buf.writeCharCode(b);
      } else {
        buf.write(' ');
      }
    }
    return buf.toString();
  }

  static String _formatTimestamp(DateTime now) {
    return '${now.year.toString().padLeft(4, '0')}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')} '
        '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}:${now.second.toString().padLeft(2, '0')}';
  }

  static String _formatSocketError(String host, int port, SocketException e) {
    final osMsg = e.osError?.message ?? e.message;
    return 'Cannot reach $host:$port ($osMsg). '
        'Check that the printer is on the same Wi-Fi/WLAN, IP is correct, and port $port is open.';
  }
}

class _IppHttpResponse {
  final String scheme;
  final int httpStatus;
  final Uint8List bytes;
  final String? error;

  const _IppHttpResponse({
    required this.scheme,
    required this.httpStatus,
    required this.bytes,
    this.error,
  });
}

class _IppCapabilities {
  final bool ok;
  final String scheme;
  final String path;
  final bool supportsPdf;
  final bool supportsUrf;
  final bool supportsPclm;
  final int urfDpi;
  final String? error;

  const _IppCapabilities({
    required this.scheme,
    required this.path,
    required this.supportsPdf,
    required this.supportsUrf,
    required this.supportsPclm,
    required this.urfDpi,
  })  : ok = true,
        error = null;

  const _IppCapabilities.failed(this.error)
      : ok = false,
        scheme = 'http',
        path = '/ipp/printer',
        supportsPdf = false,
        supportsUrf = false,
        supportsPclm = false,
        urfDpi = 600;
}
