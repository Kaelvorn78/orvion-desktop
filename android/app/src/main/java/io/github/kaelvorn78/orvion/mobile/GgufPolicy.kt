package io.github.kaelvorn78.orvion.mobile

import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Bounded preview policy; RAM is an estimate, never a measured performance guarantee. */
object GgufPolicy {
    const val MAX_FILE_BYTES=4L*1024*1024*1024
    const val MIN_FILE_BYTES=24L
    const val MAX_HISTORY_BYTES=32000
    const val MAX_HISTORY_TURNS=16
    val contexts=setOf(512,1024,2048,4096)
    private val digest=Regex("[a-f0-9]{64}")
    fun validSha(sha:String)=digest.matches(sha)
    fun validSize(bytes:Long)=bytes in MIN_FILE_BYTES..MAX_FILE_BYTES
    fun requiredRam(bytes:Long,contextTokens:Int):Long {
        require(validSize(bytes)&&contextTokens in contexts)
        return (bytes*135+99)/100+GIB+contextTokens*262144L
    }
    fun fit(bytes:Long,contextTokens:Int,resources:DeviceResources):String?=when {
        !validSize(bytes) -> "GGUF : taille hors limite de 4 Gio."
        contextTokens !in contexts -> "Contexte GGUF non autorisé."
        !resources.arm64 -> "ARM64 requis pour GGUF."
        resources.thermalSevere -> "Téléphone trop chaud."
        resources.lowRam && requiredRam(bytes,contextTokens)>2.7*GIB -> "Mode mémoire faible."
        resources.budget<requiredRam(bytes,contextTokens) -> "Marge mémoire insuffisante pour GGUF."
        else -> null
    }
    fun validRequest(history:List<Turn>,contextTokens:Int,maxTokens:Int):Boolean {
        if(contextTokens !in contexts||maxTokens !in 1..minOf(512,contextTokens/2))return false
        if(history.isEmpty()||history.size>MAX_HISTORY_TURNS||history.last().role!="user")return false
        var bytes=0L
        for((i,turn) in history.withIndex()){
            if(turn.role!=(if(i%2==0)"user" else "assistant")||turn.content.isBlank()||'\u0000' in turn.content)return false
            bytes+=turn.content.toByteArray(Charsets.UTF_8).size
            if(bytes>MAX_HISTORY_BYTES)return false
        }
        return true
    }
    /** Initial conservative filter only. The native parser still has to validate the full file. */
    fun validHeader(header:ByteArray):Boolean {
        if(header.size<24||!header.copyOfRange(0,4).contentEquals(byteArrayOf(71,71,85,70)))return false
        val b=ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN)
        val version=b.getInt(4)
        val tensors=b.getLong(8)
        val metadata=b.getLong(16)
        return version in 2..3 && tensors in 1..100000 && metadata in 1..100000
    }
}
