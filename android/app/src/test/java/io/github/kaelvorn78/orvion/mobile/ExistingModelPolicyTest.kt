package io.github.kaelvorn78.orvion.mobile

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.nio.file.Files
import java.security.MessageDigest

class ExistingModelPolicyTest {
    private val source = "known synthetic model bytes".toByteArray()
    private val other = "other synthetic model bytes".toByteArray()
    private fun hash(bytes:ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it.toInt() and 255)}
    private val profile = ModelProfile("test","Test model","repo","revision","official.litertlm",
        source.size.toLong(),hash(source),1.0,Compute.CPU,1,1,1,16)

    @Test fun recognizesExactBytesWithRenamedFileAndUnknownSize() {
        val c = ExistingModelPolicy.candidates("renamed.litertlm",null,listOf(profile))
        val f = ExistingModelPolicy.fingerprint(ByteArrayInputStream(source),profile.bytes)
        assertEquals(profile,ExistingModelPolicy.identify(f,c))
    }

    @Test fun rejectsUnsupportedFormatsAndSizes() {
        listOf("private.gguf","network.safetensors","old.task","model.onnx").forEach {
            assertThrows(IllegalStateException::class.java){ExistingModelPolicy.candidates(it,profile.bytes,listOf(profile))}
        }
        assertThrows(IllegalArgumentException::class.java){ExistingModelPolicy.candidates("wrong.litertlm",1L,listOf(profile))}
    }

    @Test fun rejectsWrongFingerprintAndOversizedStream() {
        assertEquals(profile.bytes,other.size.toLong())
        val bad = ExistingModelPolicy.fingerprint(ByteArrayInputStream(other),profile.bytes)
        assertThrows(IllegalArgumentException::class.java){ExistingModelPolicy.identify(bad,listOf(profile))}
        assertThrows(IllegalArgumentException::class.java){
            ExistingModelPolicy.fingerprint(ByteArrayInputStream(source+byteArrayOf(1)),profile.bytes)
        }
    }

    @Test fun importsOneVerifiedCopyAndThenReusesWithoutOpeningForCopyOrAllocating() {
        val dir=Files.createTempDirectory("orvion-existing").toFile()
        try {
            val store=ModelStore(dir)
            var opens=0
            var checks=0
            fun install()=store.importExisting("renamed.litertlm",profile.bytes,
                {opens++;ByteArrayInputStream(source)},listOf(profile),
                {checks++},{_,_->})
            assertFalse(install().reused);assertEquals(2,opens);assertEquals(1,checks)
            assertArrayEquals(source,store.file(profile).readBytes())
            assertEquals(1,dir.listFiles()!!.size)
            assertTrue(install().reused);assertEquals(3,opens);assertEquals(1,checks)
            assertEquals(1,dir.listFiles()!!.size)
        }finally{dir.deleteRecursively()}
    }

    @Test fun verifiesAgainIfProviderChangesBytesBetweenIdentificationAndCopy() {
        val dir=Files.createTempDirectory("orvion-existing").toFile()
        try {
            val store=ModelStore(dir);var reads=0
            assertThrows(IllegalArgumentException::class.java){
                store.importExisting("model.litertlm",profile.bytes,
                    {ByteArrayInputStream(if(reads++==0)source else other)},listOf(profile),{}, {_,_->})
            }
            assertFalse(store.present(profile));assertEquals(0,dir.listFiles()!!.size)
        }finally{dir.deleteRecursively()}
    }

    @Test fun neverCallsCopyOnResourceRejection() {
        val dir=Files.createTempDirectory("orvion-existing").toFile()
        try {
            val store=ModelStore(dir);var reads=0
            assertThrows(IllegalStateException::class.java){
                store.importExisting("model.litertlm",profile.bytes,
                    {reads++;ByteArrayInputStream(source)},listOf(profile),{error("Mémoire insuffisante")},{_,_->})
            }
            assertEquals(1,reads);assertEquals(0,dir.listFiles()!!.size)
        }finally{dir.deleteRecursively()}
    }

    @Test fun sameLengthCorruptedInstalledFileIsNotReused() {
        val dir=Files.createTempDirectory("orvion-existing").toFile()
        try {
            val store=ModelStore(dir);store.file(profile).writeBytes(other)
            var checks=0
            val result=store.importExisting(null,null,{ByteArrayInputStream(source)},listOf(profile),{checks++}, {_,_->})
            assertFalse(result.reused);assertEquals(1,checks)
            assertArrayEquals(source,store.file(profile).readBytes())
        }finally{dir.deleteRecursively()}
    }

    @Test fun restoresModelOnlyForPreviouslyVerifiedSameServerAndExactListEntry() {
        val endpoint="http://100.69.126.107:11434/v1"
        val models=listOf("first","qwen-local")
        assertEquals(1,RemoteReusePolicy.restoredIndex(endpoint,"qwen-local",endpoint,models))
        assertEquals(0,RemoteReusePolicy.restoredIndex(endpoint,"qwen-local","https://other.invalid/v1",models))
        assertEquals(0,RemoteReusePolicy.restoredIndex(endpoint,"removed",endpoint,models))
    }
}
