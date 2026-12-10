/**
 * Logic block catalog — the "Lego" blocks offered in the inspector, grouped by category.
 */
import type { Block, Element, Project, Screen } from '../model';
import { resolveBinding } from '../bindings';
import {
  emptyFragment,
  kColor,
  kConstName,
  kIdent,
  kNum,
  kPascal,
  kstr,
  kTextTemplate,
  routeOf,
  safePackage,
  type BlockDef,
  type BlockFragment,
  type EmitContextLike,
} from '../widgets/shared';

function resolveConnection(block: Block, ctx: EmitContextLike) {
  const cid = block.params.connectionId;
  if (!cid) return undefined;
  return ctx.project.connections.find((c) => c.id === cid);
}

export const BLOCK_DEFS: BlockDef[] = [
  {
    type: 'widget',
    label: 'Widget-Darstellung',
    category: 'Darstellung',
    description: 'Der eigentliche Compose-Baustein des Elements.',
    defaults: {},
    eventOnly: false,
  },
  {
    type: 'dispatch',
    label: 'Action dispatchen',
    category: 'Logik',
    description: 'Ruft die dynamisch registrierte App-Logik über eine Action-ID auf.',
    defaults: { actionId: '', payload: '' },
    eventOnly: true,
    emit: (block, el, _ctx, payload) => {
      const action = block.params.actionId || el.actionId;
      if (!action) return emptyFragment();
      const value = block.params.payload || payload;
      const extra = value ? `, ${value}` : '';
      return emptyFragment({ event: [`actions.dispatch(UiActions.${kConstName(action)}${extra})`] });
    },
  },
  {
    type: 'navigate',
    label: 'Navigation',
    category: 'Verbindungen',
    description: 'Navigiert zu einem anderen Screen.',
    defaults: { targetScreen: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetScreen : block.params.targetScreen;
      if (!target || !(target in ctx.routes)) return emptyFragment();
      return emptyFragment({ event: [`onNavigate(Routes.${ctx.routes[target]})`] });
    },
  },
  {
    type: 'popBackStack',
    label: 'Zurück (popBackStack)',
    category: 'Verbindungen',
    description: 'Kehrt zum vorherigen Screen im Back-Stack zurück.',
    defaults: {},
    eventOnly: true,
    emit: () => emptyFragment({ event: ['onNavigateBack()'] }),
  },
  {
    type: 'navigateAndClear',
    label: 'Navigieren & Stack leeren',
    category: 'Verbindungen',
    description: 'Navigiert zu einem Screen und leert den bisherigen Back-Stack (popUpTo).',
    defaults: { targetScreen: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetScreen : block.params.targetScreen;
      if (!target || !(target in ctx.routes)) return emptyFragment();
      return emptyFragment({ event: [`onNavigateAndClear(Routes.${ctx.routes[target]})`] });
    },
  },
  {
    type: 'toggle',
    label: 'Sichtbarkeit umschalten',
    category: 'Verbindungen',
    description: 'Schaltet die Sichtbarkeit eines Ziel-Elements um.',
    defaults: { targetEl: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetEl : block.params.targetEl;
      if (!target || !(target in ctx.byId)) return emptyFragment();
      return emptyFragment({ event: [`visible_${target} = !visible_${target}`] });
    },
  },
  {
    type: 'show',
    label: 'Einblenden',
    category: 'Verbindungen',
    description: 'Blendet ein Ziel-Element ein.',
    defaults: { targetEl: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetEl : block.params.targetEl;
      if (!target || !(target in ctx.byId)) return emptyFragment();
      return emptyFragment({ event: [`visible_${target} = true`] });
    },
  },
  {
    type: 'hide',
    label: 'Ausblenden',
    category: 'Verbindungen',
    description: 'Blendet ein Ziel-Element aus.',
    defaults: { targetEl: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetEl : block.params.targetEl;
      if (!target || !(target in ctx.byId)) return emptyFragment();
      return emptyFragment({ event: [`visible_${target} = false`] });
    },
  },
  {
    type: 'setText',
    label: 'Text setzen',
    category: 'Verbindungen',
    description: 'Setzt Text oder Eingabewert eines Ziel-Elements.',
    defaults: { targetEl: '', text: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetEl : block.params.targetEl;
      if (!target || !(target in ctx.byId)) return emptyFragment();
      const text = conn ? (conn.param ?? '') : (block.params.text ?? '');
      // Resolve through the binding, not by guessing a generated name: a bound field writes into
      // `appState.<name>`, an unbound one into its own saveable local. This is the fix for
      // "renaming an element broke the Kotlin".
      const targetEl = ctx.byId[target];
      const binding = resolveBinding(targetEl, ctx.project, 'String', kstr(targetEl.props.text ?? ''));
      return emptyFragment({ event: [binding.writeExpr(kstr(text))] });
    },
  },
  {
    type: 'set_state',
    label: 'Gemeinsamen State setzen',
    category: 'Logik',
    description: 'Schreibt einen Wert in einen gemeinsamen Projekt-State (AppState).',
    defaults: { name: '', value: '' },
    eventOnly: true,
    emit: (block) => {
      // Check the raw param: kIdent('') returns a placeholder, so testing the converted name
      // would let an unset block emit `appState.value = …` — a write into nothing.
      const rawName = (block.params.name ?? '').trim();
      if (!rawName) return emptyFragment();
      const name = kIdent(rawName);
      const value = (block.params.value ?? '').trim();
      if (!value) return emptyFragment();
      return emptyFragment({ event: [`appState.${name} = ${value}`] });
    },
  },
  {
    type: 'log',
    label: 'Log-Eintrag',
    category: 'Standardfunktionen',
    description: 'Schreibt eine Debug-Meldung ins Android-Log.',
    defaults: { message: 'Aktion ausgelöst' },
    eventOnly: true,
    emit: (block, el) => {
      const message = block.params.message ?? el.name;
      return emptyFragment({
        imports: ['android.util.Log'],
        event: [`Log.d("ComposeForge", ${kstr(message)})`],
      });
    },
  },
  {
    type: 'toast',
    label: 'Toast anzeigen',
    category: 'Standardfunktionen',
    description: 'Zeigt eine kurze Android-Toast-Nachricht.',
    defaults: { message: 'Hallo' },
    eventOnly: true,
    emit: (block, el) => {
      const message = block.params.message ?? el.name;
      const contextVar = `toastContext_${kIdent(el.id)}_${kIdent(block.id)}`;
      return emptyFragment({
        imports: ['android.widget.Toast', 'androidx.compose.ui.platform.LocalContext'],
        prelude: [`val ${contextVar} = LocalContext.current`],
        event: [`Toast.makeText(${contextVar}, ${kstr(message)}, Toast.LENGTH_SHORT).show()`],
      });
    },
  },
  {
    type: 'mutate_state',
    label: 'State ändern (+1 / Toggle)',
    category: 'Logik',
    description: 'Erhöht, verringert, invertiert oder leert eine AppState-Variable ohne Kotlin-Syntax.',
    defaults: { name: '', op: 'increment', amount: '1' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const rawName = (block.params.name ?? '').trim();
      if (!rawName) return emptyFragment();
      const name = kIdent(rawName);
      const op = block.params.op || 'increment';
      const sv = ctx.project.sharedState.find((s) => kIdent(s.name) === name);
      const isFloat = sv?.type === 'Float';
      const rawAmt = Number.parseFloat(block.params.amount || '1') || 1;
      const amt = isFloat ? `${rawAmt}f` : String(Math.round(rawAmt));
      if (op === 'toggle') {
        // `!appState.x` only compiles for Boolean. Emitting it for an Int produced Kotlin that no
        // project could build, while the preview silently coerced the value — the exact
        // preview/export divergence this packet is about. Validation now blocks the combination
        // (`block-op-type-mismatch`); this guard keeps a stale document from emitting it anyway.
        if (sv && sv.type !== 'Boolean') return emptyFragment();
        return emptyFragment({ event: [`appState.${name} = !appState.${name}`] });
      }
      if (op === 'clear') {
        const emptyVal = sv?.type === 'Boolean' ? 'false' : sv?.type === 'Int' ? '0' : isFloat ? '0f' : '""';
        return emptyFragment({ event: [`appState.${name} = ${emptyVal}`] });
      }
      if (op === 'decrement') {
        return emptyFragment({ event: [`appState.${name} -= ${amt}`] });
      }
      return emptyFragment({ event: [`appState.${name} += ${amt}`] });
    },
  },
  {
    type: 'show_dialog',
    label: 'Dialog anzeigen',
    category: 'UI & Feedback',
    description: 'Öffnet einen Material-3-Bestätigungsdialog (AlertDialog).',
    defaults: {
      title: 'Bestätigen',
      message: 'Möchtest du fortfahren?',
      confirmLabel: 'OK',
      cancelLabel: 'Abbrechen',
    },
    eventOnly: false,
    emit: (block, el, ctx) => {
      const flag = `showDialog_${kIdent(el.id)}_${kIdent(block.id)}`;
      const title = block.params.title || 'Hinweis';
      const message = block.params.message || '';
      const confirmLabel = block.params.confirmLabel || 'OK';
      const cancelLabel = block.params.cancelLabel || 'Abbrechen';
      return emptyFragment({
        state: [`var ${flag} by remember { mutableStateOf(false) }`],
        event: [`${flag} = true`],
        ui: [
          `if (${flag}) {`,
          '    AlertDialog(',
          `        onDismissRequest = { ${flag} = false },`,
          // Dialog copy is user-visible text like any label, so it goes through the same resource
          // decision as the widgets (P1.4). The key is derived from the block, so two dialogs on one
          // element never share a string.
          `        title = { Text(${ctx.stringExpr(title, el, `dialog_title_${block.id}`)}) },`,
          `        text = { Text(${ctx.stringExpr(message, el, `dialog_message_${block.id}`)}) },`,
          `        confirmButton = { TextButton(onClick = { ${flag} = false }) { Text(${ctx.stringExpr(confirmLabel, el, `dialog_confirm_${block.id}`)}) } },`,
          `        dismissButton = { TextButton(onClick = { ${flag} = false }) { Text(${ctx.stringExpr(cancelLabel, el, `dialog_cancel_${block.id}`)}) } }`,
          '    )',
          '}',
        ],
      });
    },
  },
  {
    type: 'show_snackbar',
    label: 'Snackbar anzeigen',
    category: 'UI & Feedback',
    description: 'Zeigt eine moderne Material-3-Hinweiszeile (Snackbar).',
    defaults: { message: 'Gespeichert' },
    eventOnly: false,
    emit: (block, el, ctx) => {
      const msgState = `snackbar_${kIdent(el.id)}_${kIdent(block.id)}`;
      const message = block.params.message || 'Aktion ausgeführt';
      return emptyFragment({
        imports: ['androidx.compose.foundation.layout.padding'],
        state: [`var ${msgState} by remember { mutableStateOf<String?>(null) }`],
        event: [`${msgState} = ${ctx.stringExpr(message, el, `snackbar_${block.id}`)}`],
        ui: [
          `${msgState}?.let { msg ->`,
          '    Snackbar(',
          '        modifier = Modifier.align(Alignment.BottomCenter).padding(16.dp),',
          `        action = { TextButton(onClick = { ${msgState} = null }) { Text(stringResource(R.string.${ctx.stringRegistry.registerShared('OK', 'Snackbar-Aktion')})) } }`,
          '    ) { Text(msg) }',
          '}',
        ],
      });
    },
  },
  {
    type: 'validate_input',
    label: 'Eingabe prüfen',
    category: 'Formulare',
    description: 'Prüft ein Eingabefeld (Pflichtfeld, E-Mail, min. 6 Zeichen, Zahl) vor weiteren Aktionen.',
    defaults: { targetEl: '', rule: 'required', errorMessage: 'Bitte Eingabe prüfen.' },
    eventOnly: true,
    emit: (block, el, ctx) => {
      const targetId = block.params.targetEl || '';
      if (!targetId || !(targetId in ctx.byId)) return emptyFragment();
      const rule = block.params.rule || 'required';
      const errMsg = block.params.errorMessage || 'Bitte Eingabe prüfen.';
      const ctxVar = `valCtx_${kIdent(el.id)}_${kIdent(block.id)}`;
      // The read expression comes from the binding model, so validating a *bound* field validates the
      // value the user actually typed into `AppState`.
      const inputVar = resolveBinding(ctx.byId[targetId], ctx.project, 'String', '""').read;
      const cond =
        rule === 'email'
          ? `!${inputVar}.contains("@") || !${inputVar}.contains(".")`
          : rule === 'min6'
            ? `${inputVar}.trim().length < 6`
            : rule === 'number'
              ? `${inputVar}.toDoubleOrNull() == null`
              : `${inputVar}.isBlank()`;
      return emptyFragment({
        imports: ['android.widget.Toast', 'androidx.compose.ui.platform.LocalContext'],
        prelude: [`val ${ctxVar} = LocalContext.current`],
        // `return@run` is provided by the exporter's handler wrapper; see BlockFragment.earlyExit.
        event: [
          `if (${cond}) {`,
          `    Toast.makeText(${ctxVar}, ${kstr(errMsg)}, Toast.LENGTH_SHORT).show()`,
          '    return@run',
          '}',
        ],
        earlyExit: true,
      });
    },
  },
  {
    type: 'http_get',
    label: 'HTTP-Daten laden (GET)',
    category: 'Daten & API',
    description:
      'Lädt Text oder JSON per Coroutine von einer URL in eine AppState-Variable. Optional wird ein '
      + 'JSON-Feld (auch verschachtelt: a.b oder a[0].b) extrahiert und ein Fehler-Flag gesetzt.',
    defaults: {
      url: 'https://api.example.com/status',
      targetState: '',
      jsonField: '',
      fallback: 'Offline-Wert',
      errorState: '',
      timeoutSeconds: '8',
    },
    eventOnly: true,
    emit: (block, el, ctx) => {
      const rawTarget = (block.params.targetState ?? '').trim();
      const url = (block.params.url ?? '').trim();
      const jsonField = (block.params.jsonField ?? '').trim();
      const fallback = block.params.fallback ?? 'Offline-Wert';
      const rawErrorTarget = (block.params.errorState ?? '').trim();
      const errorState = rawErrorTarget ? kIdent(rawErrorTarget) : '';
      const timeoutParsed = Number.parseInt(block.params.timeoutSeconds ?? '8', 10);
      const timeoutSeconds = Number.isFinite(timeoutParsed)
        ? Math.min(60, Math.max(1, timeoutParsed))
        : 8;
      // Verify the raw params, not the converted identifiers (kIdent('') is truthy).
      if (!rawTarget || !url) return emptyFragment();
      const targetState = kIdent(rawTarget);

      // The target state's Kotlin type decides how the loaded value is coerced, so the emitted code
      // type-checks even when the user picks an Int or Boolean state.
      const targetVar = ctx.project.sharedState.find((sv) => kIdent(sv.name) === targetState);
      const targetType = targetVar?.type ?? 'String';

      const scopeVar = `httpScope_${kIdent(el.id)}_${kIdent(block.id)}`;
      const resultVar = `httpResult_${kIdent(el.id)}_${kIdent(block.id)}`;
      const valueLiteral = kstr(fallback);

      const convert = (expr: string): string => {
        switch (targetType) {
          case 'Int':
            return `${expr}.trim().toIntOrNull() ?: (${valueLiteral}).trim().toIntOrNull() ?: 0`;
          case 'Float':
            return `${expr}.trim().toFloatOrNull() ?: (${valueLiteral}).trim().toFloatOrNull() ?: 0f`;
          case 'Boolean':
            return `${expr}.trim().equals("true", ignoreCase = true)`;
          default:
            return expr;
        }
      };

      const extract = jsonField
        ? `cfJsonField(cfHttpText(body), ${kstr(jsonField)}) ?: ${valueLiteral}`
        : `cfHttpText(body)`;

      return emptyFragment({
        imports: ['kotlinx.coroutines.Dispatchers', 'kotlinx.coroutines.launch', 'kotlinx.coroutines.withContext'],
        prelude: [`val ${scopeVar} = rememberCoroutineScope()`],
        event: [
          `${scopeVar}.launch {`,
          `    val ${resultVar} = withContext(Dispatchers.IO) {`,
          `        runCatching { cfHttpGet(${kstr(url)}, ${timeoutSeconds}) }`,
          '    }',
          `    ${resultVar}.fold(`,
          '        onSuccess = { body ->',
          `            appState.${targetState} = ${convert(extract)}`,
          ...(errorState ? [`            appState.${errorState} = false`] : []),
          '        },',
          '        onFailure = {',
          `            appState.${targetState} = ${convert(valueLiteral)}`,
          ...(errorState ? [`            appState.${errorState} = true`] : []),
          '        },',
          '    )',
          '}',
        ],
      });
    },
  },
];

export const BLOCK_MAP: Record<string, BlockDef> = Object.fromEntries(
  BLOCK_DEFS.map((b) => [b.type, b]),
);
