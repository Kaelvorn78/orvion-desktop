package io.github.kaelvorn78.orvion.mobile

import java.io.*
import java.net.URI
import java.net.HttpURLConnection
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.Properties
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

internal data class GgufEntry(val name:String,val bytes:Long,val sha256:String,val repo:String?=null,val revision:String?=null,val license:String?=null){
    val id get()=sha256
}
internal data class HubRepo(val repo:String,val revision:String,val license:String)
internal object GgufCatalogPolicy {
    const val MAX_BYTES=4*GIB
    const val MAX_ENTRIES=50
    private val permissive=setOf("apache-2.0","mit","bsd-2-clause","bsd-3-clause")
    fun acceptedLicense(license:String?)=license in permissive
    private fun segment(s:String)=s.matches(Regex("[A-Za-z0-9._-]{1,160}"))&&s!="."&&s!=".."
    fun validRepo(s:String)=s.split('/').let{it.size==2&&it.all(::segment)}
    fun validRevision(s:String)=s.matches(Regex("[a-f0-9]{40}|[a-f0-9]{64}"))
    fun validSha(s:String)=s.matches(Regex("[a-f0-9]{64}"))
    fun validFile(name:String):Boolean{
        val n=name.lowercase(Locale.ROOT)
        return name.length<=240&&name.split('/').all(::segment)&&n.endsWith(".gguf")&&!n.contains("mmproj")&&
            !Regex("-[0-9]{5}-of-[0-9]{5}\\.gguf$").containsMatchIn(n)
    }
    fun validSize(size:Long)=size in 24..MAX_BYTES
    fun entryValid(e:GgufEntry)=validSize(e.bytes)&&validSha(e.sha256)&&
        (if(e.repo!=null)validRepo(e.repo)&&validRevision(e.revision.orEmpty())&&acceptedLicense(e.license)&&validFile(e.name)
        else e.name.lowercase(Locale.ROOT).endsWith(".gguf")&&!e.name.contains('/')&&!e.name.contains('\\'))
    fun uri(e:GgufEntry):URI {
        require(e.repo!=null&&entryValid(e)){"Métadonnées GGUF incomplètes ou licence non autorisée."}
        return URI("https://huggingface.co/${e.repo}/resolve/${e.revision}/${e.name}")
    }
    fun saneHeader(h:ByteArray):Boolean{
        if(h.size<24||!h.copyOfRange(0,4).contentEquals(byteArrayOf(71,71,85,70)))return false
        val b=ByteBuffer.wrap(h).order(ByteOrder.LITTLE_ENDIAN)
        return b.getInt(4) in 2..3 && b.getLong(8) in 1..1000000 && b.getLong(16) in 0..1000000
    }
    fun estimatedRam(bytes:Long,context:Int=2048)=(bytes*1.35).toLong()+GIB+context*262144L
    fun roughFit(bytes:Long,r:DeviceResources,context:Int=2048):String?=when{
        !validSize(bytes)->"GGUF entier de 4 Gio maximum"
        !r.arm64->"ARM64 requis"
        r.thermalSevere->"Téléphone trop chaud"
        r.budget<estimatedRam(bytes,context)->"Marge RAM insuffisante estimée"
        else->null
    }
}

