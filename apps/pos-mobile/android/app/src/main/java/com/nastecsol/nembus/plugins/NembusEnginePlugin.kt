package com.nastecsol.nembus.plugins

import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.nembus.mobileengine.mobileengine.Mobileengine
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.GeneralSecurityException
import java.security.SecureRandom
import java.util.concurrent.Executors

@CapacitorPlugin(name = "NembusEngine")
class NembusEnginePlugin : Plugin() {

    companion object {
        private const val PREFS_FILE_NAME = "nembus_pos_secure_prefs"
        private const val DEFAULT_DB_NAME = "nembus_pos.db"
        private const val TOKEN_BYTE_LENGTH = 32
        private const val HEALTH_TIMEOUT_MS = 2500
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val stateLock = Any()
    private val prefsLock = Any()
    private val secureRandom = SecureRandom()

    @Volatile
    private var encryptedPrefsCache: SharedPreferences? = null

    @Volatile
    private var isRunning: Boolean = false

    @Volatile
    private var currentPort: Int = 0

    @Volatile
    private var currentLocalToken: String = ""

    private var lastCloudBaseUrl: String = ""
    private var lastGrpcAddress: String = ""
    private var lastDbName: String = DEFAULT_DB_NAME

    private fun getEncryptedPrefs(): SharedPreferences {
        encryptedPrefsCache?.let { return it }
        synchronized(prefsLock) {
            encryptedPrefsCache?.let { return it }
            val prefs = try {
                createEncryptedPrefs()
            } catch (_: GeneralSecurityException) {
                recoverEncryptedPrefs()
            } catch (_: IOException) {
                recoverEncryptedPrefs()
            }
            encryptedPrefsCache = prefs
            return prefs
        }
    }

    private fun createEncryptedPrefs(): SharedPreferences {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        return EncryptedSharedPreferences.create(
            context,
            PREFS_FILE_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    private fun recoverEncryptedPrefs(): SharedPreferences {
        context.deleteSharedPreferences(PREFS_FILE_NAME)
        return createEncryptedPrefs()
    }

    @PluginMethod
    fun start(call: PluginCall) {
        val cloudBaseUrl = call.getString("cloudBaseUrl") ?: ""
        val grpcAddress = call.getString("grpcAddress") ?: ""
        val dbName = call.getString("dbName") ?: DEFAULT_DB_NAME
        val forceRestart = call.getBoolean("forceRestart", false) ?: false

        if (executor.isShutdown) {
            call.reject("Plugin executor is shut down")
            return
        }

        executor.execute {
            try {
                val status = synchronized(stateLock) {
                    startEngineLocked(cloudBaseUrl, grpcAddress, dbName, forceRestart)
                }
                call.resolve(status)
            } catch (ex: Exception) {
                call.reject("Failed to start Nembus mobile engine: ${ex.message}", ex)
            }
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        if (executor.isShutdown) {
            call.resolve()
            return
        }

        executor.execute {
            synchronized(stateLock) {
                stopEngineLocked()
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val status = synchronized(stateLock) {
            currentStatusJsonLocked()
        }
        call.resolve(status)
    }

    @PluginMethod
    fun setSecureItem(call: PluginCall) {
        val key = call.getString("key")
        if (key.isNullOrEmpty()) {
            call.reject("Missing required 'key' parameter")
            return
        }
        val value = call.getString("value")
        if (value == null) {
            call.reject("Missing required 'value' parameter")
            return
        }
        if (executor.isShutdown) {
            call.reject("Plugin executor is shut down")
            return
        }

        executor.execute {
            try {
                val committed = getEncryptedPrefs().edit().putString(key, value).commit()
                if (!committed) {
                    call.reject("Failed to commit secure item")
                    return@execute
                }
                call.resolve()
            } catch (ex: Exception) {
                call.reject("Failed to write secure item: ${ex.message}", ex)
            }
        }
    }

    @PluginMethod
    fun getSecureItem(call: PluginCall) {
        val key = call.getString("key")
        if (key.isNullOrEmpty()) {
            call.reject("Missing required 'key' parameter")
            return
        }
        if (executor.isShutdown) {
            call.reject("Plugin executor is shut down")
            return
        }

        executor.execute {
            try {
                val value = getEncryptedPrefs().getString(key, null)
                val result = JSObject()
                if (value != null) {
                    result.put("value", value)
                } else {
                    result.put("value", JSObject.NULL)
                }
                call.resolve(result)
            } catch (ex: Exception) {
                call.reject("Failed to read secure item: ${ex.message}", ex)
            }
        }
    }

    @PluginMethod
    fun removeSecureItem(call: PluginCall) {
        val key = call.getString("key")
        if (key.isNullOrEmpty()) {
            call.reject("Missing required 'key' parameter")
            return
        }
        if (executor.isShutdown) {
            call.reject("Plugin executor is shut down")
            return
        }

        executor.execute {
            try {
                val committed = getEncryptedPrefs().edit().remove(key).commit()
                if (!committed) {
                    call.reject("Failed to commit removal of secure item")
                    return@execute
                }
                call.resolve()
            } catch (ex: Exception) {
                call.reject("Failed to remove secure item: ${ex.message}", ex)
            }
        }
    }

    override fun handleOnResume() {
        super.handleOnResume()

        if (!isRunning || currentPort <= 0 || executor.isShutdown) {
            return
        }

        executor.execute {
            val portSnapshot: Int
            val tokenSnapshot: String
            val cloudUrlSnapshot: String
            val grpcAddrSnapshot: String
            val dbNameSnapshot: String

            synchronized(stateLock) {
                if (!isRunning || currentPort <= 0) {
                    return@execute
                }
                portSnapshot = currentPort
                tokenSnapshot = currentLocalToken
                cloudUrlSnapshot = lastCloudBaseUrl
                grpcAddrSnapshot = lastGrpcAddress
                dbNameSnapshot = lastDbName
            }

            if (!pingHealth(portSnapshot, tokenSnapshot)) {
                try {
                    val restarted = synchronized(stateLock) {
                        if (!isRunning || currentPort != portSnapshot || currentLocalToken != tokenSnapshot) {
                            return@execute
                        }
                        stopEngineLocked()
                        startEngineLocked(cloudUrlSnapshot, grpcAddrSnapshot, dbNameSnapshot, forceRestart = true)
                    }
                    notifyListeners("engineRestarted", restarted)
                } catch (ex: Exception) {
                    val errPayload = JSObject()
                    errPayload.put("message", ex.message ?: "Engine restart failed")
                    notifyListeners("engineError", errPayload)
                }
            }
        }
    }

    override fun handleOnDestroy() {
        if (!executor.isShutdown) {
            executor.execute {
                synchronized(stateLock) {
                    stopEngineLocked()
                }
            }
            executor.shutdown()
        }
        super.handleOnDestroy()
    }

    private fun startEngineLocked(
        cloudBaseUrl: String,
        grpcAddress: String,
        dbName: String,
        forceRestart: Boolean = false
    ): JSObject {
        if (!forceRestart && isRunning && currentPort > 0 && Mobileengine.isEngineRunning()) {
            return currentStatusJsonLocked()
        }

        if (forceRestart || isRunning || Mobileengine.isEngineRunning()) {
            stopEngineLocked()
        }

        val dbPath = resolveDatabasePath(dbName)
        val localToken = generateRandomHexToken(TOKEN_BYTE_LENGTH)

        val boundPort = Mobileengine.startMobileEngine(
            dbPath,
            cloudBaseUrl,
            grpcAddress,
            localToken
        ).toInt()

        if (boundPort <= 0) {
            throw IllegalStateException("Mobileengine.startMobileEngine returned invalid port $boundPort")
        }

        isRunning = true
        currentPort = boundPort
        currentLocalToken = localToken
        lastCloudBaseUrl = cloudBaseUrl
        lastGrpcAddress = grpcAddress
        lastDbName = dbName

        return currentStatusJsonLocked()
    }

    private fun stopEngineLocked() {
        try {
            Mobileengine.stopMobileEngine()
        } catch (_: Exception) {
            // Ensure state resets cleanly even if engine was already suspended by OS
        }
        isRunning = false
        currentPort = 0
        currentLocalToken = ""
    }

    private fun currentStatusJsonLocked(): JSObject {
        val status = JSObject()
        status.put("running", isRunning)
        status.put("port", currentPort)
        status.put("baseUrl", if (isRunning && currentPort > 0) "http://127.0.0.1:$currentPort" else "")
        status.put("localToken", currentLocalToken)
        return status
    }

    private fun resolveDatabasePath(dbName: String): String {
        val sanitizedName = File(dbName.trim()).name
        if (sanitizedName.isEmpty() || sanitizedName == "." || sanitizedName == "..") {
            throw IllegalArgumentException("Invalid database name: $dbName")
        }
        val dir = File(context.filesDir, "nembus_pos")
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return File(dir, sanitizedName).absolutePath
    }

    private fun generateRandomHexToken(byteCount: Int): String {
        val bytes = ByteArray(byteCount)
        secureRandom.nextBytes(bytes)
        val sb = StringBuilder(byteCount * 2)
        for (b in bytes) {
            sb.append(String.format("%02x", b.toInt() and 0xFF))
        }
        return sb.toString()
    }

    private fun pingHealth(port: Int, token: String): Boolean {
        var connection: HttpURLConnection? = null
        return try {
            val url = URL("http://127.0.0.1:$port/health")
            connection = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = HEALTH_TIMEOUT_MS
                readTimeout = HEALTH_TIMEOUT_MS
                if (token.isNotEmpty()) {
                    setRequestProperty("X-Local-Engine-Token", token)
                }
            }
            connection.responseCode in 200..299
        } catch (_: Exception) {
            false
        } finally {
            connection?.disconnect()
        }
    }
}
