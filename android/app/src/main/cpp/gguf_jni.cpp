#include <jni.h>
#include "llama.h"
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdint>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>
#include <unistd.h>
#include <sys/stat.h>

namespace {
using Clock = std::chrono::steady_clock;
long long millis(Clock::time_point start) {
    return std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now()-start).count();
}
void require(bool ok, const char *reason) { if (!ok) throw std::runtime_error(reason); }
struct Backend {
    Backend() { llama_backend_init(); }
    ~Backend() { llama_backend_free(); }
};
struct JniString {
    JNIEnv *env; jstring value; const char *ptr;
    JniString(JNIEnv *e,jstring v):env(e),value(v),ptr(v?e->GetStringUTFChars(v,nullptr):nullptr){}
    ~JniString(){if(ptr)env->ReleaseStringUTFChars(value,ptr);}
};
struct Answer { std::string text; int tokens; long long load_ms; long long generation_ms; };

Answer run_model(int fd, const std::vector<std::string>& roles, std::vector<std::string> content,
                 int requested_context, int max_tokens, int threads) {
    require(fd>=0,"Descripteur GGUF absent.");
    require(requested_context==512||requested_context==1024||requested_context==2048||requested_context==4096,
            "Contexte GGUF invalide.");
    require(max_tokens>0&&max_tokens<=512&&max_tokens<=requested_context/2,"Limite de génération invalide.");
    require(threads>=1&&threads<=4&&roles.size()==content.size()&&!roles.empty()&&roles.size()<=16,
            "Paramètres GGUF invalides.");
    size_t input_bytes=0;
    for(size_t i=0;i<roles.size();++i){
        require(roles[i]==(i%2==0?"user":"assistant")&&!content[i].empty()&&
                content[i].find('\0')==std::string::npos,"Historique GGUF invalide.");
        input_bytes+=content[i].size();
    }
    require(roles.back()=="user"&&input_bytes<=32000,"Historique GGUF trop long.");
    // The isolated worker has only the supplied read-only descriptor, not a path.
    const int file_fd=dup(fd);
    require(file_fd>=0,"Impossible de dupliquer le modèle.");
    FILE *raw=fdopen(file_fd,"rb");
    if(!raw){close(file_fd);throw std::runtime_error("Impossible d'ouvrir le modèle.");}
    std::unique_ptr<FILE,decltype(&fclose)> file(raw,fclose);
    struct stat st{};
    require(fstat(file_fd,&st)==0&&S_ISREG(st.st_mode)&&st.st_size>=24&&
            static_cast<uint64_t>(st.st_size)<=4ULL*1024*1024*1024,"Taille GGUF invalide.");
    require(fseeko(raw,0,SEEK_SET)==0,"Modèle GGUF non seekable.");
    unsigned char header[24]{};
    require(fread(header,1,sizeof(header),raw)==sizeof(header)&&
            header[0]=='G'&&header[1]=='G'&&header[2]=='U'&&header[3]=='F',"En-tête GGUF invalide.");
    require(fseeko(raw,0,SEEK_SET)==0,"Impossible de repositionner le modèle.");

    // Suppress native diagnostic logs; errors returned explicitly to the UI are enough.
    llama_log_set([](enum ggml_log_level,const char*,void*){},nullptr);
    Backend backend;
    const auto load_start=Clock::now();
    auto mp=llama_model_default_params();
    mp.n_gpu_layers=0;
    mp.load_mode=LLAMA_LOAD_MODE_MMAP;
    mp.lazy_mode=LLAMA_LAZY_MODE_OFF;
    mp.check_tensors=true;
    std::unique_ptr<llama_model,decltype(&llama_model_free)> model(
        llama_model_load_from_file_ptr(raw,mp),llama_model_free);
    require(model!=nullptr,"Modèle GGUF non pris en charge ou poids invalides.");
    require(!llama_model_has_encoder(model.get()),"Cette préversion GGUF accepte les modèles texte à décodeur seul.");
    const auto *vocab=llama_model_get_vocab(model.get());
    require(vocab!=nullptr,"Vocabulaire GGUF absent.");
    const int training=llama_model_n_ctx_train(model.get());
    const int context_tokens=std::min(requested_context,training);
    require(context_tokens>=max_tokens+16,"Contexte natif insuffisant.");
    auto cp=llama_context_default_params();
    cp.n_ctx=context_tokens;
    cp.n_batch=std::min(256,context_tokens);
    cp.n_ubatch=std::min(128,context_tokens);
    cp.n_threads=threads;
    cp.n_threads_batch=threads;
    std::unique_ptr<llama_context,decltype(&llama_free)> ctx(llama_init_from_model(model.get(),cp),llama_free);
    require(ctx!=nullptr,"Mémoire insuffisante ou contexte GGUF non pris en charge.");
    const auto load_ms=millis(load_start);

    // Embedded chat template, not an arbitrary template downloaded independently.
    const char *tmpl=llama_model_chat_template(model.get(),nullptr);
    require(tmpl!=nullptr&&*tmpl,"Le modèle ne fournit pas de modèle de conversation textuel.");
    // First user instruction avoids inserting an unsupported system-role into some templates.
    content.front()="Tu es Orvion, assistant local. Réponds clairement en français.\n\n"+content.front();
    std::vector<llama_chat_message> chat;
    for(size_t i=0;i<roles.size();++i)chat.push_back({roles[i].c_str(),content[i].c_str()});
    std::vector<char> rendered(4096);
    int needed=llama_chat_apply_template(tmpl,chat.data(),chat.size(),true,rendered.data(),rendered.size());
    require(needed>=0&&needed<=65536,"Gabarit de dialogue GGUF non pris en charge ou trop long.");
    if(needed>=static_cast<int>(rendered.size())){
        rendered.resize(static_cast<size_t>(needed)+1);
        needed=llama_chat_apply_template(tmpl,chat.data(),chat.size(),true,rendered.data(),rendered.size());
        require(needed>=0&&needed<static_cast<int>(rendered.size()),"Erreur de gabarit GGUF.");
    }
    // llama.cpp returns negative required token capacity when initial buffer is too small.
    std::vector<llama_token> prompt(static_cast<size_t>(context_tokens));
    const int count=llama_tokenize(vocab,rendered.data(),needed,prompt.data(),prompt.size(),true,true);
    require(count>0&&count+max_tokens<=static_cast<int>(llama_n_ctx(ctx.get())),
            "Historique trop long pour ce contexte. Réduis le contexte du dialogue ou commence une nouvelle conversation.");
    prompt.resize(count);

    const auto gen_start=Clock::now();
    std::unique_ptr<llama_batch_ext,decltype(&llama_batch_ext_free)> batch(
        llama_batch_ext_init(ctx.get()),llama_batch_ext_free);
    require(batch!=nullptr,"Impossible de préparer le lot GGUF.");
    // Explicit sequence positions and output logits; see upstream simple example.
    auto decode_batch=[&](const llama_token *tokens,int n,int pos0){
        llama_batch_ext_clear(batch.get());
        for(int i=0;i<n;++i){
            const int index=llama_batch_ext_add_token(batch.get(),0,tokens[i]);
            const llama_pos pos=pos0+i;
            require(index>=0&&llama_batch_ext_set_pos(batch.get(),index,&pos),"Lot GGUF invalide.");
        }
        require(llama_batch_ext_set_output_logits(batch.get(),n-1,true),"Logits GGUF indisponibles.");
        require(llama_process(ctx.get(),LLAMA_PROCESS_TYPE_DECODE,batch.get())==0,"Échec de décodage GGUF.");
    };
    for(int offset=0;offset<count;){
        int n=std::min(static_cast<int>(cp.n_batch),count-offset);
        decode_batch(prompt.data()+offset,n,offset);
        offset+=n;
    }
    auto sp=llama_sampler_chain_default_params();
    std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> sampler(llama_sampler_chain_init(sp),llama_sampler_free);
    require(sampler!=nullptr,"Échantillonneur GGUF indisponible.");
    llama_sampler_chain_add(sampler.get(),llama_sampler_init_top_k(40));
    llama_sampler_chain_add(sampler.get(),llama_sampler_init_top_p(0.9f,1));
    llama_sampler_chain_add(sampler.get(),llama_sampler_init_temp(0.7f));
    llama_sampler_chain_add(sampler.get(),llama_sampler_init_dist(LLAMA_DEFAULT_SEED));

    std::string output;
    int generated=0;
    for(;generated<max_tokens;){
        llama_token token=llama_sampler_sample(sampler.get(),ctx.get(),-1);
        if(llama_vocab_is_eog(vocab,token))break;
        std::vector<char> piece(256);
        int n=llama_token_to_piece(vocab,token,piece.data(),piece.size(),0,false);
        if(n<0){require(n>=-65536,"Jeton GGUF trop volumineux.");piece.resize(-n);
            n=llama_token_to_piece(vocab,token,piece.data(),piece.size(),0,false);}
        require(n>=0&&n<=static_cast<int>(piece.size()),"Jeton GGUF invalide.");
        require(output.size()+static_cast<size_t>(n)<=131072,"Réponse GGUF trop volumineuse.");
        output.append(piece.data(),static_cast<size_t>(n));
        ++generated;
        if(generated>=max_tokens)break;
        decode_batch(&token,1,count+generated-1);
    }
    require(!output.empty(),"Le modèle a terminé sans texte.");
    return {std::move(output),generated,load_ms,millis(gen_start)};
}
}

