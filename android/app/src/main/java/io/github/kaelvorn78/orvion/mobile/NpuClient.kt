package io.github.kaelvorn78.orvion.mobile

import android.content.*
import android.os.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

data class NpuReply(val text:String,val loadMs:Long,val generationMs:Long)

/** Blocking API used only by MainActivity's single worker. User-facing UI stays responsive. */
class NpuClient(private val context:Context) {
    companion object { const val RUN=1;const val RESULT=2;const val ERROR=3;const val CANCEL=4; @Volatile private var uncertain=false }
    fun ensureNoOutstanding(){
        check(!uncertain){"Termine complètement Orvion expérimental puis relance-le : arrêt NPU non confirmé."}
    }
    fun infer(profile:ModelProfile,prompt:String):NpuReply {
        ensureNoOutstanding()
        check(Looper.myLooper()!=Looper.getMainLooper()){"Le NPU doit tourner hors UI."}
        require(NpuPolicy.allowedRequest(profile.id,prompt))
        val reason=NpuRuntime.unavailable(context)
        require(reason==null){reason?:"Runtime absent"}
        val connected=CountDownLatch(1)
        val done=CountDownLatch(1)
        val died=CountDownLatch(1)
        val bind=AtomicReference<IBinder?>()
        val result=AtomicReference<Bundle?>()
        val error=AtomicReference<String?>()
        val death=IBinder.DeathRecipient{
            if(result.get()==null)error.compareAndSet(null,"Le processus NPU a été arrêté ou a planté. Aucun basculement automatique.")
            died.countDown();connected.countDown();done.countDown()
        }
        val callback=Messenger(Handler(Looper.getMainLooper()){m->
            when(m.what){
                RESULT->{result.set(m.data);done.countDown()}
                ERROR->{error.set(m.data.getString("error")?:"Échec NPU.");done.countDown()}
            }
            true
        })
        val connection=object:ServiceConnection {
            override fun onServiceConnected(name:ComponentName,binder:IBinder){
                bind.set(binder)
                try{binder.linkToDeath(death,0)} catch(_:RemoteException){death.binderDied()}
                connected.countDown()
            }
            override fun onServiceDisconnected(name:ComponentName){death.binderDied()}
            override fun onBindingDied(name:ComponentName){death.binderDied()}
            override fun onNullBinding(name:ComponentName){error.set("Service expérimental indisponible.");connected.countDown();done.countDown()}
        }
        val intent=Intent(context,NpuWorkerService::class.java)
        val bound=context.bindService(intent,connection,Context.BIND_AUTO_CREATE)
        require(bound){"Impossible de créer le processus NPU."}
        var dispatched=false
        var completed=false
        try{
            check(connected.await(15,TimeUnit.SECONDS)){"Connexion NPU expirée."}
            val binder=checkNotNull(bind.get()){error.get()?:"Service NPU indisponible."}
            val service=Messenger(binder)
            // Treat a thrown send as potentially dispatched, fail closed on uncertain stop.
            dispatched=true
            service.send(Message.obtain(null,RUN).apply{
                replyTo=callback
                data=Bundle().apply{putString("profile",profile.id);putString("prompt",prompt)}
            })
            if(!done.await(240,TimeUnit.SECONDS))throw IllegalStateException("Délai NPU dépassé.")
            completed=true // RESULT, ERROR after cleanup, or confirmed process death
            error.get()?.let{throw IllegalStateException(it)}
            val data=checkNotNull(result.get()){"Aucun résultat NPU."}
            return NpuReply(data.getString("text").orEmpty(),data.getLong("loadMs"),data.getLong("generationMs"))
        } finally {
            val binder=bind.get()
            if(dispatched&&!completed&&binder!=null&&binder.isBinderAlive){
                runCatching{Messenger(binder).send(Message.obtain(null,CANCEL))}
                // Until death confirmed, don't permit any other local inference.
                uncertain=!died.await(10,TimeUnit.SECONDS)
            }
            runCatching{binder?.unlinkToDeath(death,0)}
            runCatching{context.unbindService(connection)}
        }
    }
}
