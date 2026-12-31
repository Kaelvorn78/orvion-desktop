package io.github.kaelvorn78.orvion.mobile

import org.junit.Assert.*
import org.junit.Test

class VoicePolicyTest {
    @Test fun noMicUntilAndroidLocalEngineAndPermissionAreVerified() {
        assertEquals(MicGate.UNSUPPORTED_ANDROID, VoicePolicy.micGate(32, true, true))
        assertEquals(MicGate.LOCAL_ENGINE_UNAVAILABLE, VoicePolicy.micGate(36, false, true))
        assertEquals(MicGate.PERMISSION_REQUIRED, VoicePolicy.micGate(36, true, false))
        assertEquals(MicGate.CHECK_LANGUAGE, VoicePolicy.micGate(36, true, true))
    }
    @Test fun onlyInstalledFrenchFranceAccepted() {
        assertTrue(VoicePolicy.installedFrenchRecognition(listOf("en-US", "fr_FR")))
        assertFalse(VoicePolicy.installedFrenchRecognition(emptyList()))
        assertFalse(VoicePolicy.installedFrenchRecognition(listOf("fr", "fr-CA", "en-US")))
    }
    @Test fun offlineInstalledFrenchTtsOnly() {
        val preferred = VoiceChoice("fr", "fr-FR", false, false, 300, 100)
        val frenchCanada = VoiceChoice("canada", "fr-CA", false, false, 400, 100)
        assertEquals(preferred, VoicePolicy.chooseVoice(listOf(
            frenchCanada, preferred, preferred.copy(name="online", requiresNetwork=true, quality=500),
            preferred.copy(name="uninstalled", needsDownload=true, quality=600),
            preferred.copy(name="english", tag="en-GB", quality=800)
        )))
        assertNull(VoicePolicy.chooseVoice(listOf(
            preferred.copy(requiresNetwork=true), preferred.copy(needsDownload=true), preferred.copy(tag="en-US")
        )))
    }
    @Test fun recordingAndPlaybackAreMutuallyExclusiveAndBusyGated() {
        val s=VoiceState()
        assertNull(s.begin(AudioPhase.CHECKING,false))
        s.resume()
        assertNull(s.begin(AudioPhase.CHECKING,true))
        val id=s.begin(AudioPhase.CHECKING,false)!!
        assertNull(s.begin(AudioPhase.SPEAKING,false))
        assertTrue(s.advance(id,AudioPhase.CHECKING,AudioPhase.LISTENING))
        assertNull(s.begin(AudioPhase.SPEAKING,false))
        assertTrue(s.finish(id,AudioPhase.LISTENING))
        assertNotNull(s.begin(AudioPhase.SPEAKING,false))
        assertNull(s.begin(AudioPhase.CHECKING,false))
    }
    @Test fun staleRecognitionCallbacksCannotCompleteAfterStopPauseOrNewTurn() {
        val s=VoiceState();s.resume()
        val id=s.begin(AudioPhase.CHECKING,false)!!
        s.invalidate()
        assertFalse(s.advance(id,AudioPhase.CHECKING,AudioPhase.LISTENING))
        val id2=s.begin(AudioPhase.CHECKING,false)!!
        assertTrue(s.advance(id2,AudioPhase.CHECKING,AudioPhase.LISTENING))
        s.pause();s.resume()
        assertFalse(s.finish(id2,AudioPhase.LISTENING))
        val id3=s.begin(AudioPhase.CHECKING,false)!!
        assertFalse(s.current(id2,AudioPhase.CHECKING))
        assertTrue(s.current(id3,AudioPhase.CHECKING))
    }
    @Test fun pendingReadRequiresExplicitOptInAndIsCancelledWhenLeavingForegroundOrStopping() {
        val gate=NarrationGate()
        assertNull(gate.issue(false))
        val a=gate.issue(true)
        assertTrue(gate.hasPending)
        gate.invalidate()
        assertFalse(gate.consume(a,true))
        val b=gate.issue(true)
        assertFalse(gate.consume(a,true))
        assertFalse(gate.consume(b,false))
        assertFalse(gate.consume(b,true))
        val c=gate.issue(true)
        assertTrue(gate.consume(c,true))
        assertFalse(gate.consume(c,true))
    }
    @Test fun dictatedTextIsEditableAndPreservesPriorDraftAndPromptLimit() {
        assertEquals("Bonjour Orvion", VoicePolicy.insertTranscript("Bonjour"," Orvion "))
        assertEquals("Bonjour", VoicePolicy.insertTranscript("", " Bonjour "))
        assertNull(VoicePolicy.insertTranscript("keep", " "))
        assertNull(VoicePolicy.insertTranscript("x".repeat(2000), "test"))
    }
    @Test fun ttsChunksRespectLimitsAndDoNotSplitEmojiSurrogates() {
        val source="Bonjour 😀 comment vas-tu ?"
        val chunks=VoicePolicy.speechChunks(source,8)
        assertTrue(chunks.all{it.length<=8 && !Character.isHighSurrogate(it.last())})
        assertTrue(chunks.joinToString("").contains("😀"))
        assertTrue(VoicePolicy.speechChunks("a".repeat(13000),3000).sumOf{it.length}<=VoicePolicy.MAX_SPOKEN)
    }
}
