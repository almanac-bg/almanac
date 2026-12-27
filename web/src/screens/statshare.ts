// A player's statistics shared as a picture (server/statistics.go, card/stat.go): which of them, for a post or for a
// story, and with their name on it only if they turn that on. The picture is what's shown here, exactly; nothing else
// of the statistics goes anywhere, and no link opens them.

import { switchRow } from "../game/controls.ts";
import { canShareCard, shareCard } from "../game/share.ts";
import { type Child, effect, h, lifetime, onCleanup, signal } from "../lib/dom.ts";
import { dismissSheet } from "../lib/router.ts";
import { segmented, sheet } from "../ui.ts";

export type CardKind = "rose" | "points" | "animal" | "rare" | "days";

export const cardNames: Record<CardKind, string> = {
  rose: "Роза",
  points: "Точки",
  animal: "Животно",
  rare: "Рядко знание",
  days: "Календар",
};

const cardPath = (kind: CardKind, period: string, story: boolean, named: boolean) =>
  `/api/me/statistics/card?${new URLSearchParams({ kind, period, ...(story && { story: "1" }), ...(named && { name: "1" }) })}`;

interface CardFile {
  file: File;
  omitted: boolean;
}

/** A picture made: the file to send, and the same file drawn on the page. */
interface Made extends CardFile {
  shown: HTMLCanvasElement;
}

async function fetchCard(path: string, name: string, signal: AbortSignal): Promise<CardFile> {
  const r = await fetch(path, { signal });
  if (!r.ok || r.headers.get("Content-Type") !== "image/png") throw new Error("no card");
  return {
    file: new File([await r.blob()], name, { type: "image/png" }),
    omitted: r.headers.get("X-Almanac-Name") === "omitted",
  };
}

/** Keep only the compressed files between choices. A story on a canvas takes nearly 8 MB. */
async function preview(card: CardFile, label: string): Promise<Made> {
  const bits = await createImageBitmap(card.file);
  try {
    const shown = h("canvas", {
      class: "stat-card",
      "data-quick": "",
      role: "img",
      "aria-label": label,
      width: bits.width,
      height: bits.height,
    });
    const pen = shown.getContext("2d");
    if (!pen) throw new Error("no canvas");
    pen.drawImage(bits, 0, 0);
    return { ...card, shown };
  } finally {
    bits.close();
  }
}

