package io.github.kaelvorn78.orvion.mobile

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice

/**
 * One foreground speech turn at a time. Android's on-device recognizer only,
 * and installed non-network French TTS only. No generic recognizer fallback,
 * model downloads, background capture, audio files, or automatic sending.
 * All state and SDK calls are confined to the Activity main thread.
 */
internal class VoiceConversation(
    private val activity: Activity,
    private val busy: () -> Boolean,
    private val notifyStatus: (String) -> Unit,
    private val onTranscript: (String) -> Boolean,
    private val onChanged: () -> Unit
) {
    companion object { const val MICROPHONE_REQUEST = 201 }
    private val main = Handler(Looper.getMainLooper())
    private val state = VoiceState()
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsLoading = false
    private var ttsGeneration = 0L
    private var ttsVoice: Voice? = null
    private var closed = false
    private var readReplies = false
    private val narration = NarrationGate()
    private var lastReply = ""
    private var finalUtterance = ""
    private var timeout: Runnable? = null
    private var speechTimeout: Runnable? = null
    private var spokenTruncated = false

    private fun canInteract() = !closed && state.foreground && activity.hasWindowFocus()
    val canDictate get() = canInteract() && !busy() && state.phase == AudioPhase.IDLE
    val canReplay get() = canDictate && lastReply.isNotBlank()
    val canStop get() = canInteract() && (state.phase != AudioPhase.IDLE || narration.hasPending)
    val canToggleRead get() = canInteract() && !busy() && state.phase == AudioPhase.IDLE
    fun refresh() { onChanged() }

    fun resume() {
        if (closed) return
        state.resume()
        if (readReplies) prepareTts()
        onChanged()
    }
    fun pause() {
        if (closed) return
        state.pause()
        cancelAudio()
        releaseTts()
        notifyStatus("Voix en pause : aucun micro ni lecture en arrière-plan.")
    }
    fun focusChanged(hasFocus: Boolean) {
        if (!hasFocus) {
            val wasActive = state.phase != AudioPhase.IDLE || narration.hasPending
            cancelAudio()
            if (wasActive) notifyStatus("Audio interrompu : Orvion a perdu le premier plan.")
        }
        onChanged()
    }
    fun close() {
        if (closed) return
        state.pause()
        cancelAudio()
        releaseTts()
        closed = true
    }
    fun clearConversation() {
        lastReply = ""
        cancelAudio()
    }
    fun stop() {
        cancelAudio()
        notifyStatus("Audio arrêté. Aucun nouvel enregistrement ni lecture automatique de cette réponse.")
    }
    private fun cancelAudio() {
        state.invalidate()
        narration.invalidate()
        finalUtterance = ""
        timeout?.let(main::removeCallbacks); timeout = null
        speechTimeout?.let(main::removeCallbacks); speechTimeout = null
        releaseRecognizer(cancel = true)
        runCatching { tts?.stop() }
        onChanged()
    }
    private fun releaseRecognizer(cancel: Boolean) {
        val old = recognizer
        recognizer = null
        if (cancel) runCatching { old?.cancel() }
        runCatching { old?.destroy() }
    }
    private fun releaseTts() {
        ttsGeneration++
        ttsLoading = false
        ttsVoice = null
        val old = tts
        tts = null
        runCatching { old?.stop() }
        runCatching { old?.shutdown() }
    }

    fun permissionResult(granted: Boolean) {
        // Permission dialogs can pause the Activity. Never start automatically.
        notifyStatus(if (granted) "Micro autorisé. Appuie de nouveau sur Dicter pour parler."
            else "Micro non autorisé. Le chat texte reste disponible.")
        onChanged()
    }

    fun dictate() {
        if (!canDictate) return
        // Android 13 provides a positive installed-language check; on older
        // systems do not rely on EXTRA_PREFER_OFFLINE or trigger a download.
        val sdk = Build.VERSION.SDK_INT
        val available = sdk >= 33 && runCatching { SpeechRecognizer.isOnDeviceRecognitionAvailable(activity) }.getOrDefault(false)
        val permission = activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        when (VoicePolicy.micGate(sdk, available, permission)) {
            MicGate.UNSUPPORTED_ANDROID -> {
                notifyStatus("Dictée locale vérifiable : Android 13 ou ultérieur requis."); return
            }
            MicGate.LOCAL_ENGINE_UNAVAILABLE -> {
                notifyStatus("Aucun moteur de reconnaissance locale disponible. Utilise le chat texte."); return
            }
            MicGate.PERMISSION_REQUIRED -> {
                activity.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MICROPHONE_REQUEST); return
            }
            MicGate.CHECK_LANGUAGE -> Unit
        }
        // Keep the API 33 guard next to the newer SDK calls for Android lint.
        if (Build.VERSION.SDK_INT < 33) return
        val id = state.begin(AudioPhase.CHECKING, busy()) ?: return
        onChanged()
        notifyStatus("Vérification du français hors ligne…")
        try {
            val sr = SpeechRecognizer.createOnDeviceSpeechRecognizer(activity)
            recognizer = sr
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, VoicePolicy.RECOGNITION_LANGUAGE)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    if (state.current(id, AudioPhase.LISTENING) && canInteract())
                        notifyStatus("Micro actif. Parle, puis attends la transcription.")
                }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {
                    if (state.current(id, AudioPhase.LISTENING) && canInteract())
                        notifyStatus("Micro : traitement de la transcription locale…")
                }
                override fun onError(error: Int) { recognitionFailed(id, recognitionError(error)) }
                override fun onResults(results: Bundle?) {
                    if (!canInteract() || !state.finish(id, AudioPhase.LISTENING)) return
                    timeout?.let(main::removeCallbacks); timeout = null
                    releaseRecognizer(cancel = false)
                    val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
                    when {
                        text.isBlank() -> notifyStatus("Aucun texte reconnu. Réessaie.")
                        onTranscript(text) -> notifyStatus("Transcription locale. Corrige le texte puis appuie sur Envoyer.")
                        else -> notifyStatus("Transcription trop longue : brouillon préservé. Réessaie plus brièvement.")
                    }
                    onChanged()
                }
                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
            setRecognitionTimeout(id, AudioPhase.CHECKING, 10000L)
            sr.checkRecognitionSupport(intent, activity.mainExecutor, object : RecognitionSupportCallback {
                override fun onSupportResult(support: RecognitionSupport) {
                    if (!state.current(id, AudioPhase.CHECKING) || !canInteract() || busy()) return
                    if (!VoicePolicy.installedFrenchRecognition(support.installedOnDeviceLanguages)) {
                        recognitionFailed(id, "Français (France) non confirmé installé hors ligne. Installe la langue via les réglages Android si disponible ; aucun téléchargement lancé par Orvion.")
                        return
                    }
                    if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        recognitionFailed(id, "Autorisation micro retirée.")
                        return
                    }
                    if (!state.advance(id, AudioPhase.CHECKING, AudioPhase.LISTENING)) return
                    notifyStatus("Démarrage du micro local…")
                    onChanged()
                    setRecognitionTimeout(id, AudioPhase.LISTENING, 35000L)
                    try { sr.startListening(intent) }
                    catch (e: Exception) { recognitionFailed(id, "Impossible de démarrer le micro local.") }
                }
                override fun onError(error: Int) {
                    recognitionFailed(id, "Impossible de confirmer la langue locale installée. Aucun micro activé.")
                }
            })
        } catch (_: Exception) {
            recognitionFailed(id, "Reconnaissance locale indisponible. Aucun repli réseau.")
        }
    }

    private fun setRecognitionTimeout(id: Long, phase: AudioPhase, millis: Long) {
        timeout?.let(main::removeCallbacks)
        timeout = Runnable {
            if (state.current(id, phase)) recognitionFailed(id, "Délai de reconnaissance dépassé. Micro arrêté.")
        }.also { main.postDelayed(it, millis) }
    }
    private fun recognitionFailed(id: Long, message: String) {
        if (!state.current(id, AudioPhase.CHECKING) && !state.current(id, AudioPhase.LISTENING)) return
        state.invalidate()
        timeout?.let(main::removeCallbacks); timeout = null
        releaseRecognizer(cancel = true)
        notifyStatus(message)
        onChanged()
    }
    private fun recognitionError(error: Int): String = when (error) {
        SpeechRecognizer.ERROR_AUDIO -> "Micro indisponible."
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Autorisation micro absente."
        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Aucune phrase reconnue. Réessaie."
        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ->
            "Français hors ligne non disponible. Aucun téléchargement ni repli réseau."
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
            "Le moteur local signale une erreur de réseau. Dictée arrêtée, sans repli."
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Moteur de dictée occupé. Réessaie."
        else -> "Erreur de reconnaissance locale ($error). Aucun repli réseau."
    }

    fun setReadReplies(enabled: Boolean) {
        if (closed) return
        readReplies = enabled
        if (enabled) {
            prepareTts()
            if (ttsVoice != null) notifyStatus("Lecture automatique des réponses activée, voix locale ${ttsVoice!!.locale.toLanguageTag()}.")
        } else {
            cancelAudio()
            releaseTts()
            notifyStatus("Lecture automatique désactivée.")
        }
        onChanged()
    }
    private fun choice(voice: Voice) = VoiceChoice(
        voice.name, voice.locale.toLanguageTag(), voice.isNetworkConnectionRequired,
        voice.features.orEmpty().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED),
        voice.quality, voice.latency
    )

    private fun prepareTts() {
        if (closed || !state.foreground || ttsLoading || ttsVoice != null) return
        releaseTts()
        val init = ++ttsGeneration
        ttsLoading = true
        notifyStatus("Recherche d'une voix française installée, sans réseau…")
        try {
            // Posting ensures the new TextToSpeech instance is assigned before
            // even an immediate initialization callback uses it.
            tts = TextToSpeech(activity) { result ->
                main.post {
                    if (closed || init != ttsGeneration || !state.foreground) return@post
                    ttsLoading = false
                    val engine = tts
                    if (result != TextToSpeech.SUCCESS || engine == null) {
                        releaseTts(); notifyStatus("Synthèse vocale locale indisponible.")
                        onChanged(); return@post
                    }
                    try {
                        val voices = engine.voices.orEmpty()
                        val picked = VoicePolicy.chooseVoice(voices.map(::choice))
                        val v = voices.firstOrNull { it.name == picked?.name && VoicePolicy.eligibleVoice(choice(it)) }
                        if (v == null || engine.setVoice(v) != TextToSpeech.SUCCESS ||
                            engine.voice?.let { it.name == v.name && VoicePolicy.eligibleVoice(choice(it)) } != true) {
                            releaseTts()
                            notifyStatus("Aucune voix française installée sans réseau. Choisis-en une dans les réglages Android ; Orvion ne télécharge rien.")
                        } else {
                            ttsVoice = v
                            engine.setAudioAttributes(AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ASSISTANT)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                            notifyStatus("Voix française locale prête (${v.locale.toLanguageTag()}).")
                        }
                    } catch (_: Exception) {
                        releaseTts(); notifyStatus("Impossible de vérifier une voix française locale.")
                    }
                    onChanged()
                }
            }
        } catch (_: Exception) {
            releaseTts(); notifyStatus("Synthèse vocale indisponible.")
        }
    }

    /** Called only after model/remote checks, exactly when a user sends text. */
    fun beforeTurn(): Long? {
        cancelAudio()
        val token = narration.issue(readReplies && state.foreground && !closed)
        onChanged()
        return token
    }
    fun replyFailed() {
        narration.invalidate()
        onChanged()
    }
    fun replyReceived(token: Long?, text: String) {
        lastReply = text
        val allowed = narration.consume(token, readReplies && canInteract() && !busy())
        if (allowed) speak(text)
        onChanged()
    }

    fun replay() {
        if (canReplay) speak(lastReply)
    }

    private fun speak(text: String) {
        if (text.isBlank() || !canInteract() || busy() || state.phase != AudioPhase.IDLE) return
        val engine = tts
        val expected = ttsVoice
        if (engine == null || expected == null) {
            prepareTts()
            notifyStatus("Voix locale non prête. Attends son état puis appuie sur Relire.")
            return
        }
        val verified = runCatching {
            val voice = engine.voices.orEmpty().firstOrNull { it.name == expected.name }
            voice != null && VoicePolicy.eligibleVoice(choice(voice)) &&
                engine.setVoice(voice) == TextToSpeech.SUCCESS &&
                engine.voice?.let { it.name == voice.name && VoicePolicy.eligibleVoice(choice(it)) } == true
        }.getOrDefault(false)
        if (!verified) {
            releaseTts(); notifyStatus("Voix non locale ou non installée : lecture refusée.")
            return
        }
        val chunks = VoicePolicy.speechChunks(text, TextToSpeech.getMaxSpeechInputLength())
        if (chunks.isEmpty()) return
        val id = state.begin(AudioPhase.SPEAKING, busy()) ?: return
        spokenTruncated = text.trim().length > VoicePolicy.MAX_SPOKEN
        finalUtterance = "orvion-$id-${chunks.lastIndex}"
        val expectedLast = finalUtterance
        val prefix = "orvion-$id-"
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) {
                if (utteranceId == expectedLast) main.post {
                    if (state.finish(id, AudioPhase.SPEAKING)) {
                        finalUtterance = ""; speechTimeout?.let(main::removeCallbacks); speechTimeout = null
                        notifyStatus(if (spokenTruncated) "Lecture partielle terminée ; texte complet dans le chat."
                            else "Lecture terminée. Tu peux dicter de nouveau.")
                        onChanged()
                    }
                }
            }
            @Suppress("DEPRECATION")
            override fun onError(utteranceId: String?) {
                if (utteranceId?.startsWith(prefix) == true) main.post { failSpeech(id) }
            }
            override fun onError(utteranceId: String?, errorCode: Int) = onError(utteranceId)
            override fun onStop(utteranceId: String?, interrupted: Boolean) = onError(utteranceId)
        })
        notifyStatus("Lecture vocale locale : micro désactivé.")
        onChanged()
        speechTimeout = Runnable { failSpeech(id) }.also { main.postDelayed(it, 180000L) }
        try {
            chunks.forEachIndexed { index, chunk ->
                val result = engine.speak(chunk, if (index == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, "$prefix$index")
                if (result != TextToSpeech.SUCCESS) { failSpeech(id); return }
            }
        } catch (_: Exception) { failSpeech(id) }
    }
    private fun failSpeech(id: Long) {
        if (!state.current(id, AudioPhase.SPEAKING)) return
        state.invalidate(); finalUtterance = ""
        speechTimeout?.let(main::removeCallbacks); speechTimeout = null
        runCatching { tts?.stop() }
        notifyStatus("Lecture interrompue ; réponse texte conservée. Aucun repli réseau.")
        onChanged()
    }
}
