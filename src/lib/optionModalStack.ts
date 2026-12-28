type OpenOptionModal = { token: symbol; close: () => void; lock: boolean };
const openModals: OpenOptionModal[] = [];
let previousOverflow = "";
const locked = () => openModals.some(item => item.lock);

/** Option pickers share one scroll lock, including when opened over another dialog.
 *  `lock: false`: a window that already deals with its own scroll and only needs its turn in the Back order. */
export function registerOptionModal(close: () => void, { lock = true }: { lock?: boolean } = {}) {
  const token = Symbol("option-modal");
  if (lock && !locked()) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  openModals.push({ token, close, lock });
  return {
    isTop: () => openModals.at(-1)?.token === token,
    dispose: () => {
      const index = openModals.findIndex(item => item.token === token);
      if (index === -1) return;
      openModals.splice(index, 1);
      if (lock && !locked() && document.body.style.overflow === "hidden") {
        document.body.style.overflow = previousOverflow;
      }
    },
  };
}

/** The Android Back button closes the picker before navigating away. */
export function dismissTopOptionModal() {
  const top = openModals.at(-1);
  if (!top) return false;
  top.close();
  return true;
}
