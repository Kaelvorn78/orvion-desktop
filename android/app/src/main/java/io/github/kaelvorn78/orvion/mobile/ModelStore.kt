package io.github.kaelvorn78.orvion.mobile
import java.io.File
import java.io.InputStream
import java.security.MessageDigest
class ModelStore(private val directory:File){
    init{directory.mkdirs()}
    fun file(p:ModelProfile)=File(directory,p.id+".litertlm")
    fun present(p:ModelProfile)=file(p).isFile&&file(p).length()==p.bytes
    fun installed()=ModelCatalog.profiles.filter(::present).mapTo(mutableSetOf()){it.id}
    fun importModel(p:ModelProfile,input:InputStream,onProgress:(Int)->Unit){
        val partial=File(directory,p.id+".part");val digest=MessageDigest.getInstance("SHA-256");var count=0L;var pct=-1
        try{
            input.use{src->partial.outputStream().buffered().use{out->val b=ByteArray(1024*1024);while(true){val n=src.read(b);if(n<0)break;count+=n;require(count<=p.bytes){"Fichier incorrect."};digest.update(b,0,n);out.write(b,0,n);val v=(count*100/p.bytes).toInt();if(v!=pct){pct=v;onProgress(v)}}}}
            val hash=digest.digest().joinToString(""){"%02x".format(it.toInt() and 255)}
            require(count==p.bytes&&hash==p.sha256){"Taille ou SHA-256 incorrect : fichier refusé."}
            require(partial.renameTo(file(p))){"Impossible de finaliser le modèle."}
        }finally{partial.delete()}
    }

    /**
     * Recognize the user's chosen local document, then copy only if its exact
     * known bytes are not already stored. Reopen and verify again on copy:
     * provider metadata and the first pass cannot authorize changed bytes.
     */
    internal fun importExisting(name:String?, reportedSize:Long?,
        open:()->InputStream, profiles:List<ModelProfile> = ModelCatalog.profiles,
        beforeCopy:(ModelProfile)->Unit, onProgress:(ImportStage,Int)->Unit):ExistingImportResult {
        val candidates=ExistingModelPolicy.candidates(name,reportedSize,profiles)
        val fingerprint=ExistingModelPolicy.fingerprint(open(),candidates.maxOf{it.bytes}){
            onProgress(ImportStage.IDENTIFY,it)
        }
        val profile=ExistingModelPolicy.identify(fingerprint,candidates)
        if(present(profile)){
            val installed=ExistingModelPolicy.fingerprint(file(profile).inputStream(),profile.bytes){
                onProgress(ImportStage.VERIFY_INSTALLED,it)
            }
            if(installed==fingerprint)return ExistingImportResult(profile,true)
        }
        beforeCopy(profile)
        importModel(profile,open()){onProgress(ImportStage.COPY,it)}
        return ExistingImportResult(profile,false)
    }
    fun remove(p:ModelProfile)=!file(p).exists()||file(p).delete()
}
