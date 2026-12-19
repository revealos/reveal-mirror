import { createPanel } from '../lib/panel.tsx';

/**
 * Put into the page in front of the user only when they click Mirror's toolbar button, to show or
 * hide Mirror's panel. It reads nothing from the page. It is not listed in the manifest and runs
 * nowhere on its own.
 */
export default defineUnlistedScript(() => {
  const scope = globalThis as typeof globalThis & { mirrorPanel?: ReturnType<typeof createPanel> };
  scope.mirrorPanel ??= createPanel();
  scope.mirrorPanel.toggle();
});
