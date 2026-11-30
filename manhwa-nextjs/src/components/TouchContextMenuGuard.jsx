'use client';

import { useEffect } from 'react';
import { attachTouchContextMenuGuard } from '@/lib/touchContextMenuGuard.mjs';

export default function TouchContextMenuGuard() {
  useEffect(() => attachTouchContextMenuGuard(document, window), []);
  return null;
}
