// Web push for guests: "tell me when my host answers". Asked once, after the guest's first request.
// iPhone: only works when the guide was added to the Home Screen and opened from there (Safari's rule).

export type PushState = 'on' | 'off' | 'blocked' | 'ios-home' | 'unsupported';

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;

function keyBytes(base64url: string): Uint8Array {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function makePush(vapidKey: string, subscribe: (sub: PushSubscriptionJSON) => Promise<void>) {
  const supported = () => !!vapidKey && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  async function state(): Promise<PushState> {
    if (!vapidKey) return 'unsupported';
    if (!supported()) return isIos() && !standalone() ? 'ios-home' : 'unsupported';
    if (Notification.permission === 'denied') return 'blocked';
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  }

  /** Ask permission, subscribe, and tell the server. Returns the new state. */
  async function enable(): Promise<PushState> {
    if (!supported()) return state();
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
    const reg = await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) as BufferSource }));
    await subscribe(sub.toJSON());
    return 'on';
  }

  /** Already allowed: make sure the server has this phone for this booking (e.g. a new stay). */
  async function sync() {
    if ((await state()) !== 'on') return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await subscribe(sub.toJSON()).catch(() => {});
  }

  return { state, enable, sync };
}
export type Push = ReturnType<typeof makePush>;
