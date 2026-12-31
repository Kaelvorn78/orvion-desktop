package io.github.kaelvorn78.orvion.mobile

import android.app.Service
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.*
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Contents
import android.os.Process
import android.os.Message
import java.io.File
import java.util.concurrent.Executors

/**
 * Non-exported service running in :npu. A native SIGABRT should terminate only this
 * worker, not MainActivity. Single-shot inference; no cross-process conversation.
 */
class NpuWorkerService:Service() {
    private val worker=Executors.newSingleThreadExecutor()
    private var running=false
    private val receiver=Messenger(Handler(Looper.getMainLooper()){m->
        when(m.what){
            NpuClient.RUN -> {
                val reply=m.replyTo
                if(reply!=null){
                    if(running)send(reply,NpuClient.ERROR,Bundle().apply{putString("error","NPU déjà occupé.")})
                    else {
                        running=true
                        val id=m.data.getString("profile").orEmpty()
                        val prompt=m.data.getString("prompt").orEmpty()
                        worker.execute{
                            try{
                                val result=runOnce(id,prompt)
                                send(reply,NpuClient.RESULT,result)
                            } catch(t:Throwable) {
                                // Native aborts can't be caught; the main process sees Binder death.
                                send(reply,NpuClient.ERROR,Bundle().apply{putString("error",(t.message?:t.javaClass.simpleName).take(350))})
                            } finally {
                                Handler(Looper.getMainLooper()).post{running=false}
                            }
                        }
                    }
                }
            }
            NpuClient.CANCEL -> Process.killProcess(Process.myPid()) // self only, never main PID
        }
        true
    })
    override fun onBind(intent:Intent?):IBinder=receiver.binder
    private fun send(reply:Messenger,kind:Int,data:Bundle){
        runCatching{reply.send(Message.obtain(null,kind).apply{this.data=data})}
    }
    private fun runOnce(id:String,prompt:String):Bundle{
        require(NpuPolicy.allowedRequest(id,prompt)){"Profil ou message NPU invalide."}
        val profile=ModelCatalog.profiles.single{it.id==id&&it.backend==Compute.NPU}
        val store=ModelStore(File(filesDir,"models"))
        val mi=ActivityManager.MemoryInfo()
        val am=getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        am.getMemoryInfo(mi)
        val resources=DeviceResources(mi.totalMem,mi.availMem,filesDir.usableSpace,Build.SUPPORTED_64_BIT_ABIS.contains("arm64-v8a"),am.isLowRamDevice,NpuRuntime.thermalSevere(this),NpuRuntime.soc(),NpuRuntime.unavailable(this))
        val reason=ModelCatalog.fit(profile,resources,store.present(profile))
        require(reason==null){reason?:"Profil indisponible"}
        val model=store.file(profile)
        require(store.present(profile)&&NpuRuntime.hash(model)==profile.sha256){"Poids AOT NPU absents ou SHA-256 incorrect."}
        val libDir=NpuRuntime.verifiedLibraryDir(this)
        require(!NpuRuntime.thermalSevere(this)){"Téléphone trop chaud."}
        val cache=File(cacheDir,"npu-model/${profile.id}").apply{mkdirs()}
        val start=System.nanoTime()
        var loadMs=0L
        var generationMs=0L
        val answer=Engine(EngineConfig(
            modelPath=model.absolutePath,backend=Backend.NPU(nativeLibraryDir=libDir),
            maxNumTokens=profile.context,cacheDir=cache.absolutePath
        )).use { engine ->
            engine.initialize()
            engine.createConversation(ConversationConfig(
                systemInstruction=Contents.of("Tu es Orvion, assistant local. Réponds en français."),
                maxOutputToken=384,automaticToolCalling=false
            )).use { conversation ->
                loadMs=(System.nanoTime()-start)/1000000
                val t=System.nanoTime()
                val output=conversation.sendMessage(prompt).toString().trim()
                generationMs=(System.nanoTime()-t)/1000000
                require(output.isNotBlank()){"Réponse NPU vide."}
                output
            }
        }
        // A successful explicit Backend.NPU request is a candidate result, not proof of
        // the proportion of operators delegated. Record only actual wall-clock times.
        return Bundle().apply {
            putString("text",answer);putLong("loadMs",loadMs);putLong("generationMs",generationMs)
        }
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
