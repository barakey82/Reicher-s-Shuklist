import { useEffect, useRef } from 'react';

// Makes the phone's Back button (and Escape) close the top sheet instead of
// leaving the app. One extra history entry stands guard while anything is open.

const stack: { close: () => void }[] = [];
let guarded = false;

function guard() {
  if (guarded || !stack.length) return;
  history.pushState({ overlay: true }, '');
  guarded = true;
}

window.addEventListener('popstate', () => {
  guarded = false;
  stack.at(-1)?.close();
  // Still open (another sheet below, or one that refused to close)? Guard again.
  setTimeout(guard, 60);
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') stack.at(-1)?.close();
});

export function useOverlay(onClose: () => void) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const entry = { close: () => latest.current() };
    stack.push(entry);
    guard();
    return () => {
      stack.splice(stack.indexOf(entry), 1);
    };
  }, []);
}
