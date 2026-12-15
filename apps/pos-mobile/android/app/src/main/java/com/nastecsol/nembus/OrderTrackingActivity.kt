package com.nastecsol.nembus

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CountDownTimer
import android.view.Gravity
import android.view.View
import android.view.animation.Animation
import android.view.animation.RotateAnimation
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.RelativeLayout
import android.widget.TextView
import android.widget.Toast
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * Standalone native Order Receipt & Live Tracking Activity for Android Instant App
 * and App Links (https://nembus.nashrms.com/order-receipt.html?d=<base64>).
 *
 * All order details are decoded directly from the Base64 `d` query parameter;
 * no remote order-fetch API calls are made.
 */
class OrderTrackingActivity : Activity() {

    private var orderNumber = "A-1"
    private var shopName = "Nembus POS"
    private var status = "preparing"
    private var etaMinutes = OrderReceiptPayload.DEFAULT_ETA_MINUTES

    private var remainingSeconds = 0
    private var totalSeconds = 0
    private var timer: CountDownTimer? = null
    private var mediaPlayer: MediaPlayer? = null

    // Tracking UI
    private lateinit var tvShopName: TextView
    private lateinit var tvOrderNumber: TextView
    private lateinit var tvItemsSummary: TextView
    private lateinit var tvCountdown: TextView
    private lateinit var progressBar: ProgressBar
    private lateinit var cardCooking: LinearLayout
    private lateinit var cardReady: LinearLayout
    private lateinit var ivPanAnimation: ImageView
    private lateinit var tvReadyOrderNum: TextView
    private lateinit var tvReadyInstructions: TextView
    private lateinit var tvErrorBanner: TextView

    // Receipt UI
    private lateinit var cardReceipt: LinearLayout
    private lateinit var tvReceiptCompletedAt: TextView
    private lateinit var tvReceiptCustomer: TextView
    private lateinit var tvReceiptOrderType: TextView
    private lateinit var tvReceiptTable: TextView
    private lateinit var tvReceiptPayment: TextView
    private lateinit var layoutReceiptItems: LinearLayout
    private lateinit var tvReceiptSubtotal: TextView
    private lateinit var rowReceiptDiscount: RelativeLayout
    private lateinit var tvReceiptDiscount: TextView
    private lateinit var rowReceiptServiceCharge: RelativeLayout
    private lateinit var tvReceiptServiceCharge: TextView
    private lateinit var tvReceiptTax: TextView
    private lateinit var tvReceiptTotal: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_order_tracking)

        initViews()
        setupListeners()
        requestNotificationPermissionIfNeeded()
        handleIncomingIntent(intent)
    }

    override fun onNewIntent(newIntent: Intent?) {
        super.onNewIntent(newIntent)
        if (newIntent != null) {
            setIntent(newIntent)
            handleIncomingIntent(newIntent)
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 101)
            }
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 101 && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            updateTimerUI()
        }
    }

    private fun initViews() {
        tvShopName = findViewById(R.id.tv_main_shop_name)
        tvOrderNumber = findViewById(R.id.tv_main_order_number)
        tvItemsSummary = findViewById(R.id.tv_main_items_summary)
        tvCountdown = findViewById(R.id.tv_countdown)
        progressBar = findViewById(R.id.progress_bar_cooking)
        cardCooking = findViewById(R.id.card_cooking)
        cardReady = findViewById(R.id.card_ready)
        ivPanAnimation = findViewById(R.id.iv_pan_animation)
        tvReadyOrderNum = findViewById(R.id.tv_ready_order_num)
        tvReadyInstructions = findViewById(R.id.tv_ready_instructions)
        tvErrorBanner = findViewById(R.id.tv_error_banner)

        cardReceipt = findViewById(R.id.card_receipt)
        tvReceiptCompletedAt = findViewById(R.id.tv_receipt_completed_at)
        tvReceiptCustomer = findViewById(R.id.tv_receipt_customer)
        tvReceiptOrderType = findViewById(R.id.tv_receipt_order_type)
        tvReceiptTable = findViewById(R.id.tv_receipt_table)
        tvReceiptPayment = findViewById(R.id.tv_receipt_payment)
        layoutReceiptItems = findViewById(R.id.layout_receipt_items)
        tvReceiptSubtotal = findViewById(R.id.tv_receipt_subtotal)
        rowReceiptDiscount = findViewById(R.id.row_receipt_discount)
        tvReceiptDiscount = findViewById(R.id.tv_receipt_discount)
        rowReceiptServiceCharge = findViewById(R.id.row_receipt_service_charge)
        tvReceiptServiceCharge = findViewById(R.id.tv_receipt_service_charge)
        tvReceiptTax = findViewById(R.id.tv_receipt_tax)
        tvReceiptTotal = findViewById(R.id.tv_receipt_total)

        startPanAnimation()
    }

    private fun startPanAnimation() {
        val rotate = RotateAnimation(
            -5f, 5f,
            Animation.RELATIVE_TO_SELF, 0.5f,
            Animation.RELATIVE_TO_SELF, 0.5f
        ).apply {
            duration = 800
            repeatMode = Animation.REVERSE
            repeatCount = Animation.INFINITE
        }
        ivPanAnimation.startAnimation(rotate)
    }

    private fun setupListeners() {
        findViewById<Button>(R.id.btn_simulate_ready).setOnClickListener {
            timer?.cancel()
            remainingSeconds = 0
            onTimerComplete()
        }

        findViewById<Button>(R.id.btn_test_1m).setOnClickListener {
            startTimer(60)
        }

        findViewById<Button>(R.id.btn_replay_alarm).setOnClickListener {
            playTimerAlarmSound()
        }

        findViewById<Button>(R.id.btn_pin_widget)?.setOnClickListener {
            pinWidgetToHomeScreen()
        }
    }

    private fun pinWidgetToHomeScreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val appWidgetManager = AppWidgetManager.getInstance(this)
            val myProvider = ComponentName(this, OrderWidgetProvider::class.java)
            if (appWidgetManager.isRequestPinAppWidgetSupported) {
                appWidgetManager.requestPinAppWidget(myProvider, null, null)
                Toast.makeText(this, "Order Widget added to Home Screen!", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(this, "Please add widget from your Home Screen launcher menu", Toast.LENGTH_LONG).show()
            }
        } else {
            Toast.makeText(this, "Please add widget from your Home Screen launcher menu", Toast.LENGTH_LONG).show()
        }
    }

    private fun handleIncomingIntent(incomingIntent: Intent?) {
        tvErrorBanner.visibility = View.GONE

        // 1. Direct JSON or Base64 passed via Intent Extra
        val extraJson = incomingIntent?.getStringExtra("order_json")
        if (!extraJson.isNullOrBlank()) {
            val payload = OrderReceiptPayload.fromJsonString(extraJson)
            if (payload != null) {
                applyReceiptPayload(payload)
                return
            }
        }

        // 2. App Link / Instant App / QR URL: https://nembus.nashrms.com/order-receipt.html?d=<base64>
        val data: Uri? = incomingIntent?.data
        if (data != null) {
            val payload = OrderReceiptPayload.fromUri(data)
            if (payload != null) {
                applyReceiptPayload(payload)
                return
            }
            tvErrorBanner.text = "Could not decode order data from URL (?d=<base64> missing or invalid)."
            tvErrorBanner.visibility = View.VISIBLE
            cardReceipt.visibility = View.GONE
            startTimer(etaMinutes * 60)
            return
        }

        // 3. Direct launch fallback (demo preview)
        applyReceiptPayload(createDemoPayload())
    }

    private fun applyReceiptPayload(payload: OrderReceiptPayload) {
        orderNumber = payload.orderId
        shopName = payload.storeName
        status = payload.status
        etaMinutes = payload.etaMinutes

        tvShopName.text = payload.storeName
        tvOrderNumber.text = "Order #${payload.orderId}"
        tvReadyOrderNum.text = "Order #${payload.orderId}"
        tvReadyInstructions.text = "Please show this number at ${payload.storeName}"
        tvItemsSummary.text = payload.itemsSummary.ifBlank {
            "${payload.items.size} item(s) • ${payload.formatMoney(payload.totalAmount)}"
        }

        renderReceiptCard(payload)

        if (status.equals("ready", ignoreCase = true) || status.equals("picked_up", ignoreCase = true)) {
            onTimerComplete()
        } else {
            startTimer(maxOf(etaMinutes, 1) * 60)
        }
    }

    private fun renderReceiptCard(payload: OrderReceiptPayload) {
        cardReceipt.visibility = View.VISIBLE
        tvReceiptCompletedAt.text = formatCompletedAt(payload.completedAt)

        bindOptionalRow(tvReceiptCustomer, "Customer", payload.customerName)
        bindOptionalRow(tvReceiptOrderType, "Order Type", payload.orderType)
        bindOptionalRow(tvReceiptTable, "Table", payload.tableName)
        bindOptionalRow(tvReceiptPayment, "Payment", payload.paymentMethod)

        layoutReceiptItems.removeAllViews()
        if (payload.items.isEmpty()) {
            val emptyView = TextView(this).apply {
                text = "No items listed"
                setTextColor(Color.parseColor("#8A9BA8"))
                textSize = 13f
            }
            layoutReceiptItems.addView(emptyView)
        } else {
            for (item in payload.items) {
                layoutReceiptItems.addView(buildItemRow(item, payload))
            }
        }

        tvReceiptSubtotal.text = payload.formatMoney(payload.subTotal)
        tvReceiptTax.text = payload.formatMoney(payload.taxAmount)
        tvReceiptTotal.text = payload.formatMoney(payload.totalAmount)

        val discount = payload.discountAmount
        if (discount != null && discount > 0.0) {
            rowReceiptDiscount.visibility = View.VISIBLE
            tvReceiptDiscount.text = "-${payload.formatMoney(discount)}"
        } else {
            rowReceiptDiscount.visibility = View.GONE
        }

        val service = payload.serviceCharge
        if (service != null && service > 0.0) {
            rowReceiptServiceCharge.visibility = View.VISIBLE
            tvReceiptServiceCharge.text = payload.formatMoney(service)
        } else {
            rowReceiptServiceCharge.visibility = View.GONE
        }
    }

    private fun bindOptionalRow(view: TextView, label: String, value: String?) {
        if (!value.isNullOrBlank()) {
            view.text = "$label: $value"
            view.visibility = View.VISIBLE
        } else {
            view.visibility = View.GONE
        }
    }

    private fun buildItemRow(item: OrderReceiptItem, payload: OrderReceiptPayload): LinearLayout {
        val density = resources.displayMetrics.density
        val verticalPad = (5 * density).toInt()

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, verticalPad, 0, verticalPad)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val tvName = TextView(this).apply {
            text = "${item.quantity}× ${item.name}"
            setTextColor(Color.parseColor("#F1F5F9"))
            textSize = 14f
            setTypeface(null, Typeface.NORMAL)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val tvPrice = TextView(this).apply {
            text = payload.formatMoney(item.price * item.quantity)
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 14f
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.END
        }

        row.addView(tvName)
        row.addView(tvPrice)
        return row
    }

    private fun formatCompletedAt(isoString: String?): String {
        if (isoString.isNullOrBlank()) return ""
        val patterns = listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd'T'HH:mm:ssXXX"
        )
        for (pattern in patterns) {
            try {
                val parser = SimpleDateFormat(pattern, Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                val date = parser.parse(isoString) ?: continue
                val formatter = SimpleDateFormat("dd MMM, hh:mm a", Locale.getDefault())
                return formatter.format(date)
            } catch (_: Exception) {
                // Try next format
            }
        }
        return isoString
    }

    private fun createDemoPayload(): OrderReceiptPayload {
        return OrderReceiptPayload(
            orderId = "A-101",
            storeName = "Nembus POS",
            customerName = "Walk-in Guest",
            orderType = "Dine In",
            tableName = "Table 4",
            items = listOf(
                OrderReceiptItem(name = "Spanish Latte", quantity = 1, price = 18.0),
                OrderReceiptItem(name = "Butter Croissant", quantity = 2, price = 12.0)
            ),
            subTotal = 42.0,
            taxAmount = 6.30,
            discountAmount = 0.0,
            serviceCharge = 0.0,
            totalAmount = 48.30,
            paymentMethod = "Card",
            currency = "SAR",
            completedAt = null,
            status = "preparing",
            etaMinutes = OrderReceiptPayload.DEFAULT_ETA_MINUTES
        )
    }

    private fun startTimer(seconds: Int) {
        timer?.cancel()
        remainingSeconds = seconds
        totalSeconds = seconds

        cardCooking.visibility = View.VISIBLE
        cardReady.visibility = View.GONE

        timer = object : CountDownTimer((seconds * 1000).toLong(), 1000) {
            override fun onTick(millisUntilFinished: Long) {
                remainingSeconds = (millisUntilFinished / 1000).toInt()
                updateTimerUI()
            }

            override fun onFinish() {
                remainingSeconds = 0
                onTimerComplete()
            }
        }.start()

        updateTimerUI()
    }

    private fun updateTimerUI() {
        val m = remainingSeconds / 60
        val s = remainingSeconds % 60
        val formatted = String.format(Locale.US, "%02d:%02d", m, s)

        tvCountdown.text = formatted

        val progress = if (totalSeconds > 0) {
            (((totalSeconds - remainingSeconds).toDouble() / totalSeconds) * 100).toInt()
        } else 0
        progressBar.progress = progress

        OrderNotificationManager.showCookingNotification(
            this, orderNumber, shopName, remainingSeconds, totalSeconds
        )

        OrderWidgetProvider.updateAllWidgets(
            this, orderNumber, shopName, formatted, progress, false
        )
    }

    private fun onTimerComplete() {
        cardCooking.visibility = View.GONE
        cardReady.visibility = View.VISIBLE

        playTimerAlarmSound()
        OrderNotificationManager.showOrderCookedNotification(this, orderNumber, shopName)
        OrderWidgetProvider.updateAllWidgets(
            this, orderNumber, shopName, "READY", 100, true
        )
    }

    private fun playTimerAlarmSound() {
        try {
            mediaPlayer?.release()
            mediaPlayer = MediaPlayer.create(this, R.raw.complete)?.apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .build()
                )
                start()
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        timer?.cancel()
        mediaPlayer?.release()
    }
}
