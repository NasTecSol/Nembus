//
//  ClipRootView.swift
//  Shared between NembusClip and App (Universal Links parity)
//

import SwiftUI

@available(iOS 16.2, *)
public struct ClipRootView: View {
    @Binding var route: ClipRoute
    var onDismiss: (() -> Void)? = nil

    public init(route: Binding<ClipRoute>, onDismiss: (() -> Void)? = nil) {
        self._route = route
        self.onDismiss = onDismiss
    }

    public var body: some View {
        NavigationStack {
            Group {
                switch route {
                case .orderTracker(let token):
                    OrderTrackerView(orderToken: token)
                case .priceCheck(let storeToken):
                    PriceCheckView(storeToken: storeToken)
                case .welcome:
                    welcomeView
                }
            }
            .toolbar {
                if let onDismiss = onDismiss {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Done") { onDismiss() }
                            .fontWeight(.semibold)
                    }
                }
            }
        }
    }

    private var welcomeView: some View {
        VStack(spacing: 22) {
            Spacer()

            Image(systemName: "qrcode.viewfinder")
                .font(.system(size: 72, weight: .light))
                .foregroundStyle(.teal)

            VStack(spacing: 8) {
                Text("Nembus Instant Experience")
                    .font(.title2.bold())

                Text("Scan an order QR code at the counter to track your food live, or scan an aisle Price Check QR in-store to check product prices.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 28)
            }

            #if DEBUG
            VStack(spacing: 10) {
                Text("Debug Preview")
                    .font(.caption.bold())
                    .foregroundStyle(.secondary)

                HStack(spacing: 12) {
                    Button("Preview Order") {
                        route = .orderTracker(token: "demo-order")
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.orange)

                    Button("Preview Price Check") {
                        route = .priceCheck(storeToken: "demo-store")
                    }
                    .buttonStyle(.bordered)
                    .tint(.teal)
                }
            }
            .padding(.top, 16)
            #endif

            Spacer()
        }
        .padding()
    }
}
