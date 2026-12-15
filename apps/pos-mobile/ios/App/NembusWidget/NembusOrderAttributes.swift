//
//  NembusOrderAttributes.swift
//  Shared between NembusWidget and NembusClip
//

import ActivityKit
import Foundation

public struct NembusOrderAttributes: ActivityAttributes, Codable {
    public struct ContentState: Codable, Hashable {
        public var orderNumber: String
        public var status: String
        public var etaMinutes: Int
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
    public var totalDisplay: String

    public init(
        orderId: String,
        shopName: String,
        itemsSummary: String,
        totalDisplay: String = ""
    ) {
        self.orderId = orderId
        self.shopName = shopName
        self.itemsSummary = itemsSummary
        self.totalDisplay = totalDisplay
    }
}
