"use client";

/** Printing a page of our own through a hidden frame (pop-ups are blocked). */

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = src;
  });
}

const FRAME = "pos-print-frame";

/** Opens the system print window for a whole HTML document. */
export function printDocument(html: string) {
  document.getElementById(FRAME)?.remove();
  const frame = document.createElement("iframe");
  frame.id = FRAME;
  frame.title = "print";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
  frame.onload = async () => {
    const w = frame.contentWindow;
    if (!w) {
      return;
    }
    await Promise.all([
      ...[...w.document.querySelectorAll("image")].map((i) =>
        loadImage(i.getAttribute("href") ?? "").catch(() => null)
      ),
      w.document.fonts.ready,
    ]);
    w.focus();
    w.print();
  };
  frame.srcdoc = html;
  document.body.append(frame);
}
