/** Smart mode is on unless the person turns it off; set-up recommends it. */
export const SMART_MODE = 'smartMode';

export async function smartModeOn(): Promise<boolean> {
  const stored = (await browser.storage.local.get(SMART_MODE))[SMART_MODE];
  return stored !== false;
}

export async function setSmartMode(on: boolean): Promise<void> {
  await browser.storage.local.set({ [SMART_MODE]: on });
}
