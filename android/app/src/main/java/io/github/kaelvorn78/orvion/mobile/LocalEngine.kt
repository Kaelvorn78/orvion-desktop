package io.github.kaelvorn78.orvion.mobile
import com.google.ai.edge.litertlm.*
import java.io.File
/** All state is owned by a single worker. Never falls back to remote inference. */
class LocalEngine(private val cache:File):AutoCloseable {
    private var engine:Engine?=null
    private var conversation:Conversation?=null
    private var profileId:String?=null
    fun hasModel(p:ModelProfile)=profileId==p.id&&engine!=null&&conversation!=null
    fun chat(p:ModelProfile,file:File,prompt:String):Reply{
        require(p.backend!=Compute.NPU){"Le NPU est réservé au processus expérimental distinct."}
        if(!hasModel(p)){
            close()
            val e=Engine(EngineConfig(modelPath=file.absolutePath,backend=if(p.backend==Compute.GPU)Backend.GPU() else Backend.CPU(),maxNumTokens=p.context,cacheDir=File(cache,p.id).apply{mkdirs()}.absolutePath))
            try{
                e.initialize()
                conversation=e.createConversation(ConversationConfig(systemInstruction=Contents.of("Tu es Orvion, assistant local. Réponds en français."),maxOutputToken=384,automaticToolCalling=false))
                engine=e;profileId=p.id
            }catch(t:Throwable){runCatching{e.close()};throw t}
        }
        val t=System.nanoTime()
        return Reply(conversation!!.sendMessage(prompt).toString().trim(),(System.nanoTime()-t)/1000000)
    }
    override fun close(){runCatching{conversation?.close()};conversation=null;runCatching{engine?.close()};engine=null;profileId=null}
}
