"use client";

import { useEffect, useState } from "react";
import { Download, Laptop, MonitorSmartphone, Smartphone } from "lucide-react";

type Kind = "iphone" | "android" | "computer";
type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const STEPS: Record<Kind, { title: string; icon: React.ReactNode; how: React.ReactNode[] }> = {
  iphone: {
    title: "iPhone or iPad",
    icon: <Smartphone size={20} />,
    how: [
      <>Open this page in <b>Safari</b> (the compass icon).</>,
      <>Tap the <b>Share</b> button: the square with the arrow pointing up, at the bottom of the screen (top right on iPad).</>,
      <>Scroll down and tap <b>Add to Home Screen</b>.</>,
      <>Tap <b>Add</b>. The AMBIT icon is now on your home screen. Open AMBIT-OPS from it like any other app.</>,
    ],
  },
  android: {
    title: "Android phone or tablet",
    icon: <MonitorSmartphone size={20} />,
    how: [
      <>Open this page in <b>Chrome</b>.</>,
      <>Tap the <b>⋮</b> menu at the top right.</>,
      <>Tap <b>Add to Home screen</b> (some phones say <b>Install app</b>).</>,
      <>Tap <b>Install</b>. The AMBIT icon is now with your apps.</>,
    ],
  },
  computer: {
    title: "Computer (Windows or Mac)",
    icon: <Laptop size={20} />,
    how: [
      <>Open this page in <b>Google Chrome</b> or <b>Microsoft Edge</b>.</>,
      <>Click the <b>install icon</b> at the right end of the address bar (a small screen with a down arrow). In Chrome you can also use <b>⋮</b> → <b>Cast, save and share</b> → <b>Install page as app</b>; in Edge, <b>…</b> → <b>Apps</b> → <b>Install this site as an app</b>.</>,
      <>Click <b>Install</b>. AMBIT-OPS opens in its own window and gets an icon on your desktop, taskbar or Dock.</>,
      <>On a Mac with Safari: <b>File</b> → <b>Add to Dock</b>.</>,
    ],
  },
};

/** "Add AMBIT-OPS to your devices": steps for each kind of device, the one you're on first, and a one-tap install where the browser allows it. */
export function InstallSteps() {
  const [mine, setMine] = useState<Kind>("computer");
  const [bip, setBip] = useState<BIP | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    setMine(/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "iphone" : /Android/i.test(ua) ? "android" : "computer");
    if (window.matchMedia("(display-mode: standalone)").matches) setInstalled(true);
    const on = (e: Event) => {
      e.preventDefault();
      setBip(e as BIP);
    };
    window.addEventListener("beforeinstallprompt", on);
    window.addEventListener("appinstalled", () => setInstalled(true));
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);

  const order: Kind[] = [mine, ...(["iphone", "android", "computer"] as Kind[]).filter((k) => k !== mine)];
  return (
    <div className="col" style={{ gap: 12 }}>
      {installed ? <div className="alert ok small" role="status"><span>AMBIT-OPS is installed on this device.</span></div> : null}
      {bip && !installed ? (
        <button
          type="button"
          className="btn block"
          onClick={async () => {
            await bip.prompt();
            const r = await bip.userChoice;
            if (r.outcome === "accepted") setInstalled(true);
            setBip(null);
          }}
        >
          <Download size={18} /> Install AMBIT-OPS on this device
        </button>
      ) : null}
      {order.map((k, i) => (
        <details key={k} className={`card install-card${i === 0 ? " mine" : ""}`} open={i === 0}>
          <summary>
            <span className="install-ic">{STEPS[k].icon}</span>
            <b className="grow">{STEPS[k].title}</b>
            {i === 0 ? <span className="pill">THIS DEVICE</span> : null}
          </summary>
          <ol className="install-steps">
            {STEPS[k].how.map((s, n) => (
              <li key={n}>{s}</li>
            ))}
          </ol>
        </details>
      ))}
    </div>
  );
}