/** App-private, content-addressed; no native parser. */
internal class GgufStore(private val directory:File){
    init{directory.mkdirs()}
    private fun path(sha:String,suffix:String):File{require(GgufCatalogPolicy.validSha(sha));return File(directory,sha+suffix)}
    fun file(e:GgufEntry)=path(e.sha256,".gguf")
    private fun meta(e:GgufEntry)=path(e.sha256,".meta")
    fun entries():List<GgufEntry> = directory.listFiles().orEmpty().filter{
        it.name.endsWith(".meta")&&GgufCatalogPolicy.validSha(it.name.removeSuffix(".meta"))
    }.take(GgufCatalogPolicy.MAX_ENTRIES).mapNotNull{f->
        runCatching{
            val p=Properties().apply{f.inputStream().use(::load)}
            val e=GgufEntry(p.getProperty("name"),p.getProperty("bytes").toLong(),p.getProperty("sha256"),p.getProperty("repo"),p.getProperty("revision"),p.getProperty("license"))
            e.takeIf{GgufCatalogPolicy.entryValid(it)&&f==meta(it)&&file(it).isFile&&file(it).length()==it.bytes}
        }.getOrNull()
    }.sortedBy{it.name.lowercase()}
    private fun header(src:BufferedInputStream){
        src.mark(24);val h=ByteArray(24);var n=0
        while(n<24){val a=src.read(h,n,24-n);require(a>0){"En-tête GGUF incomplet."};n+=a}
        require(GgufCatalogPolicy.saneHeader(h)){"En-tête GGUF non pris en charge."};src.reset()
    }
    fun verified(e:GgufEntry,token:DeployToken):Boolean{
        if(!file(e).isFile||file(e).length()!=e.bytes)return false
        return try{GuardedStream(file(e).inputStream(),token::check).buffered().use{src->
            header(src);val f=ExistingModelPolicy.fingerprint(src,e.bytes);f.size==e.bytes&&f.sha256==e.sha256
        }}catch(e:DeployCancelled){throw e}catch(_:Exception){false}
    }
    private fun save(e:GgufEntry){
        val m=meta(e);val temp=path(e.sha256,".meta.part")
        try{
            val p=Properties();p.setProperty("name",e.name);p.setProperty("bytes",e.bytes.toString());p.setProperty("sha256",e.sha256)
            e.repo?.let{p.setProperty("repo",it)};e.revision?.let{p.setProperty("revision",it)};e.license?.let{p.setProperty("license",it)}
            temp.outputStream().use{p.store(it,"Orvion GGUF")}
            require(temp.renameTo(m)){"Impossible d’enregistrer le modèle."}
        }finally{temp.delete()}
    }
    fun importLocal(name:String,size:Long,open:()->InputStream,token:DeployToken,guard:()->Unit,
        progress:(String,Int)->Unit):Pair<GgufEntry,Boolean>{
        require(name.lowercase().endsWith(".gguf")&&GgufCatalogPolicy.validSize(size)){"Fichier GGUF entier de 4 Gio maximum requis."}
        val safeName=name.filter{!it.isISOControl()&&it!='/'&&it!='\\'}.takeLast(160)
        val f=GuardedStream(open(),token::check).buffered().use{src->header(src);ExistingModelPolicy.fingerprint(src,size){progress("Empreinte locale",it)}}
        require(f.size==size){"Taille locale modifiée."}
        val e=GgufEntry(safeName,f.size,f.sha256)
        val already=entries().find{it.sha256==e.sha256}
        if(already!=null&&verified(already,token))return already to true
        copy(e,open,token,guard){progress("Copie et vérification",it)}
        return e to false
    }
    fun copy(e:GgufEntry,open:()->InputStream,token:DeployToken,guard:()->Unit,progress:(Int)->Unit):Boolean{
        require(GgufCatalogPolicy.entryValid(e)){"Métadonnées GGUF invalides."}
        val already=entries().find{it.sha256==e.sha256}
        if(already!=null&&verified(already,token))return true
        require(already!=null||entries().size<GgufCatalogPolicy.MAX_ENTRIES){"Maximum de 50 modèles GGUF."}
        token.check();guard();require(directory.usableSpace>=e.bytes+GIB){"Espace disque insuffisant."}
        val partial=path(e.sha256,".gguf.part");var count=0L;var pct=-1
        val digest=MessageDigest.getInstance("SHA-256")
        try{
            GuardedStream(open(),token::check).buffered().use{src->
                header(src);partial.outputStream().buffered().use{out->
                    val b=ByteArray(1024*1024)
                    while(true){token.check();guard();require(directory.usableSpace>=GIB){"Marge disque insuffisante."}
                        val n=src.read(b);if(n<0)break;require(n>0&&n.toLong()<=e.bytes-count){"Taille GGUF inattendue."}
                        count+=n;digest.update(b,0,n);out.write(b,0,n);val v=(count*100/e.bytes).toInt();if(v!=pct){pct=v;progress(v)}
                    }
                }
            }
            val sha=digest.digest().joinToString(""){"%02x".format(it.toInt() and 255)}
            require(count==e.bytes&&sha==e.sha256){"Taille ou SHA-256 GGUF non conforme."}
            token.check();require(partial.renameTo(file(e))){"Impossible de finaliser le modèle."};save(e);return false
        }finally{partial.delete()}
    }
    fun remove(e:GgufEntry):Boolean{val f=file(e);if(f.exists()&&!f.delete())return false;val m=meta(e);return !m.exists()||m.delete()}
}

