package io.github.kaelvorn78.orvion.mobile
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.io.ByteArrayOutputStream
data class Turn(val role:String,val content:String)
data class Reply(val text:String,val elapsedMs:Long,val tokens:Int?=null)
class RemoteClient(endpoint:String){
    private val base=PrivateEndpoint.normalize(endpoint)
    private fun request(path:String,body:JSONObject?=null):JSONObject {
        val c=URL(base+path).openConnection() as HttpURLConnection
        c.instanceFollowRedirects=false;c.connectTimeout=12000;c.readTimeout=180000;c.setRequestProperty("Accept","application/json")
        try {
            if(body!=null){c.requestMethod="POST";c.setRequestProperty("Content-Type","application/json");c.doOutput=true;c.outputStream.use{it.write(body.toString().toByteArray(Charsets.UTF_8))}}
            require(c.responseCode in 200..299){"Serveur HTTP ${c.responseCode}."}
            val out=ByteArrayOutputStream()
            c.inputStream.use{stream->val b=ByteArray(8192);while(true){val n=stream.read(b);if(n<0)break;require(out.size()+n<=1024*1024){"Réponse trop volumineuse."};out.write(b,0,n)}}
            return JSONObject(out.toString("UTF-8"))
        }finally{c.disconnect()}
    }
    fun models():List<String>{val a=request("/models").getJSONArray("data");return (0 until minOf(a.length(),300)).mapNotNull{a.optJSONObject(it)?.optString("id")?.takeIf(String::isNotBlank)}}
    fun chat(model:String,turns:List<Turn>):Reply{
        val messages=JSONArray().put(JSONObject().put("role","system").put("content","Tu es Orvion. Réponds clairement en français."))
        turns.takeLast(16).forEach{messages.put(JSONObject().put("role",it.role).put("content",it.content))}
        val start=System.nanoTime()
        val r=request("/chat/completions",JSONObject().put("model",model).put("messages",messages).put("stream",false).put("max_tokens",512))
        val answer=r.getJSONArray("choices").getJSONObject(0).getJSONObject("message").getString("content")
        return Reply(answer,(System.nanoTime()-start)/1000000,r.optJSONObject("usage")?.optInt("completion_tokens",-1)?.takeIf{it>=0})
    }
}
