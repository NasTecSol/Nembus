//
//  OrderTrackerViewModel.swift
//  NembusClip & App
//

import ActivityKit
import Combine
import Foundation
import UIKit
import UserNotifications

struct PublicOrderPayload: Codable {
    let token: String?
    let orderId: String?
    let orderNumber: String
    let shopName: String
    let status: String
    let etaMinutes: Int
    let itemsSummary: String?
    let updatedAt: Int
    let synced: Bool?
}

struct PushTokenRegistrationPayload: Codable {
    let token: String
    let platform: String
    let environment: String
}

@available(iOS 16.2, *)
@MainActor
final class OrderTrackerViewModel: ObservableObject {
    @Published var isLoading = true
    @Published var errorMessage: String?

    @Published var orderNumber = ""
    @Published var shopName = ""
    @Published var itemsSummary = ""
    @Published var status = "received"
    @Published var etaMinutes = 0
    @Published var targetEndDate: Date?
    @Published var liveActivityDisabledNotice = false

    private let orderToken: String
    private var activeActivity: Activity<NembusOrderAttributes>?
    private var sseTask: Task<Void, Never>?
    private var pollTask: Task<Void, Never>?
    private var hasNotifiedReady = false

    init(orderToken: String) {
        self.orderToken = orderToken
    }

    func start() {
        stop()
        isLoading = true
        errorMessage = nil

        Task {
            await fetchOrderOnce()
            startSSEStream()
            startPollingFallback()
        }
    }

    func stop() {
        sseTask?.cancel()
        sseTask = nil
        pollTask?.cancel()
        pollTask = nil
    }

    func remainingSeconds(at now: Date) -> Int {
        guard let end = targetEndDate, !isTerminalOrReady else { return 0 }
        return max(0, Int(ceil(end.timeIntervalSince(now))))
    }

    var isReady: Bool {
        status.lowercased() == "ready"
    }

    var isPickedUp: Bool {
        status.lowercased() == "picked_up"
    }

    var isCancelled: Bool {
        status.lowercased() == "cancelled"
    }

    var isTerminalOrReady: Bool {
        isReady || isPickedUp || isCancelled
    }

    func replayReadyChime() {
        TimerSoundService.shared.playReadySound()
    }

