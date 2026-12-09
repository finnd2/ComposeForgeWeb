import type { Element, Project } from './model';

export type EnterPreset =
  | 'none'
  | 'fade'
  | 'slideUp'
  | 'slideDown'
  | 'slideLeft'
  | 'slideRight'
  | 'scale'
  | 'bounce';

export type TapPreset = 'none' | 'pressScale' | 'pulse' | 'shake';

export type LoopPreset = 'none' | 'pulse' | 'float' | 'spin';

export type EasingKind =
  | 'easeOut'
  | 'easeInOut'
  | 'linear'
  | 'springGentle'
  | 'springBouncy'
  | 'springSnappy';

export type ScreenTransitionType = 'none' | 'fade' | 'slideHorizontal' | 'slideUp' | 'scale';

export interface EnterAnimation {
  preset: EnterPreset;
  delayMs: number;
  durationMs: number;
  easing: EasingKind;
  distanceDp: number;
}

export interface TapAnimation {
  preset: TapPreset;
  scale: number;
  durationMs: number;
}

export interface LoopAnimation {
  preset: LoopPreset;
  durationMs: number;
  amplitude: number;
}

export interface ElementMotion {
  enter: EnterAnimation;
  tap: TapAnimation;
  loop: LoopAnimation;
}

export interface ScreenTransition {
  type: ScreenTransitionType;
  durationMs: number;
}

export interface MotionTransform {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
  rotationDeg: number;
}

export const ENTER_PRESETS: Array<{ id: EnterPreset; label: string; hint: string }> = [
  { id: 'none', label: 'Keine', hint: 'Sofort sichtbar' },
  { id: 'fade', label: 'Einblenden', hint: 'Sanfter Opacity-Fade' },
  { id: 'slideUp', label: 'Hochgleiten', hint: 'Kommt weich von unten' },
  { id: 'slideDown', label: 'Herabgleiten', hint: 'Kommt weich von oben' },
  { id: 'slideLeft', label: 'Von rechts', hint: 'Gleitet nach links ein' },
  { id: 'slideRight', label: 'Von links', hint: 'Gleitet nach rechts ein' },
  { id: 'scale', label: 'Pop-In', hint: 'Skaliert weich auf 100 %' },
  { id: 'bounce', label: 'Bounce-In', hint: 'Federnder Einstieg' },
];

export const TAP_PRESETS: Array<{ id: TapPreset; label: string; hint: string }> = [
  { id: 'none', label: 'Kein Effekt', hint: 'Standard-Klick' },
  { id: 'pressScale', label: 'Feder-Druck', hint: 'Skaliert beim Tippen kurz ein' },
  { id: 'pulse', label: 'Pop-Impuls', hint: 'Kurzes Aufpoppen beim Klick' },
  { id: 'shake', label: 'Wackeln', hint: 'Ideal für Fehler-Feedback' },
];

export const LOOP_PRESETS: Array<{ id: LoopPreset; label: string; hint: string }> = [
  { id: 'none', label: 'Aus', hint: 'Keine Endlos-Animation' },
  { id: 'pulse', label: 'Pulsieren', hint: 'Sanftes Atmen (Scale & Alpha)' },
  { id: 'float', label: 'Schweben', hint: 'Leichte Auf-und-Ab-Bewegung' },
  { id: 'spin', label: 'Rotation', hint: 'Gleichmäßige 360°-Drehung' },
];

export const EASING_OPTIONS: Array<{
  id: EasingKind;
  label: string;
  css: string;
  svgPath: string;
}> = [
  {
    id: 'easeOut',
    label: 'Ease Out',
    css: 'cubic-bezier(0.16, 1, 0.3, 1)',
    svgPath: 'M 2 22 C 6 4, 14 2, 26 2',
  },
  {
    id: 'easeInOut',
    label: 'Ease In-Out',
    css: 'cubic-bezier(0.65, 0, 0.35, 1)',
    svgPath: 'M 2 22 C 12 22, 16 2, 26 2',
  },
  {
    id: 'linear',
    label: 'Linear',
    css: 'linear',
    svgPath: 'M 2 22 L 26 2',
  },
  {
    id: 'springGentle',
    label: 'Spring Sanft',
    css: 'cubic-bezier(0.22, 1.12, 0.36, 1)',
    svgPath: 'M 2 22 C 7 5, 13 -1, 19 3 C 22 4, 24 2, 26 2',
  },
  {
    id: 'springBouncy',
    label: 'Spring Bouncy',
    css: 'cubic-bezier(0.34, 1.48, 0.44, 1)',
    svgPath: 'M 2 22 C 6 2, 11 -3, 16 5 C 19 8, 22 0, 26 2',
  },
  {
    id: 'springSnappy',
    label: 'Spring Snappy',
    css: 'cubic-bezier(0.2, 1.2, 0.3, 1)',
    svgPath: 'M 2 22 C 4 2, 10 1, 16 2.5 C 20 3, 23 2, 26 2',
  },
];

