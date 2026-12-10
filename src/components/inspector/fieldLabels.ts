/**
 * Display labels for element properties.
 *
 * Lives beside the inspector rather than in `core/` because it is UI copy, but it is *checked* by
 * `core/fieldMeta.test.ts`: every property in `ElementProps` must have a label, or a widget can
 * declare a field the inspector would show as a raw identifier (`bindSaveable`).
 */
export const FIELD_LABELS: Record<string, string> = {
  text: 'Text',
  subtitle: 'Untertitel',
  trailing: 'Rechts / Aktion',
  icon: 'Symbol / Glyph',
  items: 'Einträge (Komma)',
  spacing: 'Abstand (dp)',
  padding: 'Innenabstand (dp)',
  fontSize: 'Schrift (sp)',
  bold: 'Fett',
  align: 'Ausrichtung',
  bg: 'Hintergrund',
  bgEnd: 'Verlauf bis',
  gradientAngle: 'Verlaufswinkel',
  fg: 'Vordergrund',
  borderColor: 'Rahmenfarbe',
  borderWidth: 'Rahmenbreite',
  radius: 'Rundung (dp)',
  elevation: 'Schatten (dp)',
  opacity: 'Deckkraft',
  rotation: 'Drehung',
  placeholder: 'Platzhalter',
  checked: 'Aktiv',
  value: 'Wert',
  hidden: 'Versteckt',
  src: 'Bild',
  bind: 'Verknüpfung',
  bindSaveable: 'Speicherbar',
};
