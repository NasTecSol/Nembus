import UIKit
import SwiftUI
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let _ = (scene as? UIWindowScene) else { return }

        if let userActivity = connectionOptions.userActivities.first(where: { $0.activityType == NSUserActivityTypeBrowsingWeb }),
           let url = userActivity.webpageURL,
           let route = ClipRoute.from(url: url) {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                self?.presentClipExperience(route: route)
            }
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if let url = URLContexts.first?.url {
            if let route = ClipRoute.from(url: url) {
                presentClipExperience(route: route)
                return
            }
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        if userActivity.activityType == NSUserActivityTypeBrowsingWeb,
           let url = userActivity.webpageURL,
           let route = ClipRoute.from(url: url) {
            presentClipExperience(route: route)
            return
        }
        _ = ApplicationDelegateProxy.shared.application(
            UIApplication.shared,
            continue: userActivity,
            restorationHandler: { _ in }
        )
    }

    private func presentClipExperience(route: ClipRoute) {
        guard #available(iOS 16.2, *) else { return }
        guard let rootVC = window?.rootViewController else { return }
        let presenter = rootVC.presentedViewController ?? rootVC

        var currentRoute = route
        let binding = Binding<ClipRoute>(
            get: { currentRoute },
            set: { currentRoute = $0 }
        )

        var hostingRef: UIViewController?
        let host = UIHostingController(
            rootView: ClipRootView(route: binding, onDismiss: {
                hostingRef?.dismiss(animated: true)
            })
        )
        host.modalPresentationStyle = .pageSheet
        hostingRef = host
        presenter.present(host, animated: true)
    }
}
