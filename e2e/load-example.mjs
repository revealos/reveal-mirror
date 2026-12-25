// Puts the example practice into the extension's own store, from a page of the extension.
export const loadExample = (page, data) =>
  page.evaluate(async (data) => {
    const settled = (request, done) =>
      new Promise((resolve, reject) => {
        request[done] = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onabort = () => reject(request.error);
        request.onblocked = () => reject(new Error('the store is in use'));
      });
    const db = await settled(indexedDB.open('mirror'), 'onsuccess');
    try {
      const stores = ['observations', 'facts', 'clients', 'fees', 'meta'];
      const missing = stores.filter((s) => !db.objectStoreNames.contains(s));
      if (missing.length) throw new Error(`no store named ${missing.join(', ')}`);
      const tx = db.transaction(stores, 'readwrite');
      for (const o of data.observations) tx.objectStore('observations').add(o);
      for (const f of data.facts) tx.objectStore('facts').add(f);
      for (const c of data.clients) tx.objectStore('clients').put(c);
      for (const f of data.fees) tx.objectStore('fees').put(f);
      for (const [k, v] of Object.entries(data.meta)) tx.objectStore('meta').put(v, k);
      await settled(tx, 'oncomplete');
    } finally {
      db.close();
    }
  }, data);