extern "C" JNIEXPORT jobject JNICALL
Java_io_github_kaelvorn78_orvion_mobile_NativeGguf_infer(
    JNIEnv *env,jobject,jint fd,jobjectArray role_array,jobjectArray text_array,jint ctx,jint max,jint threads) {
    try {
        require(role_array&&text_array,"Historique GGUF absent.");
        const jsize count=env->GetArrayLength(role_array);
        require(count>0&&count<=16&&count==env->GetArrayLength(text_array),"Historique GGUF invalide.");
        std::vector<std::string> roles, texts;
        size_t bytes=0;
        for(jsize i=0;i<count;++i){
            auto role=static_cast<jstring>(env->GetObjectArrayElement(role_array,i));
            { JniString r(env,role);require(r.ptr,"Rôle GGUF invalide.");roles.emplace_back(r.ptr); }
            env->DeleteLocalRef(role);
            auto text=static_cast<jbyteArray>(env->GetObjectArrayElement(text_array,i));
            require(text,"Texte GGUF absent.");
            const jsize len=env->GetArrayLength(text);
            bytes+=len;
            require(bytes<=32000,"Historique GGUF trop long.");
            std::string value(static_cast<size_t>(len),'\0');
            if(len>0)env->GetByteArrayRegion(text,0,len,reinterpret_cast<jbyte*>(value.data()));
            env->DeleteLocalRef(text);
            require(!env->ExceptionCheck(),"Transfert texte GGUF invalide.");
            texts.emplace_back(std::move(value));
        }
        const auto answer=run_model(fd,roles,std::move(texts),ctx,max,threads);
        auto result=env->NewByteArray(static_cast<jsize>(answer.text.size()));
        require(result,"Réponse GGUF trop volumineuse.");
        env->SetByteArrayRegion(result,0,static_cast<jsize>(answer.text.size()),reinterpret_cast<const jbyte*>(answer.text.data()));
        require(!env->ExceptionCheck(),"Échec de transfert GGUF.");
        auto cls=env->FindClass("io/github/kaelvorn78/orvion/mobile/NativeGgufReply");
        require(cls,"Classe de résultat GGUF absente.");
        auto ctor=env->GetMethodID(cls,"<init>","([BIJJ)V");
        require(ctor,"Constructeur de résultat GGUF absent.");
        return env->NewObject(cls,ctor,result,static_cast<jint>(answer.tokens),
                              static_cast<jlong>(answer.load_ms),static_cast<jlong>(answer.generation_ms));
    } catch (const std::exception& e) {
        if(!env->ExceptionCheck())env->ThrowNew(env->FindClass("java/lang/IllegalStateException"),e.what());
        return nullptr;
    } catch (...) {
        if(!env->ExceptionCheck())env->ThrowNew(env->FindClass("java/lang/IllegalStateException"),"Erreur native GGUF.");
        return nullptr;
    }
}
