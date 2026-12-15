//
//  OrderReceiptPayload.swift
//  NembusClip
//
//  Decodes order receipt JSON directly from the Base64 `d` query parameter of:
//    https://nembus.nashrms.com/order-receipt.html?d=<base64>
//  where <base64> is btoa(JSON.stringify(payload)).
//  No remote API calls are made.
//

import Foundation

public struct OrderReceiptItem: Codable, Hashable, Identifiable {
    public let id = UUID()
    public let name: String
    public let quantity: Int
    public let price: Double

    enum CodingKeys: String, CodingKey {
        case name
        case quantity
        case price
    }

    public init(name: String, quantity: Int, price: Double) {
        self.name = name
        self.quantity = quantity
        self.price = price
    }
}

public struct OrderReceiptPayload: Hashable {
    public static let receiptDomain = "nembus.nashrms.com"
    public static let receiptBaseURL = "https://nembus.nashrms.com/order-receipt.html"
    public static let defaultETAMinutes = 15

    public let orderId: String
    public let storeName: String
    public let customerName: String?
    public let orderType: String?
    public let tableName: String?
    public let items: [OrderReceiptItem]
    public let subTotal: Double
    public let taxAmount: Double
    public let discountAmount: Double?
    public let serviceCharge: Double?
    public let totalAmount: Double
    public let paymentMethod: String?
    public let currency: String
    public let completedAt: String?
    public let status: String
    public let etaMinutes: Int

    public var itemsSummary: String {
        items.map { "\($0.quantity)× \($0.name)" }.joined(separator: ", ")
    }

    public func formatMoney(_ amount: Double) -> String {
        let code = currency.trimmingCharacters(in: .whitespacesAndNewlines)
        let prefix = code.isEmpty ? "SAR" : code
        return String(format: "%@ %.2f", prefix, amount)
    }

    public var formattedCompletedAt: String? {
        guard let raw = completedAt, !raw.isEmpty else { return nil }
        let isoWithFraction = ISO8601DateFormatter()
        isoWithFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let isoStandard = ISO8601DateFormatter()
        isoStandard.formatOptions = [.withInternetDateTime]

        guard let date = isoWithFraction.date(from: raw) ?? isoStandard.date(from: raw) else {
            return raw
        }

        let display = DateFormatter()
        display.dateFormat = "dd MMM yyyy, hh:mm a"
        return display.string(from: date)
    }

    // MARK: - Decode From Incoming Invocation URL

    public static func decode(from url: URL) -> OrderReceiptPayload? {
        // 1. Primary format: ?d=<base64>
        if let rawD = extractQueryParamPreservingPlus(from: url, name: "d"),
           let dict = decodeBase64JSON(rawD) {
            return fromDictionary(dict)
        }

        // 2. Fallback query parameters (?data= or ?json=)
        for key in ["data", "json"] {
            if let value = extractQueryParamPreservingPlus(from: url, name: key) {
                if let jsonData = value.data(using: .utf8),
                   let dict = (try? JSONSerialization.jsonObject(with: jsonData)) as? [String: Any] {
                    return fromDictionary(dict)
                }
                if let dict = decodeBase64JSON(value) {
                    return fromDictionary(dict)
                }
            }
        }

        // 3. Direct JSON embedded in URL fallback
        let urlString = url.absoluteString.removingPercentEncoding ?? url.absoluteString
        if let startIdx = urlString.firstIndex(of: "{"),
           let endIdx = urlString.lastIndex(of: "}"),
           startIdx < endIdx {
            let sub = String(urlString[startIdx...endIdx])
            if let data = sub.data(using: .utf8),
               let dict = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
                return fromDictionary(dict)
            }
        }

