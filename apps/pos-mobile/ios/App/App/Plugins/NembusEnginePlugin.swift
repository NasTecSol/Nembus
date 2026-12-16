import Foundation
import Capacitor
import Security
import UIKit
import NembusMobileEngine

@objc(NembusEnginePlugin)
public class NembusEnginePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NembusEnginePlugin"
    public let jsName = "NembusEngine"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSecureItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSecureItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeSecureItem", returnType: CAPPluginReturnPromise)
    ]

    private static let keychainService = "com.nastecsol.nembus.secure"
    private let stateQueue = DispatchQueue(label: "com.nastecsol.nembus.engine.state")
    private let keychainQueue = DispatchQueue(label: "com.nastecsol.nembus.engine.keychain")

    private var isRunning: Bool = false
    private var currentPort: Int = 0
    private var currentLocalToken: String = ""
    private var lastCloudBaseUrl: String = ""
    private var lastGrpcAddress: String = ""
    private var lastDbName: String = "nembus_pos.db"
    private var foregroundObserver: NSObjectProtocol?

    public override func load() {
        super.load()
        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: nil
        ) { [weak self] _ in
            self?.handleWillEnterForeground()
        }
    }

    deinit {
        if let observer = foregroundObserver {
            NotificationCenter.default.removeObserver(observer)
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        let cloudBaseUrl = call.getString("cloudBaseUrl") ?? ""
        let grpcAddress = call.getString("grpcAddress") ?? ""
        let dbName = call.getString("dbName") ?? "nembus_pos.db"
        let forceRestart = call.getBool("forceRestart") ?? false

        stateQueue.async { [weak self] in
            guard let self = self else {
                call.reject("Plugin instance deallocated")
                return
            }

            do {
                let status = try self.startEngineLocked(
                    cloudBaseUrl: cloudBaseUrl,
                    grpcAddress: grpcAddress,
                    dbName: dbName,
                    forceRestart: forceRestart
                )
                call.resolve(status)
            } catch {
                call.reject("Failed to start Nembus mobile engine: \(error.localizedDescription)", nil, error)
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        stateQueue.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }

            self.stopEngineLocked()
            call.resolve()
        }
    }

    @objc func getStatus(_ call: CAPPluginCall) {
        stateQueue.async { [weak self] in
            guard let self = self else {
                call.resolve([
                    "running": false,
                    "port": 0,
                    "baseUrl": "",
                    "localToken": ""
                ])
                return
            }

            call.resolve(self.currentStatusDictionaryLocked())
        }
    }

    @objc func setSecureItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("Missing required 'key' parameter")
            return
        }
        guard let value = call.getString("value") else {
            call.reject("Missing required 'value' parameter")
            return
        }
        guard let valueData = value.data(using: .utf8) else {
            call.reject("Failed to UTF-8 encode secure item value")
            return
        }

        keychainQueue.async {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: Self.keychainService,
                kSecAttrAccount as String: key
            ]

            let attributesToUpdate: [String: Any] = [
                kSecValueData as String: valueData,
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            ]

            let updateStatus = SecItemUpdate(query as CFDictionary, attributesToUpdate as CFDictionary)
            if updateStatus == errSecItemNotFound {
                var addQuery = query
                addQuery[kSecValueData as String] = valueData
                addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
                let addStatus = SecItemAdd(addQuery as CFDictionary, nil)
                if addStatus != errSecSuccess {
                    #if targetEnvironment(simulator)
                    if addStatus == errSecMissingEntitlement {
                        UserDefaults.standard.set(value, forKey: Self.simulatorFallbackKey(key))
                        call.resolve()
                        return
                    }
                    #endif
                    call.reject("Keychain add failed with OSStatus \(addStatus)")
                    return
                }
            } else if updateStatus != errSecSuccess {
                #if targetEnvironment(simulator)
                if updateStatus == errSecMissingEntitlement {
                    UserDefaults.standard.set(value, forKey: Self.simulatorFallbackKey(key))
                    call.resolve()
                    return
                }
                #endif
                call.reject("Keychain update failed with OSStatus \(updateStatus)")
                return
            }

            call.resolve()
        }
    }

    @objc func getSecureItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("Missing required 'key' parameter")
            return
        }

        keychainQueue.async {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: Self.keychainService,
                kSecAttrAccount as String: key,
                kSecReturnData as String: true,
                kSecMatchLimit as String: kSecMatchLimitOne
            ]

            var item: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &item)

            if status == errSecItemNotFound {
                #if targetEnvironment(simulator)
                if let fallback = UserDefaults.standard.string(forKey: Self.simulatorFallbackKey(key)) {
                    call.resolve(["value": fallback])
                    return
                }
                #endif
                call.resolve(["value": NSNull()])
                return
            }

            guard status == errSecSuccess,
                  let data = item as? Data,
                  let value = String(data: data, encoding: .utf8) else {
                #if targetEnvironment(simulator)
                if status == errSecMissingEntitlement {
                    if let fallback = UserDefaults.standard.string(forKey: Self.simulatorFallbackKey(key)) {
                        call.resolve(["value": fallback])
                    } else {
                        call.resolve(["value": NSNull()])
                    }
                    return
                }
                #endif
                call.reject("Keychain read failed with OSStatus \(status)")
                return
            }

            call.resolve(["value": value])
        }
    }

    @objc func removeSecureItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("Missing required 'key' parameter")
            return
        }

        keychainQueue.async {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: Self.keychainService,
                kSecAttrAccount as String: key
            ]

            let status = SecItemDelete(query as CFDictionary)
            #if targetEnvironment(simulator)
            UserDefaults.standard.removeObject(forKey: Self.simulatorFallbackKey(key))
            if status == errSecMissingEntitlement {
                call.resolve()
                return
            }
            #endif
            if status != errSecSuccess && status != errSecItemNotFound {
                call.reject("Keychain delete failed with OSStatus \(status)")
                return
            }

            call.resolve()
        }
    }

    #if targetEnvironment(simulator)
    private static func simulatorFallbackKey(_ key: String) -> String {
        return "\(keychainService).sim.\(key)"
    }
    #endif

    // MARK: - Foreground Health Check & Auto-Restart

    private func handleWillEnterForeground() {
        stateQueue.async { [weak self] in
            guard let self = self, self.isRunning, self.currentPort > 0 else {
                return
            }

            let port = self.currentPort
            let token = self.currentLocalToken
            let cloudBaseUrl = self.lastCloudBaseUrl
            let grpcAddress = self.lastGrpcAddress
            let dbName = self.lastDbName

            self.pingHealth(port: port, token: token) { [weak self] healthy in
                guard let self = self, !healthy else {
                    return
                }
                self.stateQueue.async {
                    guard self.isRunning, self.currentPort == port, self.currentLocalToken == token else {
                        return
                    }
                    do {
                        self.stopEngineLocked()
                        let restarted = try self.startEngineLocked(
                            cloudBaseUrl: cloudBaseUrl,
                            grpcAddress: grpcAddress,
                            dbName: dbName,
                            forceRestart: true
                        )
                        self.notifyListeners("engineRestarted", data: restarted)
                    } catch {
                        self.notifyListeners("engineError", data: [
                            "message": error.localizedDescription
                        ])
                    }
                }
            }
        }
    }

    private func pingHealth(port: Int, token: String, completion: @escaping (Bool) -> Void) {
        guard let url = URL(string: "http://127.0.0.1:\(port)/health") else {
            completion(false)
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 2.5
        if !token.isEmpty {
            request.setValue(token, forHTTPHeaderField: "X-Local-Engine-Token")
        }

        URLSession.shared.dataTask(with: request) { _, response, error in
            if error != nil {
                completion(false)
                return
            }
            if let httpResponse = response as? HTTPURLResponse {
                completion((200..<300).contains(httpResponse.statusCode))
            } else {
                completion(false)
            }
        }.resume()
    }

    // MARK: - Go Mobile Engine Lifecycle

    private func startEngineLocked(
        cloudBaseUrl: String,
        grpcAddress: String,
        dbName: String,
        forceRestart: Bool = false
    ) throws -> [String: Any] {
        if !forceRestart && isRunning && currentPort > 0 && NembusMobileengineIsEngineRunning() {
            return currentStatusDictionaryLocked()
        }

        if forceRestart || isRunning || NembusMobileengineIsEngineRunning() {
            stopEngineLocked()
        }

        let dbPath = try resolveDatabasePath(dbName: dbName)
        let localToken = try generateRandomHexToken(byteCount: 32)

        var boundPort: Int = 0
        var startError: NSError?
        let started = NembusMobileengineStartMobileEngine(
            dbPath,
            cloudBaseUrl,
            grpcAddress,
            localToken,
            &boundPort,
            &startError
        )
        if !started {
            if let err = startError {
                throw err
            }
            throw NSError(
                domain: "NembusEnginePlugin",
                code: 500,
                userInfo: [NSLocalizedDescriptionKey: "NembusMobileengineStartMobileEngine failed without an error message"]
            )
        }

        if boundPort <= 0 {
            throw NSError(
                domain: "NembusEnginePlugin",
                code: 500,
                userInfo: [NSLocalizedDescriptionKey: "NembusMobileengineStartMobileEngine returned invalid port \(boundPort)"]
            )
        }

        isRunning = true
        currentPort = boundPort
        currentLocalToken = localToken
        lastCloudBaseUrl = cloudBaseUrl
        lastGrpcAddress = grpcAddress
        lastDbName = dbName

        return currentStatusDictionaryLocked()
    }

    private func stopEngineLocked() {
        var stopError: NSError?
        _ = NembusMobileengineStopMobileEngine(&stopError)
        // Ensure state resets cleanly even if engine was already stopped by OS
        isRunning = false
        currentPort = 0
        currentLocalToken = ""
    }

    private func currentStatusDictionaryLocked() -> [String: Any] {
        let baseUrl = isRunning && currentPort > 0 ? "http://127.0.0.1:\(currentPort)" : ""
        return [
            "running": isRunning,
            "port": currentPort,
            "baseUrl": baseUrl,
            "localToken": currentLocalToken
        ]
    }

    private func resolveDatabasePath(dbName: String) throws -> String {
        let trimmed = dbName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw NSError(
                domain: "NembusEnginePlugin",
                code: 400,
                userInfo: [NSLocalizedDescriptionKey: "Database name must not be empty"]
            )
        }
        let sanitizedName = URL(fileURLWithPath: trimmed).lastPathComponent
        guard !sanitizedName.isEmpty, sanitizedName != ".", sanitizedName != "..", sanitizedName != "/" else {
            throw NSError(
                domain: "NembusEnginePlugin",
                code: 400,
                userInfo: [NSLocalizedDescriptionKey: "Invalid database name: \(dbName)"]
            )
        }

        let fileManager = FileManager.default
        let appSupportDir = try fileManager.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )
        let engineDir = appSupportDir.appendingPathComponent("NembusPOS", isDirectory: true)
        if !fileManager.fileExists(atPath: engineDir.path) {
            try fileManager.createDirectory(at: engineDir, withIntermediateDirectories: true)
        }
        return engineDir.appendingPathComponent(sanitizedName).path
    }

    private func generateRandomHexToken(byteCount: Int) throws -> String {
        var bytes = [UInt8](repeating: 0, count: byteCount)
        let status = SecRandomCopyBytes(kSecRandomDefault, byteCount, &bytes)
        guard status == errSecSuccess else {
            throw NSError(
                domain: "NembusEnginePlugin",
                code: Int(status),
                userInfo: [NSLocalizedDescriptionKey: "SecRandomCopyBytes failed with OSStatus \(status)"]
            )
        }
        return bytes.map { String(format: "%02x", $0) }.joined()
    }
}
