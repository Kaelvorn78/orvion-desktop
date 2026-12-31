package io.github.kaelvorn78.orvion.mobile

import java.io.FilterInputStream
import java.io.InputStream
import java.net.HttpURLConnection

internal class GuardedStream(input:InputStream,private val guard:()->Unit):FilterInputStream(input){
    override fun read():Int{guard();val n=super.read();guard();return n}
    override fun read(b:ByteArray,off:Int,len:Int):Int{guard();val n=super.read(b,off,len);guard();return n}
}

/** No credentials, cookies explicitly added, unpinned revisions or automatic redirects. */
internal class ModelDownloader {
    fun download(p:ModelProfile,store:ModelStore,token:DeployToken,guard:()->Unit,onProgress:(Int)->Unit):Boolean{
        require(DeploymentPolicy.directDownloadAllowed(p)){"Consulte les conditions de la source officielle puis importe le fichier local."}
        token.check()
        if(store.verified(p,token::check))return true
        guard()
        var uri=DeploymentPolicy.downloadUri(p)
        repeat(6){
            token.check()
            require(DeploymentPolicy.allowed(uri)){"Adresse de téléchargement refusée."}
            val conn=runCatching{uri.toURL().openConnection() as HttpURLConnection}.getOrElse{error("Connexion HTTPS indisponible.")}
            conn.instanceFollowRedirects=false
            conn.connectTimeout=10000
            conn.readTimeout=10000
            conn.requestMethod="GET"
            conn.setRequestProperty("Accept-Encoding","identity")
            conn.setRequestProperty("User-Agent","Orvion Android model deployment")
            try{
                val code=conn.responseCode
                token.check()
                if(code in listOf(301,302,303,307,308)){
                    val loc=conn.getHeaderField("Location")?:error("Redirection invalide.")
                    uri=DeploymentPolicy.redirect(uri,loc)
                }else if(code==200){
                    val length=conn.contentLengthLong
                    require(length<0||length==p.bytes){"Taille HTTP inattendue ; téléchargement refusé."}
                    val checked={token.check();guard()}
                    GuardedStream(conn.inputStream,checked).use{src->
                        store.importModel(p,src,checked,onProgress)
                    }
                    return false
                }else if(code==401||code==403){
                    error("Source protégée ou conditions à accepter : ouvre Source, puis importe manuellement.")
                }else if(code==429){
                    error("Limite temporaire du serveur. Réessaie plus tard.")
                }else{
                    error("Téléchargement impossible (HTTP $code).")
                }
            }catch(e:DeployCancelled){throw e}
            catch(e:java.io.IOException){error("Connexion ou stockage interrompu ; copie incomplète supprimée.")}
            finally{conn.disconnect()}
        }
        error("Trop de redirections ; téléchargement arrêté.")
    }
}
