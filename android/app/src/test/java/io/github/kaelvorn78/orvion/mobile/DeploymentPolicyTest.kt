package io.github.kaelvorn78.orvion.mobile

import org.junit.Assert.*
import org.junit.Test
import java.net.URI
import java.io.ByteArrayInputStream
import java.nio.file.Files
import java.security.MessageDigest

class DeploymentPolicyTest {
    private val p=ModelCatalog.profiles.first()
    @Test fun metadataDoesNotProveHashAndRejectsUnknownSizes(){
        assertEquals(listOf(p),DeploymentPolicy.candidates("RENAMED.LITERTLM",p.bytes))
        assertTrue(DeploymentPolicy.candidates("file.gguf",p.bytes).isEmpty())
        assertTrue(DeploymentPolicy.candidates("file.litertlm",null).isEmpty())
        assertTrue(DeploymentPolicy.candidates("file.litertlm",p.bytes+1).isEmpty())
    }
    @Test fun onlyLocalAuthoritiesAndGrantedRootsAccepted(){
        assertTrue(DeploymentPolicy.localAuthority("com.android.externalstorage.documents"))
        assertFalse(DeploymentPolicy.localAuthority("com.google.android.apps.docs.storage"))
        assertFalse(DeploymentPolicy.localAuthority(null))
        val e=FoundModel("content://test/file","file.litertlm",p.bytes,"root-a")
        assertTrue(DeploymentPolicy.cacheEligible(e,setOf("root-a")))
        assertFalse(DeploymentPolicy.cacheEligible(e,setOf("root-b")))
        assertEquals(1,DeploymentPolicy.unique(listOf(e,e)).size)
    }
    @Test fun resultCap(){
        val e=FoundModel("content://test/file","file.litertlm",p.bytes,"root-a")
        assertEquals(DeploymentPolicy.MAX_RESULTS,
            DeploymentPolicy.unique((0..100).map{e.copy(uri=e.uri+it)}).size)
    }
    @Test fun pinnedCatalogUrisAndSafeRedirects(){
        ModelCatalog.profiles.forEach { profile->
            val uri=DeploymentPolicy.downloadUri(profile)
            assertTrue(DeploymentPolicy.allowed(uri));assertTrue(uri.path.contains("/resolve/${profile.revision}/"))
        }
        val origin=DeploymentPolicy.downloadUri(p)
        assertTrue(DeploymentPolicy.allowed(DeploymentPolicy.redirect(origin,"https://us.aws.cdn.hf.co/file?sig=example")))
        assertTrue(DeploymentPolicy.allowed(DeploymentPolicy.redirect(origin,"https://cas-bridge.xethub.hf.co/file")))
        listOf("http://huggingface.co/a","https://huggingface.co.evil.example/a",
            "https://evil.example/a","https://x@huggingface.co/a","https://huggingface.co:81/a").forEach{
            assertThrows(IllegalArgumentException::class.java){DeploymentPolicy.redirect(origin,it)}
        }
        assertFalse(DeploymentPolicy.directDownloadAllowed(ModelCatalog.profiles.first{it.id=="lfm12npu"}))
    }
    @Test fun cancellationPreservesCompletedCopyAndRemovesPartial(){
        val dir=Files.createTempDirectory("orvion-deploy").toFile()
        try{
            val bytes=byteArrayOf(1,2,3)
            val hash=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it.toInt() and 255)}
            val fixture=p.copy(id="synthetic",bytes=3,sha256=hash)
            val store=ModelStore(dir);val token=DeployToken()
            assertThrows(DeployCancelled::class.java){
                store.importModel(fixture,ByteArrayInputStream(bytes),token::check){token.cancel()}
            }
            assertFalse(store.present(fixture));assertEquals(0,dir.listFiles()!!.size)
            store.importModel(fixture,ByteArrayInputStream(bytes)){}
            assertTrue(store.verified(fixture))
            val cancelled=DeployToken();cancelled.cancel()
            assertThrows(DeployCancelled::class.java){store.verified(fixture,cancelled::check)}
            assertTrue(store.verified(fixture))
        }finally{dir.deleteRecursively()}
    }
    @Test fun savedServersBoundedAndDeduplicated(){
        val servers=(1..10).map{"https://example$it.invalid/v1"}
        val result=SavedServerPolicy.update(servers,servers[5])
        assertEquals(8,result.size);assertEquals(servers[5],result.first());assertEquals(result.size,result.distinct().size)
    }
}
