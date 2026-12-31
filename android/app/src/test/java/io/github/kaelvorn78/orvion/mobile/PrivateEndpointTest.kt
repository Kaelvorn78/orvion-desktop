package io.github.kaelvorn78.orvion.mobile
import org.junit.Assert.*
import org.junit.Test
class PrivateEndpointTest{
    @Test fun authorizedPrivateEndpoints(){assertEquals("http://100.69.126.107:11434/v1",PrivateEndpoint.normalize("http://100.69.126.107:11434"));assertEquals("https://mac.example.net/v1",PrivateEndpoint.normalize("https://mac.example.net/v1/"));assertTrue(PrivateEndpoint.isPrivate("127.0.0.1"));assertTrue(PrivateEndpoint.isPrivate("192.168.1.2"))}
    @Test fun rejectUnencryptedPublicAndUnsafeUris(){listOf("http://8.8.8.8/v1","http://example.net/v1","http://100.128.0.1/v1","http://192.168.01.2/v1","https://u:p@myhost/v1","https://myhost/v1?token=abc","file:///tmp/x").forEach{assertTrue("rejected $it",runCatching{PrivateEndpoint.normalize(it)}.isFailure)}}
}