export const SCREEN_TRANSITIONS: Array<{ id: ScreenTransitionType; label: string }> = [
  { id: 'fade', label: 'Fade (Weich)' },
  { id: 'slideHorizontal', label: 'Slide Horizontal' },
  { id: 'slideUp', label: 'Slide von unten' },
  { id: 'scale', label: 'Scale + Fade' },
  { id: 'none', label: 'Kein Übergang' },
];

export function createDefaultMotion(): ElementMotion {
  return {
    enter: {
      preset: 'none',
      delayMs: 0,
      durationMs: 420,
      easing: 'easeOut',
      distanceDp: 24,
    },
    tap: {
      preset: 'none',
      scale: 0.94,
      durationMs: 140,
    },
    loop: {
      preset: 'none',
      durationMs: 1800,
      amplitude: 6,
    },
  };
}

export function createDefaultScreenTransition(): ScreenTransition {
  return { type: 'slideHorizontal', durationMs: 280 };
}

const VALID_ENTER = new Set<EnterPreset>(ENTER_PRESETS.map((p) => p.id));
const VALID_TAP = new Set<TapPreset>(TAP_PRESETS.map((p) => p.id));
const VALID_LOOP = new Set<LoopPreset>(LOOP_PRESETS.map((p) => p.id));
const VALID_EASING = new Set<EasingKind>(EASING_OPTIONS.map((p) => p.id));
const VALID_TRANSITION = new Set<ScreenTransitionType>(SCREEN_TRANSITIONS.map((p) => p.id));

export function normalizeElementMotion(raw: unknown): ElementMotion {
  const def = createDefaultMotion();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  const rawEnter = (obj.enter && typeof obj.enter === 'object' ? obj.enter : {}) as Record<
    string,
    unknown
  >;
  const rawTap = (obj.tap && typeof obj.tap === 'object' ? obj.tap : {}) as Record<string, unknown>;
  const rawLoop = (obj.loop && typeof obj.loop === 'object' ? obj.loop : {}) as Record<
    string,
    unknown
  >;

  return {
    enter: {
      preset: VALID_ENTER.has(rawEnter.preset as EnterPreset)
        ? (rawEnter.preset as EnterPreset)
        : def.enter.preset,
      delayMs: Math.max(0, Math.min(5000, Math.round(Number(rawEnter.delayMs ?? def.enter.delayMs) || 0))),
      durationMs: Math.max(
        80,
        Math.min(4000, Math.round(Number(rawEnter.durationMs ?? def.enter.durationMs) || def.enter.durationMs)),
      ),
      easing: VALID_EASING.has(rawEnter.easing as EasingKind)
        ? (rawEnter.easing as EasingKind)
        : def.enter.easing,
      distanceDp: Math.max(
        4,
        Math.min(160, Math.round(Number(rawEnter.distanceDp ?? def.enter.distanceDp) || def.enter.distanceDp)),
      ),
    },
    tap: {
      preset: VALID_TAP.has(rawTap.preset as TapPreset) ? (rawTap.preset as TapPreset) : def.tap.preset,
      scale: Math.max(0.75, Math.min(1.25, Number(rawTap.scale ?? def.tap.scale) || def.tap.scale)),
      durationMs: Math.max(
        60,
        Math.min(800, Math.round(Number(rawTap.durationMs ?? def.tap.durationMs) || def.tap.durationMs)),
      ),
    },
    loop: {
      preset: VALID_LOOP.has(rawLoop.preset as LoopPreset)
        ? (rawLoop.preset as LoopPreset)
        : def.loop.preset,
      durationMs: Math.max(
        300,
        Math.min(8000, Math.round(Number(rawLoop.durationMs ?? def.loop.durationMs) || def.loop.durationMs)),
      ),
      amplitude: Math.max(
        1,
        Math.min(40, Math.round(Number(rawLoop.amplitude ?? def.loop.amplitude) || def.loop.amplitude)),
      ),
    },
  };
}

