package io.github.kaelvorn78.orvion.mobile

import android.app.Service
import android.content.Intent
import android.os.*
import android.os.Process
import java.util.concurrent.Executors

/** Isolated UID, no app permissions or file paths. The only model access is a read-only FD
 * explicitly supplied by the UI. Native failures terminate only this worker. */
class GgufWorkerService:Service(){
    private val worker=Executors.newSingleThreadExecutor()
    private var running=false
    private val receiver=Messenger(Handler(Looper.getMainLooper()){m->
        when(m.what){
            GgufClient.RUN->{
                @Suppress("DEPRECATION")
                val fd=m.data.getParcelable<ParcelFileDescriptor>("fd")
                val reply=m.replyTo
                if(reply==null||fd==null){runCatching{fd?.close()}}
                else if(running){fd.close();send(reply,GgufClient.ERROR,Bundle().apply{putString("error","GGUF déjà occupé.")})}
                else{
                    running=true
                    val roles=m.data.getStringArrayList("roles").orEmpty()
                    val texts=m.data.getStringArrayList("texts").orEmpty()
                    val bytes=m.data.getLong("bytes")
                    val ctx=m.data.getInt("ctx")
                    val max=m.data.getInt("max")
                    val threads=m.data.getInt("threads").coerceIn(1,4)
                    worker.execute{
                        try{
                            val answer=fd.use{
                                require(GgufPolicy.validSize(bytes)&&it.statSize==bytes){"Taille du modèle GGUF invalide."}
                                require(roles.size==texts.size){"Historique GGUF invalide."}
                                val history=roles.zip(texts){r,t->Turn(r,t)}
                                require(GgufPolicy.validRequest(history,ctx,max)){"Données GGUF invalides."}
                                NativeGguf.infer(it.fd,roles.toTypedArray(),texts.map{t->t.toByteArray(Charsets.UTF_8)}.toTypedArray(),ctx,max,threads)
                            }
                            send(reply,GgufClient.RESULT,Bundle().apply{
                                putString("text",answer.text.toString(Charsets.UTF_8).trim())
                                putInt("tokens",answer.tokens);putLong("loadMs",answer.loadMs);putLong("generationMs",answer.generationMs)
                            })
                        }catch(t:Throwable){
                            send(reply,GgufClient.ERROR,Bundle().apply{putString("error",(t.message?:t.javaClass.simpleName).take(350))})
                        }finally{Handler(Looper.getMainLooper()).post{running=false}}
                    }
                }
            }
            GgufClient.CANCEL->Process.killProcess(Process.myPid())
        };true
    })
    override fun onBind(intent:Intent?):IBinder=receiver.binder
    private fun send(reply:Messenger,kind:Int,data:Bundle){
        runCatching{reply.send(Message.obtain(null,kind).apply{this.data=data})}
    }
    override fun onUnbind(intent:Intent?):Boolean{
        if(running)Process.killProcess(Process.myPid())
        return false
    }
    override fun onDestroy(){
        worker.shutdownNow()
        if(running)Process.killProcess(Process.myPid())
        super.onDestroy()
    }
}
internal data class NativeGgufReply(val text:ByteArray,val tokens:Int,val loadMs:Long,val generationMs:Long)
internal object NativeGguf {
    init { System.loadLibrary("orvion_gguf") }
    external fun infer(fd:Int,roles:Array<String>,texts:Array<ByteArray>,context:Int,maxTokens:Int,threads:Int):NativeGgufReply
}
