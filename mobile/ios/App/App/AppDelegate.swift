import UIKit
import Capacitor
import AVFoundation

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        configureAudioSession()
        observeAudioInterruptions()
        return true
    }

    // MARK: - Audio
    // WKWebView defaults to the ambient category, which is muted by the ring/
    // silent switch and ducked by other apps. A game wants playback audio, so
    // the category is set here and the session is reactivated on resume.
    private func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try session.setActive(true, options: [])
        } catch {
            NSLog("[FRAGLINE] audio session setup failed: \(error.localizedDescription)")
        }
    }

    private func observeAudioInterruptions() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )
    }

    @objc private func handleAudioInterruption(_ note: Notification) {
        guard let info = note.userInfo,
              let raw = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }

        switch type {
        case .began:
            // A call, alarm or other app took the session: mute the game now.
            JS.event("fragline-audio-interrupt")
        case .ended:
            let options = (info[AVAudioSessionInterruptionOptionKey] as? UInt).map(AVAudioSession.InterruptionOptions.init(rawValue:)) ?? []
            if options.contains(.shouldResume) {
                try? AVAudioSession.sharedInstance().setActive(true, options: [])
            }
            JS.event("fragline-audio-resume")
        @unknown default:
            break
        }
    }

    // MARK: - Lifecycle
    // The web client owns pause/resume (see client/src/lifecycle.js). These
    // hooks only forward the native moments the WebView does not surface.
    func applicationWillResignActive(_ application: UIApplication) {
        JS.event("fragline-native-suspend")
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        try? AVAudioSession.sharedInstance().setActive(true, options: [])
        JS.event("fragline-native-resume")
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        JS.event("fragline-native-suspend")
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        JS.event("fragline-native-resume")
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}

/// Small helper so the native side can raise DOM events the web client
/// already listens for, without pulling in a plugin for each one.
enum JS {
    static func event(_ name: String) {
        guard let bridge = (UIApplication.shared.delegate as? AppDelegate)?.window?.rootViewController as? CAPBridgeViewController,
              let webView = bridge.webView else { return }
        let script = "window.dispatchEvent(new Event('\(name)'))"
        DispatchQueue.main.async {
            webView.evaluateJavaScript(script, completionHandler: nil)
        }
    }
}
