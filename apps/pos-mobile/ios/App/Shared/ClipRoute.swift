//
//  ClipRoute.swift
//  Shared between NembusClip and App (Universal Links parity)
//

import Foundation

public enum ClipRoute: Equatable {
    case orderTracker(token: String)
    case priceCheck(storeToken: String)
    case welcome

    /// Parses incoming App Clip or Universal Link URLs:
    /// - https://nembus.nashrms.com/clip/o/<token>
    /// - https://nembus.nashrms.com/o/<token>
    /// - https://nembus.nashrms.com/clip/p/<storeToken>
    /// - https://nembus.nashrms.com/p/<storeToken>
    public static func from(url: URL) -> ClipRoute? {
        let components = url.pathComponents.filter { $0 != "/" }
        guard !components.isEmpty else { return nil }

        // /clip/o/<token> or /clip/p/<storeToken>
        if components.count >= 3, components[0].lowercased() == "clip" {
            let mode = components[1].lowercased()
            let token = components[2].trimmingCharacters(in: .whitespacesAndNewlines)
            guard !token.isEmpty else { return nil }
            if mode == "o" || mode == "order" {
                return .orderTracker(token: token)
            }
            if mode == "p" || mode == "price-check" {
                return .priceCheck(storeToken: token)
            }
        }

        // Legacy / short paths: /o/<token> or /p/<storeToken>
        if components.count >= 2 {
            let mode = components[0].lowercased()
            let token = components[1].trimmingCharacters(in: .whitespacesAndNewlines)
            guard !token.isEmpty else { return nil }
            if mode == "o" {
                return .orderTracker(token: token)
            }
            if mode == "p" {
                return .priceCheck(storeToken: token)
            }
        }

        return nil
    }
}

public enum ClipConfig {
    public static var apiBaseURL: String {
        if let raw = Bundle.main.object(forInfoDictionaryKey: "NembusClipAPIBaseURL") as? String {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed.hasSuffix("/") ? String(trimmed.dropLast()) : trimmed
            }
        }
        return "https://nembus.nashrms.com"
    }
}
