import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_mobile/screens/printer_test_screen.dart';
import 'package:pos_mobile/services/printer_test_service.dart';

class _FakePrinterTestService implements PrinterTestService {
  final List<LocalPrinterConfig> _items = [];
  int _nextId = 1;
  bool shouldSucceed = true;
  final List<Map<String, dynamic>> sentJobs = [];

  @override
  Future<List<LocalPrinterConfig>> loadPrinters() async {
    return List<LocalPrinterConfig>.from(_items);
  }

  @override
  Future<LocalPrinterConfig> savePrinter(LocalPrinterConfig config) async {
    if (config.isDefault) {
      for (var i = 0; i < _items.length; i++) {
        _items[i] = _items[i].copyWith(isDefault: false);
      }
    }
    if (config.id != null) {
      final idx = _items.indexWhere((p) => p.id == config.id);
      if (idx >= 0) {
        _items[idx] = config;
        return config;
      }
    }
    final created = config.copyWith(id: _nextId++);
    _items.add(created);
    return created;
  }

  @override
  Future<void> setDefaultPrinter(int id) async {
    for (var i = 0; i < _items.length; i++) {
      _items[i] = _items[i].copyWith(isDefault: _items[i].id == id);
    }
  }

  @override
  Future<void> deletePrinter(int id) async {
    _items.removeWhere((p) => p.id == id);
  }

  @override
  Future<PrinterTestResult> testConnection({
    required String ipAddress,
    int port = 9100,
    PrinterProtocol protocol = PrinterProtocol.escPos,
    Duration timeout = const Duration(seconds: 4),
  }) async {
    final err = PrinterTestService.validateNetworkTarget(ipAddress, port);
    if (err != null) {
      return PrinterTestResult(success: false, message: err);
    }
    return PrinterTestResult(
      success: shouldSucceed,
      latencyMs: 12,
      message: shouldSucceed
          ? 'Connected to $ipAddress:$port (${protocol.shortLabel}) in 12 ms.'
          : 'Cannot reach $ipAddress:$port',
    );
  }

  @override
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
    final err = PrinterTestService.validateNetworkTarget(ipAddress, port);
    if (err != null) {
      return PrinterTestResult(success: false, message: err);
    }
    sentJobs.add({
      'name': printerName,
      'ip': ipAddress,
      'port': port,
      'protocol': protocol,
      'billLabel': billLabel,
    });
    return PrinterTestResult(
      success: shouldSucceed,
      latencyMs: 18,
      bytesSent: 512,
      message: shouldSucceed
          ? 'Sent ${protocol.shortLabel} test bill to "$printerName" ($ipAddress:$port) — 512 bytes in 18 ms.'
          : 'Failed to print to $ipAddress:$port',
    );
  }

  @override
  Future<Map<int, PrinterTestResult>> sendMultiPrinterTestPrints({
    required List<LocalPrinterConfig> printers,
    required int paperWidthMm,
    String? customNote,
  }) async {
    final results = <int, PrinterTestResult>{};
    for (var i = 0; i < printers.length; i++) {
      final p = printers[i];
      if (p.id == null) continue;
      results[p.id!] = await sendNetworkTestPrint(
        printerName: p.printerName,
        ipAddress: p.ipAddress,
        port: p.port,
        protocol: p.protocol,
        paperWidthMm: paperWidthMm,
        billLabel: 'BILL #${i + 1} - ${p.printerName}',
        customNote: customNote,
      );
    }
    return results;
  }

  @override
  Future<PrinterTestResult> sendSystemTestPrint({
    required String printerName,
    int paperWidthMm = 80,
    String? customNote,
  }) async {
    return PrinterTestResult(
      success: shouldSucceed,
      message: 'System print dialog completed for "$printerName".',
    );
  }
}

