// End-to-end check that every word on Mirror's dark card can be read and keeps to its margins:
//   pnpm e2e
// Measures the colours Chrome draws, not the ones the styles ask for, because the card is partly
// see-through and the panel and the popup resolve the same styles differently. Both are checked in
// light and dark mode, over a white page, which makes the card as pale as it gets.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { artifacts, launch, sleep, step } from './browser.mjs';
import { startFakeXero, TRUST_STAND_IN } from './fake-xero.mjs';

/** The least contrast WCAG 2 AA allows for text of this size. */
const LEAST = 4.5;
/** The card's side margin, and the least space above a section's first line and below its last. */
const SIDE = 14;
const ENDS = 11;
/** Drawn large, so thin strokes reach their full colour. */
const SCALE = 4;

const { server, port } = await startFakeXero();
const hosts = ['go.xero.com', 'app.dext.com', 'other.test'];
const { browser, id } = await launch([
  `--host-resolver-rules=${hosts.map((host) => `MAP ${host} 127.0.0.1:${port}`).join(', ')}`,
  TRUST_STAND_IN,
]);

/**
 * Runs in the page: each piece of text on the card, where it is, and how far it is from the
 * card's edges. Given a time, it is put in the week's line first; given a name, it is the client's.
 */
function textOnCard(time, name) {
  const card = this.querySelector('.strip');
  if (!card) return [];
  if (time) card.querySelector('.week-line strong').firstChild.nodeValue = time;
  if (name) card.querySelector('.client-label').firstChild.nodeValue = name;
  const edge = card.getBoundingClientRect();
  /** The space from the text to the lines above and below its section. */
  const ends = (element, line) => {
    const section = element.closest('.now, .mark-line, .stat, .week-line').getBoundingClientRect();
    return Math.min(line.top - section.top, section.bottom - line.bottom);
  };
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  const found = [];
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue.trim();
    if (!text) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    for (const line of range.getClientRects()) {
      const left = Math.max(line.left, edge.left + 12);
      const right = Math.min(line.right, edge.right - 12);
      const top = Math.max(line.top, edge.top + 2);
      const bottom = Math.min(line.bottom, edge.bottom - 2);
      if (right > left && bottom > top) {
        found.push({
          text,
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
          side: Math.min(line.left - edge.left, edge.right - line.right),
          ends: ends(walker.currentNode.parentElement, line),
        });
      }
    }
  }
  // Words in a box to type in, which are not text in the document.
  for (const box of card.querySelectorAll('input')) {
    const { left, right, top, bottom } = box.getBoundingClientRect();
    const [x, y] = [left + 8, top + 6];
    found.push({
      text: box.value || box.placeholder,
      x,
      y,
      width: right - 8 - x,
      height: bottom - 6 - y,
      side: Math.min(left - edge.left, edge.right - right),
      ends: ends(box, { top, bottom }),
    });
  }
  return found;
}

/** Runs in a blank page: the contrast between each area's background and the text drawn on it. */
async function contrasts(image, areas, scale) {
  const bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  context.drawImage(bitmap, 0, 0);
  const light = (rgb) => {
    const [r, g, b] = [rgb >> 16, (rgb >> 8) & 255, rgb & 255].map((value) => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const hex = (rgb) => `#${rgb.toString(16).padStart(6, '0')}`;
  return areas.map((area) => {
    const { data } = context.getImageData(
      Math.round(area.x * scale),
      Math.round(area.y * scale),
      Math.max(1, Math.round(area.width * scale)),
      Math.max(1, Math.round(area.height * scale)),
    );
    const counts = new Map();
    for (let i = 0; i < data.length; i += 4) {
      const rgb = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
    }
    // The commonest colour is the background. The text is the colour furthest from it, leaving out
    // the odd stray pixel.
    const [back] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));
    let text = back;
    for (const [rgb, count] of counts) {
      if (count >= 8 && ratio(light(rgb), light(back)) > ratio(light(text), light(back))) {
        text = rgb;
      }
    }
    return {
      text: area.text,
      ratio: ratio(light(text), light(back)),
      colours: `${hex(text)} on ${hex(back)}`,
    };
  });
}

