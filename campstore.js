let campStore;

{
  const FRESH_MS = 300000; // apps-script.gs caches an answer this long

  campStore = (fetchCamp, now, onAnswer) => {
    const saved = new Map();
    const running = new Set();
    return {
      get: (name) => saved.get(name)?.camp,
      load(name) {
        const have = saved.get(name);
        // The script that answers also serves the login: only errors are asked early.
        const fresh = have && have.camp.status !== 'error' && now() - have.at < FRESH_MS;
        if (fresh || running.has(name)) return;
        running.add(name);
        fetchCamp(name).catch(() => null).then((camp) => {
          running.delete(name);
          saved.set(name, { camp: camp || { status: 'error' }, at: now() });
          onAnswer();
        });
      },
    };
  };
}
