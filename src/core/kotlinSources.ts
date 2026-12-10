/**
 * Kotlin sources that do not depend on the project.
 *
 * Extracted from `kotlinExporter.ts` purely so that file can be about *emission* — the base import list
 * and the two hand-written runtime files are verbatim text, and reading them next to the diffing logic
 * made both harder to follow. Nothing here is generated or configurable; if it ever needs a parameter,
 * it belongs back with the emitter.
 */

/** The import block every generated screen/Screen file starts from. */
export const BASE_IMPORTS = `import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp`;

export function actionRegistrySource(pkg: string): string {
  return `package ${pkg}

import android.util.Log

/**
 * Dynamische Logik-Anbindung: Die generierte UI ruft nur \`dispatch(id)\` auf.
 * Wer reagiert, wird jederzeit per \`register(id)\` festgelegt – ohne UI-Änderung.
 */
class ActionRegistry {
    private val handlers = mutableMapOf<String, MutableList<(Any?) -> Unit>>()

    fun register(id: String, handler: (Any?) -> Unit): () -> Unit {
        handlers.getOrPut(id) { mutableListOf() }.add(handler)
        return { handlers[id]?.remove(handler) }
    }

    fun registerAll(map: Map<String, (Any?) -> Unit>) = map.forEach { (id, h) -> register(id, h) }

    fun dispatch(id: String, payload: Any? = null) {
        val list = handlers[id]
        if (list.isNullOrEmpty()) {
            Log.d("ComposeForge", "Keine Logik für Action '$id' registriert")
            return
        }
        list.toList().forEach { it(payload) }
    }
}
`;
}

export function mainActivitySource(pkg: string): string {
  return `package ${pkg}

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val actions = ActionRegistry().apply { bindAppLogic() }
        setContent { AppTheme { GeneratedApp(actions) } }
    }
}
`;
}