void main() {
  group('PrinterTestService builders & protocols', () {
    test('validates IPv4 and port ranges', () {
      expect(PrinterTestService.validateNetworkTarget('192.168.18.116', 631), isNull);
      expect(PrinterTestService.validateNetworkTarget('192.168.18.116', 9100), isNull);
      expect(PrinterTestService.validateNetworkTarget('', 9100), isNotNull);
      expect(PrinterTestService.validateNetworkTarget('192.168.18.116', 0), isNotNull);
      expect(PrinterTestService.validateNetworkTarget('192.168.18.116', 70000), isNotNull);
    });

    test('round-trips PrinterProtocol DB serialization', () {
      for (final proto in PrinterProtocol.values) {
        expect(PrinterProtocolX.fromDbValue(proto.dbValue), proto);
      }
      // Legacy 'Network' values remain backwards compatible
      expect(PrinterProtocolX.fromDbValue('Network', port: 9100), PrinterProtocol.escPos);
      expect(PrinterProtocolX.fromDbValue('Network', port: 631), PrinterProtocol.ippPdf);
    });

    test('builds ESC/POS test receipt with init, CRLF text, note, and cut commands', () {
      final bytes = PrinterTestService.buildEscPosTestReceipt(
        printerName: 'Bar Printer',
        ipAddress: '192.168.1.51',
        port: 9100,
        paperWidthMm: 80,
        customNote: 'Checking bar WLAN printer',
        timestamp: DateTime(2026, 12, 4, 14, 30, 0),
      );

      expect(bytes[0], 0x1B);
      expect(bytes[1], 0x40);
      expect(bytes.sublist(bytes.length - 4), [0x1D, 0x56, 66, 0]);

      final decoded = utf8.decode(bytes, allowMalformed: true);
      expect(decoded, contains('NEMBUS POS\r\n'));
      expect(decoded, contains('Bar Printer'));
      expect(decoded, contains('192.168.1.51:9100'));
      expect(decoded, contains('Checking bar WLAN printer'));
    });

    test('builds HP PCL/PJL test page with UEL, PCL reset, and Form Feed', () {
      final bytes = PrinterTestService.buildHpPclTestPage(
        printerName: 'HP LaserJet',
        ipAddress: '192.168.18.116',
        port: 9100,
        customNote: 'KARAHI',
        billLabel: 'BILL #1 - KITCHEN',
      );
      final decoded = utf8.decode(bytes, allowMalformed: true);
      expect(decoded, startsWith('\x1B%-12345X@PJL JOB'));
      expect(decoded, contains('@PJL ENTER LANGUAGE = PCL'));
      expect(decoded, contains('\x1B&k2G'));
      expect(decoded, contains('BILL #1 - KITCHEN'));
      expect(decoded, contains('NOTE: KARAHI'));
      expect(bytes.contains(0x0C), isTrue); // Form Feed ejects the LaserJet page
      expect(decoded, contains('@PJL EOJ'));
    });

    test('builds RFC 8011 IPP Print-Job binary packet and parses IPP status', () {
      final fakePdf = Uint8List.fromList(utf8.encode('%PDF-1.4\n%%EOF'));
      final req = PrinterTestService.buildIppPrintJobRequest(
        printerUri: 'ipp://192.168.18.116:631/ipp/print',
        jobName: 'Test Bill',
        documentFormat: 'application/pdf',
        documentBytes: fakePdf,
      );

      // IPP 1.1 (0x01, 0x01) + Print-Job (0x00, 0x02)
      expect(req.sublist(0, 4), [0x01, 0x01, 0x00, 0x02]);
      final decoded = utf8.decode(req, allowMalformed: true);
      expect(decoded, contains('attributes-charset'));
      expect(decoded, contains('ipp://192.168.18.116:631/ipp/print'));
      expect(decoded, contains('application/pdf'));
      expect(decoded, endsWith('%PDF-1.4\n%%EOF'));

      // Parse status codes
      expect(
        PrinterTestService.parseIppStatusCode(Uint8List.fromList([0x01, 0x01, 0x00, 0x00])),
        0x0000,
      );
      expect(
        PrinterTestService.parseIppStatusCode(Uint8List.fromList([0x01, 0x01, 0x04, 0x0A])),
        0x040A,
      );
    });

    test('encodes Apple Raster (image/urf) W8 grayscale page with UNIRAST header and PackBits RLE', () {
      // 4x2 source image: row 0 = [black, black, white, white], row 1 = all white
      final gray = Uint8List.fromList([0x00, 0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
      final urf = PrinterTestService.encodeUrfGrayscalePage(
        grayPixels: gray,
        srcWidth: 4,
        srcHeight: 2,
        targetWidth: 8,
        targetHeight: 4,
        dpi: 600,
      );

      // UNIRAST magic (8 bytes) + pageCount=1 (4 bytes)
      expect(utf8.decode(urf.sublist(0, 7)), 'UNIRAST');
      expect(urf[7], 0x00);
      expect(urf.sublist(8, 12), [0, 0, 0, 1]);

      // 32-byte page header: bpp=8, colorspace=0 (W8), duplex=0, quality=4
      expect(urf[12], 8);
      expect(urf[13], 0);
      expect(urf[14], 0);
      expect(urf[15], 4);

      // Width=8 at offset 12+12=24, Height=4 at 28, DPI=600 (0x0258) at 32
      expect(urf.sublist(24, 28), [0, 0, 0, 8]);
      expect(urf.sublist(28, 32), [0, 0, 0, 4]);
      expect(urf.sublist(32, 36), [0, 0, 0x02, 0x58]);

      // Scanline payload starts at byte 44:
      // Row 0 repeated 2x (line_repeat=1): 4 black pixels [code=3, 0x00] + white-EOL [0x80]
      // Row 1 repeated 2x (line_repeat=1): all white -> [0x80]
      expect(urf.sublist(44), [1, 3, 0x00, 0x80, 1, 0x80]);

      // Resolution parsing from HP M130fw urf-supported string
      expect(PrinterTestService.parseUrfPreferredDpi('V1.4 W8 RS600'), 600);
      expect(PrinterTestService.parseUrfPreferredDpi('V1.4 W8 RS300-600'), 300);

      // RGBA blending onto white
      final blended = PrinterTestService.rgbaToGrayscaleOnWhite(
        Uint8List.fromList([0, 0, 0, 255, 0, 0, 0, 0]),
        2,
      );
      expect(blended, [0, 255]);
    });
  });

  group('PrinterTestScreen UI', () {
    testWidgets('saves multiple WLAN printers with different protocols and prints to all simultaneously',
        (tester) async {
      tester.view.physicalSize = const Size(1280, 960);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final fakeService = _FakePrinterTestService();

      await tester.pumpWidget(
        MaterialApp(
          home: PrinterTestScreen(service: fakeService),
        ),
      );
      await tester.pumpAndSettle();

      // 1. Add HP LaserJet using IPP Silent PDF (:631 default)
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Printer Name'),
        'HP LaserJet',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, 'IP Address'),
        '192.168.18.116',
      );
      await tester.tap(find.text('Save Printer'));
      await tester.pumpAndSettle();

      expect(find.text('HP LaserJet'), findsOneWidget);
      expect(find.text('IPP Silent (HP / AirPrint) • 192.168.18.116:631'), findsOneWidget);

      // 2. Add Kitchen Thermal Printer using ESC/POS (:9100 auto-selected)
      await tester.tap(find.text('ESC/POS Thermal (:9100)'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Printer Name'),
        'Kitchen Thermal',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, 'IP Address'),
        '192.168.18.120',
      );
      await tester.tap(find.text('Save Printer'));
      await tester.pumpAndSettle();

      expect(find.text('Kitchen Thermal'), findsOneWidget);
      expect(find.text('ESC/POS Thermal • 192.168.18.120:9100'), findsOneWidget);

      // 3. Run simultaneous multi-printer test print
      await tester.tap(find.text('Test All (2)'));
      await tester.pumpAndSettle();

      expect(fakeService.sentJobs.length, 2);
      expect(fakeService.sentJobs[0]['ip'], '192.168.18.116');
      expect(fakeService.sentJobs[0]['port'], 631);
      expect(fakeService.sentJobs[0]['protocol'], PrinterProtocol.ippPdf);
      expect(fakeService.sentJobs[0]['billLabel'], 'BILL #1 - HP LaserJet');

      expect(fakeService.sentJobs[1]['ip'], '192.168.18.120');
      expect(fakeService.sentJobs[1]['port'], 9100);
      expect(fakeService.sentJobs[1]['protocol'], PrinterProtocol.escPos);
      expect(fakeService.sentJobs[1]['billLabel'], 'BILL #2 - Kitchen Thermal');

      expect(find.textContaining('2/2 WLAN printers'), findsOneWidget);
    });
  });
}
