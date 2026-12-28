import React, { Suspense, lazy, useRef } from 'react';

/** Component whose code is loaded the first time it is drawn, to open the app faster. */
export function lazyView<Name extends string, Props>(
  load: () => Promise<Record<Name, React.ComponentType<Props>>>,
  name: Name
) {
  return lazy(async () => ({ default: (await load())[name] }));
}

/** Draws nothing until `isOpen` is true once; from then on `children` stay mounted. */
export const WhenOpened: React.FC<{ isOpen: boolean; children: React.ReactNode }> = ({
  isOpen,
  children,
}) => {
  const wasOpened = useRef(false);
  if (isOpen) wasOpened.current = true;
  return wasOpened.current ? <Suspense fallback={null}>{children}</Suspense> : null;
};
