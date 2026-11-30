const MOUSE_POINTER_CLASS = 'mouse-pointer-active';
const TOUCH_POINTER_CLASS = 'touch-pointer-active';
const POINTER_FALLBACK_MS = 3000;

function getElement(target) {
  return target?.nodeType === 1 ? target : target?.parentElement ?? null;
}

function isEditable(target) {
  const element = getElement(target);
  return Boolean(element && (
    element.closest('input, textarea, [contenteditable]:not([contenteditable="false"])') || element.isContentEditable
  ));
}

export function attachTouchContextMenuGuard(doc, win) {
  const coarsePointer = win.matchMedia('(pointer: coarse)');
  let lastPointerType = null;
  let lastPointerTime = 0;

  if (coarsePointer.matches) doc.documentElement.classList.add(TOUCH_POINTER_CLASS);

  const rememberPointer = (type) => {
    lastPointerType = type;
    lastPointerTime = Date.now();
    if (type === 'mouse') {
      doc.documentElement.classList.add(MOUSE_POINTER_CLASS);
      doc.documentElement.classList.remove(TOUCH_POINTER_CLASS);
    } else if (type === 'touch') {
      doc.documentElement.classList.remove(MOUSE_POINTER_CLASS);
      doc.documentElement.classList.add(TOUCH_POINTER_CLASS);
    }
  };

  const onPointerDown = (event) => rememberPointer(event.pointerType);
  // Respaldo para Safari antiguo, sin cancelar el toque ni el desplazamiento.
  const onTouchStart = () => rememberPointer('touch');

  const isTouchInteraction = (event) => {
    // Algunos navegadores etiquetan como "mouse" el contextmenu posterior a un toque.
    // La última pulsación real tiene prioridad sobre esa etiqueta del evento.
    if (event.pointerType === 'touch') return true;
    if (lastPointerType && Date.now() - lastPointerTime < POINTER_FALLBACK_MS) {
      return lastPointerType === 'touch';
    }
    if (event.pointerType === 'pen') return false;
    return coarsePointer.matches && !doc.documentElement.classList.contains(MOUSE_POINTER_CLASS);
  };

  const onContextMenu = (event) => {
    if (isTouchInteraction(event) && !isEditable(event.target)) event.preventDefault();
  };

  const onDragStart = (event) => {
    const element = getElement(event.target);
    if (element?.closest('a, img') && !isEditable(event.target) && isTouchInteraction(event)) {
      event.preventDefault();
    }
  };

  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  doc.addEventListener('contextmenu', onContextMenu, true);
  doc.addEventListener('dragstart', onDragStart, true);

  return () => {
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('touchstart', onTouchStart, true);
    doc.removeEventListener('contextmenu', onContextMenu, true);
    doc.removeEventListener('dragstart', onDragStart, true);
    doc.documentElement.classList.remove(MOUSE_POINTER_CLASS);
    doc.documentElement.classList.remove(TOUCH_POINTER_CLASS);
  };
}