try {
  const browserCdp = await browser.target().createCDPSession();
  // Opened behind the page being measured, which stays the one in front.
  const behind = async (url) => {
    const { targetId } = await browserCdp.send('Target.createTarget', { url, background: true });
    return (await browser.waitForTarget((t) => t._targetId === targetId)).page();
  };
  const page = (await browser.pages())[0] ?? (await browser.newPage());
  await page.setViewport({ width: 400, height: 520, deviceScaleFactor: SCALE });
  await page.bringToFront();
  const reader = await behind('about:blank');
  const popup = await behind(`chrome-extension://${id}/popup.html`);
  await popup.setViewport({ width: 272, height: 520, deviceScaleFactor: SCALE });

  /** Mirror's panel is closed to the page's scripts, so it is reached the way developer tools do. */
  const panelRoot = async (cdp) => {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (node) =>
      node.nodeName === 'MIRROR-PANEL'
        ? node
        : (node.children ?? []).reduce((hit, child) => hit ?? find(child), null);
    const host = find(root);
    assert.ok(host?.shadowRoots?.[0], 'the panel is open');
    return cdp.send('DOM.resolveNode', { backendNodeId: host.shadowRoots[0].backendNodeId });
  };
  const documentRoot = (cdp) => cdp.send('Runtime.evaluate', { expression: 'document' });

  /** The text on the card in a tab, with a time in the week's line or a client's name if given. */
  const read = async (tab, rootOf, time = null, name = null) => {
    const cdp = await tab.createCDPSession();
    const found = await rootOf(cdp);
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId: (found.object ?? found.result).objectId,
      functionDeclaration: textOnCard.toString(),
      arguments: [{ value: time }, { value: name }],
      returnByValue: true,
    });
    await cdp.detach();
    return result.value;
  };

  const failures = [];
  const checkMargins = (name, areas) => {
    for (const { text, side, ends } of areas) {
      if (side < SIDE) failures.push(`${name}: "${text}" is ${side.toFixed(1)}px from the side`);
      if (ends < ENDS)
        failures.push(`${name}: "${text}" is ${ends.toFixed(1)}px from the end of its section`);
    }
  };
  const measure = async (name, tab, rootOf, expected) => {
    for (const mode of ['light', 'dark']) {
      await tab.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: mode }]);
      let measured = [];
      // A running time can change between reading where the text is and drawing it, so text that
      // seems too faint is looked at again. Text that really is too faint is faint every time.
      for (let look = 0; look < 4; look++) {
        await sleep(400);
        const areas = await read(tab, rootOf);
        const image = await tab.screenshot({
          encoding: 'base64',
          path: join(artifacts, `card-${name.replaceAll(/\W+/g, '-')}-${mode}.png`),
        });
        measured = await reader.evaluate(contrasts, image, areas, SCALE);
        if (look === 0) checkMargins(`${name}, ${mode}`, areas);
        if (measured.length && measured.every((m) => m.ratio >= LEAST)) break;
      }
      for (const words of expected) {
        assert.ok(
          measured.some((m) => m.text.includes(words)),
          `${name}, ${mode}: "${words}" is on the card`,
        );
      }
      const least = measured.reduce((a, b) => (b.ratio < a.ratio ? b : a));
      step(
        `${name}, ${mode}: ${measured.length} pieces of text, least ${least.ratio.toFixed(1)}:1`,
      );
      for (const m of measured) {
        if (m.ratio < LEAST) {
          failures.push(`${name}, ${mode}: "${m.text}" ${m.ratio.toFixed(2)}:1 (${m.colours})`);
        }
      }
    }
  };

  /** Puts the panel over a white page that keeps only the link Mirror reads the client from. */
  const openPanel = async () => {
    await page.evaluate(() => {
      for (const node of [...document.body.children]) {
        if (node.tagName !== 'NAV') node.remove();
        else node.style.cssText = 'position:fixed;left:-900px';
      }
      document.body.style.background = '#fff';
    });
    await page.triggerExtensionAction((await browser.extensions()).get(id));
    await sleep(1000);
  };
  const both = async (name, expected) => {
    await openPanel();
    await measure(`panel ${name}`, page, panelRoot, expected);
    await page.keyboard.press('Escape');
    await popup.reload({ waitUntil: 'load' });
    // Chrome draws a tab behind another only while something in it moves, and a picture of it waits
    // for the next time it draws. While Mirror is paused nothing moves, so a dot in the corner does.
    await popup.evaluate(() => {
      const dot = document.createElement('i');
      dot.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;background:#888';
      document.body.append(dot);
      dot.animate([{ opacity: 0.2 }, { opacity: 0.8 }], { duration: 400, iterations: Infinity });
    });
    await sleep(800);
    await measure(`popup ${name}`, popup, documentRoot, expected);
  };
  const always = ['Today', 'Clients', 'To check', 'This week so far', 'Your week'];

  // Leads to a client in Xero, so there is time to show and a client to name.
  await page.goto('https://go.xero.com/app/!AAAA!/homepage');
  await sleep(4000);
  await popup.reload({ waitUntil: 'load' });
  await popup.waitForSelector('.mark');
  await popup.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('mirror');
      open.onsuccess = () => resolve(open.result);
    });
    const tx = db.transaction('clients', 'readwrite');
    const [client] = await new Promise((resolve) => {
      const all = tx.objectStore('clients').getAll();
      all.onsuccess = () => resolve(all.result);
    });
    tx.objectStore('clients').put({ ...client, label: 'Harbour Bakery' });
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
    });
    db.close();
    [...document.querySelectorAll('.mark')].find((b) => b.textContent === 'Done').click();
  });
  await sleep(800);
  await both('on a client', [
    ...always,
    'Now · Xero',
    'Client 001',
    'Harbour Bakery',
    'on this client today',
    'Done',
    'Waiting on client',
  ]);

  await openPanel();
  const longName = 'HarbourBakeryAndSonsHoldingsInternationalPartnership';
  checkMargins('panel with a long name', await read(page, panelRoot, null, longName));
  checkMargins('popup with a long name', await read(popup, documentRoot, null, longName));
  /** Runs a function on the panel and gives back what it returns. */
  const inPanel = async (functionDeclaration) => {
    const cdp = await page.createCDPSession();
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId: (await panelRoot(cdp)).object.objectId,
      functionDeclaration,
      returnByValue: true,
    });
    await cdp.detach();
    return result.value;
  };
  const openBox = () =>
    inPanel('function () { this.querySelector(".client-number").click(); }').then(() => sleep(300));
  const label = () =>
    inPanel('function () { return this.querySelector(".name-box input").ariaLabel; }');
  await openBox();
  assert.equal(await label(), 'Name for Client 001');
  const naming = [...always, 'Now · Xero', 'Save', 'Cancel'];
  await measure('panel naming a client', page, panelRoot, [...naming, 'Harbour Bakery']);
  await page.keyboard.press('Backspace');
  for (const _ of 'Harbour Bakery') await page.keyboard.press('Backspace');
  await measure('panel with an empty name', page, panelRoot, [...naming, 'Client name']);

  // The owner of a practice is told that the name goes to the others in it.
  await page.keyboard.press('Escape');
  await popup.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('mirror');
      open.onsuccess = () => resolve(open.result);
    });
    const tx = db.transaction(['clients', 'meta'], 'readwrite');
    const [client] = await new Promise((resolve) => {
      const all = tx.objectStore('clients').getAll();
      all.onsuccess = () => resolve(all.result);
    });
    const practice = { id: 'x', key: 'x', salt: 'x', role: 'owner', joinedAt: Date.now() };
    tx.objectStore('meta').put(practice, 'practice');
    tx.objectStore('meta').put({ [client.orgKey]: 'x' }, 'practiceOrgs');
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
    });
    db.close();
  });
  await sleep(2500);
  await openBox();
  assert.equal(await label(), 'Name for Client 001, shared with your practice');
  await measure('panel naming a shared client', page, panelRoot, [
    ...naming,
    'Shared with your practice',
  ]);

  // A client that is gone cannot be named, as when Mirror was updated under an open page.
  await popup.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('mirror');
      open.onsuccess = () => resolve(open.result);
    });
    const tx = db.transaction('clients', 'readwrite');
    tx.objectStore('clients').clear();
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
    });
    db.close();
  });
  await page.keyboard.type('Harbour');
  await page.keyboard.press('Enter');
  await sleep(500);
  await measure('panel with a name not kept', page, panelRoot, [
    'Harbour',
    'Not saved. Reload the',
    'Today',
  ]);
  // Once for the box, once for the panel.
  await page.keyboard.press('Escape');
  await sleep(300);
  await page.keyboard.press('Escape');

  step('the longest times keep to the margins, and a short window cuts nothing off');
  // Half an hour of today on a site that is not allowed, so that the line about it shows too.
  const midnight = new Date().setHours(0, 0, 0, 0);
  const hasRoom = Date.now() - midnight > 60 * 60_000;
  await popup.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('mirror');
      open.onsuccess = () => resolve(open.result);
    });
    const tx = db.transaction('observations', 'readwrite');
    const from = Date.now() - 50 * 60_000;
    const add = (o) => tx.objectStore('observations').add({ v: 4, ...o });
    add({ kind: 'idle', ts: from, state: 'active' });
    add({ kind: 'activeTab', ts: from, tabId: 99_999 });
    const page = { provider: null, orgKey: null, workflow: 'other', source: 'none' };
    add({ kind: 'context', ts: from, tabId: 99_999, taskSource: 'none', ...page });
    for (let m = 1; m <= 30; m++) add({ kind: 'checkpoint', ts: from + m * 60_000, input: true });
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
    });
    db.close();
  });
  await openPanel();
  await popup.reload({ waitUntil: 'load' });
  await sleep(1500);
  if (hasRoom)
    for (const [where, root] of [
      [page, panelRoot],
      [popup, documentRoot],
    ])
      assert.match(JSON.stringify(await read(where, root)), /active, not counted.*Add it/);
  for (const time of ['59h 59m', '100h 00m', '167h 59m']) {
    checkMargins(`panel at ${time}`, await read(page, panelRoot, time));
    checkMargins(`popup at ${time}`, await read(popup, documentRoot, time));
  }
  await page.setViewport({ width: 400, height: 260, deviceScaleFactor: SCALE });
  checkMargins('panel in a short window', await read(page, panelRoot));
  // The panel scrolls; the card inside it is never cut.
  const hidden = await inPanel(
    'function () { const c = this.querySelector(".strip"); return c.scrollHeight - c.clientHeight; }',
  );
  if (hidden > 0) failures.push(`panel in a short window: ${hidden}px cut off`);
  await page.setViewport({ width: 400, height: 520, deviceScaleFactor: SCALE });
  await page.keyboard.press('Escape');

  await page.goto('https://app.dext.com/costs/inbox');
  await sleep(4000);
  await both('without a client', [...always, 'Now · Dext', 'Who is this for?', 'Save']);

  await page.goto('https://other.test/');
  await sleep(1000);
  await both('off an enabled site', [...always, 'Not on an enabled site', '—']);

  await popup.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Pause').click();
  });
  await sleep(800);
  await both('paused', [...always, 'Paused until']);

  assert.deepEqual(failures, [], `text on the dark card below ${LEAST}:1 or outside its margins`);
  console.log('PASS');
} finally {
  await browser.close();
  server.close();
}
