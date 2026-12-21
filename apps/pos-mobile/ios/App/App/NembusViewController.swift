import UIKit
import WebKit
import Capacitor

private struct NembusRouter: Router {
    var basePath: String = ""

    func route(for path: String) -> String {
        if path.isEmpty || path == "/" {
            let resolved = basePath + "/index.html"
            NSLog("[NembusRouter] path=%@ -> %@", path, resolved)
            return resolved
        }
        let pathUrl = URL(fileURLWithPath: path)
        if pathUrl.pathExtension.isEmpty {
            let resolved = basePath + "/index.html"
            NSLog("[NembusRouter] spa path=%@ -> %@", path, resolved)
            return resolved
        }
        return basePath + path
    }
}

class NembusViewController: CAPBridgeViewController, UIScrollViewDelegate {
    private var zoomScriptInstalled = false

    override open func router() -> Router {
        return NembusRouter()
    }

    override open func capacitorDidLoad() {
        NSLog("[Nembus] capacitorDidLoad registering NembusEnginePlugin, NembusHardwarePlugin & NembusBarcodeScannerPlugin")
        bridge?.registerPluginInstance(NembusEnginePlugin())
        bridge?.registerPluginInstance(NembusHardwarePlugin())
        bridge?.registerPluginInstance(NembusBarcodeScannerPlugin())
        disableWebViewZoom()
    }

    override open func viewDidLoad() {
        super.viewDidLoad()
        disableWebViewZoom()
    }

    // Returning nil disables both pinch-to-zoom and double-tap-to-zoom in WKWebView on iOS
    public func viewForZooming(in scrollView: UIScrollView) -> UIView? {
        return nil
    }

    public func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
        scrollView.pinchGestureRecognizer?.isEnabled = false
    }

    private func disableWebViewZoom() {
        guard let webView = self.webView else { return }

        let scrollView = webView.scrollView
        scrollView.delegate = self
        scrollView.minimumZoomScale = 1.0
        scrollView.maximumZoomScale = 1.0
        scrollView.zoomScale = 1.0
        scrollView.bouncesZoom = false
        scrollView.pinchGestureRecognizer?.isEnabled = false

        // Disable native WebKit double-tap-to-zoom recognizers while preserving single taps
        for recognizer in scrollView.gestureRecognizers ?? [] {
            if let tap = recognizer as? UITapGestureRecognizer, tap.numberOfTapsRequired == 2 {
                tap.isEnabled = false
            }
        }

        if !zoomScriptInstalled {
            zoomScriptInstalled = true
            // Prevent WebKit pinch gesture events (gesturestart/gesturechange) at the DOM layer
            let preventZoomScript = WKUserScript(
                source: """
                (function() {
                  var block = function(e) { e.preventDefault(); };
                  document.addEventListener('gesturestart', block, { passive: false });
                  document.addEventListener('gesturechange', block, { passive: false });
                  document.addEventListener('gestureend', block, { passive: false });
                  document.addEventListener('dblclick', block, { passive: false });
                })();
                """,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
            webView.configuration.userContentController.addUserScript(preventZoomScript)
        }
    }
}
