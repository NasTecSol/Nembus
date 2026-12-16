//
//  PriceCheckViewModel.swift
//  NembusClip & App
//

import Foundation
import UIKit

struct PriceCheckLookupResponse: Codable {
    let found: Bool
    let name: String?
    let sku: String?
    let barcode: String?
    let price: Double?
    let currency: String?
    let storeName: String?
    let message: String?
}

@MainActor
final class PriceCheckViewModel: ObservableObject {
    @Published var isLookingUp = false
    @Published var isScannerPaused = false
    @Published var product: PriceCheckLookupResponse?
    @Published var notFoundMessage: String?
    @Published var lastScannedBarcode: String = ""

    private let storeToken: String
    private var lastScanTime: Date = .distantPast
    private var lastRawCode: String = ""

    init(storeToken: String) {
        self.storeToken = storeToken
    }

    func handleScannedBarcode(_ rawCode: String) {
        let code = rawCode.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !code.isEmpty, !isScannerPaused else { return }

        // Debounce repeated reads of the same barcode within 2 seconds
        if code == lastRawCode && Date().timeIntervalSince(lastScanTime) < 2.0 {
            return
        }
        lastRawCode = code
        lastScanTime = Date()
        lastScannedBarcode = code

        isScannerPaused = true
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()

        Task {
            await lookup(barcode: code)
        }
    }

    func lookupManualBarcode(_ rawCode: String) {
        let code = rawCode.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !code.isEmpty else { return }
        lastScannedBarcode = code
        isScannerPaused = true
        Task {
            await lookup(barcode: code)
        }
    }

    func resumeScanning() {
        product = nil
        notFoundMessage = nil
        isLookingUp = false
        isScannerPaused = false
        lastRawCode = ""
    }

    private func lookup(barcode: String) async {
        isLookingUp = true
        product = nil
        notFoundMessage = nil

        guard let encoded = barcode.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "\(ClipConfig.apiBaseURL)/api/public/clip/price-check/\(storeToken)/lookup/\(encoded)")
        else {
            notFoundMessage = "Invalid barcode format."
            isLookingUp = false
            return
        }

        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        req.timeoutInterval = 8

        print("[PriceCheck] GET \(url.absoluteString)")

        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            let statusCode = (response as? HTTPURLResponse)?.statusCode ?? -1
            let rawBody = String(data: data, encoding: .utf8) ?? "<non-UTF8 data: \(data.count) bytes>"
            print("[PriceCheck] Status: \(statusCode)")
            print("[PriceCheck] Response: \(rawBody)")

            let decoded = try? JSONDecoder().decode(PriceCheckLookupResponse.self, from: data)
            if let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode), let item = decoded, item.found {
                product = item
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } else {
                notFoundMessage = decoded?.message ?? "No product found for barcode \(barcode)."
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
            }
        } catch {
            print("[PriceCheck] Error: \(error.localizedDescription)")
            notFoundMessage = "Network error: \(error.localizedDescription)"
            UINotificationFeedbackGenerator().notificationOccurred(.error)
        }

        isLookingUp = false
    }
}
