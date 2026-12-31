package io.github.kaelvorn78.orvion.mobile

import java.io.InputStream
import java.security.MessageDigest
import java.util.Locale

internal data class ModelFingerprint(val size: Long, val sha256: String)
internal enum class ImportStage(val label: String) {
    IDENTIFY("Identification du fichier local"),
    VERIFY_INSTALLED("Vérification de la copie locale déjà présente"),
    COPY("Copie et vérification SHA-256")
}
internal data class ExistingImportResult(val profile: ModelProfile, val reused: Boolean)

/** An allow-list by exact size and SHA, never by file name alone. */
internal object ExistingModelPolicy {
    fun candidates(name: String?, reportedSize: Long?, catalog: List<ModelProfile>): List<ModelProfile> {
        val n = name.orEmpty().lowercase(Locale.ROOT)
        when {
            n.endsWith(".gguf") -> error("GGUF : un moteur compatible distinct est nécessaire ; non pris en charge dans cette préversion.")
            n.endsWith(".task") || n.endsWith(".safetensors") || n.endsWith(".bin") || n.endsWith(".onnx") ->
                error("Ce format n’est pas pris en charge par le moteur LiteRT-LM de cette préversion.")
        }
        // Some providers omit the display name/size. The bytes are still
        // checked against the exact allow-list and a strict size ceiling.
        require(n.isBlank() || n.endsWith(".litertlm") || !n.contains('.')) {
            "Choisis un fichier .litertlm existant du catalogue Orvion."
        }
        val candidates = catalog.filter { (reportedSize == null || reportedSize < 0 || it.bytes == reportedSize) }
        require(candidates.isNotEmpty()) { "Taille non reconnue dans le catalogue Orvion ; aucun fichier importé." }
        return candidates
    }

    fun fingerprint(input: InputStream, limit: Long, onProgress: (Int) -> Unit = {}): ModelFingerprint {
        require(limit > 0)
        val digest = MessageDigest.getInstance("SHA-256")
        var count = 0L
        var pct = -1
        input.use { src ->
            val buffer = ByteArray(1024 * 1024)
            while (true) {
                val n = src.read(buffer)
                if (n < 0) break
                require(n > 0) { "Lecture du fichier interrompue." }
                require(n.toLong() <= limit - count) { "Fichier trop volumineux ou non reconnu ; import refusé." }
                count += n
                digest.update(buffer, 0, n)
                val p = (count.toDouble() * 100 / limit).toInt()
                if (p != pct) { pct = p; onProgress(p) }
            }
        }
        val hash = digest.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
        return ModelFingerprint(count, hash)
    }

    fun identify(fingerprint: ModelFingerprint, candidates: List<ModelProfile>): ModelProfile {
        val matches = candidates.filter { it.bytes == fingerprint.size && it.sha256.equals(fingerprint.sha256, true) }
        require(matches.size == 1) { "SHA-256 ou taille non reconnus : aucun modèle importé." }
        return matches.single()
    }
}

/** Restores a previously verified selection only after a new explicit probe. */
internal object RemoteReusePolicy {
    fun restoredIndex(savedEndpoint: String?, savedModel: String?, endpoint: String, models: List<String>): Int {
        if (savedEndpoint != endpoint || savedModel == null) return 0
        return models.indexOf(savedModel).coerceAtLeast(0)
    }
}
