package app.kubo.studio.plugins

import android.app.Activity
import android.content.Intent
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.ar.core.ArCoreApk

/**
 * Kubo Native Android Plugin — Google ARCore Tap-to-Measure Bridge
 *
 * Yêu cầu:
 * - Thêm dependency `com.google.ar:core:1.45.0` vào android/app/build.gradle
 * - Khai báo quyền CAMERA & feature android.hardware.camera.ar trong AndroidManifest.xml
 * - Copy file này vào android/app/src/main/java/app/kubo/studio/plugins/ sau khi chạy `npx cap add android`
 */
@CapacitorPlugin(name = "KuboScanner")
class KuboScannerPlugin : Plugin() {

    @PluginMethod
    fun getCapabilities(call: PluginCall) {
        val availability = ArCoreApk.getInstance().checkAvailability(context)
        val hasAr = availability.isSupported
        val ret = JSObject().apply {
            put("capability", if (hasAr) "android_arcore" else "web_fallback")
            put("hasLidar", false)
            put("hasArSupport", hasAr)
            put("platform", "android")
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun startRoomScan(call: PluginCall) {
        val availability = ArCoreApk.getInstance().checkAvailability(context)
        if (!availability.isSupported) {
            call.reject("Thiết bị Android này không hỗ trợ Google ARCore.")
            return
        }

        // Khởi chạy Activity ARCore Tap-to-Measure (chấm các góc chân tường để lấy đa giác kín)
        val defaultCeiling = call.getDouble("defaultCeilingHeight", 2.8) ?: 2.8
        val intent = Intent().apply {
            setClassName(context, "app.kubo.studio.ar.KuboArCoreScanActivity")
            putExtra("defaultCeilingHeight", defaultCeiling)
        }
        startActivityForResult(call, intent, "handleArScanResult")
    }

    @ActivityCallback
    private fun handleArScanResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            call.reject("Người dùng đã hủy phiên quét ARCore.")
            return
        }

        // Nhận mảng tọa độ góc tường [x0, z0, x1, z1, ...] trả về từ ARCore Anchors
        val coords = data.getDoubleArrayExtra("cornerCoords") ?: doubleArrayOf()
        val ceilingHeight = data.getDoubleExtra("ceilingHeight", 2.8)

        val cornersArray = JSArray()
        var i = 0
        while (i + 1 < coords.size) {
            val pt = JSObject().apply {
                put("x", coords[i])
                put("y", coords[i + 1])
            }
            cornersArray.put(pt)
            i += 2
        }

        val payload = JSObject().apply {
            put("source", "android_arcore")
            put("capturedAt", java.time.Instant.now().toString())
            put("defaultCeilingHeight", ceilingHeight)
            put("polygonCorners", cornersArray)
            put("walls", JSArray())
            put("openings", JSArray())
        }
        call.resolve(payload)
    }
}
