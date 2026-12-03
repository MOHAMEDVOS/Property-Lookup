let authRequest, session, login, checkSession, autoOn;

{
  // Apps Script web app behind the Google Sheet (apps-script.gs).
  const AUTH_URL = 'https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec';
  const WEEK = 7 * 24 * 3600 * 1000;

  // The sheet lets only one browser profile hold a RES-ID at a time.
  const deviceId = async () => {
    const { device } = await chrome.storage.local.get('device');
    if (device) return device;
    await chrome.storage.local.set({ device: crypto.randomUUID() });
    return (await chrome.storage.local.get('device')).device;
  };

  authRequest = async (id, extra = {}) => {
    const query = new URLSearchParams({ id, device: await deviceId(), ...extra });
    return (await fetch(`${AUTH_URL}?${query}`)).json();
  };

  session = async () => {
    const { auth } = await chrome.storage.local.get('auth');
    if (auth && Date.now() < auth.exp) return auth;
    if (auth) await chrome.storage.local.remove('auth'); // the panel asks for the ID when it goes
    return null;
  };

  login = async (id) => {
    const { ok, name, reason } = await authRequest(id, { login: '1' });
    if (ok !== true) return { ok: false, reason };
    await chrome.storage.local.set({ auth: { id, name, exp: Date.now() + WEEK } });
    return { ok: true };
  };

  // Offline agents keep their week's login.
  checkSession = async (extra) => {
    const auth = await session();
    if (!auth) return;
    const answer = await authRequest(auth.id, extra).catch(() => null);
    if ((await session())?.id !== auth.id) return; // another ID can log in while the sheet is answering
    if (answer?.ok === false) await chrome.storage.local.remove('auth');
    else if (answer?.name && answer.name !== auth.name) await chrome.storage.local.set({ auth: { ...auth, name: answer.name } });
  };

  autoOn = async () => (await chrome.storage.local.get('auto')).auto !== false;
}
