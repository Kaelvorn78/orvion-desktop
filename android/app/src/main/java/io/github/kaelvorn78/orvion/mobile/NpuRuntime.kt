package io.github.kaelvorn78.orvion.mobile

import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.system.Os
import java.io.File
import java.security.MessageDigest
import java.util.Properties

/** No downloaded executables or vendor binaries are accepted by the application. */
object NpuRuntime {
    private const val ASSET = "orvion-npu-runtime.properties"
    fun soc(): String = if (Build.VERSION.SDK_INT >= 31) Build.SOC_MODEL.orEmpty() else ""
    private fun manifest(context: Context): Properties? =
        runCatching { Properties().apply { context.assets.open(ASSET).use(::load) } }.getOrNull()
    private fun libDir(context:Context) = File(context.applicationInfo.nativeLibraryDir)
    private fun expectedHash(p:Properties, name:String) = if(name==NpuPolicy.DISPATCH) NpuPolicy.DISPATCH_SHA256 else p.getProperty("sha256.$name", "")
    fun unavailable(context:Context):String? {
        val p=manifest(context)
        val complete = p != null && (NpuPolicy.qairtFiles + NpuPolicy.DISPATCH).all { name ->
            File(libDir(context),name).let{it.isFile&&it.length()>0} && expectedHash(p,name).matches(Regex("[a-f0-9]{64}"))
        }
        return NpuPolicy.unavailable(Build.SUPPORTED_64_BIT_ABIS.contains("arm64-v8a"),Build.VERSION.SDK_INT,soc(),p?.getProperty("qairt.version"),complete)
    }
    fun thermalSevere(context:Context)=(context.getSystemService(Context.POWER_SERVICE) as PowerManager).currentThermalStatus>=PowerManager.THERMAL_STATUS_SEVERE
    internal fun hash(file:File):String{
        val digest=MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered().use{src->val b=ByteArray(1024*1024);while(true){val n=src.read(b);if(n<0)break;digest.update(b,0,n)}}
        return digest.digest().joinToString(""){"%02x".format(it.toInt() and 255)}
    }
    /** Expensive check on the worker, immediately before native NPU initialization. */
    fun verifiedLibraryDir(context:Context):String{
        require(unavailable(context)==null){unavailable(context)?:"Runtime NPU indisponible"}
        val p=checkNotNull(manifest(context))
        val dir=libDir(context)
        (NpuPolicy.qairtFiles+NpuPolicy.DISPATCH).forEach { name ->
            require(hash(File(dir,name))==expectedHash(p,name)){"Intégrité de $name non vérifiée"}
        }
        // FastRPC resolves the signed/unsigned DSP library via the host runtime. Never modify
        // linker configuration system-wide; only the separate :npu process sees this value.
        Os.setenv("ADSP_LIBRARY_PATH","${dir.absolutePath};/vendor/dsp/cdsp;/vendor/lib/rfsa/adsp",true)
        return dir.absolutePath
    }
}
