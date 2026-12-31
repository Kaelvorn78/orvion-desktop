package io.github.kaelvorn78.orvion.mobile

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.OpenableColumns
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject

internal data class ScanResult(val entries:List<FoundModel>,val truncated:Boolean,val unavailable:Int)

/** Only document metadata; this never opens a model stream or scans other apps' storage. */
internal class ModelDiscovery(private val context:Context) {
    private val resolver=context.contentResolver
    private val prefs=context.getSharedPreferences("orvion_deployment",Context.MODE_PRIVATE)
    fun roots():List<Uri> = resolver.persistedUriPermissions.filter{it.isReadPermission &&
        DocumentsContract.isTreeUri(it.uri) && DeploymentPolicy.localAuthority(it.uri.authority)}
        .map{it.uri}.take(DeploymentPolicy.MAX_ROOTS)
    fun remember(uri:Uri){
        require(uri.scheme=="content"&&DocumentsContract.isTreeUri(uri)&&DeploymentPolicy.localAuthority(uri.authority)){
            "Choisis un dossier local Android, pas un fournisseur distant."
        }
        require(uri in roots()||roots().size<DeploymentPolicy.MAX_ROOTS){"Maximum de quatre dossiers autorisés."}
        resolver.takePersistableUriPermission(uri,android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    fun forgetAll(){
        roots().forEach{ runCatching{resolver.releasePersistableUriPermission(it,android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)} }
        prefs.edit().remove("metadata").apply()
    }
    fun cached():List<FoundModel> = runCatching{
        val permitted=roots().map{it.toString()}.toSet()
        val a=JSONArray(prefs.getString("metadata","[]"))
        (0 until minOf(a.length(),DeploymentPolicy.MAX_RESULTS)).mapNotNull{ i->
            val o=a.getJSONObject(i)
            val e=FoundModel(o.getString("uri"),o.getString("name"),o.optLong("size",-1).takeIf{it>0},o.getString("root"))
            e.takeIf{DeploymentPolicy.cacheEligible(it,permitted)}
        }
    }.getOrDefault(emptyList())
    private fun save(entries:List<FoundModel>){
        val a=JSONArray()
        entries.forEach{ e->a.put(JSONObject().put("uri",e.uri).put("name",e.name).put("size",e.size?:-1).put("root",e.root)) }
        prefs.edit().putString("metadata",a.toString()).apply()
    }
    fun scan(token:DeployToken):ScanResult{
        val started=SystemClock.elapsedRealtime()
        var visited=0;var truncated=false;var unavailable=0
        val found=mutableListOf<FoundModel>()
        val seen=mutableSetOf<String>()
        fun limit():Boolean{
            token.check()
            val stop=visited>=DeploymentPolicy.MAX_NODES||found.size>=DeploymentPolicy.MAX_RESULTS||
                SystemClock.elapsedRealtime()-started>=DeploymentPolicy.MAX_SCAN_MS
            if(stop)truncated=true
            return stop
        }
        fun walk(tree:Uri,id:String,depth:Int){
            if(limit())return
            if(depth>DeploymentPolicy.MAX_DEPTH){truncated=true;return}
            val key=tree.toString()+"#"+id
            if(!seen.add(key))return
            val children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,id)
            val directories=mutableListOf<String>()
            resolver.query(children,arrayOf(Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,
                Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE,Document.COLUMN_FLAGS),null,null,null)?.use{c->
                while(!limit()&&c.moveToNext()){
                    visited++
                    val doc=c.getString(0)?:continue
                    val name=c.getString(1)?:continue
                    val mime=c.getString(2)
                    val size=if(c.isNull(3))null else c.getLong(3)
                    val flags=if(c.isNull(4))0 else c.getInt(4)
                    if(mime==Document.MIME_TYPE_DIR)directories.add(doc)
                    else if(flags and Document.FLAG_VIRTUAL_DOCUMENT == 0 &&
                        DeploymentPolicy.candidates(name,size).isNotEmpty()){
                        val uri=DocumentsContract.buildDocumentUriUsingTree(tree,doc)
                        found.add(FoundModel(uri.toString(),name,size,tree.toString()))
                    }
                }
            }?:error("Dossier inaccessible")
            // Recurse after closing the cursor, rather than nesting provider queries.
            directories.forEach{if(!limit())walk(tree,it,depth+1)}
        }
        roots().forEach{ root->
            if(!limit())try{walk(root,DocumentsContract.getTreeDocumentId(root),0)}
            catch(e:DeployCancelled){throw e}
            catch(_:Exception){unavailable++}
        }
        val entries=DeploymentPolicy.unique(found)
        token.check();save(entries)
        return ScanResult(entries,truncated,unavailable)
    }
    fun explicit(uris:List<Uri>,token:DeployToken):List<FoundModel>{
        return uris.distinct().take(DeploymentPolicy.MAX_EXPLICIT_FILES).mapNotNull{uri->
            token.check()
            if(uri.scheme!="content"||!DeploymentPolicy.localAuthority(uri.authority))return@mapNotNull null
            runCatching{
                resolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE),null,null,null)?.use{c->
                    if(!c.moveToFirst())null else {
                        val name=c.getString(0)?:return@use null
                        val size=if(c.isNull(1))null else c.getLong(1)
                        if(DeploymentPolicy.candidates(name,size).isEmpty())null else FoundModel(uri.toString(),name,size,"")
                    }
                }
            }.getOrNull()
        }
    }
}