        return nil
    }

    public static func fromDictionary(_ rawDict: [String: Any]) -> OrderReceiptPayload {
        let dict: [String: Any] = (rawDict["order"] as? [String: Any]) ??
                                  (rawDict["data"] as? [String: Any]) ??
                                  rawDict

        let orderId = stringValue(dict, keys: ["orderId", "order_id", "orderNumber", "order_number"]) ?? "ORDER"
        let storeName = stringValue(dict, keys: ["storeName", "store_name", "shopName", "shop_name"]) ?? "Nembus POS"
        let customerName = stringValue(dict, keys: ["customerName", "customer_name"])
        let orderType = stringValue(dict, keys: ["orderType", "order_type"])
        let tableName = stringValue(dict, keys: ["tableName", "table_name"])
        let paymentMethod = stringValue(dict, keys: ["paymentMethod", "payment_method"])
        let currency = stringValue(dict, keys: ["currency"]) ?? "SAR"
        let completedAt = stringValue(dict, keys: ["completedAt", "completed_at"])
        let status = stringValue(dict, keys: ["status"]) ?? "preparing"
        let etaMinutes = intValue(dict, keys: ["etaMinutes", "eta_minutes", "eta"]) ?? defaultETAMinutes

        let items: [OrderReceiptItem] = {
            guard let rawItems = dict["items"] as? [[String: Any]] else { return [] }
            return rawItems.map { item in
                let name = stringValue(item, keys: ["name", "title"]) ?? "Item"
                let quantity = intValue(item, keys: ["quantity", "qty"]) ?? 1
                let price = doubleValue(item, keys: ["price", "unitPrice", "unit_price"]) ?? 0.0
                return OrderReceiptItem(name: name, quantity: quantity, price: price)
            }
        }()

        let subTotal = doubleValue(dict, keys: ["subTotal", "sub_total"]) ?? 0.0
        let taxAmount = doubleValue(dict, keys: ["taxAmount", "tax_amount"]) ?? 0.0
        let discountAmount = doubleValue(dict, keys: ["discountAmount", "discount_amount"])
        let serviceCharge = doubleValue(dict, keys: ["serviceCharge", "service_charge"])
        let totalAmount = doubleValue(dict, keys: ["totalAmount", "total_amount"]) ?? subTotal

        return OrderReceiptPayload(
            orderId: orderId,
            storeName: storeName,
            customerName: customerName,
            orderType: orderType,
            tableName: tableName,
            items: items,
            subTotal: subTotal,
            taxAmount: taxAmount,
            discountAmount: discountAmount,
            serviceCharge: serviceCharge,
            totalAmount: totalAmount,
            paymentMethod: paymentMethod,
            currency: currency,
            completedAt: completedAt,
            status: status,
            etaMinutes: etaMinutes
        )
    }

    /// Generates a sample Base64 receipt URL using the exact production URL format for Demo Preview.
    public static func sampleDemoURL(etaMinutes: Int) -> URL? {
        let payload: [String: Any] = [
            "orderId": "A-101",
            "storeName": "Nembus Coffee",
            "customerName": "Walk-in Guest",
            "orderType": "Dine In",
            "tableName": "Table 4",
            "items": [
                ["name": "Spanish Latte", "quantity": 1, "price": 18.0],
                ["name": "Butter Croissant", "quantity": 2, "price": 12.0]
            ],
            "subTotal": 42.0,
            "taxAmount": 6.30,
            "discountAmount": 0.0,
            "serviceCharge": 0.0,
            "totalAmount": 48.30,
            "paymentMethod": "Card",
            "currency": "SAR",
            "completedAt": ISO8601DateFormatter().string(from: Date()),
            "etaMinutes": etaMinutes
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: payload) else { return nil }
        let encoded = data.base64EncodedString()
        return URL(string: "\(receiptBaseURL)?d=\(encoded)")
    }

    // MARK: - Private Parsing Helpers

    private static func extractQueryParamPreservingPlus(from url: URL, name: String) -> String? {
        if let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
           let rawQuery = components.percentEncodedQuery {
            let prefix = "\(name)="
            for pair in rawQuery.split(separator: "&") {
                if pair.hasPrefix(prefix) {
                    let rawValue = String(pair.dropFirst(prefix.count))
                    return rawValue.removingPercentEncoding ?? rawValue
                }
            }
        }
        return URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?
            .first(where: { $0.name == name })?
            .value
    }

    private static func decodeBase64JSON(_ rawBase64: String) -> [String: Any]? {
        var normalized = rawBase64
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: " ", with: "+")
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
            .replacingOccurrences(of: "\n", with: "")
            .replacingOccurrences(of: "\r", with: "")

        let remainder = normalized.count % 4
        if remainder != 0 {
            normalized += String(repeating: "=", count: 4 - remainder)
        }

        guard let decodedData = Data(base64Encoded: normalized, options: .ignoreUnknownCharacters),
              let dict = (try? JSONSerialization.jsonObject(with: decodedData)) as? [String: Any] else {
            return nil
        }
        return dict
    }

    private static func stringValue(_ dict: [String: Any], keys: [String]) -> String? {
        for key in keys {
            guard let raw = dict[key], !(raw is NSNull) else { continue }
            if let s = raw as? String {
                let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty && trimmed.lowercased() != "null" {
                    return trimmed
                }
            } else if let n = raw as? NSNumber {
                return n.stringValue
            }
        }
        return nil
    }

    private static func intValue(_ dict: [String: Any], keys: [String]) -> Int? {
        for key in keys {
            guard let raw = dict[key], !(raw is NSNull) else { continue }
            if let i = raw as? Int { return i }
            if let d = raw as? Double { return Int(d) }
            if let n = raw as? NSNumber { return n.intValue }
            if let s = raw as? String, let i = Int(s.trimmingCharacters(in: .whitespacesAndNewlines)) {
                return i
            }
        }
        return nil
    }

    private static func doubleValue(_ dict: [String: Any], keys: [String]) -> Double? {
        for key in keys {
            guard let raw = dict[key], !(raw is NSNull) else { continue }
            if let d = raw as? Double { return d }
            if let i = raw as? Int { return Double(i) }
            if let n = raw as? NSNumber { return n.doubleValue }
            if let s = raw as? String, let d = Double(s.trimmingCharacters(in: .whitespacesAndNewlines)) {
                return d
            }
        }
        return nil
    }
}
