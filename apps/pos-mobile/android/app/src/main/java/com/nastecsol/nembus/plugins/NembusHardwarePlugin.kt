package com.nastecsol.nembus.plugins

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

@CapacitorPlugin(name = "NembusHardware")
class NembusHardwarePlugin : Plugin() {

    companion object {
        // Standard Bluetooth Serial Port Profile (SPP) UUID for ESC/POS thermal printers
        private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
        private const val CHUNK_SIZE_BYTES = 1024
        private const val MAX_PAYLOAD_BYTES = 512 * 1024 // 512 KB
        private const val PRINT_TIMEOUT_SECONDS = 15L
    }

    private val executor: ExecutorService = Executors.newSingleThreadExecutor()
    private val watchdogExecutor: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
    private val activeSocket = AtomicReference<BluetoothSocket?>(null)

    private fun getBluetoothAdapter(): BluetoothAdapter? {
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return manager?.adapter
    }

    private fun hasBluetoothConnectPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true
        }
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.BLUETOOTH_CONNECT
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasBluetoothScanPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true
        }
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.BLUETOOTH_SCAN
        ) == PackageManager.PERMISSION_GRANTED
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    fun listPrinters(call: PluginCall) {
        if (!hasBluetoothConnectPermission()) {
            call.reject("BLUETOOTH_CONNECT permission is required to list paired printers.")
            return
        }

        val adapter = getBluetoothAdapter()
        if (adapter == null) {
            call.reject("Bluetooth is not supported on this device.")
            return
        }
        if (!adapter.isEnabled) {
            call.reject("Bluetooth is turned off.")
            return
        }

        val printers = JSArray()
        val bondedDevices = adapter.bondedDevices ?: emptySet()
        for (device in bondedDevices) {
            val address = device.address ?: continue
            val item = JSObject()
            item.put("name", device.name?.takeIf { it.isNotBlank() } ?: address)
            item.put("address", address)
            printers.put(item)
        }

        val response = JSObject()
        response.put("printers", printers)
        call.resolve(response)
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    fun printBluetoothEscPos(call: PluginCall) {
        val deviceAddress = call.getString("deviceAddress")?.trim()
        if (deviceAddress.isNullOrEmpty()) {
            call.reject("Missing required 'deviceAddress' parameter.")
            return
        }

        val base64Data = call.getString("base64Data")?.trim()
        if (base64Data.isNullOrEmpty()) {
            call.reject("Missing required 'base64Data' parameter.")
            return
        }

        if (!hasBluetoothConnectPermission()) {
            call.reject("BLUETOOTH_CONNECT permission is required to print via Bluetooth.")
            return
        }

        val adapter = getBluetoothAdapter()
        if (adapter == null) {
            call.reject("Bluetooth is not supported on this device.")
            return
        }
        if (!adapter.isEnabled) {
            call.reject("Bluetooth is turned off.")
            return
        }

        // Enforce 512 KB max decoded byte limit before calling Base64.decode()
        val nonWhitespaceChars = base64Data.count { !it.isWhitespace() }
        val paddingChars = when {
            base64Data.endsWith("==") -> 2
            base64Data.endsWith("=") -> 1
            else -> 0
        }
        val estimatedDecodedBytes = ((nonWhitespaceChars.toLong() * 3L) / 4L) - paddingChars
        if (estimatedDecodedBytes > MAX_PAYLOAD_BYTES) {
            call.reject("ESC/POS payload exceeds maximum allowed size of ${MAX_PAYLOAD_BYTES / 1024} KB.")
            return
        }

        val payload: ByteArray = try {
            Base64.decode(base64Data, Base64.DEFAULT)
        } catch (ex: IllegalArgumentException) {
            call.reject("Invalid base64Data ESC/POS payload: ${ex.message}", ex)
            return
        }

        if (payload.isEmpty()) {
            call.reject("Decoded ESC/POS payload is empty.")
            return
        }

        if (payload.size > MAX_PAYLOAD_BYTES) {
            call.reject("ESC/POS payload exceeds maximum allowed size of ${MAX_PAYLOAD_BYTES / 1024} KB.")
            return
        }

        if (executor.isShutdown || watchdogExecutor.isShutdown) {
            call.reject("Hardware plugin executor is shut down.")
            return
        }

        executor.execute {
            var socket: BluetoothSocket? = null
            var watchdogFuture: ScheduledFuture<*>? = null
            val timedOut = AtomicBoolean(false)
            try {
                val device = adapter.getRemoteDevice(deviceAddress)
                if (hasBluetoothScanPermission()) {
                    try {
                        adapter.cancelDiscovery()
                    } catch (_: SecurityException) {
                        // Best-effort: Android 12+ devices without BLUETOOTH_SCAN can still print
                    }
                }

                socket = device.createRfcommSocketToServiceRecord(SPP_UUID)
                activeSocket.set(socket)

                val currentSocket = socket
                watchdogFuture = watchdogExecutor.schedule({
                    timedOut.set(true)
                    try {
                        currentSocket?.close()
                    } catch (_: IOException) {
                        // Best-effort close on watchdog timeout
                    }
                }, PRINT_TIMEOUT_SECONDS, TimeUnit.SECONDS)

                socket.connect()

                val output = socket.outputStream
                var offset = 0
                while (offset < payload.size) {
                    val length = minOf(CHUNK_SIZE_BYTES, payload.size - offset)
                    output.write(payload, offset, length)
                    offset += length
                }
                output.flush()

                val result = JSObject()
                result.put("printed", true)
                call.resolve(result)
            } catch (ex: IllegalArgumentException) {
                call.reject("Invalid Bluetooth device address '$deviceAddress': ${ex.message}", ex)
            } catch (ex: IOException) {
                if (timedOut.get()) {
                    call.reject("Bluetooth ESC/POS print timed out after ${PRINT_TIMEOUT_SECONDS}s.", ex)
                } else {
                    call.reject("Bluetooth ESC/POS print failed: ${ex.message}", ex)
                }
            } catch (ex: SecurityException) {
                call.reject("Bluetooth permission denied: ${ex.message}", ex)
            } finally {
                watchdogFuture?.cancel(false)
                activeSocket.compareAndSet(socket, null)
                try {
                    socket?.close()
                } catch (_: IOException) {
                    // Best-effort close
                }
            }
        }
    }

    override fun handleOnDestroy() {
        try {
            activeSocket.getAndSet(null)?.close()
        } catch (_: IOException) {
            // Best-effort close to unblock stuck Bluetooth I/O
        }
        watchdogExecutor.shutdownNow()
        executor.shutdownNow()
        super.handleOnDestroy()
    }
}
