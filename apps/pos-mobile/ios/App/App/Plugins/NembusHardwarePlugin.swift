import Foundation
import Capacitor
import CoreBluetooth

@objc(NembusHardwarePlugin)
public class NembusHardwarePlugin: CAPPlugin, CAPBridgedPlugin, CBCentralManagerDelegate, CBPeripheralDelegate {
    public let identifier = "NembusHardwarePlugin"
    public let jsName = "NembusHardware"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "listPrinters", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "printBluetoothEscPos", returnType: CAPPluginReturnPromise)
    ]

    private static let fallbackMtuBytes = 20
    private static let scanDurationSeconds: TimeInterval = 2.5
    private static let scanStateWaitTimeoutSeconds: TimeInterval = 5.0
    private static let printTimeoutSeconds: TimeInterval = 15.0
    private static let withoutResponseDrainDelaySeconds: TimeInterval = 0.25

    private let bleQueue = DispatchQueue(label: "com.nembus.pos.hardware.ble")
    private var centralManager: CBCentralManager?

    // Scan state
    private var pendingScanCall: CAPPluginCall?
    private var scanWorkItem: DispatchWorkItem?
    private var discoveredPeripherals: [UUID: CBPeripheral] = [:]

    // Print job state
    private struct PrintJob {
        let call: CAPPluginCall
        let targetUUID: UUID
        let payload: Data
        var peripheral: CBPeripheral?
        var characteristic: CBCharacteristic?
        var writeType: CBCharacteristicWriteType = .withoutResponse
        var chunkSize: Int = NembusHardwarePlugin.fallbackMtuBytes
        var offset: Int = 0
        var awaitingFinalAck: Bool = false
        var isDraining: Bool = false
        var pendingServiceCount: Int = 0
        var lastDiscoveryError: String?
        var timeoutItem: DispatchWorkItem?
        var drainWorkItem: DispatchWorkItem?
    }

    private var activePrintJob: PrintJob?

    deinit {
        scanWorkItem?.cancel()
        activePrintJob?.timeoutItem?.cancel()
        activePrintJob?.drainWorkItem?.cancel()

        let manager = centralManager
        let peripheral = activePrintJob?.peripheral
        bleQueue.async {
            manager?.stopScan()
            if let peripheral = peripheral {
                peripheral.delegate = nil
                manager?.cancelPeripheralConnection(peripheral)
            }
            manager?.delegate = nil
        }
    }

    // MARK: - Plugin Methods

    @objc func listPrinters(_ call: CAPPluginCall) {
        bleQueue.async { [weak self] in
            guard let self = self else {
                call.reject("Plugin instance deallocated")
                return
            }

            if self.pendingScanCall != nil {
                call.reject("A Bluetooth printer scan is already in progress.")
                return
            }

            self.pendingScanCall = call
            self.discoveredPeripherals.removeAll()

            let manager = self.ensureCentralManagerLocked()
            switch manager.state {
            case .poweredOn:
                self.beginScanLocked(manager: manager)
            case .unauthorized:
                self.finishScanWithErrorLocked("Bluetooth permission is not granted.")
            case .unsupported:
                self.finishScanWithErrorLocked("Bluetooth Low Energy is not supported on this device.")
            case .poweredOff:
                self.finishScanWithErrorLocked("Bluetooth is turned off.")
            default:
                // Wait for centralManagerDidUpdateState callback, bounded by a timeout
                self.scanWorkItem?.cancel()
                let waitTimeout = DispatchWorkItem { [weak self] in
                    self?.finishScanWithErrorLocked("Bluetooth did not become ready before scan timed out.")
                }
                self.scanWorkItem = waitTimeout
                self.bleQueue.asyncAfter(deadline: .now() + Self.scanStateWaitTimeoutSeconds, execute: waitTimeout)
            }
        }
    }

    @objc func printBluetoothEscPos(_ call: CAPPluginCall) {
        guard let deviceAddress = call.getString("deviceAddress")?.trimmingCharacters(in: .whitespacesAndNewlines),
              !deviceAddress.isEmpty,
              let targetUUID = UUID(uuidString: deviceAddress) else {
            call.reject("Invalid or missing 'deviceAddress' (expected CoreBluetooth peripheral UUID).")
            return
        }

        guard let base64Data = call.getString("base64Data")?.trimmingCharacters(in: .whitespacesAndNewlines),
              !base64Data.isEmpty,
              let payload = Data(base64Encoded: base64Data),
              !payload.isEmpty else {
            call.reject("Invalid or missing 'base64Data' ESC/POS payload.")
            return
        }

        bleQueue.async { [weak self] in
            guard let self = self else {
                call.reject("Plugin instance deallocated")
                return
            }

            if self.activePrintJob != nil {
                call.reject("Another Bluetooth print job is currently in progress.")
                return
            }

            var job = PrintJob(call: call, targetUUID: targetUUID, payload: payload)
            let timeoutItem = DispatchWorkItem { [weak self] in
                self?.failActivePrintJobLocked("Bluetooth print operation timed out.")
            }
            job.timeoutItem = timeoutItem
            self.activePrintJob = job
            self.bleQueue.asyncAfter(deadline: .now() + Self.printTimeoutSeconds, execute: timeoutItem)

            let manager = self.ensureCentralManagerLocked()
            switch manager.state {
            case .poweredOn:
                self.startPrintJobLocked(manager: manager)
            case .unauthorized:
                self.failActivePrintJobLocked("Bluetooth permission is not granted.")
            case .unsupported:
                self.failActivePrintJobLocked("Bluetooth Low Energy is not supported on this device.")
            case .poweredOff:
                self.failActivePrintJobLocked("Bluetooth is turned off.")
            default:
                // Wait for centralManagerDidUpdateState callback, bounded by a timeout
                self.scanWorkItem?.cancel()
                let waitTimeout = DispatchWorkItem { [weak self] in
                    self?.finishScanWithErrorLocked("Bluetooth did not become ready before scan timed out.")
                }
                self.scanWorkItem = waitTimeout
                self.bleQueue.asyncAfter(deadline: .now() + Self.scanStateWaitTimeoutSeconds, execute: waitTimeout)
            }
        }
    }

    // MARK: - CBCentralManagerDelegate

    public func centralManagerDidUpdateState(_ central: CBCentralManager) {
        switch central.state {
        case .poweredOn:
            if pendingScanCall != nil {
                beginScanLocked(manager: central)
            }
            if activePrintJob != nil {
                startPrintJobLocked(manager: central)
            }
        case .poweredOff:
            finishScanWithErrorLocked("Bluetooth is turned off.")
            failActivePrintJobLocked("Bluetooth is turned off.")
        case .unauthorized:
            finishScanWithErrorLocked("Bluetooth permission is not granted.")
            failActivePrintJobLocked("Bluetooth permission is not granted.")
        case .unsupported:
            finishScanWithErrorLocked("Bluetooth Low Energy is not supported on this device.")
            failActivePrintJobLocked("Bluetooth Low Energy is not supported on this device.")
        default:
            break
        }
    }

    public func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        discoveredPeripherals[peripheral.identifier] = peripheral
    }

    public func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        guard var job = activePrintJob, job.targetUUID == peripheral.identifier else {
            return
        }
        job.peripheral = peripheral
        activePrintJob = job
        peripheral.delegate = self
        peripheral.discoverServices(nil)
    }

    public func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        guard let job = activePrintJob, job.targetUUID == peripheral.identifier else {
            return
        }
        let reason = error?.localizedDescription ?? "Failed to connect to Bluetooth printer."
        failActivePrintJobLocked(reason)
    }

    public func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        guard let job = activePrintJob, job.targetUUID == peripheral.identifier else {
            return
        }
        if job.offset < job.payload.count || job.awaitingFinalAck {
            let reason = error?.localizedDescription ?? "Bluetooth printer disconnected mid-transfer."
            failActivePrintJobLocked(reason)
        }
    }

    // MARK: - CBPeripheralDelegate

    public func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard var job = activePrintJob, job.targetUUID == peripheral.identifier else {
            return
        }
        if let error = error {
            failActivePrintJobLocked("Failed to discover BLE services: \(error.localizedDescription)")
            return
        }
        guard let services = peripheral.services, !services.isEmpty else {
            failActivePrintJobLocked("No BLE services found on printer.")
            return
        }
        job.pendingServiceCount = services.count
        job.lastDiscoveryError = nil
        activePrintJob = job
        for service in services {
            peripheral.discoverCharacteristics(nil, for: service)
        }
    }

    public func peripheral(
        _ peripheral: CBPeripheral,
        didDiscoverCharacteristicsFor service: CBService,
        error: Error?
    ) {
        guard var job = activePrintJob, job.targetUUID == peripheral.identifier else {
            return
        }
        if job.characteristic != nil {
            return
        }

        job.pendingServiceCount = max(0, job.pendingServiceCount - 1)

        if let error = error {
            job.lastDiscoveryError = error.localizedDescription
            activePrintJob = job
            if job.pendingServiceCount == 0 {
                failActivePrintJobLocked("Failed to discover BLE characteristics: \(error.localizedDescription)")
            }
            return
        }

        let characteristics = service.characteristics ?? []

        // Prefer .writeWithoutResponse for high-throughput ESC/POS streaming; fallback to .write
        if let fastChar = characteristics.first(where: { $0.properties.contains(.writeWithoutResponse) }) {
            let mtu = peripheral.maximumWriteValueLength(for: .withoutResponse)
            job.characteristic = fastChar
            job.writeType = .withoutResponse
            job.chunkSize = mtu > 0 ? mtu : Self.fallbackMtuBytes
            activePrintJob = job
            streamChunksWithoutResponseLocked()
            return
        }

        if let ackChar = characteristics.first(where: { $0.properties.contains(.write) }) {
            let mtu = peripheral.maximumWriteValueLength(for: .withResponse)
            job.characteristic = ackChar
            job.writeType = .withResponse
            job.chunkSize = mtu > 0 ? mtu : Self.fallbackMtuBytes
            activePrintJob = job
            writeNextAckChunkLocked()
            return
        }

        activePrintJob = job
        if job.pendingServiceCount == 0 {
            if let lastError = job.lastDiscoveryError {
                failActivePrintJobLocked("Failed to discover writable BLE characteristic: \(lastError)")
            } else {
                failActivePrintJobLocked("No writable BLE characteristic found on printer.")
            }
        }
    }

    public func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {
        guard let job = activePrintJob,
              job.targetUUID == peripheral.identifier,
              job.writeType == .withoutResponse,
              !job.isDraining else {
            return
        }
        streamChunksWithoutResponseLocked()
    }

    public func peripheral(
        _ peripheral: CBPeripheral,
        didWriteValueFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        guard var job = activePrintJob, job.targetUUID == peripheral.identifier else {
            return
        }
        if let error = error {
            failActivePrintJobLocked("BLE write failed: \(error.localizedDescription)")
            return
        }
        if job.awaitingFinalAck {
            job.awaitingFinalAck = false
            activePrintJob = job
            completeActivePrintJobLocked()
            return
        }
        writeNextAckChunkLocked()
    }

    // MARK: - Internal Helpers (bleQueue only)

    private func ensureCentralManagerLocked() -> CBCentralManager {
        if let existing = centralManager {
            return existing
        }
        let manager = CBCentralManager(delegate: self, queue: bleQueue)
        centralManager = manager
        return manager
    }

    private func beginScanLocked(manager: CBCentralManager) {
        let alreadyConnected = manager.retrieveConnectedPeripherals(withServices: [])
        for peripheral in alreadyConnected {
            discoveredPeripherals[peripheral.identifier] = peripheral
        }

        manager.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])

        scanWorkItem?.cancel()
        let finishItem = DispatchWorkItem { [weak self] in
            self?.finishScanSuccessLocked()
        }
        scanWorkItem = finishItem
        bleQueue.asyncAfter(deadline: .now() + Self.scanDurationSeconds, execute: finishItem)
    }

    private func finishScanSuccessLocked() {
        centralManager?.stopScan()
        scanWorkItem?.cancel()
        scanWorkItem = nil

        guard let call = pendingScanCall else {
            return
        }
        pendingScanCall = nil

        let printers: [[String: String]] = discoveredPeripherals.values
            .map { peripheral in
                let trimmedName = (peripheral.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                return [
                    "name": trimmedName.isEmpty ? peripheral.identifier.uuidString : trimmedName,
                    "address": peripheral.identifier.uuidString
                ]
            }
            .sorted { ($0["name"] ?? "") < ($1["name"] ?? "") }

        call.resolve(["printers": printers])
    }

    private func finishScanWithErrorLocked(_ message: String) {
        centralManager?.stopScan()
        scanWorkItem?.cancel()
        scanWorkItem = nil

        guard let call = pendingScanCall else {
            return
        }
        pendingScanCall = nil
        call.reject(message)
    }

    private func startPrintJobLocked(manager: CBCentralManager) {
        guard var job = activePrintJob else {
            return
        }
        let candidates = manager.retrievePeripherals(withIdentifiers: [job.targetUUID])
        guard let peripheral = candidates.first ?? discoveredPeripherals[job.targetUUID] else {
            failActivePrintJobLocked("Bluetooth printer not found for address \(job.targetUUID.uuidString). Scan first to discover it.")
            return
        }

        job.peripheral = peripheral
        activePrintJob = job
        peripheral.delegate = self
        manager.connect(peripheral, options: nil)
    }

    private func streamChunksWithoutResponseLocked() {
        guard var job = activePrintJob,
              let peripheral = job.peripheral,
              let characteristic = job.characteristic,
              !job.isDraining else {
            return
        }

        let total = job.payload.count
        let step = max(Self.fallbackMtuBytes, job.chunkSize)

        while job.offset < total && peripheral.canSendWriteWithoutResponse {
            let end = min(job.offset + step, total)
            let chunk = job.payload.subdata(in: job.offset..<end)
            peripheral.writeValue(chunk, for: characteristic, type: .withoutResponse)
            job.offset = end
        }

        if job.offset < total {
            // Pause and wait for peripheralIsReady(toSendWriteWithoutResponse:)
            activePrintJob = job
            return
        }

        // Wait a brief drain delay before disconnecting so final BLE packets flush over the radio
        job.isDraining = true
        job.drainWorkItem?.cancel()
        let drainItem = DispatchWorkItem { [weak self] in
            self?.completeActivePrintJobLocked()
        }
        job.drainWorkItem = drainItem
        activePrintJob = job
        bleQueue.asyncAfter(deadline: .now() + Self.withoutResponseDrainDelaySeconds, execute: drainItem)
    }

    private func writeNextAckChunkLocked() {
        guard var job = activePrintJob,
              let peripheral = job.peripheral,
              let characteristic = job.characteristic else {
            return
        }

        let total = job.payload.count
        if job.offset >= total {
            job.awaitingFinalAck = false
            activePrintJob = job
            completeActivePrintJobLocked()
            return
        }

        let step = max(Self.fallbackMtuBytes, job.chunkSize)
        let end = min(job.offset + step, total)
        let chunk = job.payload.subdata(in: job.offset..<end)
        job.offset = end
        job.awaitingFinalAck = (end >= total)
        activePrintJob = job

        peripheral.writeValue(chunk, for: characteristic, type: .withResponse)
    }

    private func completeActivePrintJobLocked() {
        guard let job = activePrintJob else {
            return
        }
        job.timeoutItem?.cancel()
        job.drainWorkItem?.cancel()
        activePrintJob = nil

        if let peripheral = job.peripheral {
            peripheral.delegate = nil
            centralManager?.cancelPeripheralConnection(peripheral)
        }
        job.call.resolve(["printed": true])
    }

    private func failActivePrintJobLocked(_ message: String) {
        guard let job = activePrintJob else {
            return
        }
        job.timeoutItem?.cancel()
        job.drainWorkItem?.cancel()
        activePrintJob = nil

        if let peripheral = job.peripheral {
            peripheral.delegate = nil
            centralManager?.cancelPeripheralConnection(peripheral)
        }
        job.call.reject(message)
    }
}
