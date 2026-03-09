import fs from "node:fs";
import path from "node:path";
import Script from "next/script";

type LegacyTemplate = {
  styleCss: string;
  bodyHtml: string;
};

function loadLegacyTemplate(): LegacyTemplate {
  const legacyPath = path.join(process.cwd(), "..", "static", "index.html");
  const raw = fs.readFileSync(legacyPath, "utf-8");

  const styleMatch = raw.match(/<style>([\s\S]*?)<\/style>/i);
  const bodyMatch = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

  const styleCss = styleMatch?.[1] ?? "";
  const bodyWithoutScripts = (bodyMatch?.[1] ?? "").replace(/<script[\s\S]*?<\/script>/gi, "");

  return {
    styleCss,
    bodyHtml: bodyWithoutScripts,
  };
}

export default function LobbyPage() {
  const { styleCss, bodyHtml } = loadLegacyTemplate();
  const apiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
  const wsBase = process.env.NEXT_PUBLIC_WS_BASE || "ws://localhost:8000";

  return (
    <>
      <Script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4" strategy="beforeInteractive" />
      <Script id="legacy-config" strategy="beforeInteractive">
        {`window.__API_BASE=${JSON.stringify(apiBase)};window.__WS_BASE=${JSON.stringify(wsBase)};`}
      </Script>
      <style dangerouslySetInnerHTML={{ __html: styleCss }} />
      <main dangerouslySetInnerHTML={{ __html: bodyHtml }} />
      <Script src="/static/app.js" strategy="afterInteractive" />
    </>
  );
}
