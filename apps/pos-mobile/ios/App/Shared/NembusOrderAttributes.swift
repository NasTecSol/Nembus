//
//  NembusOrderAttributes.swift
//  Shared between NembusClip, NembusWidgetExtension, and App
//

import ActivityKit
import Foundation

@available(iOS 16.1, *)
public struct NembusOrderAttributes: ActivityAttributes, Codable {
    public struct ContentState: Codable, Hashable {
        public var orderNumber: String
        /// "received" | "preparing" | "ready" | "picked_up" | "cancelled"
        public var status: String
        public var etaMinutes: Int
        /// Unix timestamp in seconds
        public var updatedAt: Int

        public init(
            orderNumber: String,
            status: String,
            etaMinutes: Int = 0,
            updatedAt: Int = Int(Date().timeIntervalSince1970)
        ) {
            self.orderNumber = orderNumber
            self.status = status
            self.etaMinutes = etaMinutes
            self.updatedAt = updatedAt
        }
    }

    public var orderId: String
    public var shopName: String
    public var itemsSummary: String

    public init(orderId: String, shopName: String, itemsSummary: String) {
        self.orderId = orderId
        self.shopName = shopName
        self.itemsSummary = itemsSummary
    }
}
