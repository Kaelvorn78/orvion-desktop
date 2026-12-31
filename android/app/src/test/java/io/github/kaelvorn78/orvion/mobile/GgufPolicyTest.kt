package io.github.kaelvorn78.orvion.mobile
import org.junit.Assert.*
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder

class GgufPolicyTest {
    private val good=DeviceResources(12*GIB,10*GIB,10*GIB,true,false)
    private fun header(version:Int=3,tensors:Long=42,metadata:Long=10)=
        ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN).put(byteArrayOf(71,71,85,70)).putInt(version).putLong(tensors).putLong(metadata).array()
    @Test fun headerChecks(){
        assertTrue(GgufPolicy.validHeader(header()))
        assertTrue(GgufPolicy.validHeader(header(2)))
        assertFalse(GgufPolicy.validHeader(header(1)))
        assertFalse(GgufPolicy.validHeader(header(tensors=Long.MAX_VALUE)))
        assertFalse(GgufPolicy.validHeader(header(metadata=0)))
        assertFalse(GgufPolicy.validHeader(header().copyOf(23)))
        assertFalse(GgufPolicy.validHeader(header().apply{this[0]=0}))
    }
    @Test fun limitsAndRam(){
        assertNull(GgufPolicy.fit(500*1024L*1024,2048,good))
        assertNotNull(GgufPolicy.fit(4*GIB+1,2048,good))
        assertNotNull(GgufPolicy.fit(500*1024L*1024,8192,good))
        assertNotNull(GgufPolicy.fit(2*GIB,4096,good.copy(availableRam=3*GIB)))
        assertNotNull(GgufPolicy.fit(GIB,2048,good.copy(thermalSevere=true)))
        assertNotNull(GgufPolicy.fit(GIB,2048,good.copy(arm64=false)))
        assertTrue(GgufPolicy.requiredRam(GIB,4096)>GgufPolicy.requiredRam(GIB,512))
    }
    @Test fun chatHistoryAndUtf8(){
        val h=listOf(Turn("user","Bonjour"),Turn("assistant","Salut"),Turn("user","Suite"))
        assertTrue(GgufPolicy.validRequest(h,2048,384))
        assertFalse(GgufPolicy.validRequest(h,512,384))
        assertFalse(GgufPolicy.validRequest(h+Turn("user","Deux"),2048,384))
        assertFalse(GgufPolicy.validRequest(listOf(Turn("system","Non")),2048,384))
        assertFalse(GgufPolicy.validRequest(listOf(Turn("user","\u0000")),2048,384))
        assertFalse(GgufPolicy.validRequest(listOf(Turn("user","é".repeat(16001))),2048,384))
        assertFalse(GgufPolicy.validRequest(emptyList(),2048,384))
    }
    @Test fun hashAndSize(){
        assertTrue(GgufPolicy.validSha("a".repeat(64)))
        assertFalse(GgufPolicy.validSha("../"+"a".repeat(61)))
        assertFalse(GgufPolicy.validSize(23))
        assertTrue(GgufPolicy.validSize(GgufPolicy.MAX_FILE_BYTES))
    }
}