export function normalizeScreenTransition(raw: unknown): ScreenTransition {
  const def = createDefaultScreenTransition();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  return {
    type: VALID_TRANSITION.has(obj.type as ScreenTransitionType)
      ? (obj.type as ScreenTransitionType)
      : def.type,
    durationMs: Math.max(
      80,
      Math.min(1500, Math.round(Number(obj.durationMs ?? def.durationMs) || def.durationMs)),
    ),
  };
}

export function hasAnyAnimation(el: Element): boolean {
  const m = el.animations;
  if (!m) return false;
  return m.enter.preset !== 'none' || m.tap.preset !== 'none' || m.loop.preset !== 'none';
}

export function projectHasAnimations(project: Project): boolean {
  return project.screens.some((s) => s.elements.some((el) => hasAnyAnimation(el)));
}

/**
 * Pure easing evaluator returning progress in [0..~1.15] (spring presets intentionally overshoot slightly).
 */
export function evaluateEasing(easing: EasingKind, rawT: number): number {
  const t = Math.max(0, Math.min(1, rawT));
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  switch (easing) {
    case 'linear':
      return t;
    case 'easeOut':
      return 1 - Math.pow(1 - t, 3);
    case 'easeInOut':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'springGentle':
      return 1 - Math.exp(-5.5 * t) * Math.cos(t * Math.PI * 2.1);
    case 'springBouncy':
      return 1 - Math.exp(-4.2 * t) * Math.cos(t * Math.PI * 3.1);
    case 'springSnappy':
      return 1 - Math.exp(-7.5 * t) * Math.cos(t * Math.PI * 1.8);
    default:
      return 1 - Math.pow(1 - t, 3);
  }
}

/**
 * Computes exact visual transform values for an element at `timeMs` along the screen timeline.
 * Used both for interactive Canvas scrubbing/playback and unit-tested animation math.
 */
export function evaluateElementMotionAtTime(
  motion: ElementMotion | undefined,
  timeMs: number,
): MotionTransform {
  const out: MotionTransform = {
    opacity: 1,
    translateX: 0,
    translateY: 0,
    scale: 1,
    rotationDeg: 0,
  };
  if (!motion) return out;

  const { enter, loop } = motion;

  if (enter.preset !== 'none') {
    const localT = (timeMs - enter.delayMs) / Math.max(1, enter.durationMs);
    if (localT <= 0) {
      out.opacity = 0;
      const d = enter.distanceDp;
      if (enter.preset === 'slideUp') out.translateY += d;
      else if (enter.preset === 'slideDown') out.translateY -= d;
      else if (enter.preset === 'slideLeft') out.translateX += d;
      else if (enter.preset === 'slideRight') out.translateX -= d;
      else if (enter.preset === 'scale') out.scale *= 0.82;
      else if (enter.preset === 'bounce') {
        out.scale *= 0.68;
        out.translateY += Math.round(d * 0.6);
      }
      return out;
    }

    const clamped = Math.min(1, localT);
    const eased = evaluateEasing(
      enter.preset === 'bounce' && enter.easing === 'easeOut' ? 'springBouncy' : enter.easing,
      clamped,
    );
    const inv = 1 - eased;
    out.opacity *= Math.max(0, Math.min(1, clamped * 1.35));

    const d = enter.distanceDp;
    if (enter.preset === 'slideUp') out.translateY += d * inv;
    else if (enter.preset === 'slideDown') out.translateY -= d * inv;
    else if (enter.preset === 'slideLeft') out.translateX += d * inv;
    else if (enter.preset === 'slideRight') out.translateX -= d * inv;
    else if (enter.preset === 'scale') out.scale *= 0.82 + 0.18 * eased;
    else if (enter.preset === 'bounce') {
      out.scale *= 0.68 + 0.32 * eased;
      out.translateY += d * 0.6 * inv;
    }
  }

  if (loop.preset !== 'none') {
    const phase = ((timeMs % loop.durationMs) / Math.max(1, loop.durationMs)) * Math.PI * 2;
    if (loop.preset === 'pulse') {
      const wave = (Math.sin(phase) + 1) / 2;
      const factor = 1 + (loop.amplitude / 100) * wave;
      out.scale *= factor;
      out.opacity *= 0.86 + 0.14 * wave;
    } else if (loop.preset === 'float') {
      out.translateY += Math.sin(phase) * loop.amplitude;
    } else if (loop.preset === 'spin') {
      out.rotationDeg += ((timeMs % loop.durationMs) / Math.max(1, loop.durationMs)) * 360;
    }
  }

  return out;
}

