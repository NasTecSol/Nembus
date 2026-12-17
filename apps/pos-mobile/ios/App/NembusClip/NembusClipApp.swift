//
//  NembusClipApp.swift
//  NembusClip
//

import SwiftUI
import UserNotifications

final class ClipNotificationDelegate: NSObject, UNUserNotificationCenterDelegate {
    static let shared = ClipNotificationDelegate()

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound, .badge, .list])
    }
}

@main
struct NembusClipApp: App {
    @State private var route: ClipRoute = .welcome

    init() {
        let center = UNUserNotificationCenter.current()
        center.delegate = ClipNotificationDelegate.shared

        // Respect ephemeral notification permission already granted by App Clip card
        // before showing a redundant system permission dialog.
        center.getNotificationSettings { settings in
            if settings.authorizationStatus == .notDetermined {
                center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
            }
        }

        TimerSoundService.shared.registerNotificationSoundInLibrary()
    }

    var body: some Scene {
        WindowGroup {
            ClipRootView(route: $route)
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { userActivity in
                    guard let webpageURL = userActivity.webpageURL,
                          let parsed = ClipRoute.from(url: webpageURL)
                    else { return }
                    route = parsed
                }
                .onOpenURL { url in
                    if let parsed = ClipRoute.from(url: url) {
                        route = parsed
                    }
                }
        }
    }
}