/** The sheet to share from, opened on one of the pictures there are (`kinds`). */
export function shareStatistics(kinds: CardKind[], first: CardKind, period: string): void {
  const kind = signal(first);
  const story = signal(false);
  const named = signal(false);
  const made = signal<Made | null | undefined>(undefined);
  const again = signal(0);
  // A story can be just 85px wide on a small phone. Move the actual preview into the larger view:
  // no second request, extra copy of its pixels, or change to what the player is about to send.
  let large: HTMLDialogElement | undefined;
  const enlarge = () => {
    const canvas = made.peek()?.shown;
    const slot = canvas?.parentElement;
    if (!canvas || !slot?.isConnected || large) return;
    large = sheet(
      {
        class: "stat-full",
        reopen: enlarge,
        title: cardNames[kind.peek()],
        closed: () => {
          large = undefined;
          if (slot.isConnected && canvas === made.peek()?.shown) {
            slot.append(canvas);
            canvas.onclick = enlarge;
          }
        },
      },
      (close) => {
        canvas.onclick = close;
        return canvas;
      },
    );
  };
  // Each picture is drawn once while the sheet is open, whichever way it's come back to.
  const had = new Map<string, Promise<CardFile>>();
  const reopen = () => shareStatistics(kinds, first, period);
  const box = sheet({ class: "share-sheet stat-share", title: "Сподели", reopen }, () => {
    const open = lifetime();
    effect(() => {
      again();
      const choice = lifetime();
      onCleanup(() => large?.close());
      const path = cardPath(kind(), period, story(), named());
      const name = `almanah-${kind()}${period ? `-${period}` : ""}${story() ? "-story" : ""}.png`;
      // Remove both the picture and its actions immediately. A named file must never be available with the switch off.
      made.set(undefined);
      let one = had.get(path);
      if (!one) {
        const request = new AbortController();
        const cancel = () => request.abort();
        const timer = setTimeout(cancel, 15_000);
        open.addEventListener("abort", cancel);
        one = fetchCard(path, name, request.signal).finally(() => {
          clearTimeout(timer);
          open.removeEventListener("abort", cancel);
        });
        had.set(path, one);
      }
      const label = `Картинка: ${cardNames[kind()]}`;
      one
        .then(async (file) => {
          if (choice.aborted) return;
          const m = await preview(file, label);
          m.shown.onclick = enlarge;
          if (!choice.aborted) made.set(m);
        })
        .catch(() => {
          // A response labelled image/png can still fail to decode. A retry needs a fresh file in either case.
          if (had.get(path) === one) had.delete(path);
          if (!choice.aborted) made.set(null);
        });
    });
    return [
      kinds.length > 1
        ? h(
            "div",
            { class: "stat-tabs", role: "group", "aria-label": "Какво да споделиш" },
            kinds.map((k) =>
              h(
                "button",
                { class: "stat-tab", type: "button", "aria-pressed": () => kind() === k, onclick: () => kind.set(k) },
                cardNames[k],
              ),
            ),
          )
        : null,
      h(
        "div",
        { class: "stat-format" },
        segmented<boolean>(
          "Формат",
          [
            [false, "Квадрат"],
            [true, "Стори"],
          ],
          story,
          story.set,
        ),
        h(
          "button",
          {
            type: "button",
            "aria-label": "Увеличи картинката",
            "aria-haspopup": "dialog",
            title: "Увеличи картинката",
            disabled: () => !made(),
            onclick: enlarge,
          },
          h("span", { class: "i i-search", "aria-hidden": "true" }),
        ),
      ),
      () => {
        const m = made();
        return h(
          "div",
          { class: "stat-card-box", "aria-busy": m === undefined },
          m
            ? m.shown
            : h("p", { class: "share-note", role: "status" }, m === null ? "Картинката не се зареди." : "Рисуваме…"),
        );
      },
      switchRow(
        "Име и аватар",
        () => {
          if (!named()) return "Картинката е без име и аватар.";
          const picture = made();
          if (!picture) return "Името и аватарът са по избор.";
          if (picture.omitted) return "Не можем да изпишем цялото ти име. Картинката е без име и аватар.";
          return "Виждат се на картинката.";
        },
        named,
        named.set,
      ),
      h("div", { class: "share-ways" }, () => actions(made())),
      h("p", { class: "small share-note" }, "Споделяш само картинката. Статистиките ти остават лични."),
    ];
  });

  function actions(m: Made | null | undefined): Child {
    if (m === null)
      return h("button", { class: "btn", type: "button", onclick: () => again.update((n) => n + 1) }, "Опитай пак");
    if (!m) return h("button", { class: "btn primary", type: "button", disabled: true }, "Сподели картинката");
    const native = canShareCard(m.file);
    // This URL is made here from the PNG just previewed, never read from a string supplied to h(). A second GET
    // could save a different player's picture after a session change, or fail offline.
    const save = h("a", { class: native ? "link" : "btn primary", download: m.file.name }, "Свали картинката");
    const url = URL.createObjectURL(m.file);
    save.href = url;
    onCleanup(() => URL.revokeObjectURL(url));
    if (!native) return save;
    return [
      h(
        "button",
        {
          class: "btn primary",
          type: "button",
          onclick: async () => {
            if (m !== made.peek()) return;
            const result = await shareCard(m.file);
            if (result === "shared" && m === made.peek()) dismissSheet(box);
          },
        },
        h("span", { class: "i i-share", "aria-hidden": "true" }),
        "Сподели картинката",
      ),
      save,
    ];
  }
}
