import Foundation
import Capacitor
import UIKit
import RoomPlan
import simd

/**
 * Kubo Native iOS Plugin — Apple RoomPlan (LiDAR) Bridge
 *
 * Yêu cầu:
 * - iOS 16.0+ và thiết bị có cảm biến LiDAR (iPhone 12 Pro trở lên / iPad Pro)
 * - Thêm quyền NSCameraUsageDescription vào Info.plist
 * - Copy file này vào ios/App/App/Plugins/ sau khi chạy `npx cap add ios`
 */
@objc(KuboScannerPlugin)
public class KuboScannerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KuboScannerPlugin"
    public let jsName = "KuboScanner"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getCapabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRoomScan", returnType: CAPPluginReturnPromise)
    ]

    private var activeCall: CAPPluginCall?

    @objc func getCapabilities(_ call: CAPPluginCall) {
        let supported: Bool
        if #available(iOS 16.0, *) {
            supported = RoomCaptureSession.isSupported
        } else {
            supported = false
        }
        call.resolve([
            "capability": supported ? "ios_roomplan" : "web_fallback",
            "hasLidar": supported,
            "hasArSupport": true,
            "platform": "ios"
        ])
    }

    @objc func startRoomScan(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *), RoomCaptureSession.isSupported else {
            call.reject("Thiết bị iOS này không có cảm biến LiDAR (yêu cầu iPhone Pro / iPad Pro, iOS 16+).")
            return
        }

        self.activeCall = call
        DispatchQueue.main.async {
            let scannerVC = KuboRoomCaptureViewController()
            scannerVC.modalPresentationStyle = .fullScreen
            scannerVC.onScanCompleted = { [weak self] capturedRoom in
                guard let self = self else { return }
                let payload = self.serializeCapturedRoom(capturedRoom)
                self.activeCall?.resolve(payload)
                self.activeCall = nil
            }
            scannerVC.onScanCancelled = { [weak self] in
                self?.activeCall?.reject("Người dùng đã hủy quét LiDAR.")
                self?.activeCall = nil
            }
            self.bridge?.viewController?.present(scannerVC, animated: true)
        }
    }

    /// Chuyển Apple CapturedRoom (3D transform + dimensions) sang định dạng RawRoomScanPayload cho Kubo RoomScanNormalizer
    @available(iOS 16.0, *)
    private func serializeCapturedRoom(_ room: CapturedRoom) -> [String: Any] {
        var rawWalls: [[String: Any]] = []
        var rawOpenings: [[String: Any]] = []

        var minFloorY = Double.greatestFiniteMagnitude
        for wall in room.walls {
            let t = wall.transform
            let center = simd_float3(t.columns.3.x, t.columns.3.y, t.columns.3.z)
            let rawAxis = simd_float2(t.columns.0.x, t.columns.0.z)
            let axisLen = simd_length(rawAxis)
            let axisX = axisLen > 1e-5 ? simd_float3(rawAxis.x / axisLen, 0, rawAxis.y / axisLen) : simd_float3(1, 0, 0)
            let halfLen = wall.dimensions.x / 2.0
            minFloorY = min(minFloorY, Double(center.y) - Double(wall.dimensions.y) / 2.0)

            let p1 = center - axisX * halfLen
            let p2 = center + axisX * halfLen

            rawWalls.append([
                "id": wall.identifier.uuidString,
                "start": ["x": Double(p1.x), "y": Double(p1.z)],
                "end": ["x": Double(p2.x), "y": Double(p2.z)],
                "height": Double(wall.dimensions.y),
                "thickness": max(0.11, Double(wall.dimensions.z))
            ])
        }

        let floorY = minFloorY.isFinite ? minFloorY : 0.0

        func appendOpening(_ surface: CapturedRoom.Surface, type: String) {
            let t = surface.transform
            let relSill = Double(t.columns.3.y) - Double(surface.dimensions.y) / 2.0 - floorY
            rawOpenings.append([
                "id": surface.identifier.uuidString,
                "type": type,
                "center": ["x": Double(t.columns.3.x), "y": Double(t.columns.3.z)],
                "width": Double(surface.dimensions.x),
                "height": Double(surface.dimensions.y),
                "sillHeight": type == "door" ? 0.0 : max(0.2, min(2.2, relSill))
            ])
        }

        for door in room.doors { appendOpening(door, type: "door") }
        for window in room.windows { appendOpening(window, type: "window") }

        return [
            "source": "ios_roomplan",
            "capturedAt": ISO8601DateFormatter().string(from: Date()),
            "defaultCeilingHeight": Double(room.walls.first?.dimensions.y ?? 2.8),
            "walls": rawWalls,
            "openings": rawOpenings
        ]
    }
}

@available(iOS 16.0, *)
final class KuboRoomCaptureViewController: UIViewController, RoomCaptureViewDelegate, RoomCaptureSessionDelegate {
    var onScanCompleted: ((CapturedRoom) -> Void)?
    var onScanCancelled: (() -> Void)?

    private var roomCaptureView: RoomCaptureView!
    private var finalResults: CapturedRoom?
    private var isCancelled = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        roomCaptureView = RoomCaptureView(frame: view.bounds)
        roomCaptureView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        roomCaptureView.captureSession.delegate = self
        roomCaptureView.delegate = self
        view.addSubview(roomCaptureView)

        setupOverlayButtons()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        let config = RoomCaptureSession.Configuration()
        roomCaptureView.captureSession.run(configuration: config)
    }

    private func setupOverlayButtons() {
        let cancelBtn = UIButton(type: .system)
        cancelBtn.setTitle("Hủy", for: .normal)
        cancelBtn.tintColor = .white
        cancelBtn.backgroundColor = UIColor.black.withAlphaComponent(0.6)
        cancelBtn.layer.cornerRadius = 10
        cancelBtn.frame = CGRect(x: 20, y: 54, width: 76, height: 42)
        cancelBtn.addTarget(self, action: #selector(handleCancel), for: .touchUpInside)

        let doneBtn = UIButton(type: .system)
        doneBtn.setTitle("Hoàn tất 3D", for: .normal)
        doneBtn.tintColor = .white
        doneBtn.backgroundColor = UIColor.systemBlue
        doneBtn.layer.cornerRadius = 10
        doneBtn.frame = CGRect(x: view.bounds.width - 136, y: 54, width: 116, height: 42)
        doneBtn.autoresizingMask = [.flexibleLeftMargin]
        doneBtn.addTarget(self, action: #selector(handleDone), for: .touchUpInside)

        view.addSubview(cancelBtn)
        view.addSubview(doneBtn)
    }

    @objc private func handleCancel() {
        isCancelled = true
        roomCaptureView.captureSession.stop()
        dismiss(animated: true) { self.onScanCancelled?() }
    }

    @objc private func handleDone() {
        roomCaptureView.captureSession.stop()
    }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
        return !isCancelled && error == nil
    }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        guard !isCancelled else { return }
        DispatchQueue.main.async {
            if error != nil {
                self.dismiss(animated: true) { self.onScanCancelled?() }
                return
            }
            self.finalResults = processedResult
            self.dismiss(animated: true) {
                self.onScanCompleted?(processedResult)
            }
        }
    }
}
