//
//  PriceCheckView.swift
//  NembusClip & App
//

import SwiftUI

@available(iOS 16.2, *)
struct PriceCheckView: View {
    @StateObject private var vm: PriceCheckViewModel
    @State private var isTorchOn = false
    @State private var cameraDenied = false
    @State private var showManualEntry = false
    @State private var manualBarcode = ""

    init(storeToken: String) {
        _vm = StateObject(wrappedValue: PriceCheckViewModel(storeToken: storeToken))
    }

    var body: some View {
        ZStack {
            if cameraDenied {
                cameraPermissionDeniedView
            } else {
                BarcodeScannerView(
                    isPaused: $vm.isScannerPaused,
                    isTorchOn: $isTorchOn,
                    onCodeScanned: { code in
                        vm.handleScannedBarcode(code)
                    },
                    onPermissionDenied: {
                        cameraDenied = true
                    }
                )
                .ignoresSafeArea()

                scannerOverlay
            }

            // Bottom Result Sheet (Minimal Price-Tag View)
            VStack {
                Spacer()
                if vm.isLookingUp {
                    loadingPill
                } else if let item = vm.product {
                    priceTagCard(item)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                } else if let err = vm.notFoundMessage {
                    notFoundCard(err)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .padding()
            .animation(.spring(response: 0.35, dampingFraction: 0.85), value: vm.product?.barcode)
            .animation(.spring(response: 0.35, dampingFraction: 0.85), value: vm.notFoundMessage)
        }
        .navigationTitle("Price Check")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button(action: { isTorchOn.toggle() }) {
                    Image(systemName: isTorchOn ? "flashlight.on.fill" : "flashlight.off.fill")
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button(action: { showManualEntry = true }) {
                    Image(systemName: "keyboard")
                }
            }
        }
        .alert("Enter Barcode", isPresented: $showManualEntry) {
            TextField("Barcode number", text: $manualBarcode)
                .keyboardType(.asciiCapable)
            Button("Check Price") {
                let code = manualBarcode
                manualBarcode = ""
                vm.lookupManualBarcode(code)
            }
            Button("Cancel", role: .cancel) {
                manualBarcode = ""
            }
        }
    }

    private var scannerOverlay: some View {
        VStack {
            Spacer().frame(height: 24)

            Text("Point camera at any product barcode")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(.ultraThinMaterial)
                .clipShape(Capsule())

            Spacer()

            RoundedRectangle(cornerRadius: 18)
                .stroke(vm.isScannerPaused ? Color.green : Color.white, lineWidth: 3)
                .frame(width: 270, height: 150)
                .shadow(color: .black.opacity(0.45), radius: 8)

            Spacer()
            Spacer().frame(height: 150)
        }
    }

    private var loadingPill: some View {
        HStack(spacing: 12) {
            ProgressView()
            Text("Checking price...")
                .font(.subheadline.weight(.semibold))
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
        .background(.regularMaterial)
        .clipShape(Capsule())
    }

    private func priceTagCard(_ item: PriceCheckLookupResponse) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    if let store = item.storeName, !store.isEmpty {
                        Text(store.uppercased())
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(.teal)
                            .tracking(0.8)
                    }
                    Text(item.name ?? "Product")
                        .font(.title3.bold())
                        .foregroundStyle(.primary)
                        .lineLimit(2)

                    Text("SKU: \(item.sku ?? "-")  •  \(item.barcode ?? vm.lastScannedBarcode)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                }
                Spacer()
            }

            Divider()

            HStack(alignment: .firstTextBaseline) {
                Text(formatPrice(item.price ?? 0))
                    .font(.system(size: 38, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(.teal)

                Text(item.currency ?? "SAR")
                    .font(.headline.weight(.bold))
                    .foregroundStyle(.secondary)

                Spacer()
            }

            Button(action: { vm.resumeScanning() }) {
                Label("Scan Next Item", systemImage: "barcode.viewfinder")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 12)
            }
            .buttonStyle(.borderedProminent)
            .tint(.teal)
        }
        .padding(20)
        .background(Color(.systemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 22))
        .shadow(color: .black.opacity(0.25), radius: 18, y: 6)
    }

    private func notFoundCard(_ message: String) -> some View {
        VStack(spacing: 12) {
            Image(systemName: "exclamationmark.circle.fill")
                .font(.system(size: 36))
                .foregroundStyle(.orange)
            Text(message)
                .font(.subheadline.weight(.medium))
                .multilineTextAlignment(.center)
            Button(action: { vm.resumeScanning() }) {
                Text("Scan Again")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
            }
            .buttonStyle(.borderedProminent)
            .tint(.orange)
        }
        .padding(20)
        .background(Color(.systemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 22))
        .shadow(color: .black.opacity(0.25), radius: 18, y: 6)
    }

    private var cameraPermissionDeniedView: some View {
        VStack(spacing: 16) {
            Image(systemName: "camera.fill")
                .font(.system(size: 52))
                .foregroundStyle(.secondary)
            Text("Camera Access Required")
                .font(.headline)
            Text("Allow camera access in Settings to scan product barcodes, or enter a barcode manually.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 28)

            HStack(spacing: 12) {
                Button("Enter Manually") {
                    showManualEntry = true
                }
                .buttonStyle(.borderedProminent)
                .tint(.teal)

                if let settingsURL = URL(string: UIApplication.openSettingsURLString) {
                    Link("Open Settings", destination: settingsURL)
                        .buttonStyle(.bordered)
                }
            }
        }
        .padding()
    }

    private func formatPrice(_ value: Double) -> String {
        String(format: "%.2f", value)
    }
}
