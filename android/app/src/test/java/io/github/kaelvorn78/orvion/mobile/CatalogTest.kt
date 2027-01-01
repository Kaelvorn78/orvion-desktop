package io.github.kaelvorn78.orvion.mobile
import org.junit.Assert.*
import org.junit.Test
class CatalogTest{
    private fun device(total:Long,avail:Long,disk:Long)=DeviceResources(total*GIB,avail*GIB,disk*GIB,true,false)
    @Test fun weakPhoneSelectsSmallModels(){val r=device(4,3,12);val a=ModelCatalog.ranked(r,Goal.QUALITY);assertEquals("qwen06",a.first().id);assertTrue(a.none{it.id=="qwen4"})}
    @Test fun fasterAndQualityGoalsDiffer(){val r=device(12,10,30);assertNotEquals(ModelCatalog.ranked(r,Goal.SPEED).first().id,ModelCatalog.ranked(r,Goal.QUALITY).first().id);assertTrue(ModelCatalog.ranked(r,Goal.QUALITY).none{it.backend==Compute.GPU||it.id=="qwen9"})}
    @Test fun codeGoalPrefersCodeSpecialist(){assertEquals("coder3",ModelCatalog.ranked(device(12,10,30),Goal.CODE).first().id)}
    @Test fun currentPressureAndDiskMatter(){val p=ModelCatalog.profiles.first{it.id=="qwen4"};assertNotNull(ModelCatalog.fit(p,device(16,3,100),false));assertNotNull(ModelCatalog.fit(p,device(16,12,1),false));assertNull(ModelCatalog.fit(p,device(16,12,1),true))}
    @Test fun thermalAndAbiGate(){assertTrue(ModelCatalog.ranked(device(16,12,50).copy(thermalSevere=true),Goal.SPEED).isEmpty());assertTrue(ModelCatalog.ranked(device(16,12,50).copy(arm64=false),Goal.QUALITY).isEmpty())}
    @Test fun artifactMetadataIsPinned(){assertEquals(10,ModelCatalog.profiles.map{it.id}.distinct().size);ModelCatalog.profiles.forEach{assertTrue(it.revision.matches(Regex("[a-f0-9]{40}")));assertTrue(it.sha256.matches(Regex("[a-f0-9]{64}")));assertTrue(it.bytes>0)}}
}
