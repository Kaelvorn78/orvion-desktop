package io.github.kaelvorn78.orvion.mobile
import org.junit.Assert.*
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files
import java.io.ByteArrayInputStream

class GgufLibraryTest {
    private fun header()=ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN).put(byteArrayOf(71,71,85,70)).putInt(3).putLong(1).putLong(0).array()
    @Test fun headerIsOnlyPreliminaryFormatCheck(){
        assertTrue(GgufCatalogPolicy.saneHeader(header()))
        assertFalse(GgufCatalogPolicy.saneHeader(byteArrayOf(1,2,3)))
    }
    @Test fun publicPinnedDownloadRequiresLfsAndPermissiveLicense(){
        val e=GgufEntry("model.gguf",100,"a".repeat(64),"Qwen/model","b".repeat(40),"apache-2.0")
        assertTrue(GgufCatalogPolicy.entryValid(e));assertTrue(GgufCatalogPolicy.uri(e).toString().contains("/resolve/"+"b".repeat(40)+"/"))
        listOf(e.copy(license="other"),e.copy(sha256="unknown"),e.copy(revision="main"),e.copy(name="../model.gguf"),
            e.copy(name="model-00001-of-00002.gguf"),e.copy(name="mmproj.gguf"),e.copy(bytes=GgufCatalogPolicy.MAX_BYTES+1)).forEach{
            assertFalse(GgufCatalogPolicy.entryValid(it))
        }
    }
    @Test fun localImportDeduplicatesByComputedHash(){
        val dir=Files.createTempDirectory("orvion-gguf").toFile()
        try{
            val store=GgufStore(dir);val bytes=header()+byteArrayOf(1,2,3)
            fun install()=store.importLocal("local.gguf",bytes.size.toLong(),{ByteArrayInputStream(bytes)},DeployToken(),{}, {_,_->})
            val first=install();assertFalse(first.second);assertNull(first.first.repo);assertTrue(store.verified(first.first,DeployToken()))
            assertTrue(install().second);assertEquals(1,store.entries().size);assertEquals(2,dir.listFiles()!!.size)
        }finally{dir.deleteRecursively()}
    }
    @Test fun malformedOrCancelledDoesNotBecomeModel(){
        val dir=Files.createTempDirectory("orvion-gguf").toFile()
        try{
            val store=GgufStore(dir);val bad=ByteArray(30)
            assertThrows(IllegalArgumentException::class.java){store.importLocal("bad.gguf",bad.size.toLong(),{ByteArrayInputStream(bad)},DeployToken(),{}, {_,_->})}
            assertEquals(0,store.entries().size)
            val token=DeployToken();token.cancel();val b=header()
            assertThrows(DeployCancelled::class.java){store.importLocal("bad.gguf",b.size.toLong(),{ByteArrayInputStream(b)},token,{}, {_,_->})}
            assertEquals(0,store.entries().size)
        }finally{dir.deleteRecursively()}
    }
    @Test fun ggufMetadataIsCandidateNotAuthentication(){
        assertTrue(DeploymentPolicy.isGguf("file.gguf",100))
        assertFalse(DeploymentPolicy.isGguf("file.gguf",null))
        assertFalse(DeploymentPolicy.isGguf("file.gguf",GgufCatalogPolicy.MAX_BYTES+1))
    }
}
