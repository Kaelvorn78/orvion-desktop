package io.github.kaelvorn78.orvion.mobile
import java.net.URI
object PrivateEndpoint {
    fun normalize(input:String):String {
        val u=URI(input.trim())
        require(u.scheme=="https"||u.scheme=="http"){"Adresse HTTP ou HTTPS requise."}
        require(u.host!=null&&u.userInfo==null&&u.query==null&&u.fragment==null){"Adresse invalide."}
        require(u.port==-1||u.port in 1..65535){"Port invalide."}
        if(u.scheme=="http")require(isPrivate(u.host)){"HTTP limité aux IP locales/Tailscale ; sinon HTTPS."}
        val path=u.path.trimEnd('/')
        require(path.isEmpty()||path.endsWith("/v1")){"Point d’accès OpenAI compatible /v1 requis."}
        return input.trim().trimEnd('/')+if(path.isEmpty())"/v1" else ""
    }
    fun isPlainHttp(normalized:String)=URI(normalized).scheme=="http"
    fun isPrivate(host:String):Boolean {
        if(host=="[::1]"||host=="::1")return true
        val b=host.split('.').map{if(it.matches(Regex("0|[1-9][0-9]{0,2}")))it.toIntOrNull()?:-1 else -1}
        if(b.size!=4||b.any{it !in 0..255})return false
        return b[0]==127||b[0]==10||(b[0]==192&&b[1]==168)||(b[0]==172&&b[1] in 16..31)||(b[0]==100&&b[1] in 64..127)
    }
}
