package io.github.kaelvorn78.orvion.mobile

import java.net.URI
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

internal class DeployCancelled : IllegalStateException("Opération annulée.")
internal class DeployToken {
    private val stopped=AtomicBoolean(false)
    fun cancel(){stopped.set(true)}
    fun check(){if(stopped.get())throw DeployCancelled()}
}
internal data class FoundModel(val uri:String,val name:String,val size:Long?,val root:String)
internal object DeploymentPolicy {
    const val MAX_ROOTS=4
    const val MAX_NODES=600
    const val MAX_DEPTH=4
    const val MAX_RESULTS=40
    const val MAX_EXPLICIT_FILES=20
    const val MAX_SCAN_MS=5000L
    // Automatic discovery must stay on the Android system's local document providers.
    val localAuthorities=setOf("com.android.externalstorage.documents","com.android.providers.downloads.documents","com.android.providers.media.documents")
    fun localAuthority(authority:String?)=authority in localAuthorities
    fun candidates(name:String,size:Long?,catalog:List<ModelProfile> = ModelCatalog.profiles):List<ModelProfile>{
        if(!name.lowercase(Locale.ROOT).endsWith(".litertlm")||size==null||size<=0)return emptyList()
        return catalog.filter{it.bytes==size}
    }
    fun isGguf(name:String,size:Long?)=name.lowercase(Locale.ROOT).endsWith(".gguf")&&size!=null&&GgufCatalogPolicy.validSize(size)
    fun isCandidate(name:String,size:Long?)=candidates(name,size).isNotEmpty()||isGguf(name,size)
    fun cacheEligible(entry:FoundModel,grantedRoots:Set<String>)=
        entry.root in grantedRoots && isCandidate(entry.name,entry.size)
    fun unique(entries:List<FoundModel>)=entries.distinctBy{it.uri}.take(MAX_RESULTS)
    fun downloadUri(p:ModelProfile):URI {
        require(p.repo.matches(Regex("[A-Za-z0-9._-]+")) && p.revision.matches(Regex("[a-f0-9]{40}")) &&
            p.filename.matches(Regex("[A-Za-z0-9._-]+\\.litertlm")))
        return URI("https://huggingface.co/litert-community/${p.repo}/resolve/${p.revision}/${p.filename}")
    }
    // Hugging Face's documented Xet bridge / historical LFS CDN hosts only.
    private val hosts=setOf("huggingface.co","cas-bridge.xethub.hf.co","cdn-lfs.huggingface.co",
        "us.aws.cdn.hf.co","cdn-lfs.hf.co","cdn-lfs-us-1.hf.co","cdn-lfs-eu-1.hf.co","cdn-lfs-us-2.hf.co")
    fun allowed(uri:URI)=uri.scheme=="https"&&uri.host?.lowercase(Locale.ROOT) in hosts &&
        uri.userInfo==null&&uri.fragment==null&&(uri.port==-1||uri.port==443)
    fun redirect(from:URI,location:String):URI {
        val next=runCatching{from.resolve(location)}.getOrElse{error("Redirection invalide.")}
        require(allowed(next)){"Redirection hors source officielle refusée."}
        return next
    }
    fun directDownloadAllowed(p:ModelProfile)=p.id in setOf("qwen06","qwen17","qwen2","qwen4","qwen9","qwen4gpu","coder3")
}

/** Small private list of endpoints that were explicitly probed successfully. */
internal object SavedServerPolicy {
    const val MAX_SERVERS=8
    fun update(existing:List<String>,endpoint:String)=
        (listOf(endpoint)+existing.filter{it!=endpoint}).take(MAX_SERVERS)
}
