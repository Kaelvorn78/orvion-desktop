package io.github.kaelvorn78.orvion.mobile

import java.util.Locale

/** Pure audio lifecycle guard. No SDK, microphone, network or speech engine. */
internal enum class AudioPhase { IDLE, CHECKING, LISTENING, SPEAKING }
internal class VoiceState {
    var foreground = false
        private set
    var phase = AudioPhase.IDLE
        private set
    private var generation = 0L

    fun resume() { foreground = true }
    fun pause() { foreground = false; invalidate() }
    fun invalidate() { generation++; phase = AudioPhase.IDLE }
    fun begin(next: AudioPhase, busy: Boolean): Long? {
        require(next != AudioPhase.IDLE)
        if (!foreground || busy || phase != AudioPhase.IDLE) return null
        generation++
        phase = next
        return generation
    }
    fun current(id: Long, expected: AudioPhase) =
        foreground && generation == id && phase == expected
    fun advance(id: Long, from: AudioPhase, to: AudioPhase): Boolean {
        if (!current(id, from)) return false
        phase = to
        return true
    }
    fun finish(id: Long, expected: AudioPhase): Boolean {
        if (!current(id, expected)) return false
        invalidate()
        return true
    }
}

internal data class VoiceChoice(
    val name: String, val tag: String, val requiresNetwork: Boolean,
    val needsDownload: Boolean, val quality: Int, val latency: Int
)

internal enum class MicGate { UNSUPPORTED_ANDROID, LOCAL_ENGINE_UNAVAILABLE, PERMISSION_REQUIRED, CHECK_LANGUAGE }
internal class NarrationGate {
    private var generation = 0L
    private var pending: Long? = null
    val hasPending get() = pending != null
    fun invalidate() { generation++; pending = null }
    fun issue(enabled: Boolean): Long? {
        invalidate()
        pending = generation.takeIf { enabled }
        return pending
    }
    fun consume(token: Long?, canSpeak: Boolean): Boolean {
        if (token == null || token != pending || token != generation) return false
        pending = null
        return canSpeak
    }
}
internal object VoicePolicy {
    fun micGate(sdk: Int, available: Boolean, permission: Boolean): MicGate = when {
        sdk < 33 -> MicGate.UNSUPPORTED_ANDROID
        !available -> MicGate.LOCAL_ENGINE_UNAVAILABLE
        !permission -> MicGate.PERMISSION_REQUIRED
        else -> MicGate.CHECK_LANGUAGE
    }
    const val RECOGNITION_LANGUAGE = "fr-FR"
    const val MAX_PROMPT = 2000
    const val MAX_SPOKEN = 12000
    fun normalizeTag(tag: String) = Locale.forLanguageTag(tag.replace('_', '-')).toLanguageTag()
    fun installedFrenchRecognition(tags: List<String>) =
        tags.any { normalizeTag(it).equals(RECOGNITION_LANGUAGE, true) }
    fun eligibleVoice(v: VoiceChoice) =
        Locale.forLanguageTag(normalizeTag(v.tag)).language == "fr" &&
            !v.requiresNetwork && !v.needsDownload
    fun chooseVoice(choices: List<VoiceChoice>): VoiceChoice? =
        choices.filter(::eligibleVoice)
            .sortedWith(compareByDescending<VoiceChoice> {
                normalizeTag(it.tag).equals(RECOGNITION_LANGUAGE, true)
            }.thenByDescending { it.quality }.thenBy { it.latency }.thenBy { it.name })
            .firstOrNull()
    // Never auto-submit or overwrite an existing typed draft.
    fun insertTranscript(existing: String, recognized: String): String? {
        val addition = recognized.trim()
        if (addition.isBlank()) return null
        val combined = if (existing.isBlank()) addition else existing.trimEnd() + " " + addition
        return combined.takeIf { it.length <= MAX_PROMPT }
    }
    fun speechChunks(raw: String, sdkLimit: Int): List<String> {
        val text = raw.trim().let {
            if (it.length <= MAX_SPOKEN) it
            else it.substring(0, MAX_SPOKEN - if (Character.isHighSurrogate(it[MAX_SPOKEN - 1])) 1 else 0)
        }
        val limit = sdkLimit.coerceIn(2, 3000)
        val chunks = mutableListOf<String>()
        var start = 0
        while (start < text.length) {
            var end = minOf(start + limit, text.length)
            if (end < text.length) {
                val space = text.lastIndexOf(' ', end - 1)
                if (space > start + limit / 2) end = space + 1
                if (Character.isHighSurrogate(text[end - 1])) end--
            }
            text.substring(start, end).trim().takeIf(String::isNotBlank)?.let(chunks::add)
            start = end
        }
        return chunks
    }
}
