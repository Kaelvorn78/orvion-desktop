package io.github.kaelvorn78.orvion.mobile

import org.junit.Assert.*
import org.junit.Test

class NpuPolicyTest {
    private val npu=ModelCatalog.profiles.single { it.id==NpuPolicy.MODEL_ID }
    private val ready=DeviceResources(12*GIB,10*GIB,15*GIB,true,false,false,"SM8850",null)
    @Test fun socExactAotGate(){
        assertTrue(NpuPolicy.supportedSoc("sm8850"))
        assertTrue(NpuPolicy.supportedSoc("SM8850-AC"))
        for(soc in listOf("SM8750","SM8650","Exynos 2600","Tensor G6","Galaxy S26 Ultra","SM88500","")) assertFalse(NpuPolicy.supportedSoc(soc))
        assertNotNull(ModelCatalog.fit(npu,ready.copy(socModel="SM8750"),true))
    }
    @Test fun noNpuWithoutOptInEvenOnGoodHardware(){
        assertTrue(ModelCatalog.ranked(ready,Goal.SPEED,allowGpu=true).none{it.backend==Compute.NPU})
        assertFalse(ModelCatalog.visible(npu,true,false))
        assertTrue(ModelCatalog.visible(npu,false,true))
        assertTrue(ModelCatalog.ranked(ready,Goal.SPEED,allowNpu=true).any{it.id==npu.id})
    }
    @Test fun runtimeIsFailClosed(){
        assertNotNull(NpuPolicy.unavailable(true,35,"SM8850",null,false))
        assertNotNull(NpuPolicy.unavailable(true,35,"SM8850","2.52.0.261104",true))
        assertNotNull(NpuPolicy.unavailable(true,35,"SM8850",NpuPolicy.QAIRT_VERSION,false))
        assertNotNull(NpuPolicy.unavailable(true,30,"SM8850",NpuPolicy.QAIRT_VERSION,true))
        assertNotNull(NpuPolicy.unavailable(false,35,"SM8850",NpuPolicy.QAIRT_VERSION,true))
        assertNull(NpuPolicy.unavailable(true,35,"SM8850",NpuPolicy.QAIRT_VERSION,true))
        assertNotNull(ModelCatalog.fit(npu,ready.copy(npuUnavailableReason="absent"),true))
        assertTrue(ModelCatalog.ranked(ready.copy(npuUnavailableReason="absent"),Goal.SPEED,allowNpu=true).none{it.backend==Compute.NPU})
    }
    @Test fun currentResourcesStillApply(){
        assertNotNull(ModelCatalog.fit(npu,ready.copy(thermalSevere=true),true))
        assertNotNull(ModelCatalog.fit(npu,ready.copy(availableRam=2*GIB),true))
        assertNotNull(ModelCatalog.fit(npu,ready.copy(freeDisk=GIB),false))
        assertNull(ModelCatalog.fit(npu,ready.copy(freeDisk=GIB),true))
        assertNull(ModelCatalog.fit(npu,ready,true))
    }
    @Test fun onlyPinnedModelAndShortExplicitPrompt(){
        assertTrue(NpuPolicy.allowedRequest(npu.id,"Bonjour"))
        assertFalse(NpuPolicy.allowedRequest("../lib.so","Bonjour"))
        assertFalse(NpuPolicy.allowedRequest("lfm12cpu","Bonjour"))
        assertFalse(NpuPolicy.allowedRequest(npu.id," "))
        assertFalse(NpuPolicy.allowedRequest(npu.id,"x".repeat(2001)))
        assertEquals(1349289216L,npu.bytes)
        assertEquals("86f17dbcd82ccfcf651d36a2c1712e9cef99bec740e2eea17c918142d55c8a0e",npu.sha256)
    }
}
