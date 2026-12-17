/** A tab list has one stop in the Tab order. Move within it with the arrows, Home or End. */
export function tabKey(e: KeyboardEvent): void {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const tabs = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const i = tabs.indexOf(e.target as HTMLButtonElement);
  if (i < 0) return;
  let to: number;
  switch (e.key) {
    case "ArrowLeft":
      to = (i + tabs.length - 1) % tabs.length;
      break;
    case "ArrowRight":
      to = (i + 1) % tabs.length;
      break;
    case "Home":
      to = 0;
      break;
    case "End":
      to = tabs.length - 1;
      break;
    default:
      return;
  }
  e.preventDefault();
  if (i === to) return;
  tabs[to]?.focus();
  tabs[to]?.click();
}
