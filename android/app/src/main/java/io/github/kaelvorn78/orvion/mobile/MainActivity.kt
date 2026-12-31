package io.github.kaelvorn78.orvion.mobile

import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.content.res.ColorStateList
import android.view.Gravity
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
    private lateinit var ggufClient:GgufClient
    private lateinit var ggufCancelButton:Button
    private var selectedGguf:GgufEntry?=null
    private var ggufContext=2048
    private var ggufBusy=false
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
    private lateinit var transcript:LinearLayout
    private lateinit var chatScroll:ScrollView
    private lateinit var chatPage:LinearLayout
    private lateinit var modelsPage:LinearLayout
    private lateinit var settingsPage:LinearLayout
    private lateinit var modelsScroll:ScrollView
    private lateinit var settingsScroll:ScrollView
    private lateinit var engineStatus:TextView
    private lateinit var installedStatus:TextView
    private lateinit var ggufStore:GgufStore
    private lateinit var ggufList:LinearLayout
    private lateinit var deploymentProgress:ProgressBar
    private var activePage=0
    private val navigation=mutableListOf<Button>()
    private val bubbleMessages=mutableListOf<View>()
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
        npuClient=NpuClient(applicationContext);ggufClient=GgufClient(applicationContext);discovery=ModelDiscovery(applicationContext);ggufStore=GgufStore(File(filesDir,"gguf"))
        goal=runCatching{Goal.valueOf(prefs.getString("goal",Goal.BALANCED.name)!!)}.getOrDefault(Goal.BALANCED)
        selectedId=prefs.getString("profile",null)
        ggufContext=prefs.getInt("gguf_context",2048).takeIf{it in GgufPolicy.contexts}?:2048
        selectedGguf=ggufStore.entries().firstOrNull{it.sha256==prefs.getString("gguf_profile",null)}
        createScreen()
        voice=VoiceConversation(this,{busy},{voiceStatus.text=it},{recognized->
            val combined=VoicePolicy.insertTranscript(question.text.toString(),recognized)
            if(combined==null)false else{
                question.setText(combined);question.setSelection(question.text.length);true
            }
        },{refreshVoiceControls()})
        refreshVoiceControls()
        renderProfiles();renderGguf();navigate(0)
        setStatus("Mode local : aucune donnée de chat envoyée au réseau.")
        discovered=discovery.cached()
        updateDiscovery("Cache indicatif, aucune empreinte vérifiée.")
        if(discovery.roots().isNotEmpty())scanAuthorized(false)
    }
    private fun dp(v:Int)=(v*resources.displayMetrics.density).toInt()
    private fun column()=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL}
    private fun label(s:String,size:Float=14f,color:Int=fg)=TextView(this).apply{text=s;textSize=size;setTextColor(color);setPadding(0,dp(5),0,dp(5))}
    private fun rounded(color:Int,radius:Int=16)=GradientDrawable().apply{setColor(color);cornerRadius=dp(radius).toFloat()}
    private fun button(s:String,onClick:()->Unit)=Button(this).apply{
        text=s;isAllCaps=false;setTextColor(fg);backgroundTintList=ColorStateList.valueOf(Color.rgb(31,45,63))
        setOnClickListener{if(!busy)onClick()};controls.add(this)
    }
    private fun section(parent:LinearLayout,title:String){parent.addView(label(title,18f,accent))}
    private fun navigate(page:Int){
        if(page!=0 && ::voice.isInitialized && voice.canStop)voice.stop()
        activePage=page
        chatPage.visibility=if(page==0)View.VISIBLE else View.GONE
        modelsScroll.visibility=if(page==1)View.VISIBLE else View.GONE
        settingsScroll.visibility=if(page==2)View.VISIBLE else View.GONE
        navigation.forEachIndexed{i,b->b.backgroundTintList=ColorStateList.valueOf(if(i==page)Color.rgb(16,111,113) else Color.rgb(31,45,63))}
        if(page==1&&!busy)renderGguf()
        refreshEngineStatus();if(::voice.isInitialized)refreshVoiceControls()
    }
    private fun refreshEngineStatus(){
        if(!::engineStatus.isInitialized)return
        val p=if(::profilesSpinner.isInitialized)selected() else null
        engineStatus.text=if(remote){
            val name=if(::remoteSpinner.isInitialized)remoteModels.getOrNull(remoteSpinner.selectedItemPosition) else null
            "DISTANT · "+(if(confirmedEndpoint.isEmpty())"serveur non connecté" else name?:"choisir un modèle")
        }else if(selectedGguf!=null) "LOCAL · GGUF CPU · "+selectedGguf!!.name else "LOCAL · "+(p?.let{"${it.backend} · ${it.name}"+if(store.present(it))"" else " (à installer)"}?:"choisir un modèle")
    }
    private fun adapter(items:List<String>)=ArrayAdapter(this,android.R.layout.simple_spinner_dropdown_item,items)
    private fun createScreen(){
        // Target SDK 35 enforces edge-to-edge; respect bars and keyboard insets.
        root=column().apply{setBackgroundColor(Color.rgb(11,19,30));setPadding(dp(12),dp(10),dp(12),dp(8))}
        if(Build.VERSION.SDK_INT>=30)root.setOnApplyWindowInsetsListener{v,i->
            val bars=i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val ime=i.getInsets(WindowInsets.Type.ime())
            v.setPadding(bars.left+dp(12),bars.top+dp(8),bars.right+dp(12),maxOf(bars.bottom,ime.bottom)+dp(8));i
        }
        setContentView(root)
        root.addView(label("ORVION",26f,accent))
        engineStatus=label("LOCAL · modèle à choisir",14f,fg);root.addView(engineStatus)
        status=label("",12f,muted);root.addView(status)
        ggufCancelButton=Button(this).apply{
            text="Annuler l’inférence GGUF";isAllCaps=false;visibility=View.GONE
            setOnClickListener{ggufClient.cancel();isEnabled=false;setStatus("Annulation GGUF demandée…")}
        };root.addView(ggufCancelButton)
        deploymentProgress=ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal).apply{max=100;visibility=View.GONE}
        root.addView(deploymentProgress,LinearLayout.LayoutParams(-1,dp(6)))
        val host=FrameLayout(this);root.addView(host,LinearLayout.LayoutParams(-1,0,1f))
        chatPage=column();host.addView(chatPage,FrameLayout.LayoutParams(-1,-1))
        modelsPage=column();modelsScroll=ScrollView(this).apply{isFillViewport=true;addView(modelsPage)}
        host.addView(modelsScroll,FrameLayout.LayoutParams(-1,-1))
        settingsPage=column();settingsScroll=ScrollView(this).apply{isFillViewport=true;addView(settingsPage)}
        host.addView(settingsScroll,FrameLayout.LayoutParams(-1,-1))
        val nav=LinearLayout(this)
        listOf("Chat","Modèles","Réglages").forEachIndexed{i,name->
            val b=Button(this).apply{text=name;isAllCaps=false;setTextColor(fg);setOnClickListener{navigate(i)}}
            navigation.add(b);nav.addView(b,LinearLayout.LayoutParams(0,-2,1f))
        };root.addView(nav)
        section(settingsPage,"Appareil et moteurs")
        hardware=label("",13f,muted);settingsPage.addView(hardware)
        section(modelsPage,"Choisir le moteur")
        val modes=LinearLayout(this)
        modes.addView(button("Sur ce téléphone"){chooseMode(false)},LinearLayout.LayoutParams(0,-2,1f))
        modes.addView(button("Mac / PC privé"){chooseMode(true)},LinearLayout.LayoutParams(0,-2,1f))
        modelsPage.addView(modes)
        localPanel=column();modelsPage.addView(localPanel)
        settingsPage.addView(label("Priorité du catalogue"));goalSpinner=Spinner(this).apply{adapter=this@MainActivity.adapter(Goal.entries.map{it.label});setSelection(goal.ordinal)}
        controls.add(goalSpinner);settingsPage.addView(goalSpinner)
        goalSpinner.onItemSelectedListener=object:android.widget.AdapterView.OnItemSelectedListener{
            override fun onItemSelected(parent:AdapterView<*>?,view:View?,position:Int,id:Long){if(::profilesSpinner.isInitialized&&!busy){goal=Goal.entries[position];prefs.edit().putString("goal",goal.name).apply();renderProfiles()}}
            override fun onNothingSelected(parent:AdapterView<*>?){}
        }
        gpuToggle=CheckBox(this).apply{text="Variantes GPU expérimentales";setTextColor(muted);setOnCheckedChangeListener{_,checked->gpu=checked;renderProfiles()}}
        controls.add(gpuToggle);settingsPage.addView(gpuToggle)
        val npuToggle=CheckBox(this).apply{
            text="Afficher le profil Qualcomm NPU expérimental"
            setTextColor(muted)
            setOnCheckedChangeListener{_,checked->npuOptIn=checked;renderProfiles()}
        }
        controls.add(npuToggle);settingsPage.addView(npuToggle)
        settingsPage.addView(button("Diagnostic NPU"){
            val unavailable=NpuRuntime.unavailable(this)
            AlertDialog.Builder(this).setTitle("NPU Qualcomm — diagnostic")
                .setMessage("SoC : ${NpuRuntime.soc().ifBlank{"non détecté"}}\n"+(unavailable?:"Bibliothèques présentes : intégrité et inférence restent à valider lors de l’essai séparé.")+"\nAucune preuve d’accélération matérielle tant que les traces de délégation ne sont pas examinées.")
                .setPositiveButton("Fermer",null).show()
        })
        settingsPage.addView(button("Réévaluer les ressources"){renderProfiles();renderGguf()})
        section(localPanel,"Modèles GGUF")
        localPanel.addView(label("GGUF CPU local (llama.cpp) · modèle et contexte vérifiés · aucun repli réseau.",13f,muted))
        val ggufContexts=GgufPolicy.contexts.sorted()
        val contextChoice=Spinner(this).apply{adapter=this@MainActivity.adapter(ggufContexts.map{"Contexte GGUF : $it jetons"});setSelection(ggufContexts.indexOf(ggufContext))}
        controls.add(contextChoice);localPanel.addView(contextChoice)
        contextChoice.onItemSelectedListener=object:AdapterView.OnItemSelectedListener{
            override fun onItemSelected(parent:AdapterView<*>?,view:View?,position:Int,id:Long){
                val next=ggufContexts.getOrNull(position)?:return
                if(next!=ggufContext){ggufContext=next;prefs.edit().putInt("gguf_context",next).apply();if(selectedGguf!=null){clearSession();setStatus("Contexte GGUF changé ; nouvelle conversation.")};renderGguf()}
            }
            override fun onNothingSelected(parent:AdapterView<*>?){}
        }
        localPanel.addView(button("Importer un fichier GGUF"){chooseGgufFile()})
        localPanel.addView(button("Rechercher sur Hugging Face"){searchGguf()})
        ggufList=column();localPanel.addView(ggufList)
        section(localPanel,"Modèles LiteRT-LM")
        installedStatus=label("",13f,muted);localPanel.addView(installedStatus)
        profilesSpinner=Spinner(this);controls.add(profilesSpinner);localPanel.addView(profilesSpinner)
        modelInfo=label("",13f,muted);localPanel.addView(modelInfo)
        localPanel.addView(button("Utiliser ce modèle LiteRT-LM"){
            selectedGguf=null;prefs.edit().remove("gguf_profile").apply();chooseMode(false);clearSession();refreshEngineStatus();navigate(0)
            setStatus("Moteur LiteRT-LM sélectionné.")
        })
        profilesSpinner.onItemSelectedListener=object:AdapterView.OnItemSelectedListener{
            override fun onItemSelected(parent:AdapterView<*>?,view:View?,position:Int,id:Long){
                val p=profiles.getOrNull(position)?:return
                val old=selectedId
                selectedId=p.id
                if(old!=null&&old!=p.id&&selectedGguf==null){clearSession();setStatus("Modèle changé ; conversation réinitialisée.")}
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
        deployCancelButton=Button(this).apply{text="Annuler l’opération de déploiement";isAllCaps=false;isEnabled=false;visibility=View.GONE
            setOnClickListener{deployToken?.cancel();setStatus("Annulation demandée ; attente de fin de lecture…")}}
        root.addView(deployCancelButton,root.childCount-1)
        localPanel.addView(label("Recherche limitée aux dossiers autorisés ; aucun poids lu avant sélection. Android peut refuser la racine Téléchargements : choisis un sous-dossier ou plusieurs fichiers.",13f,muted))
        localPanel.addView(label("Fichier local accessible .litertlm : identification par taille + SHA-256, aucune re-télécharge. Une copie privée seulement si absente.",13f,muted))
        localPanel.addView(button("Mesurer ce modèle (prompt commun)"){runBenchmark()})
        remotePanel=column().apply{visibility=View.GONE};modelsPage.addView(remotePanel)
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
                refreshEngineStatus()
                val chosen=remoteModels.getOrNull(position)
                if(confirmedEndpoint.isNotEmpty()&&chosen!=null&&
                    runCatching{PrivateEndpoint.normalize(endpoint.text.toString())}.getOrNull()==confirmedEndpoint){
                    prefs.edit().putString("last_remote_endpoint",confirmedEndpoint).putString("last_remote_model",chosen).apply()
                }
            }
            override fun onNothingSelected(parent:AdapterView<*>?){}
        }
        val chatHeader=LinearLayout(this)
        chatHeader.addView(button("Nouvelle conversation"){clearSession();setStatus("Conversation réinitialisée.")},LinearLayout.LayoutParams(0,-2,1f))
        chatHeader.addView(button("Choisir un modèle"){navigate(1)},LinearLayout.LayoutParams(0,-2,1f))
        chatPage.addView(chatHeader)
        transcript=column();chatScroll=ScrollView(this).apply{addView(transcript);isFillViewport=true}
        chatPage.addView(chatScroll,LinearLayout.LayoutParams(-1,0,1f))
        append("Orvion","Bienvenue. Choisis un modèle et commence à discuter.")
        question=EditText(this).apply{hint="Ta question…";minLines=2;maxLines=5;inputType=InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE}
        question.setTextColor(fg);question.setHintTextColor(muted);question.background=rounded(Color.rgb(24,37,52))
        question.setPadding(dp(12),dp(8),dp(12),dp(8));chatPage.addView(question)
        val sendRow=LinearLayout(this)
        sendRow.addView(button("Envoyer"){sendQuestion()},LinearLayout.LayoutParams(0,-2,1f))
        sendRow.addView(label("Texte / voix locale",12f,muted),LinearLayout.LayoutParams(0,-2,1f));chatPage.addView(sendRow)
        val voiceRow=LinearLayout(this)
        dictateButton=Button(this).apply{text="Dicter";isAllCaps=false;setOnClickListener{voice.dictate()}}
        stopVoiceButton=Button(this).apply{text="Arrêter audio";isAllCaps=false;setOnClickListener{voice.stop()}}
        replayButton=Button(this).apply{text="Relire";isAllCaps=false;setOnClickListener{voice.replay()}}
        for(b in listOf(dictateButton,stopVoiceButton,replayButton))
            voiceRow.addView(b,LinearLayout.LayoutParams(0,-2,1f))
        chatPage.addView(voiceRow)
        readReplies=CheckBox(this).apply{
            text="Lire les réponses à voix haute (français hors ligne)";setTextColor(fg)
            setOnCheckedChangeListener{_,checked->if(::voice.isInitialized)voice.setReadReplies(checked)}
        }
        chatPage.addView(readReplies)
        voiceStatus=label("Voix sur demande. Aucun audio envoyé au serveur.",12f,muted);chatPage.addView(voiceStatus)
        section(settingsPage,"Confidentialité")
        settingsPage.addView(label("Les conversations restent dans la session en cours. Un changement de modèle ou de serveur réinitialise la conversation. Aucun audio n’est transmis. Aucune requête réseau au démarrage.",14f,muted))
        settingsPage.addView(button("Gérer les dossiers et modèles"){navigate(1)})
    }
    private fun refreshVoiceControls(){
        if(!::voice.isInitialized)return
        dictateButton.isEnabled=activePage==0&&voice.canDictate
        replayButton.isEnabled=activePage==0&&voice.canReplay
        stopVoiceButton.isEnabled=activePage==0&&voice.canStop
        readReplies.isEnabled=activePage==0&&voice.canToggleRead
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
        if(old!=null&&old!=selectedId&&selectedGguf==null&&::transcript.isInitialized)clearSession()
        installedStatus.text=if(installed.isEmpty())"Aucun modèle installé" else
            ModelCatalog.profiles.filter{it.id in installed}.joinToString("\n"){"✓ ${it.name} · ${gib(it.bytes)}"}
        showProfile()
    }
    private fun showProfile(){
        if(!::modelInfo.isInitialized)return
        val p=selected()?:return
        modelInfo.text="${p.backend} · fichier ${gib(p.bytes)} · RAM estimée ${p.requiredRamGiB} Gio · contexte ${p.context}\n"+(ModelCatalog.fit(p,resourcesNow(),store.present(p))?:if(store.present(p))"Installé et compatible estimé" else "Compatible estimé, modèle à importer")
        refreshEngineStatus()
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
        val token=DeployToken();deployToken=token;deployCancelButton.isEnabled=true;deployCancelButton.visibility=View.VISIBLE
        runTask(label,{
            try{action(token)}
            finally{runOnUiThread{if(!disposed&&deployToken===token){deployToken=null;deployCancelButton.isEnabled=false;deployCancelButton.visibility=View.GONE;deploymentProgress.visibility=View.GONE}}}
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
        if(entries.isEmpty()){setStatus("Aucun fichier LiteRT-LM ou GGUF candidat. Choisis un sous-dossier, ou utilise l’import direct pour les métadonnées inconnues.");return}
        val labels=entries.map{e->
            val matches=DeploymentPolicy.candidates(e.name,e.size)
            val note=if(matches.any(store::present))" · profil déjà présent (à vérifier)" else ""
            val description=if(DeploymentPolicy.isGguf(e.name,e.size))"GGUF · provenance locale non authentifiée" else matches.joinToString("/") { it.name }
            "${e.name} · ${gib(e.size?:0)} · $description$note"
        }.toTypedArray()
        val checked=BooleanArray(entries.size)
        AlertDialog.Builder(this).setTitle(title)
            .setMultiChoiceItems(labels,checked){_,which,value->checked[which]=value}
            .setNegativeButton("Annuler",null).setPositiveButton("Vérifier et importer"){_,_->
                val selectedFiles=entries.filterIndexed{i,_->checked[i]}
                if(selectedFiles.isNotEmpty()){
                    if(selectedFiles.any{DeploymentPolicy.isGguf(it.name,it.size)})AlertDialog.Builder(this).setTitle("Confirmer les fichiers GGUF locaux")
                        .setMessage("L’empreinte locale ne confirme pas la provenance. Choisis uniquement des fichiers de confiance ; aucun chargement natif automatique.")
                        .setNegativeButton("Annuler",null).setPositiveButton("Vérifier et importer"){_,_->importBatch(selectedFiles)}.show()
                    else importBatch(selectedFiles)
                }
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
                    if(DeploymentPolicy.isGguf(e.name,e.size)){
                        val size=checkNotNull(e.size)
                        val why=GgufCatalogPolicy.roughFit(size,resourcesNow());require(why==null){why?:"Ressources insuffisantes."}
                        npuClient.ensureNoOutstanding()
                        val g=ggufStore.importLocal(e.name,size,{contentResolver.openInputStream(uri)?:error("Fichier inaccessible.")},token,
                            {require(!resourcesNow().thermalSevere){"Téléphone trop chaud."}},
                            {stage,pct->runOnUiThread{if(!disposed)setStatus("${i+1}/${entries.size} · $stage : $pct %")}})
                        if(g.second)reused++ else copied++
                        continue
                    }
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
            renderProfiles();renderGguf();updateDiscovery("Import terminé.")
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
    private fun renderGguf(){
        if(!::ggufList.isInitialized)return
        ggufList.removeAllViews()
        val entries=ggufStore.entries()
        if(entries.isEmpty())ggufList.addView(label("Aucun GGUF installé",13f,muted))
        for(e in entries){
            val card=column().apply{setPadding(dp(10),dp(6),dp(10),dp(6));background=rounded(Color.rgb(24,37,52))}
            card.addView(label(e.name,15f,fg))
            val fit=GgufPolicy.fit(e.bytes,ggufContext,resourcesNow())
            card.addView(label("${gib(e.bytes)} · ${if(e.repo!=null)"SHA LFS vérifiée · ${e.license}" else "empreinte locale, provenance non authentifiée"}\n"+(fit?:"RAM estimée compatible")+" · "+(if(selectedGguf?.sha256==e.sha256)"CPU GGUF sélectionné" else "CPU GGUF"),12f,muted))
            val row=LinearLayout(this)
            row.addView(Button(this).apply{text="Sélectionner";isAllCaps=false;setOnClickListener{if(!busy)selectGgufEntry(e)}},LinearLayout.LayoutParams(0,-2,1f))
            row.addView(Button(this).apply{text="Supprimer";isAllCaps=false;setOnClickListener{if(!busy)removeGguf(e)}},LinearLayout.LayoutParams(0,-2,1f))
            card.addView(row);val l=LinearLayout.LayoutParams(-1,-2);l.setMargins(0,dp(5),0,dp(5));ggufList.addView(card,l)
        }
    }
    private fun selectGgufEntry(e:GgufEntry){
        if(!GgufClient.available(applicationContext)){setStatus("Moteur GGUF natif absent.");return}
        if(!ggufStore.file(e).isFile||ggufStore.file(e).length()!=e.bytes){setStatus("Fichier GGUF absent ou modifié.");return}
        val select={
            runTask("Préparation du moteur GGUF…",{
                npuClient.ensureNoOutstanding();ggufClient.ensureNoOutstanding();local.close()
                val fit=GgufPolicy.fit(e.bytes,ggufContext,resourcesNow());require(fit==null){fit?:"Ressources insuffisantes."}
            }){
                selectedGguf=e;prefs.edit().putString("gguf_profile",e.sha256).apply()
                chooseMode(false);clearSession();renderGguf();navigate(0)
                setStatus("${e.name} sélectionné. Empreinte recontrôlée à chaque inférence.")
            }
        }
        if(e.repo==null)AlertDialog.Builder(this).setTitle("Modèle GGUF local")
            .setMessage("Empreinte locale vérifiée, provenance non authentifiée. Ne charge que les fichiers de confiance ; un modèle incompatible peut faire échouer le processus isolé.")
            .setNegativeButton("Annuler",null).setPositiveButton("Sélectionner"){_,_->select()}.show()
        else select()
    }
    private fun removeGguf(e:GgufEntry){
        AlertDialog.Builder(this).setTitle("Supprimer la copie privée ?").setMessage(e.name)
            .setNegativeButton("Annuler",null).setPositiveButton("Supprimer"){_,_->
                runTask("Suppression…",{require(ggufStore.remove(e)){"Suppression impossible."}}){if(selectedGguf?.sha256==e.sha256){selectedGguf=null;prefs.edit().remove("gguf_profile").apply();clearSession()};renderGguf();setStatus("Copie GGUF supprimée.")}
            }.show()
    }
    private fun chooseGgufFile(){
        AlertDialog.Builder(this).setTitle("Importer un GGUF local")
            .setMessage("Fichier entier de 4 Gio maximum. Orvion calcule une empreinte et contrôle l’en-tête ; cela ne confirme pas la provenance. Choisis uniquement un fichier de confiance. Aucun accès aux répertoires privés des applications.")
            .setNegativeButton("Annuler",null).setPositiveButton("Choisir"){_,_->
                @Suppress("DEPRECATION")
                startActivityForResult(localDocumentIntent(),106)
            }.show()
    }
    private fun importGgufFile(uri:Uri){
        if(uri.scheme!="content"||!DeploymentPolicy.localAuthority(uri.authority)){setStatus("Choisis un fichier local accessible dans le sélecteur système.");return}
        runDeployment("Identification GGUF…",{token->
            val info=contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE),null,null,null)?.use{c->
                if(!c.moveToFirst()||c.isNull(0)||c.isNull(1))null else Pair(c.getString(0),c.getLong(1))
            }?:error("Taille du fichier inconnue ; import refusé.")
            val why=GgufCatalogPolicy.roughFit(info.second,resourcesNow());require(why==null){why?:"Ressources insuffisantes."}
            npuClient.ensureNoOutstanding()
            ggufStore.importLocal(info.first,info.second,{contentResolver.openInputStream(uri)?:error("Fichier inaccessible.")},token,
                {require(!resourcesNow().thermalSevere){"Téléphone trop chaud."}},
                {stage,pct->runOnUiThread{if(!disposed)setStatus("$stage : $pct %")}})
        }){result->renderGguf();setStatus(if(result.second)"GGUF déjà stocké : aucun doublon." else "GGUF importé ; empreinte locale calculée.")}
    }
    private fun searchGguf(){
        val edit=EditText(this).apply{hint="Qwen 0.5B GGUF…";setSingleLine()}
        AlertDialog.Builder(this).setTitle("Rechercher les modèles GGUF publics")
            .setMessage("La recherche interroge uniquement l’API officielle Hugging Face. Aucun poids téléchargé. Modèles publics non gated et licences permissives confirmables.")
            .setView(edit).setNegativeButton("Annuler",null).setPositiveButton("Rechercher"){_,_->
                val q=edit.text.toString()
                runDeployment("Recherche du catalogue HF…",{token->HubGguf().search(q,token)}){repos->
                    if(repos.isEmpty()){setStatus("Aucun résultat public avec licence et révision confirmées.");return@runDeployment}
                    AlertDialog.Builder(this).setTitle("Dépôts publics · choisis un modèle")
                        .setItems(repos.map{"${it.repo} · ${it.license}"}.toTypedArray()){_,which->browseGgufFiles(repos[which])}
                        .setNegativeButton("Fermer",null).show()
                }
            }.show()
    }
    private fun browseGgufFiles(repo:HubRepo){
        runDeployment("Lecture des tailles et empreintes LFS…",{token->HubGguf().files(repo,token)}){files->
            if(files.isEmpty()){setStatus("Aucun GGUF monofichier de 4 Gio maximum avec SHA-256 LFS confirmée.");return@runDeployment}
            AlertDialog.Builder(this).setTitle("Variantes GGUF")
                .setItems(files.map{e->"${e.name} · ${gib(e.bytes)} · "+(GgufCatalogPolicy.roughFit(e.bytes,resourcesNow())?:"RAM estimée compatible")}.toTypedArray()){_,which->offerGgufDownload(files[which])}
                .setNegativeButton("Fermer",null).show()
        }
    }
    private fun offerGgufDownload(e:GgufEntry){
        val reason=GgufCatalogPolicy.roughFit(e.bytes,resourcesNow())
        if(reason!=null){setStatus(reason);return}
        AlertDialog.Builder(this).setTitle("Télécharger et vérifier ce GGUF ?")
            .setMessage("${e.repo}\n${e.name} · ${gib(e.bytes)} · ${e.license}\nRévision : ${e.revision}\nSHA-256 : ${e.sha256}\nWi-Fi recommandé. Licence de la fiche du dépôt ; le moteur n’est pas garanti compatible.")
            .setNeutralButton("Source / licence"){_,_->startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("https://huggingface.co/${e.repo}/tree/${e.revision}")))}
            .setNegativeButton("Annuler",null).setPositiveButton("Télécharger"){_,_->
                runDeployment("Téléchargement GGUF vérifié…",{token->
                    npuClient.ensureNoOutstanding()
                    HubGguf().download(e,ggufStore,token,guard={
                        val r=resourcesNow();val why=GgufCatalogPolicy.roughFit(e.bytes,r)
                        require(why==null){why?:"Ressources insuffisantes."}
                        require(r.freeDisk>=GIB){"Marge disque insuffisante."}
                    },progress={pct->runOnUiThread{if(!disposed)setStatus("Téléchargement GGUF : $pct %")}})
                }){reused->renderGguf();setStatus(if(reused)"GGUF identique déjà présent." else "GGUF téléchargé, SHA LFS vérifiée.")}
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
        if(requestCode==106){
            if(resultCode==RESULT_OK)data?.data?.let(::importGgufFile)
            return
        }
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
                setStatus("${entries.size} fichier(s) candidat(s) sur ${uris.size} sélectionné(s).")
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
            selectedGguf?.let{sendGguf(it,prompt);return}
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
                        ggufClient.ensureNoOutstanding()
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
                    ggufClient.ensureNoOutstanding()
                    if(!local.hasModel(p)){val reason=ModelCatalog.fit(p,resourcesNow(),true);require(reason==null){reason?:"Mémoire insuffisante."}}
                    local.chat(p,store.file(p),prompt)
                }){appendReply(it,audioToken)}
            }
        }
    }
    private fun beginGguf():Boolean{
        return runCatching{ggufClient.prepare();ggufBusy=true;ggufCancelButton.visibility=View.VISIBLE;ggufCancelButton.isEnabled=true;true}
            .getOrElse{setStatus(it.message?:"GGUF indisponible.");false}
    }
    private fun finishGguf(){
        ggufBusy=false
        if(::ggufCancelButton.isInitialized){ggufCancelButton.visibility=View.GONE;ggufCancelButton.isEnabled=false}
    }
    private fun sendGguf(e:GgufEntry,prompt:String){
        val reason=GgufPolicy.fit(e.bytes,ggufContext,resourcesNow())
        if(reason!=null){setStatus(reason);return}
        val max=minOf(384,ggufContext/2)
        val clipped=turns.size>14
        val history=turns.takeLast(14)+Turn("user",prompt)
        if(!GgufPolicy.validRequest(history,ggufContext,max)){setStatus("Historique trop long. Commence une nouvelle conversation.");return}
        if(!beginGguf())return
        val audioToken=voice.beforeTurn()
        question.text.clear();append("Toi",prompt)
        runTask("GGUF CPU : vérification et inférence…",{
            npuClient.ensureNoOutstanding();local.close()
            ggufClient.infer(ggufStore.file(e),e.sha256,history,ggufContext,max)
        }){reply->
            turns.add(Turn("user",prompt));turns.add(Turn("assistant",reply.text))
            appendReply(reply,audioToken)
            if(clipped)setStatus(status.text.toString()+" · 7 derniers échanges")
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
        selectedGguf?.let{e->
            val reason=GgufPolicy.fit(e.bytes,ggufContext,resourcesNow())
            if(reason!=null){setStatus(reason);return}
            if(!beginGguf())return
            resetDisplay();append("Prompt de mesure",NpuPolicy.BENCHMARK_PROMPT)
            runTask("Mesure GGUF CPU : vérification et charge…",{
                npuClient.ensureNoOutstanding();local.close()
                ggufClient.infer(ggufStore.file(e),e.sha256,listOf(Turn("user",NpuPolicy.BENCHMARK_PROMPT)),ggufContext,minOf(384,ggufContext/2))
            }){reply->append("Résultat ${e.name}",reply.text);append("Mesure","CPU GGUF · ${reply.elapsedMs} ms bout en bout, vérification et chargement compris · ${reply.tokens} jetons. Aucun benchmark NPU GGUF.");setStatus("Mesure GGUF terminée.")}
            return
        }
        val p=selected()?:return
        if(!store.present(p)){setStatus("Importe d’abord le modèle choisi.");return}
        if(resourcesNow().thermalSevere){setStatus("Téléphone trop chaud.");return}
        if(p.backend==Compute.NPU&&!npuOptIn){setStatus("Le NPU demande un choix explicite.");return}
        confirmAccelerator(p){
            resetDisplay()
            append("Prompt de mesure",NpuPolicy.BENCHMARK_PROMPT)
            runTask("Mesure séquentielle du modèle choisi…",{
                npuClient.ensureNoOutstanding()
                ggufClient.ensureNoOutstanding()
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
    private fun append(who:String,text:String){
        val user=who=="Toi"
        val bubble=column().apply{
            background=rounded(if(user)Color.rgb(15,86,87) else Color.rgb(24,37,52))
            setPadding(dp(12),dp(8),dp(12),dp(8))
            addView(label(who,11f,if(user)Color.rgb(174,245,232) else muted))
            addView(label(text,16f,fg).apply{setTextIsSelectable(true)})
        }
        val l=LinearLayout.LayoutParams((resources.displayMetrics.widthPixels*0.78).toInt(),-2)
        l.gravity=if(user)Gravity.END else Gravity.START;l.setMargins(dp(4),dp(5),dp(4),dp(5))
        transcript.addView(bubble,l);bubbleMessages.add(bubble)
        if(bubbleMessages.size>100){transcript.removeView(bubbleMessages.removeAt(0))}
        chatScroll.post{chatScroll.fullScroll(View.FOCUS_DOWN)}
    }
    private fun appendReply(r:Reply,audioToken:Long?){
        append("Orvion",r.text.ifBlank{"[Réponse vide]"})
        val rate=r.tokens?.takeIf{r.elapsedMs>0}?.let{String.format(Locale.FRANCE," · %.1f tok/s (%s)",it*1000.0/r.elapsedMs,if(remote)"usage API" else "bout en bout")}?:""
        setStatus("Réponse : ${r.elapsedMs/1000.0} s$rate")
        voice.replyReceived(audioToken,r.text)
    }
    private fun resetDisplay(){if(::voice.isInitialized)voice.clearConversation();turns.clear();transcript.removeAllViews();bubbleMessages.clear();append("Orvion","Nouvelle conversation.")}
    private fun clearSession(){if(::ggufClient.isInitialized)ggufClient.cancel();if(::transcript.isInitialized)resetDisplay();worker.execute{local.close()}}
    private fun setStatus(s:String){
        if(::status.isInitialized)status.text=s
        if(::deploymentProgress.isInitialized){
            val pct=Regex("(\\d{1,3}) %").find(s)?.groupValues?.get(1)?.toIntOrNull()
            deploymentProgress.visibility=if(pct!=null&&deployToken!=null)View.VISIBLE else View.GONE
            if(pct!=null)deploymentProgress.progress=pct.coerceIn(0,100)
        }
        refreshEngineStatus()
    }
    private fun <T> runTask(label:String,action:()->T,done:(T)->Unit){
        if(busy)return;busy=true;controls.forEach{it.isEnabled=false};refreshVoiceControls();setStatus(label)
        worker.execute{
            try{val result=action();runOnUiThread{if(!disposed){busy=false;finishGguf();controls.forEach{it.isEnabled=true};refreshVoiceControls();showProfile();done(result)}}}
            catch(t:Throwable){runCatching{local.close()};runOnUiThread{if(!disposed){busy=false;finishGguf();controls.forEach{it.isEnabled=true};if(::voice.isInitialized)voice.replyFailed();refreshVoiceControls()
                    if(t is DeployCancelled){renderProfiles();updateDiscovery("Opération annulée ; modèles déjà validés conservés.");setStatus("Opération annulée.")}
                    else setStatus("Erreur : "+(t.message?:t.javaClass.simpleName).take(350))}}}
        }
    }
    override fun onResume(){super.onResume();if(::voice.isInitialized)voice.resume()}
    override fun onPause(){if(::ggufClient.isInitialized&&ggufBusy)ggufClient.cancel();if(::voice.isInitialized)voice.pause();super.onPause()}
    override fun onWindowFocusChanged(hasFocus:Boolean){
        super.onWindowFocusChanged(hasFocus)
        if(::voice.isInitialized)voice.focusChanged(hasFocus)
    }
    override fun onRequestPermissionsResult(requestCode:Int,permissions:Array<out String>,results:IntArray){
        super.onRequestPermissionsResult(requestCode,permissions,results)
        if(requestCode==VoiceConversation.MICROPHONE_REQUEST && ::voice.isInitialized)
            voice.permissionResult(results.firstOrNull()==android.content.pm.PackageManager.PERMISSION_GRANTED)
    }
    override fun onStop(){deployToken?.cancel();if(::ggufClient.isInitialized&&ggufBusy)ggufClient.cancel();super.onStop()}
    override fun onDestroy(){disposed=true;deployToken?.cancel();if(::ggufClient.isInitialized)ggufClient.cancel();if(::voice.isInitialized)voice.close();worker.execute{local.close()};worker.shutdown();super.onDestroy()}
}
