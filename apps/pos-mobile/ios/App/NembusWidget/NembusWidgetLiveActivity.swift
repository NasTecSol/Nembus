//
//  NembusWidgetLiveActivity.swift
//  NembusWidgetExtension
//

import ActivityKit
import SwiftUI
import WidgetKit

struct NembusWidgetLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: NembusOrderAttributes.self) { context in
            LockScreenOrderView(context: context)
                .activityBackgroundTint(Color(red: 0.08, green: 0.10, blue: 0.16))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 5) {
                            Image(systemName: "cup.and.saucer.fill")
                                .font(.caption.bold())
                                .foregroundColor(.teal)
                            Text(context.attributes.shopName.isEmpty ? "Nembus" : context.attributes.shopName)
                                .font(.caption.bold())
                                .foregroundColor(.white.opacity(0.85))
                                .lineLimit(1)
                        }
                        Text("Order #\(context.state.orderNumber)")
                            .font(.system(size: 18, weight: .heavy, design: .rounded))
                            .foregroundColor(.white)
                    }
                    .padding(.leading, 4)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    statusBadge(for: context.state)
                        .padding(.trailing, 4)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 6) {
                        if !context.attributes.itemsSummary.isEmpty {
                            Text(context.attributes.itemsSummary)
                                .font(.caption)
                                .foregroundColor(.white.opacity(0.75))
                                .lineLimit(1)
                        }
                        Text(bottomMessage(for: context.state.status))
                            .font(.caption.bold())
                            .foregroundColor(statusColor(for: context.state.status))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                Image(systemName: statusIcon(for: context.state.status))
                    .foregroundColor(statusColor(for: context.state.status))
            } compactTrailing: {
                compactTrailingView(for: context.state)
            } minimal: {
                Image(systemName: statusIcon(for: context.state.status))
                    .foregroundColor(statusColor(for: context.state.status))
            }
            .keylineTint(statusColor(for: context.state.status))
        }
    }

    @ViewBuilder
    private func statusBadge(for state: NembusOrderAttributes.ContentState) -> some View {
        let status = state.status.lowercased()
        if status == "ready" {
            HStack(spacing: 4) {
                Image(systemName: "bell.and.waves.left.and.right.fill")
                    .foregroundColor(.green)
                Text("READY")
                    .font(.system(size: 13, weight: .heavy))
                    .foregroundColor(.green)
            }
        } else if status == "picked_up" {
            Text("PICKED UP")
                .font(.caption.bold())
                .foregroundColor(.teal)
        } else if status == "cancelled" {
            Text("CANCELLED")
                .font(.caption.bold())
                .foregroundColor(.red)
        } else if let endDate = countdownEndDate(for: state) {
            HStack(spacing: 4) {
                Image(systemName: "flame.fill")
                    .foregroundColor(.orange)
                Text(timerInterval: Date()...endDate, countsDown: true)
                    .font(.system(size: 14, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .foregroundColor(.orange)
            }
        } else {
            Text(status.capitalized)
                .font(.caption.bold())
                .foregroundColor(.orange)
        }
    }

    @ViewBuilder
    private func compactTrailingView(for state: NembusOrderAttributes.ContentState) -> some View {
        let status = state.status.lowercased()
        if status == "ready" {
            Text("READY")
                .font(.system(size: 11, weight: .heavy))
                .foregroundColor(.green)
        } else if status == "picked_up" {
            Text("DONE")
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(.teal)
        } else if status == "cancelled" {
            Text("VOID")
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(.red)
        } else if let endDate = countdownEndDate(for: state) {
            Text(endDate, style: .timer)
                .font(.system(size: 12, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundColor(.orange)
                .frame(width: 44)
        } else {
            Text("#\(state.orderNumber)")
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(.teal)
        }
    }
}

private struct LockScreenOrderView: View {
    let context: ActivityViewContext<NembusOrderAttributes>

    var body: some View {
        let status = context.state.status.lowercased()
        let tint = statusColor(for: status)

        HStack(spacing: 14) {
            ZStack {
                Circle()
                    .fill(tint.opacity(0.2))
                    .frame(width: 46, height: 46)
                Image(systemName: statusIcon(for: status))
                    .font(.system(size: 20, weight: .bold))
                    .foregroundColor(tint)
            }

            VStack(alignment: .leading, spacing: 3) {
                Text(context.attributes.shopName.isEmpty ? "Nembus" : context.attributes.shopName)
                    .font(.caption.bold())
                    .foregroundColor(.white.opacity(0.7))
                Text("Order #\(context.state.orderNumber)")
                    .font(.headline.bold())
                    .foregroundColor(.white)
                Text(bottomMessage(for: status))
                    .font(.caption.bold())
                    .foregroundColor(tint)
            }

            Spacer()

            if status == "ready" {
                Text("READY")
                    .font(.system(size: 14, weight: .heavy, design: .rounded))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Color.green.opacity(0.2))
                    .foregroundColor(.green)
                    .clipShape(Capsule())
            } else if let endDate = countdownEndDate(for: context.state), status != "picked_up", status != "cancelled" {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(timerInterval: Date()...endDate, countsDown: true)
                        .font(.system(size: 20, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .foregroundColor(.orange)
                    Text("EST. LEFT")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundColor(.white.opacity(0.6))
                }
            }
        }
        .padding(16)
    }
}

private func countdownEndDate(for state: NembusOrderAttributes.ContentState) -> Date? {
    guard state.etaMinutes > 0 else { return nil }
    let totalSec = TimeInterval(state.etaMinutes * 60)
    let rawStart = Date(timeIntervalSince1970: TimeInterval(state.updatedAt))
    let startDate = abs(rawStart.timeIntervalSinceNow) > 86_400 ? Date() : rawStart
    let end = startDate.addingTimeInterval(totalSec)
    return end > Date() ? end : nil
}

private func statusColor(for status: String) -> Color {
    switch status.lowercased() {
    case "ready": return .green
    case "picked_up": return .teal
    case "cancelled": return .red
    default: return .orange
    }
}

private func statusIcon(for status: String) -> String {
    switch status.lowercased() {
    case "ready": return "bell.badge.fill"
    case "picked_up": return "checkmark.circle.fill"
    case "cancelled": return "xmark.octagon.fill"
    case "received": return "clock.badge.checkmark"
    default: return "flame.fill"
    }
}

private func bottomMessage(for status: String) -> String {
    switch status.lowercased() {
    case "ready": return "Ready for pickup at the counter!"
    case "picked_up": return "Order picked up — thank you!"
    case "cancelled": return "Order cancelled"
    case "received": return "Order received by kitchen"
    default: return "Preparing your order..."
    }
}
