package io.github.kaelvorn78.orvion.mobile

import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.OpenableColumns
import org.json.JSONArray
import android.view.View
import android.view.WindowInsets
import android.widget.*
import android.text.InputType
import java.io.File
import java.util.concurrent.Executors
import java.util.Locale

class MainActivity:Activity(){
    private val worker=Executors.newSingleThreadExecutor()
    private lateinit var local:LocalEngine
    private lateinit var npuClient:NpuClient
    private lateinit var store:ModelStore
    private lateinit var discovery:ModelDiscovery
    private lateinit var discoveryStatus:TextView
    private lateinit var deployCancelButton:Button
    private var deployToken:DeployToken?=null
    private var discovered=emptyList<FoundModel>()
    private lateinit var root:LinearLayout
    private lateinit var hardware:TextView
    private lateinit var status:TextView
    private lateinit var profilesSpinner:Spinner
    private lateinit var modelInfo:TextView
    private lateinit var localPanel:LinearLayout
    private lateinit var remotePanel:LinearLayout
    private lateinit var endpoint:EditText
    private lateinit var remoteSpinner:Spinner
    private lateinit var transcript:TextView
    private lateinit var question:EditText
    private lateinit var goalSpinner:Spinner
    private lateinit var gpuToggle:CheckBox
    private lateinit var voice:VoiceConversation
    private lateinit var dictateButton:Button
    private lateinit var replayButton:Button
    private lateinit var stopVoiceButton:Button
    private lateinit var readReplies:CheckBox
    private lateinit var voiceStatus:TextView
    private val controls=mutableListOf<View>()
    private var profiles=emptyList<ModelProfile>()
    private var remoteModels=emptyList<String>()
    private var remote=false
    private var confirmedEndpoint=""
    private var goal=Goal.BALANCED
    private var gpu=false
    private var npuOptIn=false
    private var importing:ModelProfile?=null
    private var selectedId:String?=null
    private var busy=false
    @Volatile private var disposed=false
    private val turns=mutableListOf<Turn>()
    private val fg=Color.rgb(241,245,249)
    private val muted=Color.rgb(148,163,184)
    private val accent=Color.rgb(45,212,191)
    private val prefs by lazy{getSharedPreferences("orvion",MODE_PRIVATE)}

    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        local=LocalEngine(File(cacheDir,"models"));store=ModelStore(File(filesDir,"models"))
        npuClient=NpuClient(applicationContext);discovery=ModelDiscovery(applicationContext)
        goal=runCatching{Goal.valueOf(prefs.getString("goal",Goal.BALANCED.name)!!)}.getOrDefault(Goal.BALANCED)
        selectedId=prefs.getString("profile",null)
        createScreen()
        voice=VoiceConversation(this,{busy},{voiceStatus.text=it},{recognized->
            val combined=VoicePolicy.insertTranscript(question.text.toString(),recognized)
            if(combined==null)false else{
                question.setText(combined);question.setSelection(question.text.length);true
            }
        },{refreshVoiceControls()})
        refreshVoiceControls()
        renderProfiles()
        setStatus("Mode local : aucune donnée de chat envoyée au réseau.")
        discovered=discovery.cached()
        updateDiscovery("Cache indicatif, aucune empreinte vérifiée.")
        if(discovery.roots().isNotEmpty())scanAuthorized(false)
    }
    private fun dp(v:Int)=(v*resources.displayMetrics.density).toInt()
    private fun column()=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL}
    private fun label(s:String,size:Float=14f,color:Int=fg)=TextView(this).apply{text=s;textSize=size;setTextColor(color);setPadding(0,dp(5),0,dp(5))}
    private fun button(s:String,onClick:()->Unit)=Button(this).apply{text=s;isAllCaps=false;setOnClickListener{if(!busy)onClick()};controls.add(this)}
    private fun adapter(items:List<String>)=ArrayAdapter(this,android.R.layout.simple_spinner_dropdown_item,items)
    private fun createScreen(){
        // Target SDK 35 enforces edge-to-edge; respect bars and keyboard insets.
        val scroll=ScrollView(this).apply{isFillViewport=true}
        root=column().apply{setBackgroundColor(Color.rgb(17,24,39));setPadding(dp(16),dp(12),dp(16),dp(12))}
        if(Build.VERSION.SDK_INT>=30)scroll.setOnApplyWindowInsetsListener{v,i->
            val bars=i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val ime=i.getInsets(WindowInsets.Type.ime())
            v.setPadding(bars.left,bars.top,bars.right,maxOf(bars.bottom,ime.bottom));i
        }
        scroll.addView(root);setContentView(scroll)
        root.addView(label("ORVION  •  NPU EXPÉRIMENTAL",28f,accent));root.addView(label("Assistant IA · modèles adaptatifs Android",14f,muted))
        hardware=label("",13f,muted);root.addView(hardware)
        val modes=LinearLayout(this)
        modes.addView(button("Sur ce téléphone"){chooseMode(false)},LinearLayout.LayoutParams(0,-2,1f))
        modes.addView(button("Mac / PC privé"){chooseMode(true)},LinearLayout.LayoutParams(0,-2,1f))
        root.addView(modes)
        localPanel=column();root.addView(localPanel)
        localPanel.addView(label("Priorité du catalogue"));goalSpinner=Spinner(this).apply{adapter=this@MainActivity.adapter(Goal.entries.map{it.label});setSelection(goal.ordinal)}
        controls.add(goalSpinner);localPanel.addView(goalSpinner)
        goalSpinner.onItemSelectedListener=object:android.widget.AdapterView.OnItemSelectedListener{
            override fun onItemSelected(parent:AdapterView<*>?,view:View?,position:Int,id:Long){if(::profilesSpinner.isInitialized&&!busy){goal=Goal.entries[position];prefs.edit().putString("goal",goal.name).apply();renderProfiles()}}
            override fun onNothingSelected(parent:AdapterView<*>?){}
        }
        gpuToggle=CheckBox(this).apply{text="Variantes GPU expérimentales";setTextColor(muted);setOnCheckedChangeListener{_,checked->gpu=checked;renderProfiles()}}
        controls.add(gpuToggle);localPanel.addView(gpuToggle)
        val npuToggle=CheckBox(this).apply{
            text="Afficher le profil Qualcomm NPU expérimental"
            setTextColor(muted)
            setOnCheckedChangeListener{_,checked->npuOptIn=checked;renderProfiles()}
        }
        controls.add(npuToggle);localPanel.addView(npuToggle)
        localPanel.addView(button("Diagnostic NPU"){
            val unavailable=NpuRuntime.unavailable(this)
            AlertDialog.Builder(this).setTitle("NPU Qualcomm — diagnostic")
                .setMessage("SoC : ${NpuRuntime.soc().ifBlank{"non détecté"}}\n"+(unavailable?:"Bibliothèques présentes : intégrité et inférence restent à valider lors de l’essai séparé.")+"\nAucune preuve d’accélération matérielle tant que les traces de délégation ne sont pas examinées.")
                .setPositiveButton("Fermer",null).show()
        })
        localPanel.addView(button("Réévaluer les ressources"){renderProfiles()})
        profilesSpinner=Spinner(this);controls.add(profilesSpinner);localPanel.addView(profilesSpinner)
        modelInfo=label("",13f,muted);localPanel.addView(modelInfo)
        profilesSpinner.onItemSelectedListener=object:AdapterView.OnItemSelectedListener{
            override fun onItemSelected(parent:AdapterView<*>?,view:View?,position:Int,id:Long){
                val p=profiles.getOrNull(position)?:return
                val old=selectedId
                selectedId=p.id
                if(old!=null&&old!=p.id){clearSession();setStatus("Modèle changé ; conversation réinitialisée.")}
                if(p.backend!=Compute.NPU)prefs.edit().putString("profile",p.id).apply();showProfile()
            }
            override fun onNothingSelected(parent:AdapterView<*>?){}
        }
        val modelActions=LinearLayout(this)
        modelActions.addView(button("Source"){val p=selected()?:return@button;startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(p.source)))},LinearLayout.LayoutParams(0,-2,1f))
        modelActions.addView(button("Importer"){chooseFile()},LinearLayout.LayoutParams(0,-2,1f))
        modelActions.addView(button("Supprimer"){removeModel()},LinearLayout.LayoutParams(0,-2,1f))
        localPanel.addView(modelActions)
        localPanel.addView(button("Importer un modèle déjà téléchargé"){chooseExistingFile()})
        localPanel.addView(label("Recherche et déploiement des modèles",16f,accent))
        localPanel.addView(button("Autoriser un dossier local (lecture seule)"){chooseModelFolder()})
        localPanel.addView(button("Rechercher dans les dossiers autorisés"){scanAuthorized(true)})
        localPanel.addView(button("Sélectionner plusieurs fichiers locaux"){chooseMultipleFiles()})
        localPanel.addView(button("Afficher les fichiers détectés"){showDiscovered()})
        localPanel.addView(button("Oublier les dossiers autorisés"){forgetFolders()})
        localPanel.addView(button("Télécharger et installer le modèle choisi"){offerDownload()})
        discoveryStatus=label("",13f,muted);localPanel.addView(discoveryStatus)
        deployCancelButton=Button(this).apply{text="Annuler l’opération de déploiement";isAllCaps=false;isEnabled=false
            setOnClickListener{deployToken?.cancel();setStatus("Annulation demandée ; attente de fin de lecture…")}}
        localPanel.addView(deployCancelButton)
        localPanel.addView(label("Recherche limitée aux dossiers autorisés ; aucun poids lu avant sélection. Android peut refuser la racine Téléchargements : choisis un sous-dossier ou plusieurs fichiers.",13f,muted))
        localPanel.addView(label("Fichier local accessible .litertlm : identification par taille + SHA-256, aucune re-télécharge. Une copie privée seulement si absente.",13f,muted))
        localPanel.addView(button("Mesurer ce modèle (prompt commun)"){runBenchmark()})
        remotePanel=column().apply{visibility=View.GONE};root.addView(remotePanel)
        remotePanel.addView(label("Réutilise les modèles déjà installés sur ton Mac ou PC via son serveur privé compatible /v1. Aucun poids téléchargé sur Android. Seul le texte envoyé volontairement quitte le téléphone.",14f,muted))
        endpoint=EditText(this).apply{hint="http://100.x.x.x:11434/v1 ou https://…/v1";inputType=InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI;setSingleLine();setText(prefs.getString("last_remote_endpoint",""))}
        controls.add(endpoint);remotePanel.addView(endpoint)
        remotePanel.addView(button("Connecter et lister les modèles installés"){probeRemote()})
        remotePanel.addView(label("Adresse mémorisée après une connexion réussie ; aucune connexion au démarrage.",13f,muted))
        remotePanel.addView(button("Choisir un serveur privé déjà vérifié"){chooseSavedServer()})
        remotePanel.addView(button("Oublier ce serveur (déconnexion)"){forgetRemote()})
        remoteSpinner=Spinner(this);controls.add(remoteSpinner);remotePanel.addView(remoteSpinner)
        remoteSpinner.onItemSelectedListener=object:AdapterView.OnItemSelectedListener{
            override fun onItemSelected(parent:AdapterView<*>?,view:View?,position:Int,id:Long){
                if(turns.isNotEmpty()){resetDisplay();setStatus("Modèle distant changé ; conversation réinitialisée.")}
                val chosen=remoteModels.getOrNull(position)
                if(confirmedEndpoint.isNotEmpty()&&chosen!=null&&
                    runCatching{PrivateEndpoint.normalize(endpoint.text.toString())}.getOrNull()==confirmedEndpoint){
                    prefs.edit().putString("last_remote_endpoint",confirmedEndpoint).putString("last_remote_model",chosen).apply()
                }
            }
            override fun onNothingSelected(parent:AdapterView<*>?){}
        }
        status=label("",14f,accent);root.addView(status)
        root.addView(button("Nouvelle conversation"){clearSession();setStatus("Conversation réinitialisée.")})
        transcript=label("Bienvenue dans Orvion.",16f).apply{setTextIsSelectable(true)}
        root.addView(ScrollView(this).apply{addView(transcript);isFillViewport=true},LinearLayout.LayoutParams(-1,dp(220)))
        question=EditText(this).apply{hint="Ta question…";minLines=2;maxLines=5;inputType=InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE}
        root.addView(question);root.addView(button("Envoyer"){sendQuestion()})
        root.addView(label("Conversation audio (locale)",16f,accent))
        root.addView(label("Dicte un tour, corrige puis envoie. Aucune écoute en arrière-plan.",13f,muted))
        val voiceRow=LinearLayout(this)
        dictateButton=Button(this).apply{text="Dicter";isAllCaps=false;setOnClickListener{voice.dictate()}}
        stopVoiceButton=Button(this).apply{text="Arrêter audio";isAllCaps=false;setOnClickListener{voice.stop()}}
        replayButton=Button(this).apply{text="Relire";isAllCaps=false;setOnClickListener{voice.replay()}}
        for(b in listOf(dictateButton,stopVoiceButton,replayButton))
            voiceRow.addView(b,LinearLayout.LayoutParams(0,-2,1f))
        root.addView(voiceRow)
        readReplies=CheckBox(this).apply{
            text="Lire les réponses à voix haute (français hors ligne)";setTextColor(fg)
            setOnCheckedChangeListener{_,checked->if(::voice.isInitialized)voice.setReadReplies(checked)}
        }
        root.addView(readReplies)
        voiceStatus=label("Voix sur demande. Aucun audio envoyé au serveur.",13f,muted);root.addView(voiceStatus)
    }
    private fun refreshVoiceControls(){
        if(!::voice.isInitialized)return
        dictateButton.isEnabled=voice.canDictate
        replayButton.isEnabled=voice.canReplay
        stopVoiceButton.isEnabled=voice.canStop
        readReplies.isEnabled=voice.canToggleRead
    }
    private fun resourcesNow():DeviceResources{
        val am=getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi=ActivityManager.MemoryInfo();am.getMemoryInfo(mi)
        val tm=(getSystemService(Context.POWER_SERVICE) as PowerManager).currentThermalStatus>=PowerManager.THERMAL_STATUS_SEVERE
        return DeviceResources(mi.totalMem,mi.availMem,filesDir.usableSpace,Build.SUPPORTED_64_BIT_ABIS.contains("arm64-v8a"),am.isLowRamDevice,tm,NpuRuntime.soc(),NpuRuntime.unavailable(this))
    }
    private fun gib(b:Long)=String.format(Locale.FRANCE,"%.1f Gio",b.toDouble()/GIB)
    private fun selected()=profiles.getOrNull(profilesSpinner.selectedItemPosition)
    private fun renderProfiles(){
        if(busy||!::profilesSpinner.isInitialized)return
        val r=resourcesNow();val installed=store.installed();val ranked=ModelCatalog.ranked(r,goal,installed,gpu,npuOptIn)
        hardware.text="${Build.MANUFACTURER} ${Build.MODEL} • RAM ${gib(r.totalRam)} • budget IA ${gib(r.budget)} • stockage libre ${gib(r.freeDisk)}"
        profiles=(ranked+ModelCatalog.profiles.filter{ModelCatalog.visible(it,gpu,npuOptIn)}).distinctBy{it.id}
        val old=selectedId
        profilesSpinner.adapter=adapter(profiles.map{p->p.name+(if(ranked.firstOrNull()?.id==p.id)" ★" else "")+(if(p.id in installed)" ✓" else "")})
        val index=profiles.indexOfFirst{it.id==old}.takeIf{it>=0}?:profiles.indexOfFirst{it.backend!=Compute.NPU}.coerceAtLeast(0)
        if(profiles.isNotEmpty()){profilesSpinner.setSelection(index);selectedId=profiles[index].id}
        if(old!=null&&old!=selectedId&&::transcript.isInitialized)clearSession()
        showProfile()
    }
    private fun showProfile(){
        if(!::modelInfo.isInitialized)return
        val p=selected()?:return
        modelInfo.text="${p.backend} · fichier ${gib(p.bytes)} · RAM estimée ${p.requiredRamGiB} Gio · contexte ${p.context}\n"+(ModelCatalog.fit(p,resourcesNow(),store.present(p))?:if(store.present(p))"Installé et compatible estimé" else "Compatible estimé, modèle à importer")
    }
    private fun chooseFile(){
        val p=selected()?:return
        val reason=ModelCatalog.fit(p,resourcesNow(),false)
        if(reason!=null){setStatus(reason);return}
        if(store.present(p)){setStatus("Modèle déjà importé.");return}
        AlertDialog.Builder(this).setTitle("Choisir le fichier officiel").setMessage("${p.filename}\n\nUne copie vérifiée par SHA-256 sera stockée dans Orvion.")
            .setNegativeButton("Annuler",null).setPositiveButton("Choisir"){_,_->
                importing=p
                @Suppress("DEPRECATION")
                startActivityForResult(localDocumentIntent(),100)
            }.show()
    }
    private fun updateDiscovery(note:String){
        if(!::discoveryStatus.isInitialized)return
        discoveryStatus.text="${discovery.roots().size} dossier(s) autorisé(s) · ${discovered.size} fichier(s) candidat(s) · ${store.installed().size} profil(s) dans Orvion. $note"
    }
    private fun <T> runDeployment(label:String,action:(DeployToken)->T,done:(T)->Unit){
        if(busy)return
        val token=DeployToken();deployToken=token;deployCancelButton.isEnabled=true
        runTask(label,{
            try{action(token)}
            finally{runOnUiThread{if(!disposed&&deployToken===token){deployToken=null;deployCancelButton.isEnabled=false}}}
        },done)
    }
    private fun chooseModelFolder(){
        if(discovery.roots().size>=DeploymentPolicy.MAX_ROOTS){setStatus("Quatre dossiers maximum ; oublie d’abord les anciens dossiers.");return}
        AlertDialog.Builder(this).setTitle("Autoriser la recherche dans un dossier")
            .setMessage("Orvion mémorise uniquement un accès en lecture aux dossiers locaux sélectionnés. Android interdit certains dossiers (dont Android/data et parfois Téléchargements). Choisis un sous-dossier ou sélectionne les fichiers directement.")
            .setNegativeButton("Annuler",null).setPositiveButton("Choisir"){_,_->
                @Suppress("DEPRECATION")
                startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply{
                    putExtra(Intent.EXTRA_LOCAL_ONLY,true)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
                },104)
            }.show()
    }
    private fun chooseMultipleFiles(){
        @Suppress("DEPRECATION")
        startActivityForResult(localDocumentIntent().apply{putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true)},105)
    }
    private fun scanAuthorized(show:Boolean){
        if(discovery.roots().isEmpty()){setStatus("Autorise d’abord un dossier local ou sélectionne plusieurs fichiers.");return}
        runDeployment("Recherche locale des métadonnées…",{token->discovery.scan(token)}){result->
            discovered=result.entries
            val note=if(result.truncated)"Recherche limitée : choisis un dossier plus précis." else "Recherche terminée."
            val unavailable=if(result.unavailable>0)" ${result.unavailable} dossier(s) inaccessible(s)." else ""
            updateDiscovery(note+unavailable+" Fichiers non vérifiés avant sélection.")
            setStatus(note+unavailable)
            if(show)showDiscovered()
        }
    }
    private fun forgetFolders(){
        AlertDialog.Builder(this).setTitle("Retirer les autorisations de recherche ?")
            .setMessage("Les fichiers sources et les modèles déjà importés seront conservés.")
            .setNegativeButton("Annuler",null).setPositiveButton("Oublier"){_,_->
                discovery.forgetAll();discovered=emptyList();updateDiscovery("Autorisations retirées.")
            }.show()
    }
    private fun showDiscovered(){
        showCandidates(discovered,"Fichiers détectés (taille indicative)")
    }
    private fun showCandidates(entries:List<FoundModel>,title:String){
        if(entries.isEmpty()){setStatus("Aucun .litertlm de taille reconnue. Choisis un sous-dossier, ou utilise l’import direct pour les métadonnées inconnues.");return}
        val labels=entries.map{e->
            val matches=DeploymentPolicy.candidates(e.name,e.size)
            val note=if(matches.any(store::present))" · profil déjà présent (à vérifier)" else ""
            "${e.name} · ${gib(e.size?:0)} · ${matches.joinToString("/") { it.name }}$note"
        }.toTypedArray()
        val checked=BooleanArray(entries.size)
        AlertDialog.Builder(this).setTitle(title)
            .setMultiChoiceItems(labels,checked){_,which,value->checked[which]=value}
            .setNegativeButton("Annuler",null).setPositiveButton("Vérifier et importer"){_,_->
                val selectedFiles=entries.filterIndexed{i,_->checked[i]}
                if(selectedFiles.isNotEmpty())importBatch(selectedFiles)
            }.show()
    }
    private fun importBatch(entries:List<FoundModel>){
        runDeployment("Vérification et import des fichiers sélectionnés…",{token->
            var copied=0;var reused=0;val failures=mutableListOf<String>()
            for((i,e) in entries.withIndex()){
                token.check()
                try{
                    val uri=Uri.parse(e.uri)
                    require(DeploymentPolicy.localAuthority(uri.authority)){"Fichier local inaccessible."}
                    if(e.root.isNotEmpty())require(discovery.roots().any{it.toString()==e.root}){"Autorisation retirée."}
                    val result=store.importExisting(e.name,e.size,
                        open={contentResolver.openInputStream(uri)?:error("Fichier inaccessible.")},
                        beforeCopy={p->
                            token.check()
                            val reason=ModelCatalog.fit(p,resourcesNow(),false)
                            require(reason==null){reason?:"Ressources insuffisantes."}
                            npuClient.ensureNoOutstanding()
                        },onProgress={stage,pct->runOnUiThread{if(!disposed)setStatus("${i+1}/${entries.size} · ${stage.label} : $pct %")}},
                        guard=token::check)
                    if(result.reused)reused++ else copied++
                }catch(e:DeployCancelled){throw e}
                catch(t:Exception){failures.add("${e.name.take(120)} : ${(t.message?:"Erreur").take(120)}")}
            }
            Triple(copied,reused,failures)
        }){result->
            renderProfiles();updateDiscovery("Import terminé.")
            val summary="${result.first} importé(s), ${result.second} réutilisé(s) sans doublon, ${result.third.size} refusé(s)."
            setStatus(summary)
            if(result.third.isNotEmpty())AlertDialog.Builder(this).setTitle(summary)
                .setMessage(result.third.take(10).joinToString("\n")).setPositiveButton("Fermer",null).show()
        }
    }
    private fun offerDownload(){
        val p=selected()?:return
        if(!DeploymentPolicy.directDownloadAllowed(p)){
            setStatus("Pour ce modèle, consulte les conditions sur Source, puis importe manuellement.");return
        }
        val reason=ModelCatalog.fit(p,resourcesNow(),store.present(p))
        if(reason!=null){setStatus(reason);return}
        AlertDialog.Builder(this).setTitle("Télécharger ${p.name} ?")
            .setMessage("Source officielle Hugging Face LiteRT Community (licence Apache 2.0) : ${p.filename} · ${gib(p.bytes)}. Révision figée, taille et SHA-256 vérifiées. Wi-Fi recommandé. Aucun compte/token ni repli réseau. Un téléchargement incomplet sera supprimé.")
            .setNeutralButton("Source / licence"){_,_->startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(p.source)))}
            .setNegativeButton("Annuler",null).setPositiveButton("Télécharger"){_,_->
                runDeployment("Vérification du modèle et téléchargement…",{token->
                    npuClient.ensureNoOutstanding()
                    if(store.verified(p,token::check))true else {
                        val why=ModelCatalog.fit(p,resourcesNow(),false)
                        require(why==null){why?:"Ressources insuffisantes."}
                        ModelDownloader().download(p,store,token,guard={
                            val r=resourcesNow()
                            val bad=ModelCatalog.fit(p,r,true)
                            require(bad==null){bad?:"Ressources insuffisantes."}
                            require(r.freeDisk>=GIB){"Marge de stockage insuffisante."}
                        },onProgress={pct->runOnUiThread{if(!disposed)setStatus("Téléchargement + SHA-256 : $pct %")}})
                    }
                }){reused->renderProfiles();updateDiscovery("Déploiement terminé.")
                    setStatus(if(reused)"Modèle déjà vérifié : aucun téléchargement." else "Modèle téléchargé et vérifié, prêt à sélectionner.")}
            }.show()
    }
    private fun localDocumentIntent()=Intent(Intent.ACTION_OPEN_DOCUMENT).apply{
        type="*/*";addCategory(Intent.CATEGORY_OPENABLE)
        putExtra(Intent.EXTRA_LOCAL_ONLY,true)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    private fun chooseExistingFile(){
        AlertDialog.Builder(this).setTitle("Choisir un fichier déjà présent")
            .setMessage("Sélectionne dans les fichiers locaux un modèle .litertlm du catalogue. Orvion vérifie sa taille et son SHA-256, sans téléchargement. Les modèles privés d’une autre application ne sont pas accessibles sans export autorisé.")
            .setNegativeButton("Annuler",null).setPositiveButton("Choisir"){_,_->
                @Suppress("DEPRECATION")
                startActivityForResult(localDocumentIntent(),102)
            }.show()
    }
    private fun importExistingFile(uri:Uri){
        if(uri.scheme!="content"){setStatus("Fichier local inaccessible via le sélecteur Android.");return}
        runTask("Identification du modèle déjà téléchargé…",{
            val metadata=runCatching{
                contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE),null,null,null)?.use{c->
                    if(c.moveToFirst()){
                        val ni=c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        val si=c.getColumnIndex(OpenableColumns.SIZE)
                        Pair(if(ni>=0&&!c.isNull(ni))c.getString(ni) else null,
                            if(si>=0&&!c.isNull(si))c.getLong(si).takeIf{it>0} else null)
                    }else null
                }
            }.getOrNull()
            store.importExisting(metadata?.first,metadata?.second,
                open={contentResolver.openInputStream(uri)?:error("Fichier inaccessible.")},
                beforeCopy={p->
                    val reason=ModelCatalog.fit(p,resourcesNow(),false)
                    require(reason==null){reason?:"Modèle identifié, mais ressources insuffisantes."}
                    npuClient.ensureNoOutstanding()
                },
                onProgress={stage,pct->runOnUiThread{if(!disposed)setStatus("${stage.label} : $pct %")}})
        }){result->
            renderProfiles()
            val p=result.profile
            val note=if(result.reused)"Copie privée déjà vérifiée : aucun doublon créé." else "Copie privée importée et vérifiée, sans téléchargement."
            val hidden=if(p.backend==Compute.GPU&&!gpu)" Active le profil GPU volontairement."
                else if(p.backend==Compute.NPU&&!npuOptIn)" Active le profil NPU volontairement." else " Choisis ce profil dans le catalogue."
            val warning=ModelCatalog.fit(p,resourcesNow(),true)?.let{" Utilisation indisponible : $it."}.orEmpty()
            setStatus("${p.name} reconnu. $note$hidden$warning")
        }
    }
    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?){
        super.onActivityResult(requestCode,resultCode,data)
        if(requestCode==104){
            if(resultCode!=RESULT_OK){setStatus("Aucun dossier autorisé.");return}
            val uri=data?.data?:return
            runCatching{discovery.remember(uri)}.onSuccess{scanAuthorized(true)}
                .onFailure{setStatus("Dossier non autorisé : choisis un sous-dossier local ou plusieurs fichiers.")}
            return
        }
        if(requestCode==105){
            if(resultCode!=RESULT_OK)return
            val uris=data?.clipData?.let{clip->(0 until minOf(clip.itemCount,DeploymentPolicy.MAX_EXPLICIT_FILES)).map{clip.getItemAt(it).uri}}
                ?:listOfNotNull(data?.data)
            runDeployment("Vérification des métadonnées sélectionnées…",{token->discovery.explicit(uris,token)}){entries->
                setStatus("${entries.size} fichier(s) de taille reconnue sur ${uris.size} sélectionné(s).")
                showCandidates(entries,"Fichiers sélectionnés (20 maximum)")
            }
            return
        }
        if(requestCode==102){
            if(resultCode!=RESULT_OK){setStatus("Import annulé.");return}
            data?.data?.let(::importExistingFile)?:setStatus("Aucun fichier sélectionné.")
            return
        }
        if(requestCode!=100)return
        if(resultCode!=RESULT_OK){importing=null;setStatus("Import annulé.");return}
        val p=importing?:return;val uri=data?.data?:return;importing=null
        if(filesDir.usableSpace<p.bytes+GIB){setStatus("Espace disque insuffisant.");return}
        runTask("Import et vérification SHA-256…",{
            val src=contentResolver.openInputStream(uri)?:error("Fichier inaccessible.")
            store.importModel(p,src){pct->runOnUiThread{if(!disposed)setStatus("Import SHA-256 : $pct %")}}
        }){setStatus("Modèle importé et vérifié.")}
    }
    private fun removeModel(){
        val p=selected()?:return
        if(!store.present(p)){setStatus("Modèle non installé.");return}
        AlertDialog.Builder(this).setTitle("Supprimer ${p.name} ?").setMessage("La copie privée sera effacée.")
            .setNegativeButton("Annuler",null).setPositiveButton("Supprimer"){_,_->
                runTask("Suppression…",{local.close();require(store.remove(p)){"Suppression impossible."}}){resetDisplay();setStatus("Modèle supprimé.")}
            }.show()
    }
    private fun chooseMode(remoteMode:Boolean){
        if(remote!=remoteMode){remote=remoteMode;clearSession()}
        localPanel.visibility=if(remote)View.GONE else View.VISIBLE
        remotePanel.visibility=if(remote)View.VISIBLE else View.GONE
        setStatus(if(remote)"Mode distant choisi. Configure ton serveur privé." else "Mode local : aucune donnée de chat envoyée au réseau.")
    }
    private fun savedServers():List<String> = runCatching{
        val a=JSONArray(prefs.getString("saved_servers","[]"))
        (0 until minOf(a.length(),SavedServerPolicy.MAX_SERVERS)).mapNotNull{ i->
            runCatching{PrivateEndpoint.normalize(a.getString(i))}.getOrNull()
        }.distinct()
    }.getOrDefault(emptyList())
    private fun saveServers(servers:List<String>){
        prefs.edit().putString("saved_servers",JSONArray(servers).toString()).apply()
    }
    private fun chooseSavedServer(){
        val list=(savedServers()+listOfNotNull(prefs.getString("last_remote_endpoint",null))).distinct().take(SavedServerPolicy.MAX_SERVERS)
        if(list.isEmpty()){setStatus("Aucun serveur déjà vérifié. Saisis son adresse privée.");return}
        AlertDialog.Builder(this).setTitle("Serveurs déjà vérifiés")
            .setItems(list.toTypedArray()){_,which->
                confirmedEndpoint="";remoteModels=emptyList();remoteSpinner.adapter=adapter(emptyList());clearSession()
                endpoint.setText(list[which]);setStatus("Adresse sélectionnée. Clique sur Connecter et lister ; aucune requête automatique.")
            }.setNegativeButton("Annuler",null).show()
    }
    private fun forgetRemote(){
        val current=runCatching{PrivateEndpoint.normalize(endpoint.text.toString())}.getOrNull()
        saveServers(savedServers().filter{it!=current})
        confirmedEndpoint="";remoteModels=emptyList()
        prefs.edit().remove("last_remote_endpoint").remove("last_remote_model").apply()
        endpoint.text.clear();remoteSpinner.adapter=adapter(emptyList());clearSession()
        setStatus("Serveur oublié. Aucune connexion active.")
    }
    private fun probeRemote(){
        val candidate=runCatching{PrivateEndpoint.normalize(endpoint.text.toString())}.getOrElse{setStatus(it.message?:"Adresse invalide");return}
        val warning=if(PrivateEndpoint.isPlainHttp(candidate))"HTTP sans TLS : utilise uniquement ton LAN de confiance ou Tailscale." else "HTTPS protège le transport ; le serveur peut lire les messages."
        AlertDialog.Builder(this).setTitle("Connexion distante").setMessage("Le serveur $candidate recevra tes messages dans ce mode. $warning").setNegativeButton("Annuler",null)
            .setPositiveButton("Se connecter"){_,_->
                val oldEndpoint=prefs.getString("last_remote_endpoint",null)
                val oldModel=prefs.getString("last_remote_model",null)
                confirmedEndpoint="";remoteModels=emptyList();remoteSpinner.adapter=adapter(emptyList());clearSession()
                runTask("Connexion…",{RemoteClient(candidate).models()}){models->
                    val restored=RemoteReusePolicy.restoredIndex(oldEndpoint,oldModel,candidate,models)
                    confirmedEndpoint=candidate;remoteModels=models
                    saveServers(SavedServerPolicy.update(savedServers(),candidate))
                    prefs.edit().putString("last_remote_endpoint",candidate)
                        .putString("last_remote_model",models.getOrNull(restored)).apply()
                    remoteSpinner.adapter=adapter(models)
                    if(models.isNotEmpty())remoteSpinner.setSelection(restored)
                    setStatus("${models.size} modèle(s) déjà disponibles sur le serveur. Aucun poids téléchargé.")
                }
            }.show()
    }
    private fun sendQuestion(){
        val prompt=question.text.toString().trim();if(prompt.isBlank())return
        if(prompt.length>2000){setStatus("Message limité à 2000 caractères dans cette préversion.");return}
        if(remote){
            val endpointNow=runCatching{PrivateEndpoint.normalize(endpoint.text.toString())}.getOrDefault("")
            if(confirmedEndpoint.isEmpty()||endpointNow!=confirmedEndpoint){setStatus("Vérifie d’abord ce serveur.");return}
            val model=remoteModels.getOrNull(remoteSpinner.selectedItemPosition)
            if(model==null){setStatus("Choisis un modèle distant.");return}
            val audioToken=voice.beforeTurn()
            val history=turns.toList()+Turn("user",prompt);question.text.clear();append("Toi",prompt)
            runTask("Inférence distante…",{RemoteClient(endpointNow).chat(model,history)}){r->turns.add(Turn("user",prompt));turns.add(Turn("assistant",r.text));appendReply(r,audioToken)}
        }else{
            val p=selected()?:return
            if(!store.present(p)){setStatus("Importe le modèle sélectionné.");return}
            if(resourcesNow().thermalSevere){setStatus("Téléphone trop chaud. Attends son refroidissement.");return}
            if(p.backend==Compute.NPU){
                val reason=ModelCatalog.fit(p,resourcesNow(),true)
                if(!npuOptIn||reason!=null){setStatus(reason?:"Active volontairement le profil NPU.");return}
                confirmAccelerator(p){
                    val audioToken=voice.beforeTurn()
                    question.text.clear();append("Toi",prompt)
                    runTask("Essai NPU isolé (une seule question)…",{
                        local.close()
                        npuClient.infer(p,prompt)
                    }){r->append("Orvion (backend NPU demandé)",r.text)
                        setStatus("Chargement : ${r.loadMs} ms · génération : ${r.generationMs} ms. Délégation matérielle non confirmée.")
                        voice.replyReceived(audioToken,r.text)}
                }
            }else confirmAccelerator(p){
                val audioToken=voice.beforeTurn()
                question.text.clear();append("Toi",prompt)
                runTask("Inférence locale ${p.backend}…",{
                    npuClient.ensureNoOutstanding()
                    if(!local.hasModel(p)){val reason=ModelCatalog.fit(p,resourcesNow(),true);require(reason==null){reason?:"Mémoire insuffisante."}}
                    local.chat(p,store.file(p),prompt)
                }){appendReply(it,audioToken)}
            }
        }
    }
    private fun confirmAccelerator(p:ModelProfile,action:()->Unit){
        when(p.backend){
            Compute.CPU->action()
            Compute.GPU->AlertDialog.Builder(this).setTitle("GPU expérimental").setMessage("Compatibilité du pilote non garantie ; aucun basculement CPU automatique.").setNegativeButton("Annuler",null).setPositiveButton("Tester"){_,_->action()}.show()
            Compute.NPU->AlertDialog.Builder(this).setTitle("Essai Qualcomm NPU")
                .setMessage("Essai explicite dans un processus séparé : une seule question, pas de repli CPU/GPU ou réseau. Un pilote peut échouer ou provoquer un arrêt natif. Aucun gain de vitesse ou énergie n’est garanti.")
                .setNegativeButton("Annuler",null).setPositiveButton("Tester"){_,_->action()}.show()
        }
    }
    private fun runBenchmark(){
        if(remote){setStatus("Mesure locale uniquement.");return}
        val p=selected()?:return
        if(!store.present(p)){setStatus("Importe d’abord le modèle choisi.");return}
        if(resourcesNow().thermalSevere){setStatus("Téléphone trop chaud.");return}
        if(p.backend==Compute.NPU&&!npuOptIn){setStatus("Le NPU demande un choix explicite.");return}
        confirmAccelerator(p){
            resetDisplay()
            append("Prompt de mesure",NpuPolicy.BENCHMARK_PROMPT)
            runTask("Mesure séquentielle du modèle choisi…",{
                npuClient.ensureNoOutstanding()
                local.close()
                val reason=ModelCatalog.fit(p,resourcesNow(),true)
                require(reason==null){reason?:"Marge mémoire insuffisante."}
                if(p.backend==Compute.NPU){
                    val r=npuClient.infer(p,NpuPolicy.BENCHMARK_PROMPT)
                    Pair(r.text,"Backend NPU demandé · chargement ${r.loadMs} ms · génération ${r.generationMs} ms. Délégation matérielle non confirmée.")
                }else {
                    val t=System.nanoTime()
                    try{
                        val r=local.chat(p,store.file(p),NpuPolicy.BENCHMARK_PROMPT)
                        val elapsed=(System.nanoTime()-t)/1000000
                        Pair(r.text,"${p.backend} · chargement + génération ${elapsed} ms · génération ${r.elapsedMs} ms")
                    }finally{local.close()}
                }
            }){r->
                append("Résultat ${p.name}",r.first)
                append("Mesure",r.second+"; cache disque non effacé. Variantes de quantification différentes ; aucune mesure d’énergie.")
                setStatus("Mesure terminée. Choisis l’autre variante pour une comparaison séquentielle.")
            }
        }
    }
    private fun append(who:String,text:String){transcript.append("\n\n$who\n$text")}
    private fun appendReply(r:Reply,audioToken:Long?){
        append("Orvion",r.text.ifBlank{"[Réponse vide]"})
        val rate=r.tokens?.takeIf{r.elapsedMs>0}?.let{String.format(Locale.FRANCE," · %.1f tok/s (usage API)",it*1000.0/r.elapsedMs)}?:""
        setStatus("Réponse : ${r.elapsedMs/1000.0} s$rate")
        voice.replyReceived(audioToken,r.text)
    }
    private fun resetDisplay(){if(::voice.isInitialized)voice.clearConversation();turns.clear();transcript.text="Nouvelle conversation."}
    private fun clearSession(){if(::transcript.isInitialized)resetDisplay();worker.execute{local.close()}}
    private fun setStatus(s:String){if(::status.isInitialized)status.text=s}
    private fun <T> runTask(label:String,action:()->T,done:(T)->Unit){
        if(busy)return;busy=true;controls.forEach{it.isEnabled=false};refreshVoiceControls();setStatus(label)
        worker.execute{
            try{val result=action();runOnUiThread{if(!disposed){busy=false;controls.forEach{it.isEnabled=true};refreshVoiceControls();showProfile();done(result)}}}
            catch(t:Throwable){runCatching{local.close()};runOnUiThread{if(!disposed){busy=false;controls.forEach{it.isEnabled=true};if(::voice.isInitialized)voice.replyFailed();refreshVoiceControls()
                    if(t is DeployCancelled){renderProfiles();updateDiscovery("Opération annulée ; modèles déjà validés conservés.");setStatus("Opération annulée.")}
                    else setStatus("Erreur : "+(t.message?:t.javaClass.simpleName).take(350))}}}
        }
    }
    override fun onResume(){super.onResume();if(::voice.isInitialized)voice.resume()}
    override fun onPause(){if(::voice.isInitialized)voice.pause();super.onPause()}
    override fun onWindowFocusChanged(hasFocus:Boolean){
        super.onWindowFocusChanged(hasFocus)
        if(::voice.isInitialized)voice.focusChanged(hasFocus)
    }
    override fun onRequestPermissionsResult(requestCode:Int,permissions:Array<out String>,results:IntArray){
        super.onRequestPermissionsResult(requestCode,permissions,results)
        if(requestCode==VoiceConversation.MICROPHONE_REQUEST && ::voice.isInitialized)
            voice.permissionResult(results.firstOrNull()==android.content.pm.PackageManager.PERMISSION_GRANTED)
    }
    override fun onStop(){deployToken?.cancel();super.onStop()}
    override fun onDestroy(){disposed=true;deployToken?.cancel();if(::voice.isInitialized)voice.close();worker.execute{local.close()};worker.shutdown();super.onDestroy()}
}
