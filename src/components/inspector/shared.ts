/**
 * The props the inspector regions share.
 *
 * The regions used to be closures inside `InspectorPanel` and captured whatever they liked, which is
 * why the file grew to 2000 lines: every new section could reach any state in the panel. Moving them
 * out forced those dependencies to become explicit, and this file is where they are named.
 */
import type { ConnAction } from '../../core/model';
import type { DocumentController } from '../../hooks/useDocument';

/**
 * Human labels for connection actions.
 *
 * Shared rather than duplicated because both the logic region and the connection editor name the
 * same actions; two copies is how they drift ("Zurück" vs "Zurück (popBackStack)").
 */
export const NAV_ACTIONS: Record<ConnAction, string> = {
  navigate: 'Navigiere zu Screen',
  popBackStack: 'Zurück (popBackStack)',
  navigateAndClear: 'Navigieren & Stack leeren',
  toggle: 'Sichtbarkeit umschalten',
  show: 'Einblenden',
  hide: 'Ausblenden',
  setText: 'Text setzen',
};

/** The four tabs of the right-hand panel. */
export type InspectorPage = 'props' | 'motion' | 'logic' | 'project';

/** Navigation callbacks the panel forwards to the regions that open another surface. */
export interface InspectorNavigation {
  onPageChange: (page: InspectorPage) => void;
  onOpenPlugins: () => void;
  onOpenTheme: () => void;
  onOpenTimeline: () => void;
}

/** What every region needs: the document and somewhere to navigate to. */
export interface RegionProps extends InspectorNavigation {
  doc: DocumentController;
}
