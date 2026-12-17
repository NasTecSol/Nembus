//
//  OrderTrackerView.swift
//  NembusClip & App
//

import SwiftUI

@available(iOS 16.2, *)
struct OrderTrackerView: View {
    @StateObject private var vm: OrderTrackerViewModel

    init(orderToken: String) {
        _vm = StateObject(wrappedValue: OrderTrackerViewModel(orderToken: orderToken))
    }

    var body: some View {
        ZStack {
            Color(.systemBackground).ignoresSafeArea()

            if vm.isLoading && vm.orderNumber.isEmpty {
                VStack(spacing: 14) {
                    ProgressView().scaleEffect(1.3)
                    Text("Fetching Order Status...")
                        .font(.headline)
                    Text("Connecting to kitchen...")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            } else if let err = vm.errorMessage, vm.orderNumber.isEmpty {
                VStack(spacing: 16) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 52))
                        .foregroundStyle(.orange)
                    Text("Unable to Load Order")
                        .font(.headline)
                    Text(err)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                    Button("Try Again") {
                        vm.start()
                    }
                    .buttonStyle(.borderedProminent)
                }
            } else {
                ScrollView(showsIndicators: false) {
                    VStack(spacing: 18) {
                        headerRow
                        Divider()
                        statusCard

                        if vm.liveActivityDisabledNotice {
                            HStack(spacing: 8) {
                                Image(systemName: "info.circle.fill")
                                    .foregroundStyle(.secondary)
                                Text("Enable Live Activities in Settings to track this order on your Lock Screen.")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color(.secondarySystemBackground))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        } else if !vm.isPickedUp && !vm.isCancelled {
                            HStack(spacing: 8) {
                                Image(systemName: "lock.shield.fill")
                                    .foregroundStyle(.teal)
                                Text("Live Activity active on Lock Screen & Dynamic Island")
                                    .font(.footnote.weight(.medium))
                                    .foregroundStyle(.teal)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(Color.teal.opacity(0.1))
                            .clipShape(Capsule())
                        }
                    }
                    .padding()
                }
                .refreshable {
                    await vm.fetchOrderOnce()
                }
            }
        }
        .navigationTitle("Order Tracker")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { vm.start() }
        .onDisappear { vm.stop() }
    }

    private var headerRow: some View {
        HStack {
            HStack(spacing: 10) {
                ZStack {
                    Circle()
                        .fill(Color.teal.opacity(0.16))
                        .frame(width: 40, height: 40)
                    Image(systemName: "cup.and.saucer.fill")
                        .foregroundStyle(.teal)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(vm.shopName)
                        .font(.headline)
                    if !vm.itemsSummary.isEmpty {
                        Text(vm.itemsSummary)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                    }
                }
            }
            Spacer()
            Text("#\(vm.orderNumber)")
                .font(.system(.subheadline, design: .rounded).weight(.heavy))
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(Color.blue.opacity(0.12))
                .foregroundStyle(.blue)
                .clipShape(RoundedRectangle(cornerRadius: 10))
        }
    }

    @ViewBuilder
    private var statusCard: some View {
        if vm.isReady {
            readyCard
        } else if vm.isPickedUp {
            terminalCard(
                icon: "checkmark.circle.fill",
                color: .teal,
                title: "Order Picked Up",
                subtitle: "Thank you for visiting \(vm.shopName)!"
            )
        } else if vm.isCancelled {
            terminalCard(
                icon: "xmark.octagon.fill",
                color: .red,
                title: "Order Cancelled",
                subtitle: "Please speak with the counter team if you have questions."
            )
        } else {
            inProgressCard
        }
    }

    private var inProgressCard: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let secs = vm.remainingSeconds(at: context.date)
            let isPreparing = vm.status == "preparing"

            VStack(spacing: 18) {
                HStack(spacing: 6) {
                    Image(systemName: isPreparing ? "flame.fill" : "clock.badge.checkmark")
                        .foregroundStyle(.orange)
                    Text(isPreparing ? "PREPARING YOUR ORDER" : "ORDER RECEIVED")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(.orange)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(Color.orange.opacity(0.14))
                .clipShape(Capsule())

                Image(systemName: isPreparing ? "frying.pan.fill" : "list.clipboard.fill")
                    .font(.system(size: 52))
                    .foregroundStyle(.orange)
                    .padding(.vertical, 4)

                if secs > 0 {
                    VStack(spacing: 4) {
                        Text(formatTime(secs))
                            .font(.system(size: 46, weight: .heavy, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(.orange)
                        Text("ESTIMATED TIME REMAINING")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(.secondary)
                            .tracking(0.8)
                    }
                } else {
                    Text("Almost ready...")
                        .font(.title3.bold())
                        .foregroundStyle(.orange)
                }

                // 3-step progress indicator
                HStack(spacing: 8) {
                    stepPill("Received", active: true)
                    stepPill("Preparing", active: isPreparing)
                    stepPill("Ready", active: false)
                }
            }
            .padding(20)
            .frame(maxWidth: .infinity)
            .background(Color(.secondarySystemBackground))
            .clipShape(RoundedRectangle(cornerRadius: 20))
        }
    }

    private var readyCard: some View {
        VStack(spacing: 16) {
            ZStack {
                Circle()
                    .fill(Color.green.opacity(0.16))
                    .frame(width: 82, height: 82)
                Image(systemName: "bell.and.waves.left.and.right.fill")
                    .font(.system(size: 38, weight: .bold))
                    .foregroundStyle(.green)
            }

            VStack(spacing: 4) {
                Text("ORDER IS READY!")
                    .font(.system(size: 24, weight: .heavy, design: .rounded))
                    .foregroundStyle(.green)
                Text("Please collect from the counter")
                    .font(.subheadline.weight(.semibold))
            }

            VStack(spacing: 6) {
                Text("Order #\(vm.orderNumber)")
                    .font(.system(size: 26, weight: .heavy, design: .rounded))
                Text("Show this number at \(vm.shopName)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .padding(14)
            .frame(maxWidth: .infinity)
            .background(Color.green.opacity(0.08))
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .overlay(
                RoundedRectangle(cornerRadius: 14)
                    .stroke(Color.green.opacity(0.3), lineWidth: 1)
            )

            Button(action: { vm.replayReadyChime() }) {
                Label("Play Alert Sound", systemImage: "bell.badge.fill")
                    .font(.footnote.bold())
            }
            .buttonStyle(.bordered)
            .tint(.green)
        }
        .padding(20)
        .frame(maxWidth: .infinity)
        .background(Color(.secondarySystemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 20))
    }

    private func terminalCard(icon: String, color: Color, title: String, subtitle: String) -> some View {
        VStack(spacing: 14) {
            Image(systemName: icon)
                .font(.system(size: 54))
                .foregroundStyle(color)
            Text(title)
                .font(.title2.bold())
                .foregroundStyle(color)
            Text(subtitle)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .padding(24)
        .frame(maxWidth: .infinity)
        .background(Color(.secondarySystemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 20))
    }

    private func stepPill(_ label: String, active: Bool) -> some View {
        Text(label)
            .font(.caption2.bold())
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
            .background(active ? Color.orange.opacity(0.2) : Color.gray.opacity(0.12))
            .foregroundStyle(active ? .orange : .secondary)
            .clipShape(Capsule())
    }

    private func formatTime(_ seconds: Int) -> String {
        String(format: "%02d:%02d", seconds / 60, seconds % 60)
    }
}