/**
 * Computes staggered enter delays sorted top-to-bottom, left-to-right.
 */
export function computeStaggeredDelays(
  elements: Element[],
  stepMs = 80,
  startMs = 0,
): Array<{ id: string; delayMs: number }> {
  const ordered = [...elements].sort((a, b) => a.y - b.y || a.x - b.x);
  return ordered.map((el, idx) => ({
    id: el.id,
    delayMs: startMs + idx * Math.max(20, stepMs),
  }));
}

export function getScreenTimelineDuration(elements: Element[]): number {
  let maxMs = 1200;
  for (const el of elements) {
    const m = el.animations;
    if (!m) continue;
    if (m.enter.preset !== 'none') {
      maxMs = Math.max(maxMs, m.enter.delayMs + m.enter.durationMs + 200);
    }
    if (m.loop.preset !== 'none') {
      maxMs = Math.max(maxMs, m.loop.durationMs);
    }
  }
  return Math.min(6000, Math.ceil(maxMs / 250) * 250);
}

/**
 * Generates `MotionHelpers.kt` with 100% native Jetpack Compose animation modifiers.
 */
export function generateMotionHelpersKotlin(pkg: string): string {
  return [
    `package ${pkg}`,
    '',
    'import androidx.compose.animation.core.Animatable',
    'import androidx.compose.animation.core.FastOutSlowInEasing',
    'import androidx.compose.animation.core.LinearEasing',
    'import androidx.compose.animation.core.LinearOutSlowInEasing',
    'import androidx.compose.animation.core.RepeatMode',
    'import androidx.compose.animation.core.Spring',
    'import androidx.compose.animation.core.animateFloat',
    'import androidx.compose.animation.core.animateFloatAsState',
    'import androidx.compose.animation.core.infiniteRepeatable',
    'import androidx.compose.animation.core.rememberInfiniteTransition',
    'import androidx.compose.animation.core.spring',
    'import androidx.compose.animation.core.tween',
    'import androidx.compose.foundation.gestures.awaitFirstDown',
    'import androidx.compose.foundation.gestures.waitForUpOrCancellation',
    'import androidx.compose.runtime.Composable',
    'import androidx.compose.runtime.LaunchedEffect',
    'import androidx.compose.runtime.getValue',
    'import androidx.compose.runtime.mutableStateOf',
    'import androidx.compose.runtime.remember',
    'import androidx.compose.runtime.setValue',
    'import androidx.compose.ui.Modifier',
    'import androidx.compose.ui.composed',
    'import androidx.compose.ui.graphics.graphicsLayer',
    'import androidx.compose.ui.input.pointer.pointerInput',
    'import androidx.compose.ui.platform.LocalDensity',
    'import androidx.compose.ui.unit.dp',
    'import kotlinx.coroutines.delay',
    '',
    '/** Generiert von ComposeForge – native Jetpack-Compose-Motion-Modifier. */',
    'fun Modifier.cfEnterMotion(',
    '    preset: String,',
    '    delayMs: Int = 0,',
    '    durationMs: Int = 420,',
    '    easing: String = "easeOut",',
    '    distanceDp: Float = 24f',
    '): Modifier = composed {',
    '    if (preset == "none") return@composed this',
    '    val progress = remember { Animatable(0f) }',
    '    val density = LocalDensity.current',
    '    LaunchedEffect(preset, delayMs, durationMs) {',
    '        if (delayMs > 0) delay(delayMs.toLong())',
    '        val spec = when (easing) {',
    '            "linear" -> tween<Float>(durationMs, easing = LinearEasing)',
    '            "easeInOut" -> tween<Float>(durationMs, easing = FastOutSlowInEasing)',
    '            "springGentle" -> spring<Float>(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessLow)',
    '            "springBouncy" -> spring<Float>(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow)',
    '            "springSnappy" -> spring<Float>(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = Spring.StiffnessMedium)',
    '            else -> tween<Float>(durationMs, easing = LinearOutSlowInEasing)',
    '        }',
    '        progress.animateTo(1f, animationSpec = spec)',
    '    }',
    '    val p = progress.value',
    '    val inv = 1f - p',
    '    val distPx = with(density) { distanceDp.dp.toPx() }',
    '    graphicsLayer {',
    '        alpha = (p * 1.25f).coerceIn(0f, 1f)',
    '        when (preset) {',
    '            "slideUp" -> translationY = distPx * inv',
    '            "slideDown" -> translationY = -distPx * inv',
    '            "slideLeft" -> translationX = distPx * inv',
    '            "slideRight" -> translationX = -distPx * inv',
    '            "scale" -> {',
    '                val sc = 0.82f + 0.18f * p',
    '                scaleX = sc',
    '                scaleY = sc',
    '            }',
    '            "bounce" -> {',
    '                val sc = 0.68f + 0.32f * p',
    '                scaleX = sc',
    '                scaleY = sc',
    '                translationY = distPx * 0.6f * inv',
    '            }',
    '        }',
    '    }',
    '}',
    '',
    'fun Modifier.cfTapMotion(',
    '    preset: String,',
    '    targetScale: Float = 0.94f,',
    '    durationMs: Int = 140',
    '): Modifier = composed {',
    '    if (preset == "none") return@composed this',
    '    var pressed by remember { mutableStateOf(false) }',
    '    val scale by animateFloatAsState(',
    '        targetValue = when {',
    '            !pressed -> 1f',
    '            preset == "pulse" -> 1.06f',
    '            else -> targetScale',
    '        },',
    '        animationSpec = tween(durationMillis = durationMs),',
    '        label = "cfTapScale"',
    '    )',
    '    val shakeX by animateFloatAsState(',
    '        targetValue = if (pressed && preset == "shake") 6f else 0f,',
    '        animationSpec = spring(dampingRatio = Spring.DampingRatioHighBouncy, stiffness = Spring.StiffnessHigh),',
    '        label = "cfTapShake"',
    '    )',
    '    this',
    '        .pointerInput(preset) {',
    '            while (true) {',
    '                awaitPointerEventScope {',
    '                    awaitFirstDown(requireUnconsumed = false)',
    '                    pressed = true',
    '                    waitForUpOrCancellation()',
    '                    pressed = false',
    '                }',
    '            }',
    '        }',
    '        .graphicsLayer {',
    '            scaleX = scale',
    '            scaleY = scale',
    '            translationX = shakeX',
    '        }',
    '}',
    '',
    'fun Modifier.cfLoopMotion(',
    '    preset: String,',
    '    durationMs: Int = 1800,',
    '    amplitude: Float = 6f',
    '): Modifier = composed {',
    '    if (preset == "none") return@composed this',
    '    val transition = rememberInfiniteTransition(label = "cfLoop")',
    '    val density = LocalDensity.current',
    '    when (preset) {',
    '        "pulse" -> {',
    '            val factor by transition.animateFloat(',
    '                initialValue = 1f,',
    '                targetValue = 1f + (amplitude / 100f),',
    '                animationSpec = infiniteRepeatable(',
    '                    animation = tween(durationMs / 2, easing = FastOutSlowInEasing),',
    '                    repeatMode = RepeatMode.Reverse',
    '                ),',
    '                label = "cfPulse"',
    '            )',
    '            graphicsLayer { scaleX = factor; scaleY = factor }',
    '        }',
    '        "float" -> {',
    '            val ampPx = with(density) { amplitude.dp.toPx() }',
    '            val offsetY by transition.animateFloat(',
    '                initialValue = -ampPx,',
    '                targetValue = ampPx,',
    '                animationSpec = infiniteRepeatable(',
    '                    animation = tween(durationMs / 2, easing = FastOutSlowInEasing),',
    '                    repeatMode = RepeatMode.Reverse',
    '                ),',
    '                label = "cfFloat"',
    '            )',
    '            graphicsLayer { translationY = offsetY }',
    '        }',
    '        "spin" -> {',
    '            val angle by transition.animateFloat(',
    '                initialValue = 0f,',
    '                targetValue = 360f,',
    '                animationSpec = infiniteRepeatable(',
    '                    animation = tween(durationMs, easing = LinearEasing),',
    '                    repeatMode = RepeatMode.Restart',
    '                ),',
    '                label = "cfSpin"',
    '            )',
    '            graphicsLayer { rotationZ = angle }',
    '        }',
    '        else -> this',
    '    }',
    '}',
    '',
  ].join('\n');
}
