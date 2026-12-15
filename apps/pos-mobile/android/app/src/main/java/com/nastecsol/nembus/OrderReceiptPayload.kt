package com.nastecsol.nembus

import android.net.Uri
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.util.Locale

data class OrderReceiptItem(
    val name: String,
    val quantity: Int,
    val price: Double
)

data class OrderReceiptPayload(
    val orderId: String,
    val storeName: String,
    val customerName: String?,
    val orderType: String?,
    val tableName: String?,
    val items: List<OrderReceiptItem>,
    val subTotal: Double,
    val taxAmount: Double,
    val discountAmount: Double?,
    val serviceCharge: Double?,
    val totalAmount: Double,
    val paymentMethod: String?,
    val currency: String,
    val completedAt: String?,
    val status: String,
    val etaMinutes: Int
) {
    val itemsSummary: String
        get() = items.joinToString(", ") { "${it.quantity}× ${it.name}" }

    fun formatMoney(amount: Double): String {
        val code = currency.ifBlank { "SAR" }
        return String.format(Locale.US, "%s %.2f", code, amount)
    }

    companion object {
        const val RECEIPT_HOST = "nembus.nashrms.com"
        const val RECEIPT_PATH = "/order-receipt.html"
        const val DEFAULT_ETA_MINUTES = 15

        /**
         * Decodes an order receipt payload directly from a URL such as:
         *   https://nembus.nashrms.com/order-receipt.html?d=<base64>
         *
         * No network / API fetch is performed — all order details come from the Base64 `d` parameter.
         */
        fun fromUri(uri: Uri): OrderReceiptPayload? {
            // 1. Primary format: ?d=<base64> where <base64> = btoa(JSON.stringify(payload))
            val encodedParam = extractRawQueryParam(uri, "d") ?: uri.getQueryParameter("d")
            if (!encodedParam.isNullOrBlank()) {
                val decodedJson = decodeBase64ToJsonObject(encodedParam)
                if (decodedJson != null) {
                    return fromJson(decodedJson)
                }
            }

            // 2. Optional direct JSON query fallback: ?data={...} or ?json={...}
            val directJsonParam = uri.getQueryParameter("data") ?: uri.getQueryParameter("json")
            if (!directJsonParam.isNullOrBlank()) {
                val parsed = runCatching { JSONObject(directJsonParam) }.getOrNull()
                    ?: decodeBase64ToJsonObject(directJsonParam)
                if (parsed != null) {
                    return fromJson(parsed)
                }
            }

            // 3. Raw JSON substring fallback inside URL
            val rawUrl = uri.toString()
            val startIdx = rawUrl.indexOf('{')
            val endIdx = rawUrl.lastIndexOf('}')
            if (startIdx >= 0 && endIdx > startIdx) {
                val sub = rawUrl.substring(startIdx, endIdx + 1)
                val parsed = runCatching { JSONObject(sub) }.getOrNull()
                if (parsed != null) {
                    return fromJson(parsed)
                }
            }

            return null
        }

        fun fromJsonString(jsonString: String): OrderReceiptPayload? {
            val direct = runCatching { JSONObject(jsonString) }.getOrNull()
            if (direct != null) {
                return fromJson(direct)
            }
            val decoded = decodeBase64ToJsonObject(jsonString)
            return decoded?.let { fromJson(it) }
        }

        fun fromJson(raw: JSONObject): OrderReceiptPayload {
            val json = when {
                raw.optJSONObject("order") != null -> raw.getJSONObject("order")
                raw.optJSONObject("data") != null -> raw.getJSONObject("data")
                else -> raw
            }

            val orderId = optNonEmptyString(json, "orderId", "order_id", "orderNumber", "order_number")
                ?: "ORDER"
            val storeName = optNonEmptyString(json, "storeName", "store_name", "shopName", "shop_name")
                ?: "Nembus POS"
            val customerName = optNonEmptyString(json, "customerName", "customer_name")
            val orderType = optNonEmptyString(json, "orderType", "order_type")
            val tableName = optNonEmptyString(json, "tableName", "table_name")
            val paymentMethod = optNonEmptyString(json, "paymentMethod", "payment_method")
            val currency = optNonEmptyString(json, "currency") ?: "SAR"
            val completedAt = optNonEmptyString(json, "completedAt", "completed_at")
            val status = optNonEmptyString(json, "status") ?: "preparing"
            val etaMinutes = optInt(json, "etaMinutes", "eta_minutes", "eta") ?: DEFAULT_ETA_MINUTES

            val items = parseItems(json.optJSONArray("items"))
            val subTotal = optDouble(json, "subTotal", "sub_total") ?: 0.0
            val taxAmount = optDouble(json, "taxAmount", "tax_amount") ?: 0.0
            val discountAmount = optNullableDouble(json, "discountAmount", "discount_amount")
            val serviceCharge = optNullableDouble(json, "serviceCharge", "service_charge")
            val totalAmount = optDouble(json, "totalAmount", "total_amount") ?: subTotal

            return OrderReceiptPayload(
                orderId = orderId,
                storeName = storeName,
                customerName = customerName,
                orderType = orderType,
                tableName = tableName,
                items = items,
                subTotal = subTotal,
                taxAmount = taxAmount,
                discountAmount = discountAmount,
                serviceCharge = serviceCharge,
                totalAmount = totalAmount,
                paymentMethod = paymentMethod,
                currency = currency,
                completedAt = completedAt,
                status = status,
                etaMinutes = etaMinutes
            )
        }

        private fun parseItems(array: JSONArray?): List<OrderReceiptItem> {
            if (array == null) return emptyList()
            val list = mutableListOf<OrderReceiptItem>()
            for (i in 0 until array.length()) {
                val obj = array.optJSONObject(i) ?: continue
                val name = optNonEmptyString(obj, "name", "title") ?: "Item"
                val qty = optInt(obj, "quantity", "qty") ?: 1
                val price = optDouble(obj, "price", "unitPrice", "unit_price") ?: 0.0
                list.add(OrderReceiptItem(name = name, quantity = qty, price = price))
            }
            return list
        }

        /**
         * Preserves '+' characters in Base64 query parameters (since Uri.getQueryParameter
         * decodes '+' as a space in application/x-www-form-urlencoded strings).
         */
        private fun extractRawQueryParam(uri: Uri, key: String): String? {
            val encodedQuery = uri.encodedQuery ?: return null
            val prefix = "$key="
            for (part in encodedQuery.split("&")) {
                if (part.startsWith(prefix)) {
                    val rawValue = part.substring(prefix.length)
                    // Percent-decode without turning '+' into space
                    return Uri.decode(rawValue)
                }
            }
            return null
        }

        private fun decodeBase64ToJsonObject(rawBase64: String): JSONObject? {
            val trimmed = rawBase64.trim()
            if (trimmed.isEmpty()) return null

            // Normalize: recover '+' if decoded as space, and support URL-safe Base64 ('-' / '_')
            var normalized = trimmed
                .replace(" ", "+")
                .replace("-", "+")
                .replace("_", "/")
                .replace("\n", "")
                .replace("\r", "")

            val mod = normalized.length % 4
            if (mod != 0) {
                normalized += "=".repeat(4 - mod)
            }

            return try {
                val bytes = Base64.decode(normalized, Base64.DEFAULT)
                val utf8Text = String(bytes, StandardCharsets.UTF_8)
                JSONObject(utf8Text)
            } catch (_: Exception) {
                try {
                    val bytes = Base64.decode(normalized, Base64.URL_SAFE)
                    val utf8Text = String(bytes, StandardCharsets.UTF_8)
                    JSONObject(utf8Text)
                } catch (_: Exception) {
                    null
                }
            }
        }

        private fun optNonEmptyString(json: JSONObject, vararg keys: String): String? {
            for (key in keys) {
                if (!json.has(key) || json.isNull(key)) continue
                val value = json.opt(key) ?: continue
                val str = value.toString().trim()
                if (str.isNotEmpty() && !str.equals("null", ignoreCase = true)) {
                    return str
                }
            }
            return null
        }

        private fun optInt(json: JSONObject, vararg keys: String): Int? {
            for (key in keys) {
                if (!json.has(key) || json.isNull(key)) continue
                val raw = json.opt(key) ?: continue
                when (raw) {
                    is Number -> return raw.toInt()
                    is String -> raw.trim().toIntOrNull()?.let { return it }
                }
            }
            return null
        }

        private fun optDouble(json: JSONObject, vararg keys: String): Double? {
            for (key in keys) {
                if (!json.has(key) || json.isNull(key)) continue
                val raw = json.opt(key) ?: continue
                when (raw) {
                    is Number -> return raw.toDouble()
                    is String -> raw.trim().toDoubleOrNull()?.let { return it }
                }
            }
            return null
        }

        private fun optNullableDouble(json: JSONObject, vararg keys: String): Double? {
            return optDouble(json, *keys)
        }
    }
}
