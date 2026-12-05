import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

import '../services/printer_test_service.dart';

/// Standalone Printer Configuration & Test Print screen.
/// Supports configuring multiple WLAN printers (ESC/POS Thermal, IPP Silent PDF,
/// HP PCL, Raw PDF) and OS System print, plus simultaneous multi-printer test bills.
class PrinterTestScreen extends StatefulWidget {
  final PrinterTestService? service;

  const PrinterTestScreen({super.key, this.service});

  @override
  State<PrinterTestScreen> createState() => _PrinterTestScreenState();
}

class _PrinterTestScreenState extends State<PrinterTestScreen> {
  // Nembus POS Dark Slate Palette
  static const Color _bgDark = Color(0xFF0F172A);
  static const Color _cardBg = Color(0xFF1E293B);
  static const Color _surfaceElevated = Color(0xFF0B1220);
  static const Color _borderColor = Color(0xFF334155);
  static const Color _primarySky = Color(0xFF38BDF8);
  static const Color _emerald = Color(0xFF10B981);
  static const Color _rose = Color(0xFFEF4444);
  static const Color _amber = Color(0xFFF59E0B);
  static const Color _indigo = Color(0xFF818CF8);
  static const Color _textMuted = Color(0xFF94A3B8);

  late final PrinterTestService _service;

  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _ipController = TextEditingController();
  final _portController = TextEditingController(text: '9100');
  final _testNoteController = TextEditingController();

  int? _editingPrinterId;
  bool _isNetworkMode = true;
  PrinterProtocol _networkProtocol = PrinterProtocol.ippPdf;
  int _paperWidthMm = PrinterTestService.paperWidthA4; // 80 | 58 | 210 (A4)
  bool _isDefault = false;

  List<LocalPrinterConfig> _savedPrinters = [];
  final Map<int, PrinterTestResult> _printerResults = {};
  PrinterTestResult? _lastBannerResult;

  bool _isLoadingList = true;
  bool _isSaving = false;
  bool _isTestingFormConnection = false;
  bool _isPrintingFormTest = false;
  bool _isPrintingAll = false;
  int? _busyPrinterId;
  String? _busyPrinterAction; // 'ping' | 'print'

  PrinterProtocol get _activeProtocol =>
      _isNetworkMode ? _networkProtocol : PrinterProtocol.system;

  @override
  void initState() {
    super.initState();
    _service = widget.service ?? PrinterTestService();
    _portController.text = _networkProtocol.defaultPort.toString();
    _loadSavedPrinters();
  }

  @override
  void dispose() {
    _nameController.dispose();
    _ipController.dispose();
    _portController.dispose();
    _testNoteController.dispose();
    super.dispose();
  }

  Future<void> _loadSavedPrinters() async {
    setState(() => _isLoadingList = true);
    try {
      final list = await _service.loadPrinters();
      if (!mounted) return;
      setState(() {
        _savedPrinters = list;
        _isLoadingList = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoadingList = false;
        _lastBannerResult = PrinterTestResult(
          success: false,
          message: 'Failed to load saved printers: $e',
        );
      });
    }
  }

  void _selectNetworkProtocol(PrinterProtocol protocol) {
    setState(() {
      _networkProtocol = protocol;
      final currentPort = _portController.text.trim();
      if (currentPort.isEmpty || currentPort == '9100' || currentPort == '631') {
        _portController.text = protocol.defaultPort.toString();
      }
      if (protocol == PrinterProtocol.escPos &&
          _paperWidthMm == PrinterTestService.paperWidthA4) {
        _paperWidthMm = 80;
      } else if ((protocol == PrinterProtocol.ippPdf ||
              protocol == PrinterProtocol.hpPcl ||
              protocol == PrinterProtocol.rawPdf) &&
          _paperWidthMm != PrinterTestService.paperWidthA4) {
        _paperWidthMm = PrinterTestService.paperWidthA4;
      }
    });
  }

  void _resetForm() {
    setState(() {
      _editingPrinterId = null;
      _nameController.clear();
      _ipController.clear();
      _isNetworkMode = true;
      _networkProtocol = PrinterProtocol.ippPdf;
      _portController.text = _networkProtocol.defaultPort.toString();
      _paperWidthMm = PrinterTestService.paperWidthA4;
      _isDefault = false;
    });
  }

