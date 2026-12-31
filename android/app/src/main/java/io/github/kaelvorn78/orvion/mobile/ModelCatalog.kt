package io.github.kaelvorn78.orvion.mobile

const val GIB = 1024L * 1024 * 1024
enum class Goal(val label:String) { BALANCED("Équilibre"), SPEED("Réactivité"), CODE("Code"), QUALITY("Qualité") }
enum class Compute { CPU, GPU, NPU }
data class DeviceResources(val totalRam:Long,val availableRam:Long,val freeDisk:Long,val arm64:Boolean,val lowRam:Boolean,val thermalSevere:Boolean=false,val socModel:String="",val npuUnavailableReason:String?="Runtime NPU absent") {
    val budget:Long get()=minOf((totalRam*0.66).toLong(),(availableRam-GIB).coerceAtLeast(0))
}
data class ModelProfile(val id:String,val name:String,val repo:String,val revision:String,val filename:String,val bytes:Long,
    val sha256:String,val requiredRamGiB:Double,val backend:Compute,val quality:Int,val speed:Int,val code:Int,val context:Int,val benchmarkGroup:String="") {
    val source:String get()="https://huggingface.co/litert-community/$repo/tree/$revision"
    val requiredRam:Long get()=(requiredRamGiB*GIB).toLong()
}
object ModelCatalog {
    // Official LiteRT Community artifacts. Pinned revisions, sizes and LFS SHA-256 verified.
    // Rankings and RAM margins are estimates, not measured Galaxy S26 performance.
    val profiles=listOf(
        ModelProfile("qwen06","Qwen3 0.6B · 4 bits","Qwen3-0.6B","8d42ab5f1db14cad987fac57aeb17d070f9e180d","Qwen3-0.6B_dynamic_wi4b32_afp32.litertlm",343490560,"bf1aba9ce8d963124407353c6aa4cbf72eba78db21ae133de983eac672ce83e0",1.5,Compute.CPU,2,10,2,1024),
        ModelProfile("qwen17","Qwen3 1.7B · 4 bits","Qwen3-1.7B","3e71fdc616e563401dead2e0992fbf39c79390f6","Qwen3-1.7B_dynamic_wi4b32_afp32.litertlm",977184032,"2a72330b504a6596d53a2c00923c57173b10f1b83e6a541213ffec08d1fc5de8",2.7,Compute.CPU,4,9,3,2048),
        ModelProfile("qwen2","Qwen3.5 2B · int8","Qwen3.5-2B","a0a176e9559e056d6a0bef35ddba0c6db4e8194d","Qwen3.5-2B_int8.litertlm",2119843840,"c2438cb9c050220e667366b4beeca4daac56e693b226420674f53fc40f007c49",4.0,Compute.CPU,6,8,6,2048),
        ModelProfile("qwen4","Qwen3.5 4B · int4 mixte","Qwen3.5-4B","598393e9548d831df216fe6b528be305769f1119","Qwen3.5-4B_mixed_int4.litertlm",2754166784,"878e5d1926ecc4930e24c62de43a7038edeeb0c57446231086b139892984a5fd",5.5,Compute.CPU,8,6,8,2048),
        ModelProfile("gemma2","Gemma 4 E2B","gemma-4-E2B-it-litert-lm","c6a1202a829ddd234650c1adaebfa7215c935c8b","gemma-4-E2B-it.litertlm",2481831936,"3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415",4.5,Compute.CPU,7,7,5,2048),
        ModelProfile("gemma4","Gemma 4 E4B","gemma-4-E4B-it-litert-lm","b36a48015f01c40eb6f973fc4dd3b7e67d1f734e","gemma-4-E4B-it.litertlm",3486040064,"5fe10535721076d52470ace26f54952b1648fbbaf5e56f707e5432a74dc5bd1d",6.5,Compute.CPU,9,5,7,2048),
        ModelProfile("coder3","Qwen2.5 Coder 3B","Qwen2.5-Coder-3B-Instruct","1a4016129cc70e5b4b4f1001f8d86d3895109f8a","Qwen2.5_Coder_3B_It.litertlm",3433083824,"78d23da074383f52f852b945b8090870e6c9dded02a842f535ee3ccb9e2874f3",5.8,Compute.CPU,7,6,10,2048),
        ModelProfile("qwen4gpu","Qwen3.5 4B · GPU expérimental","Qwen3.5-4B","598393e9548d831df216fe6b528be305769f1119","Qwen3.5-4B_mixed_int4_fp16_gpu_composite_v0200.litertlm",2399256576,"f691016e145a00610a0b640e2402c0cce7286aa5a46dacc47c260108e80a9845",6.5,Compute.GPU,8,9,8,2048),
        ModelProfile("gemma4gpu","Gemma 4 E4B · GPU expérimental","gemma-4-E4B-it-litert-lm","b36a48015f01c40eb6f973fc4dd3b7e67d1f734e","gemma-4-E4B-it-gpu.litertlm",3357796980,"06ae3ca30bb4d7f98b4a34444cf67d31ce822d71af91de7ad5b3f808d4508e2a",7.0,Compute.GPU,9,8,7,2048),
        ModelProfile("qwen9","Qwen3.5 9B · int4 mixte","Qwen3.5-9B","aa524070d7d516ef52aea1099fff65a203851f02","Qwen3.5-9B_mixed_int4.litertlm",6060425216,"52261a4bf8bf8f5a9da2a55373868da7c89fa083911ea571c71744a5d88222c4",10.0,Compute.CPU,10,3,9,2048),
        // LFM Open License v1.0; weights are downloaded/imported by the user, never bundled.
        ModelProfile("lfm12cpu","LFM2.5 1.2B · CPU int8","LFM2.5-1.2B-Instruct","67763498b4299e912a83984906c3a7f54e5256ef","LFM2.5-1.2B-Instruct_int8_ekv2048.litertlm",1214513152,"893769f8e834e60fe4a82b15acc015c07c9cd4b415dc53d0eb9f787f6166be3e",3.0,Compute.CPU,5,8,4,2048,"lfm12"),
        ModelProfile("lfm12gpu","LFM2.5 1.2B · GPU int4 expérimental","LFM2.5-1.2B-Instruct","67763498b4299e912a83984906c3a7f54e5256ef","LFM2.5-1.2B-Instruct_int4_gpu.litertlm",736220768,"8d3a4d73e121166ad377e9c51148d38ee383c223661f4219e01f22a0fe1d4a1a",3.0,Compute.GPU,5,8,4,2048,"lfm12"),
        ModelProfile("lfm12npu","LFM2.5 1.2B · Qualcomm SM8850 AOT","LFM2.5-1.2B-Instruct","67763498b4299e912a83984906c3a7f54e5256ef","LFM2.5-1.2B-Instruct_Qualcomm_SM8850.litertlm",1349289216,"86f17dbcd82ccfcf651d36a2c1712e9cef99bec740e2eea17c918142d55c8a0e",4.0,Compute.NPU,5,8,4,2048,"lfm12")
    )
    fun fit(p:ModelProfile,r:DeviceResources,installed:Boolean):String? {
        if(!r.arm64)return "ARM64 requis"
        if(r.thermalSevere)return "Téléphone trop chaud"
        if(p.backend==Compute.NPU){
            if(!NpuPolicy.supportedSoc(r.socModel))return "SoC SM8850 requis pour ce paquet AOT"
            if(r.npuUnavailableReason!=null)return r.npuUnavailableReason
        }
        if(r.lowRam && p.requiredRamGiB>2.7)return "Mode mémoire faible"
        if(r.budget<p.requiredRam)return "Marge mémoire insuffisante"
        if(!installed && r.freeDisk<p.bytes+GIB)return "Espace disque insuffisant"
        return null
    }
    fun visible(p:ModelProfile,allowGpu:Boolean,allowNpu:Boolean)=when(p.backend){
        Compute.CPU->true; Compute.GPU->allowGpu; Compute.NPU->allowNpu
    }
    fun ranked(r:DeviceResources,goal:Goal,installed:Set<String> = emptySet(),allowGpu:Boolean=false,allowNpu:Boolean=false):List<ModelProfile> =
        profiles.filter{visible(it,allowGpu,allowNpu)&&fit(it,r,it.id in installed)==null}
            .sortedByDescending{when(goal){Goal.BALANCED->it.quality*3+it.speed*2;Goal.SPEED->it.speed*4+it.quality;Goal.CODE->it.code*4+it.quality;Goal.QUALITY->it.quality*4+it.speed}}
}
