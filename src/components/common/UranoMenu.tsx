import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Check } from 'lucide-react';
import { clampToViewport, placeSubmenu } from '../../utils/menuPosition';
import { useSettingsStore } from '../../stores/settingsStore';
import { canShowNativeMenus, popupNativeMenu } from '../../utils/nativeMenu';

export interface MenuItemData {
  type?: 'item' | 'separator';
  title?: string;
  icon?: React.ReactNode;
  shortcut?: string;
  isWarning?: boolean;
  disabled?: boolean;
  /** Renders a check mark on the left (Urano uses it in the tab list menu) */
  checked?: boolean;
  action?: () => void;
  submenu?: MenuItemData[];
}

interface UranoMenuProps {
  x: number;
  y: number;
  items: MenuItemData[];
  onClose: () => void;
  align?: 'left' | 'right';
}

interface MenuItemRowProps {
  item: MenuItemData;
  onTrigger: (item: MenuItemData, e: React.MouseEvent) => void;
}

const MenuItemRow: React.FC<MenuItemRowProps> = ({ item, onTrigger }) => {
  const [isSubmenuOpen, setIsSubmenuOpen] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const hasSubmenu = Boolean(item.submenu && item.submenu.length > 0);

  return (
    <div
      ref={rowRef}
      className={`menu-item relative ${item.isWarning ? 'is-warning' : ''} ${
        item.disabled ? 'is-disabled' : ''
      } ${isSubmenuOpen ? 'selected' : ''}`}
      onMouseEnter={() => {
        if (item.disabled) return;
        if (hasSubmenu) {
          setIsSubmenuOpen(true);
        }
      }}
      onMouseLeave={(e) => {
        if (hasSubmenu) {
          const nextTarget = e.relatedTarget as Node | null;
          if (rowRef.current && nextTarget && rowRef.current.contains(nextTarget)) {
            return;
          }
          setIsSubmenuOpen(false);
        }
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (item.disabled) return;
        if (hasSubmenu) {
          setIsSubmenuOpen((prev) => !prev);
        }
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (item.disabled) return;
        if (!hasSubmenu) {
          onTrigger(item, e);
        }
      }}
    >
      {item.icon && <span className="menu-item-icon">{item.icon}</span>}
      <span className="menu-item-title flex-1">{item.title}</span>

      {item.shortcut && (
        <span className="menu-item-shortcut">{item.shortcut}</span>
      )}

      {item.checked && (
        <span className="menu-item-check ml-auto flex items-center pl-2">
          <Check size={14} className="text-orange-500" />
        </span>
      )}

      {hasSubmenu && (
        <ChevronRight size={14} className="text-urano-faint ml-2" />
      )}

      {hasSubmenu && isSubmenuOpen && item.submenu && (
        <Submenu items={item.submenu} rowRef={rowRef} onTrigger={onTrigger} />
      )}
    </div>
  );
};

/**
 * Drawn in <body>, because a menu scrolls when it is taller than the window and would cut
 * off anything inside it. React still treats it as part of the row, so hovering it keeps it open.
 */
const Submenu: React.FC<{
  items: MenuItemData[];
  rowRef: React.RefObject<HTMLDivElement>;
  onTrigger: MenuItemRowProps['onTrigger'];
}> = ({ items, rowRef, onTrigger }) => {
  const submenuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!rowRef.current || !submenuRef.current) return;
    const { offsetWidth, offsetHeight } = submenuRef.current;
    setCoords(placeSubmenu(rowRef.current.getBoundingClientRect(), offsetWidth, offsetHeight));
  }, [rowRef, items.length]);

  return createPortal(
    <div
      ref={submenuRef}
      data-submenu
      className="menu select-none min-w-[185px] animate-fadeIn"
      style={coords}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="menu-scroll">
        {items.map((sub, idx) =>
          sub.type === 'separator' ? (
            <div key={idx} className="menu-separator" />
          ) : (
            <MenuItemRow key={idx} item={sub} onTrigger={onTrigger} />
          )
        )}
      </div>
    </div>,
    document.body
  );
};

export const UranoMenu: React.FC<UranoMenuProps> = (props) => {
  const nativeMenus = useSettingsStore((s) => s.settings.nativeMenus);
  // Read once per menu, so toggling the setting never swaps an open menu's kind.
  const [useNative] = useState(() => nativeMenus && canShowNativeMenus());
  const [nativeFailed, setNativeFailed] = useState(false);
  if (useNative && !nativeFailed) {
    return <NativeMenu items={props.items} onClose={props.onClose} onError={() => setNativeFailed(true)} />;
  }
  return <HtmlMenu {...props} />;
};

/** "Native menus" setting: shows the items as an operating-system menu at the pointer. */
const NativeMenu: React.FC<{ items: MenuItemData[]; onClose: () => void; onError: () => void }> = ({
  items,
  onClose,
  onError,
}) => {
  const latest = useRef({ items, onClose, onError });
  latest.current = { items, onClose, onError };
  useEffect(() => {
    let cancelled = false;
    // Deferred so React StrictMode's mount → unmount → mount in dev pops up only one menu.
    const timer = window.setTimeout(() => {
      popupNativeMenu(latest.current.items)
        .then(() => {
          if (!cancelled) latest.current.onClose();
        })
        .catch((err) => {
          console.warn('[Urano Menu] Native menu unavailable, using the Urano menu:', err);
          if (!cancelled) latest.current.onError();
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);
  return null;
};

const HtmlMenu: React.FC<UranoMenuProps> = ({ x, y, items, onClose, align = 'left' }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const hasTriggeredRef = useRef(false);
  const [coords, setCoords] = useState<{ x: number; y: number }>(() => {
    const estimatedWidth = 200;
    const estimatedHeight = 180;
    const initialTargetX = align === 'right' ? x - estimatedWidth : x;
    const clamped = clampToViewport(initialTargetX, y, estimatedWidth, estimatedHeight, 8);
    return { x: clamped.left, y: clamped.top };
  });

  // Boundary adjustment to keep menu inside screen without flickering
  useLayoutEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const targetX = align === 'right' ? x - rect.width : x;
    const clamped = clampToViewport(targetX, y, rect.width, rect.height, 8);

    setCoords({ x: clamped.left, y: clamped.top });
  }, [x, y, align]);

  // Click outside and Escape key dismissal
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent | PointerEvent) => {
      const target = e.target as Element;
      if (menuRef.current?.contains(target) || target.closest?.('[data-submenu]')) return;
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleItemTrigger = (targetItem: MenuItemData, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (targetItem.disabled || hasTriggeredRef.current) return;
    hasTriggeredRef.current = true;
    console.log('[Urano Menu] Ejecutando comando:', targetItem.title || 'Sin nombre');
    onClose();
    if (targetItem.action) {
      targetItem.action();
    }
  };

  return (
    <div
      ref={menuRef}
      className="menu select-none animate-fadeIn"
      style={{
        left: `${coords.x}px`,
        top: `${coords.y}px`,
      }}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="menu-scroll">
        {items.map((item, idx) => {
          if (item.type === 'separator') {
            return <div key={idx} className="menu-separator" />;
          }

          return (
            <MenuItemRow
              key={idx}
              item={item}
              onTrigger={handleItemTrigger}
            />
          );
        })}
      </div>
    </div>
  );
};
