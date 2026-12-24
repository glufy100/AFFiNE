import Capacitor
import UIKit
import WebKit

class AFFiNEViewController: CAPBridgeViewController, UIScrollViewDelegate, AffineThemeConfigurable {
  var appThemeUserInterfaceStyle: UIUserInterfaceStyle = .unspecified {
    didSet {
      overrideUserInterfaceStyle = appThemeUserInterfaceStyle
    }
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    webView?.allowsBackForwardNavigationGestures = false
    navigationController?.navigationBar.isHidden = true
    extendedLayoutIncludesOpaqueBars = false
    edgesForExtendedLayout = []

    // Disable WKWebView scrollView zoom/bounce to prevent conflict with edgeless canvas gestures
    webView?.scrollView.minimumZoomScale = 1.0
    webView?.scrollView.maximumZoomScale = 1.0
    webView?.scrollView.bouncesZoom = false
    webView?.scrollView.bounces = false
    webView?.scrollView.pinchGestureRecognizer?.isEnabled = false
    webView?.scrollView.delegate = self

    // Inject viewport meta to prevent WKWebView smart zoom
    let viewportScript = """
      (function() {
        function setViewport() {
          var meta = document.querySelector('meta[name="viewport"]');
          if (!meta) {
            meta = document.createElement('meta');
            meta.name = 'viewport';
            (document.head || document.documentElement).appendChild(meta);
          }
          meta.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';
        }
        if (document.head) {
          setViewport();
        } else {
          document.addEventListener('DOMContentLoaded', setViewport);
        }
      })();
    """
    webView?.configuration.userContentController.addUserScript(
      WKUserScript(source: viewportScript, injectionTime: .atDocumentStart, forMainFrameOnly: true)
    )

  }

  override func didReceiveMemoryWarning() {
    super.didReceiveMemoryWarning()
    webView?.evaluateJavaScript("window.dispatchEvent(new Event('affine:memory-pressure'))")
  }

  override func capacitorDidLoad() {
    let plugins: [CAPPlugin] = [
      AffineThemePlugin(associatedController: self),
      AuthPlugin(),
      CookiePlugin(),
      FileSaverPlugin(),
      HashcashPlugin(),
      ImagePickerPlugin(associatedController: self),
      NavigationGesturePlugin(),
      NbStorePlugin(),
      PreviewPlugin(),
      ShareInboxPlugin(),
    ]
    plugins.forEach { bridge?.registerPluginInstance($0) }
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    navigationController?.setNavigationBarHidden(false, animated: animated)
    processShareInboxIfNeeded()
  }

  func processShareInboxIfNeeded() {
    guard let webView, !ShareInboxStore.shared.pendingItems().isEmpty else { return }
    webView.evaluateJavaScript(
      "window.dispatchEvent(new Event('affine:share-inbox'))"
    )
  }


  // MARK: - UIScrollViewDelegate

  func viewForZooming(in scrollView: UIScrollView) -> UIView? {
    return nil
  }

  func scrollViewDidZoom(_ scrollView: UIScrollView) {
    scrollView.zoomScale = 1.0
  }

  // MARK: - Web Content Process Crash Recovery

  // NOTE: Capacitor's CAPBridgeViewController owns the WKWebView
  // navigationDelegate (it assigns its own WebViewDelegationHandler), so this
  // override is NOT called in practice — Capacitor's handler logs
  // "⚡️ WebView process terminated" and reloads instead. Kept as defensive
  // fallback, matching the prior baseline behavior.
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    webView.reload()
  }
}