/** Official HF public API only, bounded metadata and no authentication. */
internal class HubGguf {
    private fun get(path:String,token:DeployToken):String{
        val uri=URI("https://huggingface.co"+path)
        require(uri.host=="huggingface.co"&&uri.scheme=="https"&&uri.userInfo==null)
        val c=uri.toURL().openConnection() as HttpURLConnection
        c.instanceFollowRedirects=false;c.connectTimeout=10000;c.readTimeout=10000
        c.setRequestProperty("Accept","application/json");c.setRequestProperty("Accept-Encoding","identity")
        try{
            token.check();val code=c.responseCode;require(code==200){"Catalogue Hugging Face indisponible (HTTP $code)."}
            return c.inputStream.use{src->val out=ByteArrayOutputStream();val b=ByteArray(8192)
                while(true){token.check();val n=src.read(b);if(n<0)break;require(n>0&&out.size()+n<=2*1024*1024){"Réponse trop volumineuse."};out.write(b,0,n)}
                out.toString("UTF-8")
            }
        }catch(e:IOException){error("Connexion au catalogue Hugging Face interrompue.")}finally{c.disconnect()}
    }
    private fun repo(o:JSONObject):HubRepo?{
        if(o.opt("private")!=false||o.opt("gated")!=false||(o.has("disabled")&&o.opt("disabled")!=false))return null
        val id=o.optString("id",o.optString("modelId",""));val rev=o.optString("sha");val license=o.optJSONObject("cardData")?.optString("license").orEmpty()
        if(!GgufCatalogPolicy.validRepo(id)||!GgufCatalogPolicy.validRevision(rev)||!GgufCatalogPolicy.acceptedLicense(license))return null
        return HubRepo(id,rev,license)
    }
    fun search(query:String,token:DeployToken):List<HubRepo>{
        val q=query.trim();require(q.length in 2..80){"Recherche : 2 à 80 caractères."}
        val a=JSONArray(get("/api/models?search="+URLEncoder.encode(q,"UTF-8")+"&filter=gguf&limit=10&full=true&cardData=true",token))
        return (0 until minOf(a.length(),10)).mapNotNull{repo(a.getJSONObject(it))}
    }
    fun files(selected:HubRepo,token:DeployToken):List<GgufEntry>{
        require(GgufCatalogPolicy.validRepo(selected.repo)&&GgufCatalogPolicy.validRevision(selected.revision))
        val data=JSONObject(get("/api/models/${selected.repo}/revision/${selected.revision}?blobs=true",token))
        require(repo(data)==selected){"Licence, accès public ou révision non confirmés."}
        val files=data.optJSONArray("siblings")?:return emptyList()
        return (0 until minOf(files.length(),3000)).mapNotNull{i->
            val o=files.optJSONObject(i)?:return@mapNotNull null;val lfs=o.optJSONObject("lfs")?:return@mapNotNull null
            val name=o.optString("rfilename");val size=o.optLong("size",-1);val sha=lfs.optString("sha256")
            if(lfs.optLong("size",-2)!=size)return@mapNotNull null
            GgufEntry(name,size,sha,selected.repo,selected.revision,selected.license).takeIf(GgufCatalogPolicy::entryValid)
        }.sortedBy{it.bytes}.take(30)
    }
    fun download(e:GgufEntry,store:GgufStore,token:DeployToken,guard:()->Unit,progress:(Int)->Unit):Boolean{
        require(e.repo!=null&&GgufCatalogPolicy.entryValid(e))
        val existing=store.entries().find{it.sha256==e.sha256};if(existing!=null&&store.verified(existing,token))return true
        guard();var uri=GgufCatalogPolicy.uri(e)
        repeat(6){
            token.check();require(DeploymentPolicy.allowed(uri)){"Redirection hors source officielle refusée."}
            val conn=runCatching{uri.toURL().openConnection() as HttpURLConnection}.getOrElse{error("Connexion HTTPS indisponible.")}
            conn.instanceFollowRedirects=false;conn.connectTimeout=10000;conn.readTimeout=10000
            conn.setRequestProperty("Accept-Encoding","identity")
            try{
                val code=conn.responseCode;token.check()
                if(code in listOf(301,302,303,307,308))uri=DeploymentPolicy.redirect(uri,conn.getHeaderField("Location")?:error("Redirection invalide."))
                else if(code==200){require(conn.contentLengthLong<0||conn.contentLengthLong==e.bytes){"Taille HTTP GGUF inattendue."};return store.copy(e,{conn.inputStream},token,guard,progress)}
                else if(code==401||code==403)error("Modèle protégé ou soumis à conditions : aucun contournement.")
                else error("Téléchargement impossible (HTTP $code).")
            }catch(ex:IOException){error("Connexion ou stockage interrompu ; copie incomplète supprimée.")}
            finally{conn.disconnect()}
        }
        error("Trop de redirections.")
    }
}
