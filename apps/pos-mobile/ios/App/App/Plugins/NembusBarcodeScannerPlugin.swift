import AVFoundation
import Capacitor
import Foundation
import UIKit

@objc(NembusBarcodeScannerPlugin)
public class NembusBarcodeScannerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NembusBarcodeScannerPlugin"
    public let jsName = "BarcodeScanner"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise)
    ]

    @objc func isSupported(_ call: CAPPluginCall) {
        let supported = AVCaptureDevice.default(for: .video) != nil
        call.resolve(["supported": supported])
    }

    @objc public override func checkPermissions(_ call: CAPPluginCall) {
        call.resolve(["camera": currentCameraPermissionState()])
    }

    @objc public override func requestPermissions(_ call: CAPPluginCall) {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        switch status {
        case .authorized:
            call.resolve(["camera": "granted"])
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                call.resolve(["camera": granted ? "granted" : "denied"])
            }
        default:
            call.resolve(["camera": "denied"])
        }
    }

    @objc func scan(_ call: CAPPluginCall) {
        guard AVCaptureDevice.default(for: .video) != nil else {
            call.reject("Camera is not available on this device.")
            return
        }

        let status = AVCaptureDevice.authorizationStatus(for: .video)
        if status == .denied || status == .restricted {
            call.reject("Camera permission denied.")
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self, let presenter = self.bridge?.viewController else {
                call.reject("Unable to present barcode scanner.")
                return
            }

            let scannerVC = BarcodeScannerViewController()
            var settled = false
            let finish: ((String?) -> Void) = { code in
                guard !settled else { return }
                settled = true
                scannerVC.setPaused(true)
                scannerVC.setTorch(false)
                presenter.dismiss(animated: true) {
                    if let code, !code.isEmpty {
                        call.resolve([
                            "barcodes": [
                                [
                                    "rawValue": code,
                                    "displayValue": code
                                ]
                            ]
                        ])
                    } else {
                        call.reject("scan canceled")
                    }
                }
            }

            scannerVC.onCodeScanned = { code in
                finish(code)
            }
            scannerVC.onPermissionDenied = {
                finish(nil)
            }

            let modal = ScannerNavigationController(
                scannerViewController: scannerVC,
                onCancel: { finish(nil) }
            )
            modal.modalPresentationStyle = .fullScreen
            presenter.present(modal, animated: true)
        }
    }

    private func currentCameraPermissionState() -> String {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            return "granted"
        case .notDetermined:
            return "prompt"
        default:
            return "denied"
        }
    }
}

private final class ScannerNavigationController: UINavigationController {
    private let scannerVC: BarcodeScannerViewController
    private let onCancel: () -> Void
    private var torchOn = false
    private var torchButton: UIBarButtonItem?

    init(scannerViewController: BarcodeScannerViewController, onCancel: @escaping () -> Void) {
        self.scannerVC = scannerViewController
        self.onCancel = onCancel
        super.init(rootViewController: scannerViewController)
        configureNavigationBar()
    }

    @available(*, unavailable)
    required init?(coder aDecoder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    private func configureNavigationBar() {
        scannerVC.title = "Scan Barcode"
        scannerVC.navigationItem.leftBarButtonItem = UIBarButtonItem(
            barButtonSystemItem: .cancel,
            target: self,
            action: #selector(handleCancel)
        )

        if let device = AVCaptureDevice.default(for: .video), device.hasTorch {
            let item = UIBarButtonItem(
                image: UIImage(systemName: "flashlight.off.fill"),
                style: .plain,
                target: self,
                action: #selector(handleToggleTorch)
            )
            torchButton = item
            scannerVC.navigationItem.rightBarButtonItem = item
        }

        let appearance = UINavigationBarAppearance()
        appearance.configureWithOpaqueBackground()
        appearance.backgroundColor = .black
        appearance.titleTextAttributes = [.foregroundColor: UIColor.white]
        navigationBar.standardAppearance = appearance
        navigationBar.scrollEdgeAppearance = appearance
        navigationBar.tintColor = .white
    }

    @objc private func handleCancel() {
        onCancel()
    }

    @objc private func handleToggleTorch() {
        torchOn.toggle()
        scannerVC.setTorch(torchOn)
        torchButton?.image = UIImage(systemName: torchOn ? "flashlight.on.fill" : "flashlight.off.fill")
    }
}
