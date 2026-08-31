'use client';

import { useEffect, useRef, useState } from 'react';

export const DIALOG_MOTION_MS = 180;

export function useDialogPresence<T>(value: T | null) {
  const [renderedValue, setRenderedValue] = useState<T | null>(value);
  const [closing, setClosing] = useState(false);
  const renderedValueRef = useRef<T | null>(value);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (value !== null) {
      renderedValueRef.current = value;
      const frame = window.requestAnimationFrame(() => {
        setRenderedValue(value);
        setClosing(false);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    if (renderedValueRef.current === null) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = window.requestAnimationFrame(() => {
      if (reduceMotion) {
        renderedValueRef.current = null;
        setRenderedValue(null);
        setClosing(false);
        return;
      }
      setClosing(true);
      closeTimerRef.current = window.setTimeout(() => {
        renderedValueRef.current = null;
        closeTimerRef.current = null;
        setRenderedValue(null);
        setClosing(false);
      }, DIALOG_MOTION_MS);
    });

    return () => {
      window.cancelAnimationFrame(frame);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [value]);

  return {
    value: renderedValue,
    mounted: renderedValue !== null,
    state: closing ? 'closing' : 'open',
  } as const;
}
