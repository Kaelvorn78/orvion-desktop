package io.github.kaelvorn78.orvion.mobile

import java.util.Locale

/** Explicit allowlist for the compiled Qualcomm AOT model, not a generic NPU detector. */
object NpuPolicy {
    const val QAIRT_VERSION = "2.53.0.261127"
    const val MODEL_ID = "lfm12npu"
    const val DISPATCH = "libLiteRtDispatch_Qualcomm.so"
    const val DISPATCH_SHA256 = "fd9bf0a5f08ead80557e8a51f29381abdec750e3db49f18985354a0b5cde126e"
    val qairtFiles = listOf("libQnnHtp.so", "libQnnSystem.so", "libQnnHtpPrepare.so", "libQnnHtpV81Stub.so", "libQnnHtpV81Skel.so")
    const val BENCHMARK_PROMPT = "Explique en français, en trois phrases courtes, comment classer des documents électroniques. Propose un exemple concret."
    fun supportedSoc(soc: String): Boolean = soc.trim().uppercase(Locale.ROOT) in setOf("SM8850", "SM8850-AC")
    fun unavailable(arm64: Boolean, sdk: Int, soc: String, packagedVersion: String?, complete: Boolean): String? = when {
        !arm64 -> "ABI ARM64 requise"
        sdk < 31 -> "Android 12 ou ultérieur requis"
        !supportedSoc(soc) -> "SoC Qualcomm SM8850 non identifié"
        packagedVersion != QAIRT_VERSION -> "QAIRT $QAIRT_VERSION absent : assemblage privé développeur requis"
        !complete -> "Bibliothèques NPU incomplètes ; essai interdit"
        else -> null
    }
    fun allowedRequest(profileId: String, prompt: String): Boolean =
        profileId == MODEL_ID && prompt.isNotBlank() && prompt.length <= 2000
}