    // MARK: - Fetch Order
    func fetchOrderOnce() async {
        guard let url = URL(string: "\(ClipConfig.apiBaseURL)/api/public/clip/orders/\(orderToken)") else {
            errorMessage = "Invalid order tracking URL."
            isLoading = false
            return
        }

        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        req.timeoutInterval = 10

        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            guard let http = response as? HTTPURLResponse else {
                errorMessage = "Server did not respond."
                isLoading = false
                return
            }
            if http.statusCode == 404 {
                errorMessage = "Order not found or tracking link has expired."
                isLoading = false
                return
            }
            guard (200...299).contains(http.statusCode) else {
                errorMessage = "Server error (\(http.statusCode))."
                isLoading = false
                return
            }
            let payload = try JSONDecoder().decode(PublicOrderPayload.self, from: data)
            applyOrderPayload(payload)
            isLoading = false
        } catch {
            if orderNumber.isEmpty {
                errorMessage = "Network error: \(error.localizedDescription)"
            }
            isLoading = false
        }
    }

    // MARK: - SSE Real-Time Stream
    private func startSSEStream() {
        guard let url = URL(string: "\(ClipConfig.apiBaseURL)/api/public/clip/orders/\(orderToken)/events") else { return }

        sseTask = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    var req = URLRequest(url: url)
                    req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                    req.timeoutInterval = 300
                    let (bytes, response) = try await URLSession.shared.bytes(for: req)
                    guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
                        try await Task.sleep(nanoseconds: 5_000_000_000)
                        continue
                    }

                    for try await line in bytes.lines {
                        if Task.isCancelled { break }
                        guard line.hasPrefix("data:") else { continue }
                        let jsonStr = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                        if let data = jsonStr.data(using: .utf8),
                           let payload = try? JSONDecoder().decode(PublicOrderPayload.self, from: data) {
                            await MainActor.run {
                                self?.applyOrderPayload(payload)
                            }
                            if payload.status.lowercased() == "picked_up" || payload.status.lowercased() == "cancelled" {
                                return
                            }
                        }
                    }
                } catch {
                    if Task.isCancelled { break }
                    try? await Task.sleep(nanoseconds: 5_000_000_000)
                }
            }
        }
    }

    // MARK: - Foreground Polling Fallback (10s)
    private func startPollingFallback() {
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                if Task.isCancelled { break }
                guard let self else { break }
                if self.isPickedUp || self.isCancelled { break }
                await self.fetchOrderOnce()
            }
        }
    }

    // MARK: - Apply Payload & Sync Live Activity
    private func applyOrderPayload(_ payload: PublicOrderPayload) {
        let normalizedStatus = payload.status.lowercased()
        let previousStatus = self.status.lowercased()

        self.errorMessage = nil
        self.orderNumber = payload.orderNumber
        self.shopName = payload.shopName.isEmpty ? "Nembus" : payload.shopName
        self.itemsSummary = payload.itemsSummary ?? ""
        self.status = normalizedStatus
        self.etaMinutes = payload.etaMinutes

        // Compute drift-free target end date from server updatedAt + etaMinutes
        if normalizedStatus == "ready" || normalizedStatus == "picked_up" || normalizedStatus == "cancelled" {
            self.targetEndDate = nil
        } else if payload.etaMinutes > 0 {
            let baseDate = Date(timeIntervalSince1970: TimeInterval(payload.updatedAt))
            let saneBase = abs(baseDate.timeIntervalSinceNow) > 86_400 ? Date() : baseDate
            let computed = saneBase.addingTimeInterval(TimeInterval(payload.etaMinutes * 60))
            if self.targetEndDate == nil || abs((self.targetEndDate?.timeIntervalSince(computed) ?? 999)) > 30 {
                self.targetEndDate = computed
            }
            scheduleETAReminderNotification(at: self.targetEndDate ?? computed)
        } else {
            self.targetEndDate = nil
        }

        // Start or update ActivityKit Live Activity (never blocks viewing order details)
        syncLiveActivity(
            orderId: payload.orderId ?? orderToken,
            orderNumber: self.orderNumber,
            shopName: self.shopName,
            itemsSummary: self.itemsSummary,
            status: normalizedStatus,
            etaMinutes: payload.etaMinutes,
            updatedAt: payload.updatedAt
        )

        // Trigger chime + immediate notification once when transitioning to Ready
        if normalizedStatus == "ready" && (!hasNotifiedReady || previousStatus != "ready") {
            hasNotifiedReady = true
            TimerSoundService.shared.playReadySound()
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            sendImmediateReadyNotification()
        }
    }

    private func syncLiveActivity(
        orderId: String,
        orderNumber: String,
        shopName: String,
        itemsSummary: String,
        status: String,
        etaMinutes: Int,
        updatedAt: Int
    ) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            liveActivityDisabledNotice = true
            return
        }
        liveActivityDisabledNotice = false

        let state = NembusOrderAttributes.ContentState(
            orderNumber: orderNumber,
            status: status,
            etaMinutes: etaMinutes,
            updatedAt: updatedAt
        )

        if let existing = activeActivity {
            Task {
                if status == "picked_up" || status == "cancelled" {
                    await existing.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: .after(.now.addingTimeInterval(300)))
                } else {
                    await existing.update(ActivityContent(state: state, staleDate: nil))
                }
            }
            return
        }

        // End stale activities for older orders before starting a new one
        for old in Activity<NembusOrderAttributes>.activities {
            Task { await old.end(nil, dismissalPolicy: .immediate) }
        }

        let attrs = NembusOrderAttributes(orderId: orderId, shopName: shopName, itemsSummary: itemsSummary)
        var activity: Activity<NembusOrderAttributes>?
        var requestedPushToken = false

        do {
            activity = try Activity<NembusOrderAttributes>.request(
                attributes: attrs,
                content: .init(state: state, staleDate: nil),
                pushType: .token
            )
            requestedPushToken = true
        } catch {
            activity = try? Activity<NembusOrderAttributes>.request(
                attributes: attrs,
                content: .init(state: state, staleDate: nil),
                pushType: nil
            )
        }

        self.activeActivity = activity

        if let act = activity, requestedPushToken {
            listenAndRegisterPushToken(activity: act)
        }
    }

    private func listenAndRegisterPushToken(activity: Activity<NembusOrderAttributes>) {
        let token = self.orderToken
        Task {
            for await tokenData in activity.pushTokenUpdates {
                let hex = tokenData.map { String(format: "%02x", $0) }.joined()
                #if DEBUG
                let env = "sandbox"
                #else
                let env = "production"
                #endif
                await postPushToken(orderToken: token, tokenHex: hex, environment: env)
            }
        }
    }

    private func postPushToken(orderToken: String, tokenHex: String, environment: String) async {
        guard let url = URL(string: "\(ClipConfig.apiBaseURL)/api/public/clip/orders/\(orderToken)/push-token") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body = PushTokenRegistrationPayload(token: tokenHex, platform: "live_activity", environment: environment)
        req.httpBody = try? JSONEncoder().encode(body)
        _ = try? await URLSession.shared.data(for: req)
    }

    // MARK: - Local Notifications
    private func scheduleETAReminderNotification(at endDate: Date) {
        let seconds = endDate.timeIntervalSinceNow
        let id = "nembus_order_eta_\(orderToken)"
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
        guard seconds > 5 else { return }

        let content = UNMutableNotificationContent()
        content.title = "Order #\(orderNumber) should be ready soon"
        content.body = "Check your live status at \(shopName)."
        content.sound = UNNotificationSound(named: UNNotificationSoundName("complete.caf"))
        content.interruptionLevel = .timeSensitive

        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
        let req = UNNotificationRequest(identifier: id, content: content, trigger: trigger)
        UNUserNotificationCenter.current().add(req, withCompletionHandler: nil)
    }

    private func sendImmediateReadyNotification() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ["nembus_order_eta_\(orderToken)"])

        let content = UNMutableNotificationContent()
        content.title = "Order #\(orderNumber) is Ready!"
        content.body = "Please collect your order from the counter at \(shopName)."
        content.sound = UNNotificationSound(named: UNNotificationSoundName("complete.caf"))
        content.interruptionLevel = .timeSensitive

        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 0.2, repeats: false)
        let req = UNNotificationRequest(identifier: "nembus_order_ready_\(orderToken)", content: content, trigger: trigger)
        UNUserNotificationCenter.current().add(req, withCompletionHandler: nil)
    }
}
