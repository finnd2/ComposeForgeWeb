/**
 * Generated Kotlin support code for the data blocks.
 *
 * These helpers are emitted only when a block actually uses them, and they are deliberately
 * dependency-free: `HttpURLConnection` and `org.json` both ship with the Android platform, so
 * enabling an HTTP block never adds a Gradle dependency. (Retrofit remains an opt-in plugin for
 * people who want a typed API layer.)
 */

export const DATA_HELPERS_FILE = 'DataHelpers.kt';

/** True when the project needs the HTTP/JSON helpers. */
export function projectNeedsDataHelpers(params: {
  hasHttpBlock: boolean;
}): boolean {
  return params.hasHttpBlock;
}

export function generateDataHelpersKotlin(pkg: string): string {
  return `package ${pkg}

/**
 * Netzwerk- und JSON-Hilfsfunktionen für generierte Datenbausteine.
 * Wird von ComposeForge nur erzeugt, wenn ein Datenbaustein sie verwendet.
 * Keine externen Abhängigkeiten: HttpURLConnection und org.json sind Teil des Android-SDK.
 */

/**
 * Führt einen GET-Request aus und liefert den Body als Text.
 * Wirft bei Timeout oder HTTP-Fehler eine Exception, damit der Aufrufer den Fallback-Pfad nimmt.
 */
internal fun cfHttpGet(url: String, timeoutSeconds: Int = 8): String {
    val connection = java.net.URL(url).openConnection() as java.net.HttpURLConnection
    return try {
        connection.requestMethod = "GET"
        connection.connectTimeout = timeoutSeconds * 1000
        connection.readTimeout = timeoutSeconds * 1000
        connection.setRequestProperty("Accept", "application/json, text/plain, */*")
        val code = connection.responseCode
        if (code !in 200..299) throw java.io.IOException("HTTP \$code für \$url")
        connection.inputStream.bufferedReader().use { it.readText() }
    } finally {
        connection.disconnect()
    }
}

/** Begrenzt die Größe des Bodys, damit ein großer Payload nicht im State landet. */
internal fun cfHttpText(body: String, maxChars: Int = 2000): String =
    if (body.length <= maxChars) body.trim() else body.take(maxChars).trim()

/**
 * Liest ein (auch verschachteltes) JSON-Feld aus einem Text.
 * Unterstützt Pfade wie "status", "data.title" und Arrays wie "items[0].name".
 * Liefert null, wenn der Pfad nicht existiert oder der Text kein JSON ist.
 */
internal fun cfJsonField(body: String, path: String): String? {
    if (path.isBlank()) return null
    return try {
        var current: Any? = org.json.JSONObject(body)
        for (segment in path.split(".")) {
            if (segment.isBlank()) return null
            val arrayIndex = Regex("\\\\[(\\\\d+)\\\\]").find(segment)
            val key = segment.substringBefore("[")
            if (key.isNotEmpty()) {
                current = when (current) {
                    is org.json.JSONObject -> if (current.has(key)) current.get(key) else null
                    is org.json.JSONArray -> current.opt(key.toIntOrNull() ?: return null)
                    else -> return null
                }
            }
            if (arrayIndex != null) {
                val index = arrayIndex.groupValues[1].toIntOrNull() ?: return null
                current = (current as? org.json.JSONArray)?.opt(index) ?: return null
            }
        }
        when (current) {
            null, org.json.JSONObject.NULL -> null
            is org.json.JSONObject -> current.toString()
            is org.json.JSONArray -> current.toString()
            else -> current.toString()
        }
    } catch (e: org.json.JSONException) {
        null
    }
}
`;
}
