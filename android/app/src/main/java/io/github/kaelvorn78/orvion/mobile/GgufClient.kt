package io.github.kaelvorn78.orvion.mobile

import android.app.ActivityManager
import android.content.*
import android.os.*
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** The UI process verifies the chosen private file and grants a read-only descriptor to an
 * isolated, permissionless worker. Native code never runs in MainActivity. */
class GgufClient(private val context:Context) {
    companion object {
        const val RUN=11;const val RESULT=12;const val ERROR=13;const val CANCEL=14
        private val active=AtomicReference<Run?>()
        private val uncertain=AtomicBoolean(false)
        fun available(context:Context)=Build.SUPPORTED_64_BIT_ABIS.contains("arm64-v8a")&&
            File(context.applicationInfo.nativeLibraryDir,"liborvion_gguf.so").isFile
    }
    private class Run {
        val cancelled=AtomicBoolean(false)
        val service=AtomicReference<Messenger?>()
        fun check(){check(!cancelled.get()){ "Inférence GGUF annulée." }}
        fun stop(){cancelled.set(true);runCatching{service.get()?.send(Message.obtain(null,CANCEL))}}
    }
    fun ensureNoOutstanding(){
        check(!uncertain.get()&&active.get()==null){"Arrêt GGUF non confirmé ou inférence en cours : termine Orvion puis relance-le."}
    }
    private val cancellation=AtomicBoolean(false)
    fun prepare(){ensureNoOutstanding();cancellation.set(false)}
    fun cancel(){cancellation.set(true);active.get()?.stop()}
    private fun resources():DeviceResources{
        val am=context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi=ActivityManager.MemoryInfo();am.getMemoryInfo(mi)
        return DeviceResources(mi.totalMem,mi.availMem,context.filesDir.usableSpace,
            Build.SUPPORTED_64_BIT_ABIS.contains("arm64-v8a"),am.isLowRamDevice,NpuRuntime.thermalSevere(context))
    }
    private fun verify(pfd:ParcelFileDescriptor,sha:String,bytes:Long,run:Run){
        val digest=MessageDigest.getInstance("SHA-256")
        var read=0L
        val header=ByteArray(24)
        ParcelFileDescriptor.AutoCloseInputStream(ParcelFileDescriptor.dup(pfd.fileDescriptor)).use{src->
            val buf=ByteArray(1024*1024)
            while(true){
                run.check()
                check(!NpuRuntime.thermalSevere(context)){"Téléphone trop chaud."}
                val n=src.read(buf)
                if(n<0)break
                if(read<24)System.arraycopy(buf,0,header,read.toInt(),minOf(n,(24-read).toInt()))
                read+=n
                require(read<=bytes){"Taille GGUF modifiée."}
                digest.update(buf,0,n)
            }
        }
        require(read==bytes&&GgufPolicy.validHeader(header)){"En-tête GGUF ou taille invalide."}
        val actual=digest.digest().joinToString(""){"%02x".format(it.toInt()and 255)}
        require(actual==sha){"SHA-256 GGUF non conforme."}
        Os.lseek(pfd.fileDescriptor,0,OsConstants.SEEK_SET)
    }
    fun infer(file:File,sha256:String,history:List<Turn>,contextTokens:Int=2048,maxTokens:Int=384):Reply{
        check(Looper.myLooper()!=Looper.getMainLooper()){"GGUF doit tourner hors UI."}
        ensureNoOutstanding()
        check(!cancellation.get()){"Inférence GGUF annulée."}
        require(available(context)){"Moteur GGUF natif absent."}
        require(GgufPolicy.validSha(sha256)&&GgufPolicy.validRequest(history,contextTokens,maxTokens)){"Requête GGUF invalide ou trop longue."}
        val dir=File(context.filesDir,"gguf").canonicalFile
        val expected=File(dir,"$sha256.gguf").canonicalFile
        require(dir.parentFile==context.filesDir.canonicalFile&&expected.parentFile==dir&&file.canonicalFile==expected&&expected.isFile){"Fichier GGUF privé non reconnu."}
        val started=SystemClock.elapsedRealtime()
        val run=Run()
        check(active.compareAndSet(null,run)){"GGUF déjà occupé."}
        if(cancellation.get())run.stop()
        try{
            run.check()
            ParcelFileDescriptor.open(expected,ParcelFileDescriptor.MODE_READ_ONLY).use{pfd->
                val bytes=pfd.statSize
                GgufPolicy.fit(bytes,contextTokens,resources())?.let{error(it)}
                verify(pfd,sha256,bytes,run)
                GgufPolicy.fit(bytes,contextTokens,resources())?.let{error(it)}
                run.check()
                return dispatch(pfd,bytes,history,contextTokens,maxTokens,run).copy(elapsedMs=SystemClock.elapsedRealtime()-started)
            }
        }finally{active.compareAndSet(run,null)}
    }
    private fun dispatch(fd:ParcelFileDescriptor,bytes:Long,history:List<Turn>,ctx:Int,max:Int,run:Run):Reply{
        val connected=CountDownLatch(1)
        val done=CountDownLatch(1)
        val died=CountDownLatch(1)
        val binderRef=AtomicReference<IBinder?>()
        val result=AtomicReference<Bundle?>()
        val error=AtomicReference<String?>()
        val death=IBinder.DeathRecipient{
            if(result.get()==null)error.compareAndSet(null,"Le processus GGUF a été arrêté ou a planté. Aucun basculement automatique.")
            died.countDown();connected.countDown();done.countDown()
        }
        val callback=Messenger(Handler(Looper.getMainLooper()){m->
            when(m.what){
                RESULT->{if(!run.cancelled.get())result.set(m.data);done.countDown()}
                ERROR->{error.compareAndSet(null,m.data.getString("error")?:"Échec GGUF.");done.countDown()}
            };true
        })
        val connection=object:ServiceConnection{
            override fun onServiceConnected(name:ComponentName,binder:IBinder){
                binderRef.set(binder)
                try{binder.linkToDeath(death,0)}catch(_:RemoteException){death.binderDied()}
                connected.countDown()
            }
            override fun onServiceDisconnected(name:ComponentName){death.binderDied()}
            override fun onBindingDied(name:ComponentName){death.binderDied()}
            override fun onNullBinding(name:ComponentName){error.set("Service GGUF indisponible.");connected.countDown();done.countDown()}
        }
        val bound=context.bindService(Intent(context,GgufWorkerService::class.java),connection,Context.BIND_AUTO_CREATE)
        require(bound){"Impossible de créer le processus GGUF isolé."}
        var dispatched=false
        var completed=false
        try{
            check(connected.await(15,TimeUnit.SECONDS)){"Connexion GGUF expirée."}
            run.check()
            val binder=checkNotNull(binderRef.get()){error.get()?:"Service GGUF indisponible."}
            val service=Messenger(binder)
            run.service.set(service)
            run.check()
            dispatched=true
            service.send(Message.obtain(null,RUN).apply{
                replyTo=callback
                data=Bundle().apply{
                    putParcelable("fd",fd);putLong("bytes",bytes)
                    putStringArrayList("roles",ArrayList(history.map{it.role}))
                    putStringArrayList("texts",ArrayList(history.map{it.content}))
                    putInt("ctx",ctx);putInt("max",max)
                    putInt("threads",Runtime.getRuntime().availableProcessors().coerceIn(1,4))
                }
            })
            val deadline=SystemClock.elapsedRealtime()+240000
            while(!done.await(1,TimeUnit.SECONDS)){
                run.check()
                check(!NpuRuntime.thermalSevere(context)){"Téléphone trop chaud : arrêt GGUF."}
                check(SystemClock.elapsedRealtime()<deadline){"Délai GGUF dépassé."}
            }
            run.check()
            completed=true // worker sends result/error only after native cleanup, or confirmed Binder death
            error.get()?.let{throw IllegalStateException(it)}
            val data=checkNotNull(result.get()){"Aucun résultat GGUF."}
            return Reply(data.getString("text").orEmpty(),data.getLong("generationMs"),data.getInt("tokens"))
        }finally{
            val binder=binderRef.get()
            if(dispatched&&!completed&&binder!=null&&binder.isBinderAlive){
                run.stop()
                uncertain.set(!runCatching{died.await(10,TimeUnit.SECONDS)}.getOrDefault(false))
            }
            runCatching{binder?.unlinkToDeath(death,0)}
            runCatching{context.unbindService(connection)}
            run.service.set(null)
        }
    }
}