  void _populateFormForEdit(LocalPrinterConfig printer) {
    final proto = printer.protocol;
    setState(() {
      _editingPrinterId = printer.id;
      _nameController.text = printer.printerName;
      _isNetworkMode = proto.isNetwork;
      if (proto.isNetwork) {
        _networkProtocol = proto;
        _paperWidthMm = proto == PrinterProtocol.escPos
            ? 80
            : PrinterTestService.paperWidthA4;
      }
      _ipController.text = printer.ipAddress;
      _portController.text =
          (printer.port > 0 ? printer.port : proto.defaultPort).toString();
      _isDefault = printer.isDefault;
    });
  }

  Future<void> _savePrinterConfig() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;

    setState(() => _isSaving = true);
    try {
      final proto = _activeProtocol;
      final parsedPort =
          int.tryParse(_portController.text.trim()) ?? proto.defaultPort;
      final config = LocalPrinterConfig(
        id: _editingPrinterId,
        printerName: _nameController.text.trim(),
        connectionType: proto.dbValue,
        ipAddress: proto.isNetwork ? _ipController.text.trim() : '',
        port: proto.isNetwork ? parsedPort : 0,
        isDefault: _isDefault || _savedPrinters.isEmpty,
      );

      final isUpdate = _editingPrinterId != null;
      await _service.savePrinter(config);
      await _loadSavedPrinters();

      if (!mounted) return;
      _resetForm();
      setState(() {
        _lastBannerResult = PrinterTestResult(
          success: true,
          message: isUpdate
              ? 'Updated printer "${config.printerName}" (${proto.shortLabel}).'
              : 'Saved printer "${config.printerName}" (${proto.shortLabel}).',
        );
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _lastBannerResult = PrinterTestResult(
          success: false,
          message: 'Could not save printer: $e',
        );
      });
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<void> _testFormConnection() async {
    if (!_isNetworkMode) return;
    final ip = _ipController.text.trim();
    final port =
        int.tryParse(_portController.text.trim()) ?? _networkProtocol.defaultPort;

    setState(() => _isTestingFormConnection = true);
    final result = await _service.testConnection(
      ipAddress: ip,
      port: port,
      protocol: _networkProtocol,
    );
    if (!mounted) return;
    setState(() {
      _isTestingFormConnection = false;
      _lastBannerResult = result;
      if (_editingPrinterId != null) {
        _printerResults[_editingPrinterId!] = result;
      }
    });
  }

  Future<void> _runFormTestPrint() async {
    final name = _nameController.text.trim().isEmpty
        ? 'Test Printer'
        : _nameController.text.trim();
    final proto = _activeProtocol;

    setState(() => _isPrintingFormTest = true);
    final PrinterTestResult result;
    if (!proto.isNetwork) {
      result = await _service.sendSystemTestPrint(
        printerName: name,
        paperWidthMm: _paperWidthMm,
        customNote: _testNoteController.text.trim(),
      );
    } else {
      final ip = _ipController.text.trim();
      final port =
          int.tryParse(_portController.text.trim()) ?? proto.defaultPort;
      result = await _service.sendNetworkTestPrint(
        printerName: name,
        ipAddress: ip,
        port: port,
        protocol: proto,
        paperWidthMm: _paperWidthMm,
        customNote: _testNoteController.text.trim(),
      );
    }

    if (!mounted) return;
    setState(() {
      _isPrintingFormTest = false;
      _lastBannerResult = result;
      if (_editingPrinterId != null) {
        _printerResults[_editingPrinterId!] = result;
      }
    });
  }

  Future<void> _pingSavedPrinter(LocalPrinterConfig printer) async {
    if (printer.id == null) return;
    setState(() {
      _busyPrinterId = printer.id;
      _busyPrinterAction = 'ping';
    });
    final result = await _service.testConnection(
      ipAddress: printer.ipAddress,
      port: printer.port,
      protocol: printer.protocol,
    );
    if (!mounted) return;
    setState(() {
      _busyPrinterId = null;
      _busyPrinterAction = null;
      _printerResults[printer.id!] = result;
      _lastBannerResult = result;
    });
  }

  Future<void> _testPrintSavedPrinter(LocalPrinterConfig printer) async {
    if (printer.id == null) return;
    setState(() {
      _busyPrinterId = printer.id;
      _busyPrinterAction = 'print';
    });

    final proto = printer.protocol;
    final effectivePaper = (proto == PrinterProtocol.ippPdf ||
            proto == PrinterProtocol.hpPcl ||
            proto == PrinterProtocol.rawPdf)
        ? PrinterTestService.paperWidthA4
        : (_paperWidthMm == PrinterTestService.paperWidthA4 ? 80 : _paperWidthMm);

    final result = await _service.sendNetworkTestPrint(
      printerName: printer.printerName,
      ipAddress: printer.ipAddress,
      port: printer.port,
      protocol: proto,
      paperWidthMm: effectivePaper,
      customNote: _testNoteController.text.trim(),
    );

    if (!mounted) return;
    setState(() {
      _busyPrinterId = null;
      _busyPrinterAction = null;
      _printerResults[printer.id!] = result;
      _lastBannerResult = result;
    });
  }

  Future<void> _testPrintAllNetworkPrinters() async {
    final networkPrinters =
        _savedPrinters.where((p) => p.id != null && p.protocol.isNetwork).toList();
    if (networkPrinters.isEmpty) {
      setState(() {
        _lastBannerResult = PrinterTestResult(
          success: false,
          message: 'Save at least one Network (WLAN) printer first to run simultaneous printing.',
        );
      });
      return;
    }

    setState(() => _isPrintingAll = true);
    final results = await _service.sendMultiPrinterTestPrints(
      printers: networkPrinters,
      paperWidthMm: _paperWidthMm == PrinterTestService.paperWidthA4 ? 80 : _paperWidthMm,
      customNote: _testNoteController.text.trim(),
    );
    if (!mounted) return;

    int okCount = 0;
    final failedNames = <String>[];
    for (final p in networkPrinters) {
      final r = results[p.id!];
      if (r != null) {
        _printerResults[p.id!] = r;
        if (r.success) {
          okCount++;
        } else {
          failedNames.add(p.printerName);
        }
      }
    }

    final allSuccess = failedNames.isEmpty && okCount == networkPrinters.length;
    setState(() {
      _isPrintingAll = false;
      _lastBannerResult = PrinterTestResult(
        success: allSuccess,
        message: allSuccess
            ? 'Simultaneous test print sent separate bills to $okCount/${networkPrinters.length} WLAN printers.'
            : 'Printed to $okCount/${networkPrinters.length} printers. Failed: ${failedNames.join(", ")}.',
      );
    });
  }

  Future<void> _setDefault(LocalPrinterConfig printer) async {
    if (printer.id == null) return;
    await _service.setDefaultPrinter(printer.id!);
    await _loadSavedPrinters();
    if (!mounted) return;
    setState(() {
      _lastBannerResult = PrinterTestResult(
        success: true,
        message: '"${printer.printerName}" is now the default printer.',
      );
    });
  }

  Future<void> _confirmDeletePrinter(LocalPrinterConfig printer) async {
    if (printer.id == null) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: _cardBg,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: _borderColor),
        ),
        title: Text(
          'Delete Printer',
          style: GoogleFonts.inter(color: Colors.white, fontWeight: FontWeight.w700),
        ),
        content: Text(
          'Remove "${printer.printerName}" from saved printer configurations?',
          style: GoogleFonts.inter(color: Colors.white70, fontSize: 13.5),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel', style: TextStyle(color: _textMuted)),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: _rose, foregroundColor: Colors.white),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );

    if (confirmed != true) return;

    await _service.deletePrinter(printer.id!);
    if (_editingPrinterId == printer.id) {
      _resetForm();
    }
    _printerResults.remove(printer.id);
    await _loadSavedPrinters();
    if (!mounted) return;
    setState(() {
      _lastBannerResult = PrinterTestResult(
        success: true,
        message: 'Removed printer "${printer.printerName}".',
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _bgDark,
      appBar: AppBar(
        backgroundColor: _cardBg,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, color: Colors.white70, size: 18),
          onPressed: () => Navigator.of(context).pop(),
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Printer Configuration & Test',
              style: GoogleFonts.inter(
                color: Colors.white,
                fontWeight: FontWeight.w700,
                fontSize: 16,
              ),
            ),
            Text(
              'Silent WLAN multi-printer setup (HP IPP/PCL & ESC/POS Thermal)',
              style: GoogleFonts.inter(color: _textMuted, fontSize: 11),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Reload Saved Printers',
            icon: const Icon(Icons.refresh_rounded, color: _primarySky),
            onPressed: _loadSavedPrinters,
          ),
          const SizedBox(width: 6),
        ],
      ),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            final isWide = constraints.maxWidth >= 860;
            return SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_lastBannerResult != null) ...[
                    _buildResultBanner(_lastBannerResult!),
                    const SizedBox(height: 16),
                  ],
                  if (isWide)
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(flex: 5, child: _buildConfigFormCard()),
                        const SizedBox(width: 16),
                        Expanded(flex: 6, child: _buildSavedPrintersCard()),
                      ],
                    )
                  else ...[
                    _buildConfigFormCard(),
                    const SizedBox(height: 16),
                    _buildSavedPrintersCard(),
                  ],
                ],
              ),
            );
          },
        ),
      ),
    );
  }

  Widget _buildResultBanner(PrinterTestResult result) {
    final accent = result.success ? _emerald : _rose;
    final hh = result.timestamp.hour.toString().padLeft(2, '0');
    final mm = result.timestamp.minute.toString().padLeft(2, '0');
    final ss = result.timestamp.second.toString().padLeft(2, '0');

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: accent.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: accent.withValues(alpha: 0.45)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            result.success ? Icons.check_circle_rounded : Icons.error_outline_rounded,
            color: accent,
            size: 20,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  result.success ? 'Success • $hh:$mm:$ss' : 'Failed • $hh:$mm:$ss',
                  style: GoogleFonts.inter(
                    color: accent,
                    fontWeight: FontWeight.w700,
                    fontSize: 12,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  result.message,
                  style: GoogleFonts.inter(color: Colors.white, fontSize: 13),
                ),
              ],
            ),
          ),
          IconButton(
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(),
            icon: const Icon(Icons.close, color: Colors.white54, size: 18),
            onPressed: () => setState(() => _lastBannerResult = null),
          ),
        ],
      ),
    );
  }

  Widget _buildConfigFormCard() {
    final isEditing = _editingPrinterId != null;

    return Material(
      color: _cardBg,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: _borderColor),
      ),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: _primarySky.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(Icons.print_rounded, color: _primarySky, size: 20),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          isEditing ? 'Edit Printer Configuration' : 'Configure Printer',
                          style: GoogleFonts.inter(
                            color: Colors.white,
                            fontWeight: FontWeight.w700,
                            fontSize: 15,
                          ),
                        ),
                        Text(
                          'Configure WLAN protocol, IP & port for silent multi-printer billing',
                          style: GoogleFonts.inter(color: _textMuted, fontSize: 11.5),
                        ),
                      ],
                    ),
                  ),
                  if (isEditing)
                    TextButton(
                      onPressed: _resetForm,
                      child: const Text('Cancel Edit', style: TextStyle(color: _amber)),
                    ),
                ],
              ),
              const SizedBox(height: 16),

              // Connection Type Selector
              Text(
                'Connection Type',
                style: GoogleFonts.inter(color: _textMuted, fontSize: 12, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: _buildChoiceChip(
                      label: 'Network (WLAN)',
                      icon: Icons.wifi_rounded,
                      selected: _isNetworkMode,
                      onTap: () => setState(() => _isNetworkMode = true),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _buildChoiceChip(
                      label: 'System Print',
                      icon: Icons.print_outlined,
                      selected: !_isNetworkMode,
                      onTap: () => setState(() => _isNetworkMode = false),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),

              // Network Protocol Selector (Crucial for HP LaserJet vs ESC/POS Thermal)
              if (_isNetworkMode) ...[
                Text(
                  'WLAN Printer Protocol',
                  style: GoogleFonts.inter(color: _textMuted, fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    _buildProtocolChip(
                      protocol: PrinterProtocol.ippPdf,
                      label: 'IPP Silent (HP/AirPrint :631)',
                      icon: Icons.picture_as_pdf_rounded,
                    ),
                    _buildProtocolChip(
                      protocol: PrinterProtocol.hpPcl,
                      label: 'HP PCL Text (:9100)',
                      icon: Icons.description_outlined,
                    ),
                    _buildProtocolChip(
                      protocol: PrinterProtocol.escPos,
                      label: 'ESC/POS Thermal (:9100)',
                      icon: Icons.receipt_long_rounded,
                    ),
                    _buildProtocolChip(
                      protocol: PrinterProtocol.rawPdf,
                      label: 'Raw PDF (:9100)',
                      icon: Icons.bolt_rounded,
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  _networkProtocol.subtitle,
                  style: GoogleFonts.inter(color: _primarySky, fontSize: 11.5),
                ),
                const SizedBox(height: 14),
              ],

              // Printer Name
              TextFormField(
                controller: _nameController,
                style: GoogleFonts.inter(color: Colors.white, fontSize: 14),
                decoration: _inputDecoration(
                  label: 'Printer Name',
                  hint: 'e.g. Kitchen Printer, Bar Printer, HP Office',
                  icon: Icons.label_outline_rounded,
                ),
                validator: (val) {
                  if (val == null || val.trim().isEmpty) {
                    return 'Please enter a printer name.';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 14),

              // Network IP + Port
              if (_isNetworkMode) ...[
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      flex: 7,
                      child: TextFormField(
                        controller: _ipController,
                        keyboardType: const TextInputType.numberWithOptions(decimal: true),
                        style: GoogleFonts.inter(color: Colors.white, fontSize: 14),
                        decoration: _inputDecoration(
                          label: 'IP Address',
                          hint: '192.168.18.116',
                          icon: Icons.router_rounded,
                        ),
                        validator: (val) {
                          if (!_isNetworkMode) return null;
                          final port = int.tryParse(_portController.text.trim()) ??
                              _networkProtocol.defaultPort;
                          final err = PrinterTestService.validateNetworkTarget(val ?? '', port);
                          if (err != null && err.toLowerCase().contains('port')) return null;
                          return err;
                        },
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      flex: 3,
                      child: TextFormField(
                        controller: _portController,
                        keyboardType: TextInputType.number,
                        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                        style: GoogleFonts.inter(color: Colors.white, fontSize: 14),
                        decoration: _inputDecoration(
                          label: 'Port',
                          hint: _networkProtocol.defaultPort.toString(),
                        ),
                        validator: (val) {
                          if (!_isNetworkMode) return null;
                          final p = int.tryParse(val?.trim() ?? '');
                          if (p == null || p < 1 || p > 65535) {
                            return '1–65535';
                          }
                          return null;
                        },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
              ],

              // Paper Size Selector
              Text(
                'Paper Format (for test bill)',
                style: GoogleFonts.inter(color: _textMuted, fontSize: 12, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: _buildChoiceChip(
                      label: 'A4 (Laser)',
                      icon: Icons.article_outlined,
                      selected: _paperWidthMm == PrinterTestService.paperWidthA4,
                      onTap: () => setState(() => _paperWidthMm = PrinterTestService.paperWidthA4),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _buildChoiceChip(
                      label: '80mm Roll',
                      icon: Icons.receipt_long_rounded,
                      selected: _paperWidthMm == 80,
                      onTap: () => setState(() => _paperWidthMm = 80),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _buildChoiceChip(
                      label: '58mm Roll',
                      icon: Icons.receipt_rounded,
                      selected: _paperWidthMm == 58,
                      onTap: () => setState(() => _paperWidthMm = 58),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),

              // Optional Test Note
              TextFormField(
                controller: _testNoteController,
                style: GoogleFonts.inter(color: Colors.white, fontSize: 13.5),
                decoration: _inputDecoration(
                  label: 'Custom Test Note (Optional)',
                  hint: 'e.g. KARAHI — Kitchen Bill',
                  icon: Icons.notes_rounded,
                ),
              ),
              const SizedBox(height: 10),

              // Default Printer Switch
              SwitchListTile.adaptive(
                contentPadding: EdgeInsets.zero,
                activeThumbColor: _primarySky,
                activeTrackColor: _primarySky.withValues(alpha: 0.4),
                title: Text(
                  'Set as Default Printer',
                  style: GoogleFonts.inter(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w600),
                ),
                subtitle: Text(
                  'Mark this printer as primary in local_printer_configs',
                  style: GoogleFonts.inter(color: _textMuted, fontSize: 11),
                ),
                value: _isDefault,
                onChanged: (v) => setState(() => _isDefault = v),
              ),
              const SizedBox(height: 12),

              // Action Buttons
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  ElevatedButton.icon(
                    onPressed: _isSaving ? null : _savePrinterConfig,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: _primarySky,
                      foregroundColor: _bgDark,
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    icon: _isSaving
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2, color: _bgDark),
                          )
                        : Icon(isEditing ? Icons.save_as_rounded : Icons.save_rounded, size: 18),
                    label: Text(
                      isEditing ? 'Update Printer' : 'Save Printer',
                      style: GoogleFonts.inter(fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                  ),
                  if (_isNetworkMode)
                    OutlinedButton.icon(
                      onPressed: _isTestingFormConnection ? null : _testFormConnection,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        side: const BorderSide(color: _borderColor),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      icon: _isTestingFormConnection
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2, color: _primarySky),
                            )
                          : const Icon(Icons.network_check_rounded, size: 18, color: _primarySky),
                      label: Text(
                        'Test Connection',
                        style: GoogleFonts.inter(fontWeight: FontWeight.w600, fontSize: 13),
                      ),
                    ),
                  ElevatedButton.icon(
                    onPressed: _isPrintingFormTest ? null : _runFormTestPrint,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: _emerald,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    icon: _isPrintingFormTest
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : const Icon(Icons.print_rounded, size: 18),
                    label: Text(
                      'Run Test Print',
                      style: GoogleFonts.inter(fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildProtocolChip({
    required PrinterProtocol protocol,
    required String label,
    required IconData icon,
  }) {
    final selected = _networkProtocol == protocol;
    return InkWell(
      onTap: () => _selectNetworkProtocol(protocol),
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        decoration: BoxDecoration(
          color: selected ? _primarySky.withValues(alpha: 0.16) : _surfaceElevated,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: selected ? _primarySky : _borderColor),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: selected ? _primarySky : _textMuted),
            const SizedBox(width: 6),
            Text(
              label,
              style: GoogleFonts.inter(
                color: selected ? Colors.white : _textMuted,
                fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                fontSize: 12,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSavedPrintersCard() {
    final networkCount = _savedPrinters.where((p) => p.protocol.isNetwork).length;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: _cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _borderColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: _emerald.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(Icons.devices_rounded, color: _emerald, size: 20),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Saved Printers (${_savedPrinters.length})',
                      style: GoogleFonts.inter(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                        fontSize: 15,
                      ),
                    ),
                    Text(
                      'Stored locally in local_printer_configs',
                      style: GoogleFonts.inter(color: _textMuted, fontSize: 11.5),
                    ),
                  ],
                ),
              ),
              if (networkCount > 0)
                ElevatedButton.icon(
                  onPressed: _isPrintingAll ? null : _testPrintAllNetworkPrinters,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: _indigo,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                  icon: _isPrintingAll
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : const Icon(Icons.dynamic_feed_rounded, size: 16),
                  label: Text(
                    networkCount > 1 ? 'Test All ($networkCount)' : 'Test All',
                    style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 16),
          if (_isLoadingList)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 36),
              child: Center(child: CircularProgressIndicator(color: _primarySky)),
            )
          else if (_savedPrinters.isEmpty)
            Container(
              padding: const EdgeInsets.symmetric(vertical: 34, horizontal: 18),
              decoration: BoxDecoration(
                color: _surfaceElevated,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: _borderColor),
              ),
              child: Column(
                children: [
                  const Icon(Icons.print_disabled_rounded, color: _textMuted, size: 38),
                  const SizedBox(height: 10),
                  Text(
                    'No printers configured yet',
                    style: GoogleFonts.inter(
                      color: Colors.white,
                      fontWeight: FontWeight.w600,
                      fontSize: 14,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'For HP LaserJet (e.g. M130fw) over WLAN, choose "IPP Silent (HP/AirPrint :631)". '
                    'For thermal receipt printers, choose "ESC/POS Thermal (:9100)".',
                    textAlign: TextAlign.center,
                    style: GoogleFonts.inter(color: _textMuted, fontSize: 12),
                  ),
                ],
              ),
            )
          else
            ListView.separated(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: _savedPrinters.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, index) => _buildSavedPrinterTile(_savedPrinters[index]),
            ),
        ],
      ),
    );
  }

  Widget _buildSavedPrinterTile(LocalPrinterConfig printer) {
    final isBusy = _isPrintingAll || (_busyPrinterId != null && _busyPrinterId == printer.id);
    final isPinging = _busyPrinterId == printer.id && _busyPrinterAction == 'ping';
    final isPrinting = _isPrintingAll || (_busyPrinterId == printer.id && _busyPrinterAction == 'print');
    final lastRes = printer.id != null ? _printerResults[printer.id!] : null;
    final proto = printer.protocol;
    final isNetwork = proto.isNetwork;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: _surfaceElevated,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: _editingPrinterId == printer.id ? _primarySky : _borderColor,
          width: _editingPrinterId == printer.id ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                isNetwork ? Icons.wifi_rounded : Icons.print_rounded,
                color: isNetwork ? _primarySky : _amber,
                size: 20,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            printer.printerName,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                              fontSize: 14,
                            ),
                          ),
                        ),
                        if (printer.isDefault) ...[
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                            decoration: BoxDecoration(
                              color: _primarySky.withValues(alpha: 0.16),
                              borderRadius: BorderRadius.circular(6),
                              border: Border.all(color: _primarySky.withValues(alpha: 0.4)),
                            ),
                            child: Text(
                              'DEFAULT',
                              style: GoogleFonts.inter(
                                color: _primarySky,
                                fontSize: 9.5,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      isNetwork
                          ? '${proto.shortLabel} • ${printer.ipAddress}:${printer.port}'
                          : 'System Print Dialog',
                      style: GoogleFonts.inter(color: _textMuted, fontSize: 12),
                    ),
                  ],
                ),
              ),
              if (lastRes != null)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: (lastRes.success ? _emerald : _rose).withValues(alpha: 0.15),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    lastRes.success
                        ? (lastRes.latencyMs != null ? 'OK • ${lastRes.latencyMs}ms' : 'OK')
                        : 'FAILED',
                    style: GoogleFonts.inter(
                      color: lastRes.success ? _emerald : _rose,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              ElevatedButton.icon(
                onPressed: isBusy ? null : () => _testPrintSavedPrinter(printer),
                style: ElevatedButton.styleFrom(
                  backgroundColor: _emerald,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                icon: isPrinting
                    ? const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : const Icon(Icons.print_rounded, size: 15),
                label: Text(
                  'Test Print',
                  style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w700),
                ),
              ),
              if (isNetwork)
                OutlinedButton.icon(
                  onPressed: isBusy ? null : () => _pingSavedPrinter(printer),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: _primarySky,
                    side: const BorderSide(color: _borderColor),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  icon: isPinging
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2, color: _primarySky),
                        )
                      : const Icon(Icons.network_check_rounded, size: 15),
                  label: Text('Ping', style: GoogleFonts.inter(fontSize: 12, fontWeight: FontWeight.w600)),
                ),
              OutlinedButton.icon(
                onPressed: isBusy ? null : () => _populateFormForEdit(printer),
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.white70,
                  side: const BorderSide(color: _borderColor),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                icon: const Icon(Icons.edit_outlined, size: 15),
                label: Text('Edit', style: GoogleFonts.inter(fontSize: 12)),
              ),
              if (!printer.isDefault)
                OutlinedButton(
                  onPressed: isBusy ? null : () => _setDefault(printer),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: Colors.white70,
                    side: const BorderSide(color: _borderColor),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  child: Text('Set Default', style: GoogleFonts.inter(fontSize: 12)),
                ),
              IconButton(
                tooltip: 'Delete Printer',
                padding: const EdgeInsets.all(6),
                constraints: const BoxConstraints(),
                icon: const Icon(Icons.delete_outline_rounded, color: _rose, size: 19),
                onPressed: isBusy ? null : () => _confirmDeletePrinter(printer),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildChoiceChip({
    required String label,
    required IconData icon,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        decoration: BoxDecoration(
          color: selected ? _primarySky.withValues(alpha: 0.16) : _surfaceElevated,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: selected ? _primarySky : _borderColor),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 15, color: selected ? _primarySky : _textMuted),
            const SizedBox(width: 5),
            Flexible(
              child: Text(
                label,
                overflow: TextOverflow.ellipsis,
                style: GoogleFonts.inter(
                  color: selected ? Colors.white : _textMuted,
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                  fontSize: 12,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  InputDecoration _inputDecoration({
    required String label,
    String? hint,
    IconData? icon,
  }) {
    return InputDecoration(
      labelText: label,
      hintText: hint,
      labelStyle: GoogleFonts.inter(color: _textMuted, fontSize: 13),
      hintStyle: GoogleFonts.inter(color: Colors.white24, fontSize: 13),
      prefixIcon: icon != null ? Icon(icon, color: _textMuted, size: 18) : null,
      filled: true,
      fillColor: _surfaceElevated,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: _borderColor),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: _borderColor),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: _primarySky, width: 1.5),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: _rose),
      ),
    );
  }
}
