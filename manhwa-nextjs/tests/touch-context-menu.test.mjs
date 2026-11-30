import test from 'node:test';
import assert from 'node:assert/strict';
import { attachTouchContextMenuGuard } from '../src/lib/touchContextMenuGuard.mjs';

function setup(coarse = true) {
  const listeners = new Map();
  const classes = new Set();
  const doc = {
    documentElement: {
      classList: {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        contains: (name) => classes.has(name),
      },
    },
    addEventListener: (name, listener, options) => listeners.set(name, { listener, options }),
    removeEventListener: (name, listener) => {
      if (listeners.get(name)?.listener === listener) listeners.delete(name);
    },
  };
  const win = { matchMedia: () => ({ matches: coarse }) };
  const cleanup = attachTouchContextMenuGuard(doc, win);
  const fire = (name, target, pointerType) => {
    const event = {
      target,
      pointerType,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
    };
    listeners.get(name)?.listener(event);
    return event;
  };
  return { listeners, classes, cleanup, fire };
}

function element({ tag = 'div', editable = false, ancestor = null } = {}) {
  return {
    nodeType: 1,
    isContentEditable: editable,
    closest(selector) {
      return selector.split(', ').some((part) => part === tag || (part.startsWith('[contenteditable]') && editable))
        ? this
        : ancestor?.closest(selector) ?? null;
    },
  };
}

test('touch blocks native menus on links, images, and text nodes', () => {
  const { fire, cleanup } = setup();
  const link = element({ tag: 'a' });
  fire('pointerdown', link, 'touch');
  assert.equal(fire('contextmenu', link).defaultPrevented, true);
  assert.equal(fire('contextmenu', element({ tag: 'img' })).defaultPrevented, true);
  assert.equal(fire('contextmenu', { nodeType: 3, parentElement: element() }).defaultPrevented, true);
  cleanup();
});

test('an image menu labeled as mouse after a touch is still blocked', () => {
  const { fire, classes, cleanup } = setup(false);
  const image = element({ tag: 'img' });
  fire('touchstart', image);
  assert.equal(classes.has('touch-pointer-active'), true);
  assert.equal(fire('contextmenu', image, 'mouse').defaultPrevented, true);
  assert.equal(fire('dragstart', image, 'mouse').defaultPrevented, true);
  fire('pointerdown', image, 'mouse');
  assert.equal(classes.has('touch-pointer-active'), false);
  assert.equal(fire('contextmenu', image, 'mouse').defaultPrevented, false);
  cleanup();
});

test('mouse right click stays available on a coarse-pointer device', () => {
  const { fire, classes, cleanup } = setup();
  const link = element({ tag: 'a' });
  fire('pointerdown', link, 'touch');
  fire('pointerdown', link, 'mouse');
  assert.equal(classes.has('mouse-pointer-active'), true);
  assert.equal(classes.has('touch-pointer-active'), false);
  assert.equal(fire('contextmenu', link).defaultPrevented, false);
  assert.equal(fire('contextmenu', link, 'mouse').defaultPrevented, false);
  cleanup();
});

test('inputs, textareas, and contenteditable descendants retain native menus', () => {
  const { fire, cleanup } = setup();
  fire('pointerdown', element(), 'touch');
  for (const target of [
    element({ tag: 'input' }),
    element({ tag: 'textarea' }),
    element({ editable: true }),
    { nodeType: 3, parentElement: element({ editable: true }) },
    element({ ancestor: element({ editable: true }) }),
  ]) {
    assert.equal(fire('contextmenu', target).defaultPrevented, false);
  }
  cleanup();
});

test('touch drag is blocked on images and links without blocking mouse drag', () => {
  const { fire, cleanup } = setup();
  const image = element({ tag: 'img' });
  const child = element({ ancestor: element({ tag: 'a' }) });
  fire('pointerdown', image, 'touch');
  assert.equal(fire('dragstart', image).defaultPrevented, true);
  assert.equal(fire('dragstart', child).defaultPrevented, true);
  assert.equal(fire('dragstart', element()).defaultPrevented, false);
  fire('pointerdown', image, 'mouse');
  assert.equal(fire('dragstart', image).defaultPrevented, false);
  cleanup();
});

test('fallback detects touch and cleanup removes all listeners and pointer state', () => {
  const { fire, listeners, classes, cleanup } = setup();
  assert.equal(classes.has('touch-pointer-active'), true);
  assert.equal(fire('contextmenu', element()).defaultPrevented, true);
  fire('pointerdown', element(), 'mouse');
  assert.equal(classes.has('mouse-pointer-active'), true);
  cleanup();
  assert.equal(listeners.size, 0);
  assert.equal(classes.size, 0);
  assert.equal(fire('contextmenu', element()).defaultPrevented, false);
  const fine = setup(false);
  assert.equal(fine.fire('contextmenu', element()).defaultPrevented, false);
  fine.cleanup();
});

test('touchstart fallback stays passive and does not cancel touch', () => {
  const { fire, listeners, cleanup } = setup(false);
  assert.equal(listeners.get('touchstart').options.passive, true);
  assert.equal(fire('touchstart', element()).defaultPrevented, false);
  assert.equal(fire('contextmenu', element()).defaultPrevented, true);
  cleanup();
});
